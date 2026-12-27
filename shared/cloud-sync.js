/* ==========================================================================
   StudyHub Cloud Account & Progress Sync (Zero External Dependencies)
   - Supabase Auth (Username + Password) + PostgREST RLS Storage
   - Schema-aware smart merge across all study materials
   - Multi-account isolation on shared browsers
   - Automatic debounced sync on all subpages + keepalive flush on tab close
   - Offline fallback: JSON export/import + Gzip sync code
   ========================================================================== */
(function (global) {
  'use strict';

  const CONFIG = {
    url: 'https://gsvvbiyrycxlwtxhrppp.supabase.co',
    publishableKey: 'sb_publishable_S9eFP5GIpTIlcVqHwiPbJA_AR8WouGF',
    emailDomain: 'users.studyhub.app',
    table: 'studyhub_saves',
    maxPayloadBytes: 480 * 1024,
    warnPayloadBytes: 400 * 1024,
    keepaliveMaxBytes: 60 * 1024,
    pushDebounceMs: 1000
  };

  // Authoritative list of study progress & theme keys synced across devices.
  // When adding a new study page, append its localStorage key(s) here.
  const SYNC_KEYS = [
    'studyhub_theme_v1',
    'gaoshu_claude_theme_v1',
    'series_course_theme_v1',
    'neu-calc-editorial-theme-v1',
    'gaoshu_claude_mastered_v1',
    'gaoshu_claude_custom_v1',
    'gaoshu_claude_wrong_quiz_v1',
    'series_course_done_v1',
    'series_course_wrong_v1',
    'neu-calc-editorial-progress-v1',
    'neu_c_ch6_8_tutorial_v1',
    'c_final_past_exams_v1',
    'xigai_728_study_v1',
    'ns_acad_eng_progress_v1',
    'ns_acad_eng_prefs_v1',
    'ns_acad_eng_daily_v1',
    'ns_acad_eng_exams_v1',
    'cet4_aio_v1'
  ];

  const SYNC_KEY_SET = new Set(SYNC_KEYS);
  const THEME_KEY_SET = new Set([
    'studyhub_theme_v1',
    'gaoshu_claude_theme_v1',
    'series_course_theme_v1',
    'neu-calc-editorial-theme-v1'
  ]);
  const AUTH_SESSION_KEY = 'studyhub_auth_session_v1';
  const SYNC_META_KEY = 'studyhub_sync_meta_v1';
  const CLIENT_ID_KEY = 'studyhub_client_id_v1';
  // Pure-local resume store (MUST NEVER be added to SYNC_KEYS; 0 KB cloud payload)
  const RECENT_STUDY_KEY = 'studyhub_recent_v1';
  const RECENT_STUDY_MAX = 3;

  const FALLBACK_RECENT_MATERIAL_CATALOG = [
    {
      materialId: 'gaoshu-formulas',
      subjectId: 'gaoshu',
      title: '第 1–5 章公式速记手册',
      path: 'gaoshu/formulas.html',
      href: './gaoshu/formulas.html'
    },
    {
      materialId: 'gaoshu-series-course',
      subjectId: 'gaoshu',
      title: '5.4–5.6 幂级数与傅里叶级数系统课',
      path: 'gaoshu/series-course.html',
      href: './gaoshu/series-course.html'
    },
    {
      materialId: 'gaoshu-past-exams',
      subjectId: 'gaoshu',
      title: '东北大学高数历届期末真题刷题库',
      path: 'gaoshu/past-exams.html',
      href: './gaoshu/past-exams.html'
    },
    {
      materialId: 'clang-ch6-8-tutorial',
      subjectId: 'clang',
      title: 'C语言第 6–8 章系统学习教程',
      path: 'clang/ch6-8-tutorial.html',
      href: './clang/ch6-8-tutorial.html'
    },
    {
      materialId: 'clang-past-exams',
      subjectId: 'clang',
      title: 'C语言期末历年真题汇编',
      path: 'clang/past-exams.html',
      href: './clang/past-exams.html'
    },
    {
      materialId: 'xigai-quiz-728',
      subjectId: 'xigai',
      title: '习概 728 题离线刷题神器',
      path: 'xigai/quiz728.html',
      href: './xigai/quiz728.html'
    },
    {
      materialId: 'academic-english-vocab',
      subjectId: 'academic-english',
      title: '新时代大学生学术英语 · 高效复习工作台',
      path: 'academic-english/vocab.html',
      href: './academic-english/vocab.html'
    }
  ];

  function getRecentMaterialCatalog() {
    const shared = global.StudyHubCatalog;
    if (shared && Array.isArray(shared.materials) && shared.materials.length > 0) {
      return shared.materials.map((m) => ({
        materialId: m.id,
        subjectId: m.subjectId || m.subject_id || m.subject || '',
        title: m.title,
        path: m.path,
        href: m.href || ('./' + m.path)
      }));
    }
    return FALLBACK_RECENT_MATERIAL_CATALOG;
  }

  const RPC_CACHE_TTL = {
    publicStatsMs: 10000,
    heartbeatMinIntervalMs: 10000,
    recoveryStatusMs: 30000,
    adminCheckMs: 30000,
    adminDashboardMs: 8000,
    adminFeedbackMs: 8000,
    adminFeedbackMaxEntries: 12
  };

  const origSetItem = Storage.prototype.setItem;
  const origRemoveItem = Storage.prototype.removeItem;

  let isApplyingRemote = false;
  let clearEpoch = 0;
  let pushTimer = null;
  let syncStatus = 'idle'; // 'idle' | 'syncing' | 'synced' | 'error' | 'offline'
  let syncErrorMsg = '';
  let pullInFlight = null;
  let pushInFlight = null;
  let memClientId = null;
  let lastPublicStats = null;
  let lastPublicStatsStale = false;
  let lastHeartbeatAt = 0;
  let heartbeatTimer = null;
  let heartbeatInFlight = null;
  let publicStatsInFlight = null;
  let sessionEpoch = 0;
  let sessionRefreshInFlight = null;
  let adminRefreshInFlight = null;
  let recoveryCacheEpoch = 0;
  let recoveryStatusCache = null;
  let recoveryStatusInFlight = null;
  let adminCheckEpoch = 0;
  let adminCheckCache = null;
  let adminCheckInFlight = null;
  let adminDashboardEpoch = 0;
  let adminDashboardCache = null;
  let adminDashboardInFlight = null;
  let adminFeedbackEpoch = 0;
  const adminFeedbackCache = new Map();
  const adminFeedbackInFlight = new Map();
  let adminSessionOverride = null;
  let cachedTextEncoder = null;
  let payloadWarnShown = false;
  let payloadLimitToastShown = false;
  let quotaWarnShown = false;
  let toastAvoidanceObserver = null;
  let toastResizeBound = false;
  let explicitRecentState = null;
  const listeners = new Set();

  function invalidateRpcCaches(scope) {
    const s = scope || 'all';
    if (s === 'all' || s === 'session') {
      sessionEpoch += 1;
      sessionRefreshInFlight = null;
      adminRefreshInFlight = null;
    }
    if (s === 'all' || s === 'recovery') {
      recoveryCacheEpoch += 1;
      recoveryStatusCache = null;
      recoveryStatusInFlight = null;
    }
    if (s === 'all' || s === 'admin') {
      adminCheckEpoch += 1;
      adminCheckCache = null;
      adminCheckInFlight = null;
      adminDashboardEpoch += 1;
      adminDashboardCache = null;
      adminDashboardInFlight = null;
      adminFeedbackEpoch += 1;
      adminFeedbackCache.clear();
      adminFeedbackInFlight.clear();
    } else if (s === 'admin-dashboard') {
      adminDashboardEpoch += 1;
      adminDashboardCache = null;
      adminDashboardInFlight = null;
    } else if (s === 'feedback') {
      adminFeedbackEpoch += 1;
      adminFeedbackCache.clear();
      adminFeedbackInFlight.clear();
    }
    if (s === 'all' || s === 'stats') {
      lastHeartbeatAt = 0;
      lastPublicStatsStale = true;
      publicStatsInFlight = null;
    }
  }

  function getUtf8ByteLength(str) {
    const s = String(str == null ? '' : str);
    if (typeof TextEncoder !== 'undefined') {
      try {
        if (!cachedTextEncoder) cachedTextEncoder = new TextEncoder();
        return cachedTextEncoder.encode(s).length;
      } catch (_) {}
    }
    if (typeof Blob !== 'undefined') {
      try {
        return new Blob([s]).size;
      } catch (_) {}
    }
    let bytes = 0;
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i);
      if (c < 0x80) bytes += 1;
      else if (c < 0x800) bytes += 2;
      else if (c >= 0xd800 && c <= 0xdbff && i + 1 < s.length) {
        const next = s.charCodeAt(i + 1);
        if (next >= 0xdc00 && next <= 0xdfff) {
          bytes += 4;
          i++;
        } else {
          bytes += 3;
        }
      } else {
        bytes += 3;
      }
    }
    return bytes;
  }

  function isQuotaExceededError(err) {
    if (!err || typeof err !== 'object') return false;
    const name = String(err.name || '');
    const code = err.code;
    return (
      name === 'QuotaExceededError' ||
      name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
      name === 'QUOTA_EXCEEDED_ERR' ||
      code === 22 ||
      code === 1014
    );
  }

  function handleQuotaExceeded(key, err) {
    if (quotaWarnShown) return;
    quotaWarnShown = true;
    try {
      showSyncNoticeToast(
        'quota-exceeded',
        '浏览器本地存储空间已满（或处于隐私模式受限），当前进度可能无法写入。请清理浏览器缓存或立即导出 JSON 备份。',
        { level: 'danger', showBackupBtn: true }
      );
    } catch (_) {}
    try {
      emit('quota-exceeded', { key: String(key || ''), message: err && err.message ? String(err.message) : 'QuotaExceededError' });
    } catch (_) {}
  }

  function emit(eventName, detail) {
    const payload = { event: eventName, status: syncStatus, error: syncErrorMsg, session: getSession(), meta: getSyncMeta(), detail };
    listeners.forEach((fn) => {
      try { fn(payload); } catch (_) {}
    });
    updateSubpageChip();
  }

  function safeParse(str, fallback) {
    if (typeof str !== 'string' || !str) return fallback;
    try {
      const v = JSON.parse(str);
      return v !== null && v !== undefined ? v : fallback;
    } catch (_) {
      return fallback;
    }
  }

  function getStorage() {
    try { return global.localStorage; } catch (_) { return null; }
  }

  function rawGet(key) {
    const st = getStorage();
    if (!st) return null;
    try { return st.getItem(key); } catch (_) { return null; }
  }

  function rawSet(key, val) {
    const st = getStorage();
    if (!st) return;
    try {
      origSetItem.call(st, key, val);
    } catch (err) {
      if (isQuotaExceededError(err)) {
        handleQuotaExceeded(key, err);
      }
    }
  }

  function rawRemove(key) {
    const st = getStorage();
    if (!st) return;
    try { origRemoveItem.call(st, key); } catch (_) {}
  }

  function getSession() {
    const s = safeParse(rawGet(AUTH_SESSION_KEY), null);
    if (!s || !s.access_token || !s.user_id) return null;
    return s;
  }

  function saveSession(s) {
    if (!s) rawRemove(AUTH_SESSION_KEY);
    else rawSet(AUTH_SESSION_KEY, JSON.stringify(s));
  }

  function getSyncMeta() {
    return safeParse(rawGet(SYNC_META_KEY), {
      ownerId: null,
      ownerName: null,
      lastSyncedAt: null,
      dirty: false,
      needsMergeBeforePush: false
    });
  }

  function saveSyncMeta(patch) {
    const next = Object.assign(getSyncMeta(), patch);
    rawSet(SYNC_META_KEY, JSON.stringify(next));
    return next;
  }

  function normalizeUsername(raw) {
    return String(raw || '').trim();
  }

  function validateUsername(raw) {
    const name = normalizeUsername(raw);
    if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]{2,23}$/.test(name)) {
      return { ok: false, error: '用户名需为 3–24 位字母、数字、下划线或短横线，且以字母或数字开头' };
    }
    return { ok: true, username: name, email: `${name.toLowerCase()}@${CONFIG.emailDomain}` };
  }

  function translateError(errMsg, status) {
    const m = String(errMsg || '');
    const low = m.toLowerCase();
    if (low.includes('user already registered') || low.includes('already been registered')) {
      return '该用户名已被注册，请换一个或直接切换到「登录」';
    }
    if (low.includes('invalid login credentials')) {
      return '用户名或密码不正确';
    }
    if (low.includes('password should be at least') || low.includes('weak_password')) {
      return '密码至少需要 6 位字符';
    }
    if (low.includes('email not confirmed')) {
      return '账号尚未激活，请联系站点管理员关闭邮箱确认开关';
    }
    if (low.includes('admin access required') || low.includes('42501') || status === 403) {
      return '该账号无管理员权限，仅限站点管理员登录';
    }
    if (status === 429 || low.includes('rate limit')) {
      return '请求过于频繁，请稍候片刻再试';
    }
    if (low.includes('failed to fetch') || low.includes('networkerror') || low.includes('abort')) {
      return '暂时无法连接云端服务器（本地进度不受影响，稍后可重试）';
    }
    return m || `云端请求失败（HTTP ${status || '网络错误'}）`;
  }

  async function apiFetch(path, options) {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timeoutMs = (options && options.timeoutMs) || 12000;
    const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
    try {
      const headers = Object.assign({
        apikey: CONFIG.publishableKey,
        'Content-Type': 'application/json'
      }, (options && options.headers) || {});

      const res = await fetch(CONFIG.url + path, {
        method: (options && options.method) || 'GET',
        headers,
        body: options && options.body !== undefined ? options.body : undefined,
        keepalive: Boolean(options && options.keepalive),
        signal: controller && !(options && options.keepalive) ? controller.signal : undefined
      });
      const text = await res.text();
      const json = safeParse(text, null);
      if (!res.ok) {
        const msg = (json && (json.msg || json.error_description || json.message || json.error)) || text || `HTTP ${res.status}`;
        const err = new Error(translateError(msg, res.status));
        err.status = res.status;
        err.raw = msg;
        throw err;
      }
      return json;
    } catch (e) {
      if (e && e.status) throw e;
      throw new Error(translateError(e && e.message, 0));
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  /* ========================================================================
     Snapshot Capture, Schema-Aware Smart Merge & Apply
     ======================================================================== */
  function captureLocalSnapshot() {
    const data = {};
    for (const k of SYNC_KEYS) {
      const v = rawGet(k);
      if (v !== null && v !== '') data[k] = v;
    }
    return data;
  }

  function hasMeaningfulProgress(snap) {
    if (!snap || typeof snap !== 'object') return false;
    const themeKeys = new Set([
      'studyhub_theme_v1',
      'gaoshu_claude_theme_v1',
      'series_course_theme_v1',
      'neu-calc-editorial-theme-v1'
    ]);
    return Object.keys(snap).some((k) => !themeKeys.has(k) && snap[k] && snap[k] !== '[]' && snap[k] !== '{}');
  }

  function unionArray(a, b) {
    const arrA = Array.isArray(a) ? a : [];
    const arrB = Array.isArray(b) ? b : [];
    return Array.from(new Set([...arrA, ...arrB]));
  }

  function mergeObjectById(a, b) {
    const map = new Map();
    for (const item of (Array.isArray(a) ? a : [])) {
      if (item && item.id !== undefined) map.set(String(item.id), item);
    }
    for (const item of (Array.isArray(b) ? b : [])) {
      if (item && item.id !== undefined) map.set(String(item.id), item);
    }
    return Array.from(map.values());
  }

  function orMap(a, b) {
    const out = Object.assign({}, a && typeof a === 'object' ? a : {});
    if (b && typeof b === 'object') {
      for (const [k, v] of Object.entries(b)) {
        if (v) out[k] = true;
        else if (!(k in out)) out[k] = v;
      }
    }
    return out;
  }

  function mergeStringMap(a, b) {
    const out = Object.assign({}, a && typeof a === 'object' ? a : {});
    if (b && typeof b === 'object') {
      for (const [k, v] of Object.entries(b)) {
        const s = String(v || '');
        if (s && (!out[k] || s.length >= String(out[k]).length)) out[k] = s;
      }
    }
    return out;
  }

  function mergeTimedMap(cMap, lMap) {
    const out = {};
    const cObj = cMap && typeof cMap === 'object' && !Array.isArray(cMap) ? cMap : null;
    const lObj = lMap && typeof lMap === 'object' && !Array.isArray(lMap) ? lMap : null;
    if (cObj) {
      for (const [k, v] of Object.entries(cObj)) {
        if (v !== undefined && v !== null) out[k] = v;
      }
    }
    if (lObj) {
      for (const [k, lv] of Object.entries(lObj)) {
        if (lv === undefined || lv === null) continue;
        const cv = out[k];
        if (cv === undefined || cv === null) {
          out[k] = lv;
        } else {
          const lAt = (typeof lv === 'object' && Number.isFinite(Number(lv.at))) ? Number(lv.at) : 0;
          const cAt = (typeof cv === 'object' && Number.isFinite(Number(cv.at))) ? Number(cv.at) : 0;
          if (lAt >= cAt) {
            out[k] = lv;
          }
        }
      }
    }
    return out;
  }

  function mergeExamHistory(cList, lList, maxLen) {
    const limit = maxLen || 20;
    const combined = [
      ...(Array.isArray(lList) ? lList : []),
      ...(Array.isArray(cList) ? cList : [])
    ];
    const byKey = new Map();
    for (const item of combined) {
      if (!item || typeof item !== 'object') continue;
      const ts = Number(item.ts);
      const dedupKey = Number.isFinite(ts) && ts > 0 ? `ts:${ts}` : `raw:${JSON.stringify(item)}`;
      if (!byKey.has(dedupKey)) {
        byKey.set(dedupKey, item);
      }
    }
    const list = Array.from(byKey.values());
    list.sort((a, b) => (Number(b.ts) || 0) - (Number(a.ts) || 0));
    return list.slice(0, limit);
  }

  function mergeKeyValue(key, localRaw, cloudRaw) {
    if (localRaw === undefined || localRaw === null) return cloudRaw;
    if (cloudRaw === undefined || cloudRaw === null) return localRaw;
    if (localRaw === cloudRaw) return localRaw;

    // Theme keys: keep local device preference
    if (key.includes('theme')) return localRaw;

    const lv = safeParse(localRaw, null);
    const cv = safeParse(cloudRaw, null);
    if (lv === null) return cloudRaw;
    if (cv === null) return localRaw;

    // 1. Plain ID arrays
    if (
      key === 'gaoshu_claude_mastered_v1' ||
      key === 'gaoshu_claude_wrong_quiz_v1' ||
      key === 'series_course_done_v1' ||
      key === 'series_course_wrong_v1'
    ) {
      return JSON.stringify(unionArray(cv, lv));
    }

    // 2. Custom formula objects
    if (key === 'gaoshu_claude_custom_v1') {
      return JSON.stringify(mergeObjectById(cv, lv));
    }

    // 3. Gaoshu past exams: preserve unknown fields + orMap(done/flagged) + LWW(level)
    if (key === 'neu-calc-editorial-progress-v1') {
      const cObj = cv && typeof cv === 'object' && !Array.isArray(cv) ? cv : {};
      const lObj = lv && typeof lv === 'object' && !Array.isArray(lv) ? lv : {};
      const merged = Object.assign({}, cObj, lObj, {
        done: orMap(cObj.done, lObj.done),
        flagged: orMap(cObj.flagged, lObj.flagged)
      });
      if (cObj.level !== undefined || lObj.level !== undefined) {
        merged.level = mergeTimedMap(cObj.level, lObj.level);
      }
      return JSON.stringify(merged);
    }

    // 4. C ch6-8 tutorial
    if (key === 'neu_c_ch6_8_tutorial_v1') {
      return JSON.stringify(Object.assign({}, cv, lv, {
        done: orMap(cv.done, lv.done),
        chk: orMap(cv.chk, lv.chk),
        ex: Object.assign({}, cv.ex || {}, lv.ex || {}),
        quiz: Object.assign({}, cv.quiz || {}, lv.quiz || {}),
        notes: mergeStringMap(cv.notes, lv.notes)
      }));
    }

    // 5. C past exams 105: orMap(done/flagged) + LWW(level) + shallow newer fields
    if (key === 'c_final_past_exams_v1') {
      const cObj = cv && typeof cv === 'object' && !Array.isArray(cv) ? cv : {};
      const lObj = lv && typeof lv === 'object' && !Array.isArray(lv) ? lv : {};
      const merged = Object.assign({}, cObj, lObj, {
        done: orMap(cObj.done, lObj.done)
      });
      if (cObj.flagged !== undefined || lObj.flagged !== undefined) {
        merged.flagged = orMap(cObj.flagged, lObj.flagged);
      }
      if (cObj.level !== undefined || lObj.level !== undefined) {
        merged.level = mergeTimedMap(cObj.level, lObj.level);
      }
      return JSON.stringify(merged);
    }

    // 6. Xigai 728: field-level LWW for progress[id] (including streak) + deduped/capped examHistory
    if (key === 'xigai_728_study_v1') {
      const cObj = cv && typeof cv === 'object' && !Array.isArray(cv) ? cv : {};
      const lObj = lv && typeof lv === 'object' && !Array.isArray(lv) ? lv : {};
      const mergedProg = Object.assign({}, cObj.progress || {});
      for (const [id, lp] of Object.entries(lObj.progress || {})) {
        const cp = mergedProg[id];
        if (!cp) {
          mergedProg[id] = lp;
        } else {
          const lpLast = Number(lp && lp.last) || 0;
          const cpLast = Number(cp && cp.last) || 0;
          const newer = lpLast >= cpLast ? lp : cp;
          const older = lpLast >= cpLast ? cp : lp;
          const mergedItem = Object.assign({}, older, newer, {
            right: Math.max((cp && cp.right) || 0, (lp && lp.right) || 0),
            wrong: Math.max((cp && cp.wrong) || 0, (lp && lp.wrong) || 0),
            mastered: Boolean((cp && cp.mastered) || (lp && lp.mastered))
          });
          if (newer && newer.streak !== undefined && newer.streak !== null) {
            mergedItem.streak = Number(newer.streak) || 0;
          } else if (older && older.streak !== undefined && older.streak !== null) {
            mergedItem.streak = Number(older.streak) || 0;
          }
          mergedProg[id] = mergedItem;
        }
      }
      const cDate = String(cObj.todayDate || '');
      const lDate = String(lObj.todayDate || '');
      const sameDay = Boolean(cDate && cDate === lDate);
      const nextDate = cDate > lDate ? cDate : (lDate || cDate);
      const merged = Object.assign({}, cObj, lObj, {
        progress: mergedProg,
        wrongIds: unionArray(cObj.wrongIds, lObj.wrongIds),
        starIds: unionArray(cObj.starIds, lObj.starIds),
        todayCount: sameDay
          ? Math.max(cObj.todayCount || 0, lObj.todayCount || 0)
          : (lDate >= cDate ? (lObj.todayCount || 0) : (cObj.todayCount || 0))
      });
      if (nextDate) merged.todayDate = nextDate;
      if (Array.isArray(cObj.examHistory) || Array.isArray(lObj.examHistory)) {
        merged.examHistory = mergeExamHistory(cObj.examHistory, lObj.examHistory, 20);
      }
      return JSON.stringify(merged);
    }

    // 7. Academic English SM-2 progress map
    if (key === 'ns_acad_eng_progress_v1') {
      const merged = Object.assign({}, cv);
      for (const [wk, lp] of Object.entries(lv)) {
        const cp = merged[wk];
        if (!cp) {
          merged[wk] = lp;
        } else {
          const newer = (lp.last || 0) >= (cp.last || 0) ? lp : cp;
          const note = (lp.note && lp.note.length >= (cp.note || '').length) ? lp.note : (cp.note || lp.note);
          const next = Object.assign({}, newer, {
            star: Boolean(cp.star || lp.star),
            wrong: Math.max(cp.wrong || 0, lp.wrong || 0)
          });
          if (note) next.note = note;
          merged[wk] = next;
        }
      }
      return JSON.stringify(merged);
    }

    if (key === 'ns_acad_eng_daily_v1') {
      const merged = Object.assign({}, cv);
      for (const [day, cnt] of Object.entries(lv)) {
        merged[day] = Math.max(Number(merged[day]) || 0, Number(cnt) || 0);
      }
      return JSON.stringify(merged);
    }

    if (key === 'ns_acad_eng_exams_v1') {
      const seen = new Set();
      const combined = [...(Array.isArray(lv) ? lv : []), ...(Array.isArray(cv) ? cv : [])];
      const dedup = [];
      for (const item of combined) {
        const sig = JSON.stringify(item);
        if (!seen.has(sig)) { seen.add(sig); dedup.push(item); }
      }
      return JSON.stringify(dedup.slice(0, 20));
    }

    // 8. CET-4
    if (key === 'cet4_aio_v1') {
      const sameDay = cv.todayDate && cv.todayDate === lv.todayDate;
      return JSON.stringify(Object.assign({}, cv, lv, {
        masteredWords: unionArray(cv.masteredWords, lv.masteredWords),
        wrongWords: unionArray(cv.wrongWords, lv.wrongWords),
        transMastered: unionArray(cv.transMastered, lv.transMastered),
        planChecked: unionArray(cv.planChecked, lv.planChecked),
        packChecked: unionArray(cv.packChecked, lv.packChecked),
        todayCount: sameDay ? Math.max(cv.todayCount || 0, lv.todayCount || 0) : (lv.todayCount || cv.todayCount || 0)
      }));
    }

    // Generic fallback for future keys
    if (Array.isArray(lv) && Array.isArray(cv)) return JSON.stringify(unionArray(cv, lv));
    if (typeof lv === 'object' && typeof cv === 'object') return JSON.stringify(Object.assign({}, cv, lv));
    return localRaw;
  }

  function mergeSnapshots(localSnap, cloudSnap) {
    const out = {};
    const keys = new Set([...Object.keys(cloudSnap || {}), ...Object.keys(localSnap || {})]);
    for (const k of keys) {
      if (!SYNC_KEY_SET.has(k)) continue;
      const merged = mergeKeyValue(k, localSnap[k], cloudSnap[k]);
      if (merged !== undefined && merged !== null) out[k] = merged;
    }
    return out;
  }

  function clearAllStudyKeys() {
    isApplyingRemote = true;
    try {
      for (const k of SYNC_KEYS) rawRemove(k);
    } finally {
      isApplyingRemote = false;
    }
  }

  function clearLocalKeysOnly(keys) {
    const rawList = Array.isArray(keys) ? keys : [keys];
    const targetKeys = [];
    const seen = new Set();
    for (const item of rawList) {
      const k = String(item || '');
      if (!k || seen.has(k) || !SYNC_KEY_SET.has(k) || THEME_KEY_SET.has(k)) continue;
      seen.add(k);
      targetKeys.push(k);
    }
    if (!targetKeys.length) return 0;

    clearEpoch += 1;
    clearTimeout(pushTimer);
    pushTimer = null;
    let cleared = 0;
    isApplyingRemote = true;
    try {
      for (const k of targetKeys) {
        if (rawGet(k) !== null) {
          rawRemove(k);
          cleared++;
        }
      }
      saveSyncMeta({ dirty: false, needsMergeBeforePush: true });
    } finally {
      isApplyingRemote = false;
    }
    emit('local-keys-cleared', { keys: targetKeys, clearedKeys: cleared, clearEpoch });
    return cleared;
  }

  function clearLocalProgressOnly() {
    const progressKeys = SYNC_KEYS.filter((k) => !THEME_KEY_SET.has(k));
    const cleared = clearLocalKeysOnly(progressKeys);
    emit('local-cleared', { clearedKeys: cleared, clearEpoch });
    return cleared;
  }

  function clearLocalKeyOnly(key) {
    const k = String(key || '');
    if (!k || !SYNC_KEY_SET.has(k) || THEME_KEY_SET.has(k)) return false;
    const cleared = clearLocalKeysOnly([k]);
    const existed = cleared > 0;
    emit('local-key-cleared', { key: k, existed, clearEpoch });
    return existed;
  }

  function flatMapsEqual(a, b) {
    const keysA = Object.keys(a || {});
    const keysB = Object.keys(b || {});
    if (keysA.length !== keysB.length) return false;
    return keysA.every((k) => a[k] === b[k]);
  }

  function applySnapshotToLocal(snap, replaceAll) {
    let changed = false;
    isApplyingRemote = true;
    try {
      if (replaceAll) {
        for (const k of SYNC_KEYS) {
          if (!(k in snap) && rawGet(k) !== null) {
            rawRemove(k);
            changed = true;
          }
        }
      }
      for (const [k, v] of Object.entries(snap || {})) {
        if (!SYNC_KEY_SET.has(k)) continue;
        const strVal = typeof v === 'string' ? v : JSON.stringify(v);
        if (rawGet(k) !== strVal) {
          rawSet(k, strVal);
          changed = true;
        }
      }
    } finally {
      isApplyingRemote = false;
    }
    return changed;
  }

  /* ========================================================================
     Supabase Auth: Refresh, Register, Login, Logout
     ======================================================================== */
  function buildSessionFromAuth(data, fallbackUsername) {
    const user = data.user || {};
    const uname = (user.user_metadata && user.user_metadata.username) ||
      fallbackUsername ||
      (user.email ? user.email.split('@')[0] : 'user');
    const expiresIn = Number(data.expires_in) || 3600;
    return {
      access_token: data.access_token,
      refresh_token: data.refresh_token,
      expires_at: Date.now() + expiresIn * 1000,
      user_id: user.id,
      username: uname
    };
  }

  async function ensureFreshSession() {
    const s = getSession();
    if (!s) return null;
    if (s.expires_at && Date.now() < s.expires_at - 60000) return s;
    if (!s.refresh_token) return s;
    if (
      sessionRefreshInFlight &&
      sessionRefreshInFlight.userId === s.user_id &&
      sessionRefreshInFlight.epoch === sessionEpoch
    ) {
      return sessionRefreshInFlight.promise;
    }
    const epochAtStart = sessionEpoch;
    const p = (async () => {
      try {
        const data = await apiFetch('/auth/v1/token?grant_type=refresh_token', {
          method: 'POST',
          body: JSON.stringify({ refresh_token: s.refresh_token })
        });
        if (epochAtStart !== sessionEpoch) return getSession();
        if (data && data.access_token) {
          const next = buildSessionFromAuth(data, s.username);
          saveSession(next);
          return next;
        }
      } catch (e) {
        if (epochAtStart !== sessionEpoch) return getSession();
        if (e && (e.status === 400 || e.status === 401)) {
          saveSession(null);
          invalidateRpcCaches('all');
          syncStatus = 'idle';
          emit('session-expired');
          return null;
        }
      } finally {
        if (sessionRefreshInFlight && sessionRefreshInFlight.promise === p) {
          sessionRefreshInFlight = null;
        }
      }
      return getSession() || s;
    })();
    sessionRefreshInFlight = { userId: s.user_id, epoch: epochAtStart, promise: p };
    return p;
  }

  async function fetchCloudRow(session) {
    const rows = await apiFetch(
      `/rest/v1/${CONFIG.table}?user_id=eq.${encodeURIComponent(session.user_id)}&select=payload,updated_at,username`,
      {
        method: 'GET',
        headers: { Authorization: `Bearer ${session.access_token}` }
      }
    );
    return Array.isArray(rows) && rows.length ? rows[0] : null;
  }

  async function upsertCloudRow(session, snap, keepalive) {
    const nowIso = new Date().toISOString();
    const body = JSON.stringify({
      user_id: session.user_id,
      username: session.username,
      payload: snap,
      updated_at: nowIso
    });
    const utf8Bytes = getUtf8ByteLength(body);
    if (utf8Bytes > CONFIG.maxPayloadBytes) {
      const kb = (utf8Bytes / 1024).toFixed(1);
      const errMsg = `存档体积（${kb} KB）超过云端上限（480 KB），请精简超长笔记或导出本地 JSON 备份`;
      if (!payloadLimitToastShown) {
        payloadLimitToastShown = true;
        try {
          showSyncNoticeToast('payload-limit', errMsg, { level: 'danger', showBackupBtn: true });
        } catch (_) {}
      }
      throw new Error(errMsg);
    }
    if (utf8Bytes >= CONFIG.warnPayloadBytes && !payloadWarnShown) {
      payloadWarnShown = true;
      const kb = (utf8Bytes / 1024).toFixed(0);
      try {
        showSyncNoticeToast(
          'payload-warn',
          `云同步存档已达 ${kb} KB（上限 480 KB），建议精简超长笔记或及时导出本地 JSON 备份`,
          { level: 'warn', showBackupBtn: true }
        );
      } catch (_) {}
    }
    if (keepalive && utf8Bytes > CONFIG.keepaliveMaxBytes) {
      return { skippedKeepalive: true, updatedAt: null, utf8Bytes };
    }
    await apiFetch(`/rest/v1/${CONFIG.table}?on_conflict=user_id`, {
      method: 'POST',
      keepalive: Boolean(keepalive),
      headers: {
        Authorization: `Bearer ${session.access_token}`,
        Prefer: 'resolution=merge-duplicates,return=minimal'
      },
      body
    });
    return { skippedKeepalive: false, updatedAt: nowIso, utf8Bytes };
  }

  async function register(rawUsername, password) {
    const check = validateUsername(rawUsername);
    if (!check.ok) throw new Error(check.error);
    if (!password || String(password).length < 6) {
      throw new Error('密码至少需要 6 位字符');
    }

    syncStatus = 'syncing';
    syncErrorMsg = '';
    emit('auth-start');

    try {
      const data = await apiFetch('/auth/v1/signup', {
        method: 'POST',
        body: JSON.stringify({
          email: check.email,
          password: String(password),
          data: { username: check.username }
        })
      });

      if (!data || !data.access_token) {
        throw new Error('注册已提交，但服务端要求邮箱验证；请联系管理员关闭 Confirm email 开关');
      }

      const session = buildSessionFromAuth(data, check.username);
      const prevMeta = getSyncMeta();
      // If local data belonged to a different previously signed-in user, clear it before binding new account
      if (prevMeta.ownerId && prevMeta.ownerId !== session.user_id) {
        clearAllStudyKeys();
      }
      saveSession(session);
      invalidateRpcCaches('all');

      const snap = captureLocalSnapshot();
      const upsertRes = await upsertCloudRow(session, snap, false);
      const updatedAt = upsertRes.updatedAt;
      saveSyncMeta({
        ownerId: session.user_id,
        ownerName: session.username,
        lastSyncedAt: updatedAt,
        dirty: false,
        needsMergeBeforePush: false
      });

      syncStatus = 'synced';
      emit('login', { mode: 'register', merged: false });
      sendHeartbeat({ force: true }).catch(() => {});
      return session;
    } catch (e) {
      syncStatus = 'error';
      syncErrorMsg = e.message;
      emit('error', e);
      throw e;
    }
  }

  async function login(rawUsername, password) {
    const check = validateUsername(rawUsername);
    if (!check.ok) throw new Error(check.error);
    if (!password) throw new Error('请输入密码');

    syncStatus = 'syncing';
    syncErrorMsg = '';
    emit('auth-start');

    try {
      const data = await apiFetch('/auth/v1/token?grant_type=password', {
        method: 'POST',
        body: JSON.stringify({
          email: check.email,
          password: String(password)
        })
      });

      const session = buildSessionFromAuth(data, check.username);
      const prevMeta = getSyncMeta();
      const isDifferentPreviousUser = Boolean(prevMeta.ownerId && prevMeta.ownerId !== session.user_id);

      saveSession(session);
      invalidateRpcCaches('all');
      const cloudRow = await fetchCloudRow(session);
      const cloudSnap = (cloudRow && cloudRow.payload && typeof cloudRow.payload === 'object') ? cloudRow.payload : {};

      let finalSnap;
      let changed = false;

      if (isDifferentPreviousUser) {
        // Strict isolation: clear previous classmate's local progress and load only this user's cloud save
        finalSnap = cloudSnap;
        changed = applySnapshotToLocal(finalSnap, true);
      } else {
        // Same user or guest upgrading: smart union merge local + cloud so zero work is lost
        const localSnap = captureLocalSnapshot();
        finalSnap = mergeSnapshots(localSnap, cloudSnap);
        changed = applySnapshotToLocal(finalSnap, false);
      }

      const upsertRes = await upsertCloudRow(session, finalSnap, false);
      const updatedAt = upsertRes.updatedAt;
      saveSyncMeta({
        ownerId: session.user_id,
        ownerName: session.username,
        lastSyncedAt: updatedAt,
        dirty: false,
        needsMergeBeforePush: false
      });

      syncStatus = 'synced';
      emit('login', { mode: 'login', changed, isolated: isDifferentPreviousUser });
      sendHeartbeat({ force: true }).catch(() => {});
      return { session, changed, isolated: isDifferentPreviousUser };
    } catch (e) {
      syncStatus = 'error';
      syncErrorMsg = e.message;
      emit('error', e);
      throw e;
    }
  }

  async function logout(opts) {
    const clearLocal = Boolean(opts && opts.clearLocal);
    const s = getSession();
    if (s) {
      try {
        if (getSyncMeta().dirty) await pushNow();
      } catch (_) {}
      try {
        await apiFetch('/auth/v1/logout', {
          method: 'POST',
          headers: { Authorization: `Bearer ${s.access_token}` }
        });
      } catch (_) {}
    }
    clearTimeout(pushTimer);
    saveSession(null);
    invalidateRpcCaches('all');
    if (clearLocal) {
      clearAllStudyKeys();
      saveSyncMeta({ ownerId: null, ownerName: null, lastSyncedAt: null, dirty: false, needsMergeBeforePush: false });
    }
    syncStatus = 'idle';
    syncErrorMsg = '';
    emit('logout', { clearLocal });
    sendHeartbeat({ force: true }).catch(() => {});
  }

  /* ========================================================================
     Push / Pull Bidirectional Sync
     ======================================================================== */
  async function pushNow(opts) {
    if (pushInFlight && !(opts && opts.keepalive)) return pushInFlight;
    const isKeepalive = Boolean(opts && opts.keepalive);
    const run = async () => {
      try {
        const epochAtStart = clearEpoch;
        if (getSyncMeta().needsMergeBeforePush) {
          if (isKeepalive) return false;
          const res = await syncNow();
          return Boolean(res && res.synced);
        }
        const session = await ensureFreshSession();
        if (!session) return false;
        if (clearEpoch !== epochAtStart) return false;
        if (getSyncMeta().needsMergeBeforePush) {
          if (isKeepalive) return false;
          const res = await syncNow();
          return Boolean(res && res.synced);
        }
        const prevStatus = syncStatus;
        syncStatus = 'syncing';
        syncErrorMsg = '';
        emit('sync-start');
        const snap = captureLocalSnapshot();
        if (clearEpoch !== epochAtStart || getSyncMeta().needsMergeBeforePush) {
          syncStatus = 'idle';
          return false;
        }
        const upsertRes = await upsertCloudRow(session, snap, isKeepalive);
        if (clearEpoch !== epochAtStart) {
          return false;
        }
        if (upsertRes && upsertRes.skippedKeepalive) {
          // Exceeded 60 KiB safe keepalive limit: skip doomed keepalive request and preserve dirty=true for next open/return
          saveSyncMeta({ dirty: true });
          syncStatus = prevStatus === 'syncing' ? 'idle' : prevStatus;
          emit('keepalive-skipped', { utf8Bytes: upsertRes.utf8Bytes });
          return false;
        }
        const updatedAt = upsertRes.updatedAt;
        saveSyncMeta({
          ownerId: session.user_id,
          ownerName: session.username,
          lastSyncedAt: updatedAt,
          dirty: false,
          needsMergeBeforePush: false
        });
        syncStatus = 'synced';
        emit('sync-done', { direction: 'push', updatedAt });
        return true;
      } catch (e) {
        syncStatus = navigator.onLine === false ? 'offline' : 'error';
        syncErrorMsg = e.message;
        emit('sync-error', e);
        return false;
      } finally {
        if (!isKeepalive) pushInFlight = null;
      }
    };
    const p = run();
    if (!isKeepalive) pushInFlight = p;
    return p;
  }

  async function syncNow(opts) {
    if (pullInFlight) return pullInFlight;
    const run = async () => {
      try {
        const epochAtStart = clearEpoch;
        const session = await ensureFreshSession();
        if (!session) return { synced: false, changed: false };
        if (clearEpoch !== epochAtStart) return { synced: false, changed: false, aborted: true };
        syncStatus = 'syncing';
        syncErrorMsg = '';
        emit('sync-start');
        const cloudRow = await fetchCloudRow(session);
        if (clearEpoch !== epochAtStart) {
          syncStatus = 'idle';
          return { synced: false, changed: false, aborted: true };
        }
        const cloudSnap = (cloudRow && cloudRow.payload && typeof cloudRow.payload === 'object') ? cloudRow.payload : {};
        const localSnap = captureLocalSnapshot();
        const merged = mergeSnapshots(localSnap, cloudSnap);
        const changed = applySnapshotToLocal(merged, false);

        const metaNow = getSyncMeta();
        const needPush = metaNow.dirty ||
          !cloudRow ||
          !flatMapsEqual(merged, cloudSnap);

        let updatedAt = (cloudRow && cloudRow.updated_at) || new Date().toISOString();
        if (needPush) {
          if (clearEpoch !== epochAtStart) {
            syncStatus = 'idle';
            return { synced: false, changed: false, aborted: true };
          }
          const upsertRes = await upsertCloudRow(session, merged, false);
          updatedAt = upsertRes.updatedAt;
        }

        if (clearEpoch !== epochAtStart) {
          return { synced: false, changed: false, aborted: true };
        }
        saveSyncMeta({
          ownerId: session.user_id,
          ownerName: session.username,
          lastSyncedAt: updatedAt,
          dirty: false,
          needsMergeBeforePush: false
        });

        syncStatus = 'synced';
        emit('sync-done', { direction: 'both', changed, updatedAt });

        if (changed && opts && opts.notifySubpageReload) {
          showSubpageReloadBanner();
        }
        return { synced: true, changed, updatedAt };
      } catch (e) {
        syncStatus = navigator.onLine === false ? 'offline' : 'error';
        syncErrorMsg = e.message;
        emit('sync-error', e);
        return { synced: false, changed: false, error: e.message };
      } finally {
        pullInFlight = null;
      }
    };
    pullInFlight = run();
    return pullInFlight;
  }

  function schedulePush() {
    if (!getSession()) return;
    saveSyncMeta({ dirty: true });
    clearTimeout(pushTimer);
    pushTimer = setTimeout(() => { pushNow(); }, CONFIG.pushDebounceMs);
  }

  /* ========================================================================
     Transparent localStorage Write Watcher (Zero Changes Needed in Subpages!)
     ======================================================================== */
  Storage.prototype.setItem = function (key, value) {
    try {
      origSetItem.call(this, key, value);
    } catch (err) {
      if (isQuotaExceededError(err)) {
        handleQuotaExceeded(key, err);
      }
      throw err;
    }
    const st = getStorage();
    if (st && this === st && !isApplyingRemote && SYNC_KEY_SET.has(String(key))) {
      schedulePush();
    }
  };

  Storage.prototype.removeItem = function (key) {
    origRemoveItem.call(this, key);
    const st = getStorage();
    if (st && this === st && !isApplyingRemote && SYNC_KEY_SET.has(String(key))) {
      schedulePush();
    }
  };

  /* ========================================================================
     Offline Backup: JSON Export/Import & Gzip Sync Code
     ======================================================================== */
  function buildBackupObject() {
    const s = getSession();
    return {
      app: 'StudyHub',
      version: 1,
      exportedAt: new Date().toISOString(),
      username: s ? s.username : null,
      data: captureLocalSnapshot()
    };
  }

  function downloadBackupFile() {
    const obj = buildBackupObject();
    const blob = new Blob([JSON.stringify(obj, null, 2)], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const dateTag = new Date().toISOString().slice(0, 10);
    a.href = url;
    a.download = `studyhub-backup-${dateTag}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return obj;
  }

  async function importBackupObject(obj, mode) {
    if (!obj || typeof obj !== 'object' || !obj.data || typeof obj.data !== 'object') {
      throw new Error('存档格式无效，请确认是 StudyHub 导出的备份文件或同步口令');
    }
    const incoming = {};
    for (const [k, v] of Object.entries(obj.data)) {
      if (SYNC_KEY_SET.has(k) && v !== null && v !== undefined) {
        incoming[k] = typeof v === 'string' ? v : JSON.stringify(v);
      }
    }
    const replaceAll = mode === 'replace';
    const finalSnap = replaceAll ? incoming : mergeSnapshots(captureLocalSnapshot(), incoming);
    applySnapshotToLocal(finalSnap, replaceAll);

    if (getSession()) {
      await pushNow();
    }
    emit('import-done', { mode: replaceAll ? 'replace' : 'merge', keys: Object.keys(incoming).length });
    return Object.keys(incoming).length;
  }

  function bytesToBase64Url(bytes) {
    let bin = '';
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  function base64UrlToBytes(str) {
    const pad = str.replace(/-/g, '+').replace(/_/g, '/');
    const bin = atob(pad + '==='.slice((pad.length + 3) % 4));
    const arr = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
    return arr;
  }

  async function exportSyncCode() {
    const json = JSON.stringify(buildBackupObject());
    const rawBytes = new TextEncoder().encode(json);
    if (typeof CompressionStream !== 'undefined') {
      const cs = new CompressionStream('gzip');
      const writer = cs.writable.getWriter();
      writer.write(rawBytes);
      writer.close();
      const buf = await new Response(cs.readable).arrayBuffer();
      return 'SHZ1:' + bytesToBase64Url(new Uint8Array(buf));
    }
    return 'SHJ1:' + bytesToBase64Url(rawBytes);
  }

  async function importSyncCode(rawCode, mode) {
    const code = String(rawCode || '').trim();
    if (!code) throw new Error('请先粘贴同步口令');
    let jsonStr = '';
    if (code.startsWith('SHZ1:')) {
      if (typeof DecompressionStream === 'undefined') {
        throw new Error('当前浏览器不支持解压口令，请改用 JSON 文件导入');
      }
      const bytes = base64UrlToBytes(code.slice(5));
      const ds = new DecompressionStream('gzip');
      const writer = ds.writable.getWriter();
      writer.write(bytes);
      writer.close();
      jsonStr = await new Response(ds.readable).text();
    } else if (code.startsWith('SHJ1:')) {
      const bytes = base64UrlToBytes(code.slice(5));
      jsonStr = new TextDecoder().decode(bytes);
    } else if (code.startsWith('{')) {
      jsonStr = code;
    } else {
      throw new Error('口令格式无法识别，请确认完整复制了 SHZ1: 开头的内容');
    }
    const obj = safeParse(jsonStr, null);
    return importBackupObject(obj, mode);
  }

  /* ========================================================================
     Endfield Industrial Status Chip & FAB-Aware Toasts (3 Themes · WCAG AA)
     ======================================================================== */
  function isSubpage() {
    return Boolean(document.querySelector('.home-back'));
  }

  let subpageChipEl = null;

  function ensureSubpageStyles() {
    if (document.getElementById('sh-cloud-sync-style')) return;
    const style = document.createElement('style');
    style.id = 'sh-cloud-sync-style';
    style.textContent = `
      .sh-sync-chip{display:inline-flex;align-items:center;gap:6px;font-size:12px;font-weight:600;color:#f3f1ea;text-decoration:none;padding:4px 10px;border-radius:0;border:1px solid #3a3d42;background:#17181a;white-space:nowrap;flex-shrink:0;line-height:1.4;cursor:pointer;font-family:-apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif;transition:background .15s ease,border-color .15s ease,color .15s ease;}
      .sh-sync-chip:hover,.sh-sync-chip:focus-visible{color:#171819;border-color:#ffdb00;background:#ffdb00;outline:none;}
      .sh-sync-chip:focus-visible{box-shadow:0 0 0 2px #17181a,0 0 0 4px #ffdb00;}
      .sh-sync-dot{width:6px;height:6px;border-radius:0;background:#9ca3af;display:inline-block;flex-shrink:0;box-shadow:0 0 0 1px rgba(23,24,25,.35);}
      .sh-sync-chip.ok .sh-sync-dot{background:#6fe3a5;}
      .sh-sync-chip.busy .sh-sync-dot{background:#ffdb00;}
      .sh-sync-chip.err .sh-sync-dot{background:#ff8f80;}
      .sh-sync-toast-stack{position:fixed;right:20px;bottom:calc(var(--sh-toast-bottom,74px) + env(safe-area-inset-bottom,0px));z-index:9999;display:flex;flex-direction:column;align-items:flex-end;gap:8px;max-width:min(400px,calc(100vw - 32px));pointer-events:none;}
      .sh-reload-toast,.sh-sync-toast{pointer-events:auto;display:flex;align-items:center;gap:10px;padding:10px 12px;border-radius:0;background:#17181a;color:#f6f3eb;border:1px solid #3a3d42;border-left:3px solid #ffdb00;box-shadow:0 10px 28px rgba(0,0,0,.28);font-size:12.5px;line-height:1.45;font-family:-apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif;max-width:100%;}
      .sh-sync-toast--danger{border-left-color:#ff6b5b;}
      .sh-sync-toast--warn{border-left-color:#ffdb00;}
      .sh-reload-toast .sh-toast-msg,.sh-sync-toast .sh-toast-msg{flex:1 1 auto;min-width:0;color:#f6f3eb;}
      .sh-reload-toast .sh-toast-actions,.sh-sync-toast .sh-toast-actions{display:inline-flex;align-items:center;gap:6px;flex-shrink:0;}
      .sh-reload-toast button,.sh-sync-toast button{border:1px solid #ffdb00;background:#ffdb00;color:#171819;padding:4px 10px;border-radius:0;font-size:12px;font-weight:700;cursor:pointer;white-space:nowrap;line-height:1.3;transition:background .15s ease,color .15s ease,border-color .15s ease;}
      .sh-reload-toast button:hover,.sh-sync-toast button:hover,.sh-reload-toast button:focus-visible,.sh-sync-toast button:focus-visible{background:#f4c800;border-color:#f4c800;color:#171819;outline:none;}
      .sh-reload-toast button.dismiss,.sh-sync-toast button.dismiss{background:transparent;color:#d0ccc2;border-color:#3a3d42;padding:3px 7px;font-weight:600;}
      .sh-reload-toast button.dismiss:hover,.sh-sync-toast button.dismiss:hover,.sh-reload-toast button.dismiss:focus-visible,.sh-sync-toast button.dismiss:focus-visible{background:#2a2d32;color:#ffffff;border-color:#ffdb00;}
      @media (max-width:720px){.sh-sync-chip .sh-sync-text-extra{display:none;}}
      @media (max-width:640px){.sh-sync-toast-stack{right:12px;bottom:calc(var(--sh-toast-bottom,64px) + env(safe-area-inset-bottom,0px));max-width:calc(100vw - 24px);}.sh-reload-toast,.sh-sync-toast{flex-wrap:wrap;padding:9px 11px;font-size:12px;}}
    `;
    (document.head || document.documentElement).appendChild(style);
  }

  function computeToastBottomOffset() {
    const isMobile = (global.innerWidth || 1024) <= 640;
    let minBottom = isMobile ? 64 : 74;
    try {
      const vh = global.innerHeight || (document.documentElement && document.documentElement.clientHeight) || 0;
      const fab = document.getElementById('sh-fb-fab');
      if (fab && vh > 0) {
        const rect = fab.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0 && rect.bottom > 0 && rect.top < vh) {
          const fabTopFromBottom = Math.ceil(vh - rect.top);
          minBottom = Math.max(minBottom, fabTopFromBottom + 12);
        }
        // Account for CSS transition target immediately when #sh-fb-fab is lifted (e.g. vocab.html AudioDock open)
        if (fab.classList && fab.classList.contains('sh-fb-fab--lifted')) {
          const liftRaw = (fab.style && fab.style.getPropertyValue('--sh-fb-lift')) ||
            (global.getComputedStyle ? global.getComputedStyle(fab).getPropertyValue('--sh-fb-lift') : '');
          const liftPx = parseFloat(liftRaw);
          const targetLift = Number.isFinite(liftPx) && liftPx > 0 ? liftPx : 96;
          const fabH = Math.ceil(fab.offsetHeight || (rect && rect.height) || (isMobile ? 36 : 40));
          minBottom = Math.max(minBottom, Math.ceil(targetLift + fabH + 12));
        }
      }
      const dock = document.getElementById('audioDock');
      if (dock && dock.classList.contains('open') && vh > 0) {
        const rect = dock.getBoundingClientRect();
        if (rect.height > 0 && rect.top < vh) {
          const dockTopFromBottom = Math.ceil(vh - rect.top);
          minBottom = Math.max(minBottom, dockTopFromBottom + 12);
        }
      }
    } catch (_) {}
    return minBottom;
  }

  function syncToastBottomOffset() {
    const stack = document.getElementById('sh-sync-toast-stack');
    if (!stack) return;
    stack.style.setProperty('--sh-toast-bottom', `${computeToastBottomOffset()}px`);
  }

  function setupToastFabAvoidance() {
    syncToastBottomOffset();
    if (!toastResizeBound && typeof global.addEventListener === 'function') {
      toastResizeBound = true;
      global.addEventListener('resize', syncToastBottomOffset);
    }
    if (typeof MutationObserver === 'undefined') return;
    if (toastAvoidanceObserver) {
      toastAvoidanceObserver.disconnect();
      toastAvoidanceObserver = null;
    }
    let settleTimer = null;
    const scheduleSync = () => {
      syncToastBottomOffset();
      clearTimeout(settleTimer);
      settleTimer = setTimeout(syncToastBottomOffset, 220);
    };
    const obs = new MutationObserver(scheduleSync);
    const fab = document.getElementById('sh-fb-fab');
    if (fab) {
      obs.observe(fab, { attributes: true, attributeFilter: ['class', 'style'] });
    }
    const dock = document.getElementById('audioDock');
    if (dock) {
      obs.observe(dock, { attributes: true, attributeFilter: ['class', 'style'] });
    }
    if (!fab && document.body) {
      obs.observe(document.body, { childList: true });
    }
    toastAvoidanceObserver = obs;
    setTimeout(() => {
      syncToastBottomOffset();
      const lateFab = document.getElementById('sh-fb-fab');
      if (lateFab && toastAvoidanceObserver) {
        try {
          toastAvoidanceObserver.observe(lateFab, { attributes: true, attributeFilter: ['class', 'style'] });
        } catch (_) {}
      }
    }, 150);
  }

  function cleanupToastStackIfEmpty() {
    const stack = document.getElementById('sh-sync-toast-stack');
    if (stack && stack.childElementCount === 0) {
      stack.remove();
      if (toastAvoidanceObserver) {
        toastAvoidanceObserver.disconnect();
        toastAvoidanceObserver = null;
      }
    }
  }

  function ensureToastStack() {
    if (!document.body) return null;
    ensureSubpageStyles();
    let stack = document.getElementById('sh-sync-toast-stack');
    if (!stack) {
      stack = document.createElement('div');
      stack.id = 'sh-sync-toast-stack';
      stack.className = 'sh-sync-toast-stack';
      document.body.appendChild(stack);
    }
    setupToastFabAvoidance();
    return stack;
  }

  function showSyncNoticeToast(toastKey, message, opts) {
    const o = opts && typeof opts === 'object' ? opts : {};
    const render = () => {
      const stack = ensureToastStack();
      if (!stack) return;
      const domId = `sh-sync-toast-${toastKey}`;
      const existing = document.getElementById(domId);
      if (existing) existing.remove();

      const level = o.level === 'danger' ? 'danger' : 'warn';
      const div = document.createElement('div');
      div.id = domId;
      div.className = `sh-sync-toast sh-sync-toast--${level}`;
      div.setAttribute('role', level === 'danger' ? 'alert' : 'status');
      const prefix = level === 'danger' ? '⚠ ' : '▲ ';
      div.innerHTML = `
        <span class="sh-toast-msg">${prefix}${escapeSimple(message)}</span>
        <span class="sh-toast-actions">
          ${o.showBackupBtn ? '<button type="button" class="sh-toast-backup">导出备份</button>' : ''}
          <button type="button" class="dismiss" aria-label="关闭">×</button>
        </span>
      `;
      const backupBtn = div.querySelector('.sh-toast-backup');
      if (backupBtn) {
        backupBtn.addEventListener('click', () => {
          try { downloadBackupFile(); } catch (_) {}
        });
      }
      div.querySelector('.dismiss').addEventListener('click', () => {
        div.remove();
        cleanupToastStackIfEmpty();
      });
      stack.appendChild(div);
      syncToastBottomOffset();
    };
    if (!document.body && typeof document.addEventListener === 'function') {
      document.addEventListener('DOMContentLoaded', render, { once: true });
    } else {
      render();
    }
  }

  function updateSubpageChip() {
    if (!subpageChipEl) return;
    const s = getSession();
    subpageChipEl.classList.remove('ok', 'busy', 'err');
    if (!s) {
      subpageChipEl.innerHTML = '<span class="sh-sync-dot" aria-hidden="true"></span><span>云同步登录</span>';
      subpageChipEl.title = '前往总站登录账号，跨设备自动保存进度';
      subpageChipEl.setAttribute('href', '../index.html#account');
      return;
    }
    subpageChipEl.setAttribute('href', '../index.html#account');
    if (syncStatus === 'syncing') {
      subpageChipEl.classList.add('busy');
      subpageChipEl.innerHTML = `<span class="sh-sync-dot" aria-hidden="true"></span><span>${escapeSimple(s.username)}</span><span class="sh-sync-text-extra"> · 同步中…</span>`;
      subpageChipEl.title = '正在同步最新进度到云端';
    } else if (syncStatus === 'error' || syncStatus === 'offline') {
      subpageChipEl.classList.add('err');
      subpageChipEl.innerHTML = `<span class="sh-sync-dot" aria-hidden="true"></span><span>${escapeSimple(s.username)}</span><span class="sh-sync-text-extra"> · 待同步</span>`;
      subpageChipEl.title = syncErrorMsg || '暂未连上云端，本地已保存';
    } else {
      subpageChipEl.classList.add('ok');
      subpageChipEl.innerHTML = `<span class="sh-sync-dot" aria-hidden="true"></span><span>${escapeSimple(s.username)}</span><span class="sh-sync-text-extra"> · 已同步</span>`;
      subpageChipEl.title = '云端已自动同步，点击返回总站管理账号';
    }
  }

  function escapeSimple(s) {
    return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  function showSubpageReloadBanner() {
    if (document.getElementById('sh-reload-toast')) return;
    const stack = ensureToastStack();
    if (!stack) return;
    const div = document.createElement('div');
    div.id = 'sh-reload-toast';
    div.className = 'sh-reload-toast';
    div.setAttribute('role', 'status');
    div.innerHTML = `
      <span class="sh-toast-msg">✦ 已合并其他设备的云端新进度</span>
      <span class="sh-toast-actions">
        <button type="button" id="sh-reload-now">刷新显示</button>
        <button type="button" class="dismiss" id="sh-reload-dismiss" aria-label="关闭">×</button>
      </span>
    `;
    stack.appendChild(div);
    syncToastBottomOffset();
    div.querySelector('#sh-reload-now').addEventListener('click', () => location.reload());
    div.querySelector('#sh-reload-dismiss').addEventListener('click', () => {
      div.remove();
      cleanupToastStackIfEmpty();
    });
  }

  /* ========================================================================
     Pure-Local Recent Study Store (studyhub_recent_v1 · Never Synced)
     ======================================================================== */
  function findRecentCatalogByPath(rawPath) {
    const norm = String(rawPath || '').replace(/\\/g, '/').toLowerCase();
    if (!norm) return null;
    for (const item of getRecentMaterialCatalog()) {
      if (norm.endsWith('/' + item.path) || norm === item.path || norm.endsWith('/' + item.path.toLowerCase())) {
        return item;
      }
    }
    return null;
  }

  function findRecentCatalogById(materialId) {
    const id = String(materialId || '').trim();
    if (!id) return null;
    return getRecentMaterialCatalog().find((item) => item.materialId === id) || null;
  }

  function countTruthyMap(obj) {
    if (!obj || typeof obj !== 'object') return 0;
    let n = 0;
    for (const v of Object.values(obj)) {
      if (v) n++;
    }
    return n;
  }

  function estimateMaterialPct(materialId) {
    try {
      if (materialId === 'gaoshu-formulas') {
        const done = safeParse(rawGet('gaoshu_claude_mastered_v1'), []);
        const custom = safeParse(rawGet('gaoshu_claude_custom_v1'), []);
        const total = Math.max(1, 110 + (Array.isArray(custom) ? custom.length : 0));
        return Math.min(100, Math.round(((Array.isArray(done) ? done.length : 0) / total) * 100));
      }
      if (materialId === 'gaoshu-series-course') {
        const done = safeParse(rawGet('series_course_done_v1'), []);
        return Math.min(100, Math.round(((Array.isArray(done) ? done.length : 0) / 9) * 100));
      }
      if (materialId === 'gaoshu-past-exams') {
        const obj = safeParse(rawGet('neu-calc-editorial-progress-v1'), {});
        return Math.min(100, Math.round((countTruthyMap(obj && obj.done) / 555) * 100));
      }
      if (materialId === 'clang-ch6-8-tutorial') {
        const obj = safeParse(rawGet('neu_c_ch6_8_tutorial_v1'), {});
        return Math.min(100, Math.round((countTruthyMap(obj && obj.done) / 9) * 100));
      }
      if (materialId === 'clang-past-exams') {
        const obj = safeParse(rawGet('c_final_past_exams_v1'), {});
        return Math.min(100, Math.round((countTruthyMap(obj && obj.done) / 105) * 100));
      }
      if (materialId === 'xigai-quiz-728') {
        const obj = safeParse(rawGet('xigai_728_study_v1'), {});
        const prog = obj && obj.progress && typeof obj.progress === 'object' ? obj.progress : {};
        let mastered = 0;
        for (const item of Object.values(prog)) {
          if (item && item.mastered === true) mastered++;
        }
        return Math.min(100, Math.round((mastered / 728) * 100));
      }
      if (materialId === 'academic-english-vocab') {
        const obj = safeParse(rawGet('ns_acad_eng_progress_v1'), {});
        let known = 0;
        if (obj && typeof obj === 'object') {
          for (const item of Object.values(obj)) {
            if (item && item.s === 'known') known++;
          }
        }
        return Math.min(100, Math.round((known / 904) * 100));
      }
    } catch (_) {}
    return 0;
  }

  function isSafeLocalRelativeHref(raw) {
    const s = String(raw || '').trim();
    if (!s || s.length > 220) return false;
    if (!s.startsWith('./') || s.startsWith('//') || s.startsWith('.//')) return false;
    if (/[\u0000-\u001f\u007f\s\\'"<>]/.test(s)) return false;
    if (s.includes('..') || /%(?:2e|2f|5c|00|25)/i.test(s)) return false;
    const match = s.match(/^(\.\/[^?#]*)(\?[^#]*)?(#.*)?$/);
    if (!match) return false;
    const pathPart = match[1];
    const queryPart = match[2] || '';
    const hashPart = match[3] || '';
    const relPath = pathPart.slice(2);
    if (!relPath) return false;
    const segments = relPath.split('/');
    for (const seg of segments) {
      if (!seg || seg === '.' || seg === '..' || seg.includes('..')) return false;
      if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(seg)) return false;
    }
    if (queryPart && !/^\?[A-Za-z0-9._~:/@!$&()*+,;=%-]*$/.test(queryPart)) return false;
    if (hashPart && !/^#[A-Za-z0-9._~:/@!$&()*+,;=%-]*$/.test(hashPart)) return false;
    try {
      const decodedPath = decodeURIComponent(pathPart);
      if (decodedPath.includes('..') || decodedPath.includes('\\') || decodedPath.includes('//')) return false;
    } catch (_) {
      return false;
    }
    return true;
  }

  function sanitizeRecentHref(rawHref, fallbackHref) {
    const fbRaw = String(fallbackHref || '').trim();
    const fb = isSafeLocalRelativeHref(fbRaw) ? fbRaw : '';
    const s = String(rawHref || '').trim();
    if (!s) return fb;
    if (/^(?:javascript|data|vbscript):/i.test(s)) return fb;
    if (s.startsWith('//') || s.includes('\\')) return fb;
    // Strip file:// or http(s):// origin down to relative ./<materialPath><search><hash> when possible
    if (/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(s)) {
      try {
        const u = new URL(s);
        const cat = findRecentCatalogByPath(u.pathname);
        if (cat) {
          const candidate = `${cat.href}${u.search || ''}${u.hash || ''}`.slice(0, 220);
          return isSafeLocalRelativeHref(candidate) ? candidate : (isSafeLocalRelativeHref(cat.href) ? cat.href : fb);
        }
      } catch (_) {}
      return fb;
    }
    return isSafeLocalRelativeHref(s) ? s.slice(0, 220) : fb;
  }

  function normalizeRecentEntry(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const catById = findRecentCatalogById(raw.materialId || raw.material_id);
    const rawHrefStr = String(raw.href || '').trim();
    const catByHref = (!catById && isSafeLocalRelativeHref(rawHrefStr))
      ? findRecentCatalogByPath(rawHrefStr.split(/[?#]/)[0])
      : null;
    const cat = catById || catByHref;

    const materialId = String(raw.materialId || raw.material_id || (cat && cat.materialId) || '').trim().slice(0, 80);
    if (!materialId) return null;

    const fallbackHref = cat ? cat.href : '';
    const href = sanitizeRecentHref(raw.href, fallbackHref);
    if (!href) return null;

    const title = String(raw.title || (cat && cat.title) || materialId).trim().slice(0, 120);
    const subjectId = String(raw.subjectId || raw.subject_id || (cat && cat.subjectId) || '').trim().slice(0, 60);
    const sectionRef = String(raw.sectionRef || raw.section_ref || '').replace(/\s+/g, ' ').trim().slice(0, 120);

    let pct = 0;
    if (raw.pct !== undefined && raw.pct !== null && raw.pct !== '' && Number.isFinite(Number(raw.pct))) {
      pct = Math.max(0, Math.min(100, Math.round(Number(raw.pct))));
    } else if (cat) {
      pct = estimateMaterialPct(cat.materialId);
    }

    const rawTs = Number(raw.ts);
    const ts = Number.isFinite(rawTs) && rawTs > 0 ? Math.floor(rawTs) : Date.now();

    return {
      materialId,
      title,
      subjectId,
      sectionRef,
      href,
      pct,
      ts
    };
  }

  function getRecentStudies() {
    const parsed = safeParse(rawGet(RECENT_STUDY_KEY), []);
    if (!Array.isArray(parsed)) return [];
    const seen = new Set();
    const out = [];
    for (const item of parsed) {
      const norm = normalizeRecentEntry(item);
      if (!norm || seen.has(norm.materialId)) continue;
      seen.add(norm.materialId);
      out.push(norm);
    }
    out.sort((a, b) => b.ts - a.ts);
    return out.slice(0, RECENT_STUDY_MAX);
  }

  function getCurrentLocationKey() {
    const search = String((global.location && global.location.search) || '').slice(0, 100);
    const hash = String((global.location && global.location.hash) || '').slice(0, 100);
    return `${search}${hash}`;
  }

  function recordRecentStudyInternal(entry, isAuto) {
    const input = entry && typeof entry === 'object' ? entry : buildCurrentPageRecentEntry();
    const norm = normalizeRecentEntry(input);
    if (!norm) return getRecentStudies();

    if (!isAuto) {
      const currentCat = findRecentCatalogByPath(String((global.location && global.location.pathname) || '').replace(/\\/g, '/'));
      if (currentCat && currentCat.materialId === norm.materialId) {
        explicitRecentState = {
          materialId: norm.materialId,
          href: norm.href,
          sectionRef: norm.sectionRef,
          locKey: getCurrentLocationKey(),
          ts: norm.ts
        };
      }
    }

    const existing = getRecentStudies();
    const prev = existing.find((item) => item.materialId === norm.materialId);
    if (!norm.sectionRef && prev && prev.sectionRef) {
      norm.sectionRef = prev.sectionRef;
    }

    const filtered = existing.filter((item) => item.materialId !== norm.materialId);
    const next = [norm, ...filtered];
    next.sort((a, b) => b.ts - a.ts);
    const capped = next.slice(0, RECENT_STUDY_MAX);
    rawSet(RECENT_STUDY_KEY, JSON.stringify(capped));
    try {
      emit('recent-updated', { recent: capped });
    } catch (_) {}
    return capped;
  }

  function recordRecentStudy(entry) {
    return recordRecentStudyInternal(entry, false);
  }

  function fallbackSectionRefForSubpage() {
    try {
      const selectors = [
        '#study-sheet .paper-title',
        '#lesson-sheet .paper-title',
        '#mainContainer .paper-title',
        '#problemStage .paper-title',
        'article.lesson.active h1, article.lesson.active h2',
        '.nav-tab.active',
        '.mode-tab.active'
      ];
      for (const sel of selectors) {
        const el = document.querySelector(sel);
        if (el && el.textContent) {
          const txt = String(el.textContent).replace(/\s+/g, ' ').trim();
          if (txt) return txt.slice(0, 120);
        }
      }
      const hash = String((global.location && global.location.hash) || '').replace(/^#/, '').trim();
      if (hash) return decodeURIComponent(hash).slice(0, 80);
    } catch (_) {}
    return '';
  }

  function buildCurrentPageRecentEntry() {
    const locPath = String((global.location && global.location.pathname) || '').replace(/\\/g, '/');
    const cat = findRecentCatalogByPath(locPath);
    if (!cat) return null;

    let fbCtx = null;
    try {
      const fb = global.StudyHubFeedback;
      if (fb && typeof fb.getContext === 'function') {
        fbCtx = fb.getContext();
      } else if (fb && typeof fb.extractCurrentContext === 'function') {
        fbCtx = fb.extractCurrentContext();
      }
    } catch (_) {}

    const search = String((global.location && global.location.search) || '').slice(0, 100);
    const hash = String((global.location && global.location.hash) || '').slice(0, 100);
    const currentLocKey = `${search}${hash}`;
    let href = `${cat.href}${search}${hash}`;
    let sectionRef = (fbCtx && (fbCtx.sectionRef || fbCtx.section_ref)) || fallbackSectionRefForSubpage();

    // Never overwrite a newer explicit href/sectionRef written by the page with a stale location.hash on exit/timer
    if (
      explicitRecentState &&
      explicitRecentState.materialId === cat.materialId &&
      explicitRecentState.locKey === currentLocKey
    ) {
      if (explicitRecentState.href) href = explicitRecentState.href;
      if (explicitRecentState.sectionRef) sectionRef = explicitRecentState.sectionRef;
    } else if (!search && !hash) {
      const prev = getRecentStudies().find((item) => item.materialId === cat.materialId);
      if (prev && prev.href && prev.href.startsWith(cat.href) && (prev.href.includes('?') || prev.href.includes('#'))) {
        href = prev.href;
      }
    }

    return {
      materialId: cat.materialId,
      title: (fbCtx && (fbCtx.title || fbCtx.material_title)) || cat.title,
      subjectId: (fbCtx && (fbCtx.subjectId || fbCtx.subject_id)) || cat.subjectId,
      sectionRef,
      href,
      pct: estimateMaterialPct(cat.materialId),
      ts: Date.now()
    };
  }

  function recordCurrentSubpageVisit() {
    const entry = buildCurrentPageRecentEntry();
    if (!entry) return null;
    return recordRecentStudyInternal(entry, true);
  }

  /* ========================================================================
     Presence Heartbeat, Public Live Stats & Admin Console APIs
     ======================================================================== */
  const KNOWN_PAGES = [
    'gaoshu/formulas.html',
    'gaoshu/series-course.html',
    'gaoshu/past-exams.html',
    'clang/ch6-8-tutorial.html',
    'clang/past-exams.html',
    'xigai/quiz728.html',
    'academic-english/vocab.html',
    'cet4/sprint.html',
    'index.html'
  ];

  function randomHex(byteCount) {
    try {
      if (global.crypto && typeof global.crypto.getRandomValues === 'function') {
        const arr = new Uint8Array(byteCount);
        global.crypto.getRandomValues(arr);
        return Array.from(arr, (b) => b.toString(16).padStart(2, '0')).join('');
      }
    } catch (_) {}
    let out = '';
    while (out.length < byteCount * 2) {
      out += Math.floor(Math.random() * 0xffffffff).toString(16).padStart(8, '0');
    }
    return out.slice(0, byteCount * 2);
  }

  function getClientId() {
    if (memClientId && /^shc_[A-Za-z0-9_-]{12,48}$/.test(memClientId)) return memClientId;
    const saved = rawGet(CLIENT_ID_KEY);
    if (saved && /^shc_[A-Za-z0-9_-]{12,48}$/.test(saved)) {
      memClientId = saved;
      return saved;
    }
    const generated = 'shc_' + randomHex(12);
    memClientId = generated;
    rawSet(CLIENT_ID_KEY, generated);
    return generated;
  }

  function getCurrentPagePath() {
    const rawPath = String((global.location && global.location.pathname) || '').replace(/\\/g, '/');
    const lower = rawPath.toLowerCase();
    for (const p of KNOWN_PAGES) {
      if (lower.endsWith('/' + p) || lower === p) return p;
    }
    if (!rawPath || rawPath.endsWith('/')) return 'index.html';
    const segs = rawPath.split('/').filter(Boolean);
    if (segs.length >= 2) {
      const pair = `${segs[segs.length - 2]}/${segs[segs.length - 1]}`.replace(/[^A-Za-z0-9/_.-]/g, '');
      if (pair && !pair.includes(':')) return pair.slice(0, 80);
    }
    const last = (segs[segs.length - 1] || 'index.html').replace(/[^A-Za-z0-9._-]/g, '');
    return (last || 'index.html').slice(0, 80);
  }

  function normalizePublicStats(data) {
    if (!data || typeof data !== 'object') return null;
    const reg = Number(data.registered_users);
    const online = Number(data.online_now);
    if (!Number.isFinite(reg) || !Number.isFinite(online)) return null;
    return {
      registered_users: Math.max(0, Math.floor(reg)),
      online_now: Math.max(0, Math.floor(online)),
      updatedAt: Date.now()
    };
  }

  async function sendHeartbeat(opts) {
    const force = Boolean(opts && opts.force);
    if (!force && document.visibilityState === 'hidden') return lastPublicStats;
    if (navigator.onLine === false) return null;
    if (heartbeatInFlight && !force) return heartbeatInFlight;
    if (
      !force &&
      lastPublicStats &&
      !lastPublicStatsStale &&
      lastHeartbeatAt > 0 &&
      (Date.now() - lastHeartbeatAt < RPC_CACHE_TTL.heartbeatMinIntervalMs)
    ) {
      return lastPublicStats;
    }

    const p = (async () => {
      try {
        const headers = {};
        if (getSession()) {
          const s = await ensureFreshSession();
          if (s && s.access_token) headers.Authorization = `Bearer ${s.access_token}`;
        }
        const data = await apiFetch('/rest/v1/rpc/studyhub_heartbeat', {
          method: 'POST',
          headers,
          timeoutMs: 8000,
          body: JSON.stringify({
            p_client_id: getClientId(),
            p_page: getCurrentPagePath()
          })
        });
        const stats = normalizePublicStats(data);
        if (stats) {
          lastPublicStats = stats;
          lastPublicStatsStale = false;
          lastHeartbeatAt = Date.now();
          emit('stats', stats);
        }
        return stats;
      } catch (_) {
        return null;
      } finally {
        if (heartbeatInFlight === p) heartbeatInFlight = null;
      }
    })();

    heartbeatInFlight = p;
    return p;
  }

  async function fetchPublicStats(opts) {
    const force = Boolean(opts && opts.force);
    if (navigator.onLine === false) return null;
    if (
      !force &&
      lastPublicStats &&
      !lastPublicStatsStale &&
      (Date.now() - lastPublicStats.updatedAt < RPC_CACHE_TTL.publicStatsMs)
    ) {
      return lastPublicStats;
    }
    if (publicStatsInFlight) return publicStatsInFlight;
    if (!force && heartbeatInFlight) {
      try {
        const hbStats = await heartbeatInFlight;
        if (hbStats) return hbStats;
      } catch (_) {}
      if (publicStatsInFlight) return publicStatsInFlight;
    }

    const p = (async () => {
      try {
        const data = await apiFetch('/rest/v1/rpc/get_studyhub_public_stats', {
          method: 'POST',
          timeoutMs: 8000,
          body: '{}'
        });
        const stats = normalizePublicStats(data);
        if (stats) {
          lastPublicStats = stats;
          lastPublicStatsStale = false;
          emit('stats', stats);
        }
        return stats;
      } catch (_) {
        return null;
      } finally {
        if (publicStatsInFlight === p) publicStatsInFlight = null;
      }
    })();

    publicStatsInFlight = p;
    return p;
  }

  function startPresenceHeartbeat() {
    if (heartbeatTimer) return;
    sendHeartbeat().catch(() => {});
    heartbeatTimer = setInterval(() => {
      if (!document.hidden) sendHeartbeat().catch(() => {});
    }, 45000);
  }

  async function refreshSessionToken(session) {
    if (!session) return null;
    if (session.expires_at && Date.now() < session.expires_at - 60000) return session;
    if (!session.refresh_token) return session;
    const isAdminOverride = Boolean(adminSessionOverride && adminSessionOverride === session);
    if (
      adminRefreshInFlight &&
      adminRefreshInFlight.userId === session.user_id &&
      adminRefreshInFlight.epoch === sessionEpoch
    ) {
      return adminRefreshInFlight.promise;
    }
    const epochAtStart = sessionEpoch;
    const p = (async () => {
      try {
        const data = await apiFetch('/auth/v1/token?grant_type=refresh_token', {
          method: 'POST',
          body: JSON.stringify({ refresh_token: session.refresh_token })
        });
        if (epochAtStart !== sessionEpoch) return null;
        if (isAdminOverride && (adminSessionOverride === null || adminSessionOverride.user_id !== session.user_id)) return null;
        if (data && data.access_token) {
          return buildSessionFromAuth(data, session.username);
        }
      } catch (_) {
        if (epochAtStart !== sessionEpoch) return null;
        if (isAdminOverride && (adminSessionOverride === null || adminSessionOverride.user_id !== session.user_id)) return null;
      } finally {
        if (adminRefreshInFlight && adminRefreshInFlight.promise === p) {
          adminRefreshInFlight = null;
        }
      }
      if (epochAtStart !== sessionEpoch) return null;
      if (isAdminOverride && (adminSessionOverride === null || adminSessionOverride.user_id !== session.user_id)) return null;
      return session;
    })();
    adminRefreshInFlight = { userId: session.user_id, epoch: epochAtStart, promise: p };
    return p;
  }

  async function getActiveAdminSession() {
    if (adminSessionOverride) {
      const startSession = adminSessionOverride;
      const epochAtStart = sessionEpoch;
      const refreshed = await refreshSessionToken(startSession);
      if (
        epochAtStart === sessionEpoch &&
        adminSessionOverride !== null &&
        adminSessionOverride.user_id === startSession.user_id &&
        refreshed
      ) {
        adminSessionOverride = refreshed;
        return adminSessionOverride;
      }
      return adminSessionOverride || null;
    }
    return ensureFreshSession();
  }

  async function checkIsAdmin(opts) {
    const force = Boolean(opts && opts.force);
    try {
      const session = await getActiveAdminSession();
      if (!session || !session.access_token) return false;
      const uid = session.user_id;
      if (
        !force &&
        adminCheckCache &&
        adminCheckCache.userId === uid &&
        (Date.now() - adminCheckCache.fetchedAt < RPC_CACHE_TTL.adminCheckMs)
      ) {
        return adminCheckCache.isAdmin;
      }
      if (
        !force &&
        adminCheckInFlight &&
        adminCheckInFlight.userId === uid &&
        adminCheckInFlight.epoch === adminCheckEpoch
      ) {
        return adminCheckInFlight.promise;
      }
      const reqEpoch = adminCheckEpoch;
      const p = (async () => {
        try {
          const rows = await apiFetch('/rest/v1/studyhub_admins?select=role', {
            method: 'GET',
            timeoutMs: 8000,
            headers: { Authorization: `Bearer ${session.access_token}` }
          });
          const isAdmin = Array.isArray(rows) && rows.length > 0;
          if (reqEpoch === adminCheckEpoch) {
            adminCheckCache = { userId: uid, isAdmin, fetchedAt: Date.now() };
          }
          return isAdmin;
        } catch (_) {
          return false;
        } finally {
          if (adminCheckInFlight && adminCheckInFlight.promise === p) {
            adminCheckInFlight = null;
          }
        }
      })();
      adminCheckInFlight = { userId: uid, epoch: reqEpoch, promise: p };
      return p;
    } catch (_) {
      return false;
    }
  }

  async function fetchAdminDashboard(opts) {
    const force = Boolean(opts && opts.force);
    const session = await getActiveAdminSession();
    if (!session || !session.access_token) {
      const err = new Error('请先登录管理员账号');
      err.code = 'UNAUTHENTICATED';
      throw err;
    }
    const uid = session.user_id;
    if (
      !force &&
      adminDashboardCache &&
      adminDashboardCache.userId === uid &&
      (Date.now() - adminDashboardCache.fetchedAt < RPC_CACHE_TTL.adminDashboardMs)
    ) {
      return adminDashboardCache.data;
    }
    if (
      !force &&
      adminDashboardInFlight &&
      adminDashboardInFlight.userId === uid &&
      adminDashboardInFlight.epoch === adminDashboardEpoch
    ) {
      return adminDashboardInFlight.promise;
    }

    const reqEpoch = adminDashboardEpoch;
    const p = (async () => {
      try {
        const data = await apiFetch('/rest/v1/rpc/get_studyhub_admin_dashboard', {
          method: 'POST',
          timeoutMs: 12000,
          headers: { Authorization: `Bearer ${session.access_token}` },
          body: '{}'
        });
        if (reqEpoch === adminDashboardEpoch) {
          adminDashboardCache = { userId: uid, data, fetchedAt: Date.now() };
        }
        return data;
      } catch (e) {
        const msg = String((e && e.raw) || (e && e.message) || '').toLowerCase();
        if (e && (e.status === 401 || e.status === 403 || msg.includes('admin access required') || msg.includes('42501'))) {
          const forbidden = new Error('当前账号无管理员权限，请使用管理员账号登录');
          forbidden.code = 'FORBIDDEN';
          forbidden.status = e.status || 403;
          throw forbidden;
        }
        throw e;
      } finally {
        if (adminDashboardInFlight && adminDashboardInFlight.promise === p) {
          adminDashboardInFlight = null;
        }
      }
    })();

    adminDashboardInFlight = { userId: uid, epoch: reqEpoch, promise: p };
    return p;
  }

  async function loginAdmin(rawUsername, password) {
    const check = validateUsername(rawUsername);
    if (!check.ok) throw new Error(check.error);
    if (!password) throw new Error('请输入密码');

    const data = await apiFetch('/auth/v1/token?grant_type=password', {
      method: 'POST',
      timeoutMs: 12000,
      body: JSON.stringify({
        email: check.email,
        password: String(password)
      })
    });

    const candidate = buildSessionFromAuth(data, check.username);
    try {
      const dashboard = await apiFetch('/rest/v1/rpc/get_studyhub_admin_dashboard', {
        method: 'POST',
        timeoutMs: 12000,
        headers: { Authorization: `Bearer ${candidate.access_token}` },
        body: '{}'
      });
      adminSessionOverride = candidate;
      invalidateRpcCaches('admin');
      adminCheckCache = { userId: candidate.user_id, isAdmin: true, fetchedAt: Date.now() };
      adminDashboardCache = { userId: candidate.user_id, data: dashboard, fetchedAt: Date.now() };
      return { session: candidate, dashboard };
    } catch (e) {
      try {
        await apiFetch('/auth/v1/logout', {
          method: 'POST',
          timeoutMs: 5000,
          headers: { Authorization: `Bearer ${candidate.access_token}` }
        });
      } catch (_) {}
      const msg = String((e && e.raw) || (e && e.message) || '').toLowerCase();
      if (e && (e.status === 401 || e.status === 403 || msg.includes('admin access required') || msg.includes('42501'))) {
        const forbidden = new Error('该账号无管理员权限，仅限站点管理员登录');
        forbidden.code = 'FORBIDDEN';
        forbidden.status = 403;
        throw forbidden;
      }
      throw e;
    }
  }

  async function logoutAdmin() {
    const hadOverride = Boolean(adminSessionOverride);
    const old = adminSessionOverride;
    adminSessionOverride = null;
    invalidateRpcCaches('session');
    invalidateRpcCaches('admin');
    if (old) {
      try {
        await apiFetch('/auth/v1/logout', {
          method: 'POST',
          timeoutMs: 5000,
          headers: { Authorization: `Bearer ${old.access_token}` }
        });
      } catch (_) {}
    }
    return { hadOverride };
  }

  /* ========================================================================
     Optional Email Recovery, Self Password Change & Admin Password Reset
     ======================================================================== */
  function maskEmail(rawEmail) {
    const norm = String(rawEmail || '').trim().toLowerCase();
    const at = norm.indexOf('@');
    if (at <= 0) return '';
    const local = norm.slice(0, at);
    const domain = norm.slice(at + 1);
    const prefix = local.length <= 2 ? local.slice(0, 1) : local.slice(0, 2);
    return `${prefix}***@${domain}`;
  }

  async function callAccountRecovery(action, payload, opts) {
    const authMode = (opts && opts.authMode) || 'none';
    const headers = {
      apikey: CONFIG.publishableKey,
      'Content-Type': 'application/json'
    };

    if (authMode === 'user') {
      const session = await ensureFreshSession();
      if (!session || !session.access_token) {
        const err = new Error('请先登录账号后再操作');
        err.code = 'UNAUTHENTICATED';
        throw err;
      }
      headers.Authorization = `Bearer ${session.access_token}`;
    } else if (authMode === 'admin') {
      const session = await getActiveAdminSession();
      if (!session || !session.access_token) {
        const err = new Error('请先登录管理员账号');
        err.code = 'UNAUTHENTICATED';
        throw err;
      }
      headers.Authorization = `Bearer ${session.access_token}`;
    }

    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timeoutMs = (opts && opts.timeoutMs) || 15000;
    const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;

    try {
      const res = await fetch(`${CONFIG.url}/functions/v1/account-recovery`, {
        method: 'POST',
        headers,
        body: JSON.stringify(Object.assign({ action }, payload || {})),
        signal: controller ? controller.signal : undefined
      });
      const text = await res.text();
      const json = safeParse(text, null);

      if (!res.ok) {
        if (res.status === 404 && (!json || !json.error)) {
          const err = new Error('邮箱找回与安全服务尚未部署，暂不影响正常登录与云端同步');
          err.status = 404;
          err.code = 'SERVICE_UNAVAILABLE';
          throw err;
        }
        const rawMsg = json && (json.error || json.message || json.msg);
        const err = new Error(rawMsg ? String(rawMsg) : `安全服务请求失败（HTTP ${res.status}）`);
        err.status = res.status;
        err.code = (json && json.code) || 'RECOVERY_ERROR';
        err.raw = rawMsg || text;
        throw err;
      }

      if (!json || typeof json !== 'object') {
        throw new Error('安全服务返回格式异常，请稍后重试');
      }
      if (json.ok === false) {
        const err = new Error(json.error || '操作失败，请稍后重试');
        err.status = res.status;
        err.code = json.code || 'RECOVERY_ERROR';
        throw err;
      }
      return json;
    } catch (e) {
      if (e && (e.status || e.code)) throw e;
      const err = new Error('无法连接邮箱安全服务（可能离线或服务端尚未部署），暂不影响正常登录与同步');
      err.code = 'NETWORK_ERROR';
      throw err;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  async function changePassword(currentPassword, newPassword) {
    const cur = String(currentPassword || '');
    const next = String(newPassword || '');
    if (!cur) throw new Error('请输入当前密码');
    if (next.length < 6 || next.length > 128) throw new Error('新密码长度需为 6–128 位字符');
    if (cur === next) throw new Error('新密码不能与当前密码相同');

    const session = await ensureFreshSession();
    if (!session || !session.access_token) throw new Error('登录状态已失效，请重新登录');

    const authEmail = `${String(session.username || '').trim().toLowerCase()}@${CONFIG.emailDomain}`;
    let verifiedAuth;
    try {
      verifiedAuth = await apiFetch('/auth/v1/token?grant_type=password', {
        method: 'POST',
        body: JSON.stringify({ email: authEmail, password: cur })
      });
    } catch (e) {
      const raw = String((e && e.raw) || (e && e.message) || '').toLowerCase();
      if (e && (e.status === 400 || raw.includes('invalid login credentials') || raw.includes('不正确'))) {
        throw new Error('当前密码不正确');
      }
      throw e;
    }

    const fresh = (verifiedAuth && verifiedAuth.access_token)
      ? buildSessionFromAuth(verifiedAuth, session.username)
      : session;
    saveSession(fresh);

    await apiFetch('/auth/v1/user', {
      method: 'PUT',
      headers: { Authorization: `Bearer ${fresh.access_token}` },
      body: JSON.stringify({ password: next })
    });

    emit('password-changed');
    return { ok: true };
  }

  async function getRecoveryStatus(opts) {
    const force = Boolean(opts && opts.force);
    const session = await ensureFreshSession();
    if (!session || !session.access_token) {
      return { supported: true, unavailable: true, bound: false, email: null, maskedEmail: null, verifiedAt: null, reason: 'UNAUTHENTICATED' };
    }
    const uid = session.user_id;
    if (
      !force &&
      recoveryStatusCache &&
      recoveryStatusCache.userId === uid &&
      (Date.now() - recoveryStatusCache.fetchedAt < RPC_CACHE_TTL.recoveryStatusMs)
    ) {
      return recoveryStatusCache.value;
    }
    if (
      !force &&
      recoveryStatusInFlight &&
      recoveryStatusInFlight.userId === uid &&
      recoveryStatusInFlight.epoch === recoveryCacheEpoch
    ) {
      return recoveryStatusInFlight.promise;
    }

    const reqEpoch = recoveryCacheEpoch;
    const p = (async () => {
      try {
        const rows = await apiFetch(
          `/rest/v1/studyhub_user_recovery?user_id=eq.${encodeURIComponent(uid)}&select=email,verified_at,updated_at&limit=1`,
          {
            method: 'GET',
            timeoutMs: 8000,
            headers: { Authorization: `Bearer ${session.access_token}` }
          }
        );
        const result = (Array.isArray(rows) && rows.length > 0 && rows[0] && rows[0].email)
          ? {
              supported: true,
              unavailable: false,
              bound: true,
              email: rows[0].email,
              maskedEmail: maskEmail(rows[0].email),
              verifiedAt: rows[0].verified_at || null,
              updatedAt: rows[0].updated_at || null
            }
          : { supported: true, unavailable: false, bound: false, email: null, maskedEmail: null, verifiedAt: null };
        if (reqEpoch === recoveryCacheEpoch) {
          recoveryStatusCache = { userId: uid, value: result, fetchedAt: Date.now() };
        }
        return result;
      } catch (e) {
        const raw = String((e && e.raw) || (e && e.message) || '').toLowerCase();
        if (
          (e && e.status === 404) ||
          raw.includes('pgrst205') ||
          raw.includes('42p01') ||
          raw.includes('does not exist') ||
          raw.includes('could not find the table')
        ) {
          const notDeployed = { supported: false, unavailable: true, bound: false, email: null, maskedEmail: null, verifiedAt: null, reason: 'NOT_DEPLOYED' };
          if (reqEpoch === recoveryCacheEpoch) {
            recoveryStatusCache = { userId: uid, value: notDeployed, fetchedAt: Date.now() };
          }
          return notDeployed;
        }
        // Never cache transient offline/network failures so retries execute immediately
        return { supported: false, unavailable: true, bound: false, email: null, maskedEmail: null, verifiedAt: null, reason: 'OFFLINE', error: e && e.message };
      } finally {
        if (recoveryStatusInFlight && recoveryStatusInFlight.promise === p) {
          recoveryStatusInFlight = null;
        }
      }
    })();

    recoveryStatusInFlight = { userId: uid, epoch: reqEpoch, promise: p };
    return p;
  }

  async function sendBindEmailCode(currentPassword, email) {
    const cur = String(currentPassword || '');
    const norm = String(email || '').trim().toLowerCase();
    if (!cur) throw new Error('请输入当前密码以确认身份');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(norm)) throw new Error('请输入有效的邮箱地址');
    return callAccountRecovery('bind_send_code', { current_password: cur, email: norm }, { authMode: 'user' });
  }

  async function verifyBindEmailCode(email, code) {
    const norm = String(email || '').trim().toLowerCase();
    const cleanCode = String(code || '').trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(norm)) throw new Error('请输入有效的邮箱地址');
    if (!/^\d{6}$/.test(cleanCode)) throw new Error('请输入 6 位数字验证码');
    const res = await callAccountRecovery('bind_verify', { email: norm, code: cleanCode }, { authMode: 'user' });
    invalidateRpcCaches('recovery');
    invalidateRpcCaches('admin-dashboard');
    emit('recovery-updated', { bound: true, maskedEmail: res.masked_email || maskEmail(norm) });
    return res;
  }

  async function unbindRecoveryEmail(currentPassword) {
    const cur = String(currentPassword || '');
    if (!cur) throw new Error('请输入当前密码以确认解绑');
    const res = await callAccountRecovery('unbind_email', { current_password: cur }, { authMode: 'user' });
    invalidateRpcCaches('recovery');
    invalidateRpcCaches('admin-dashboard');
    emit('recovery-updated', { bound: false, maskedEmail: null });
    return res;
  }

  async function sendForgotCode(identifier) {
    const ident = String(identifier || '').trim();
    if (!ident) throw new Error('请输入用户名或已绑定的邮箱');
    return callAccountRecovery('forgot_send_code', { identifier: ident }, { authMode: 'none' });
  }

  async function resetPasswordWithCode(identifier, code, newPassword) {
    const ident = String(identifier || '').trim();
    const cleanCode = String(code || '').trim();
    const next = String(newPassword || '');
    if (!ident) throw new Error('请输入用户名或已绑定的邮箱');
    if (!/^\d{6}$/.test(cleanCode)) throw new Error('请输入 6 位数字验证码');
    if (next.length < 6 || next.length > 128) throw new Error('新密码长度需为 6–128 位字符');
    return callAccountRecovery('forgot_reset_password', {
      identifier: ident,
      code: cleanCode,
      new_password: next
    }, { authMode: 'none' });
  }

  async function adminResetUserPassword(targetUserId) {
    const uid = String(targetUserId || '').trim();
    if (!uid) throw new Error('缺少目标用户 ID');
    const res = await callAccountRecovery('admin_reset_password', { target_user_id: uid }, { authMode: 'admin' });
    invalidateRpcCaches('admin-dashboard');
    return res;
  }

  /* ========================================================================
     Feedback & Contribution Submissions API (Zero-CDN Edge Function Wrapper)
     ======================================================================== */
  async function callFeedbackApi(action, payload, opts) {
    const authMode = (opts && opts.authMode) || 'optional';
    const headers = {
      apikey: CONFIG.publishableKey,
      'Content-Type': 'application/json'
    };

    if (authMode === 'admin') {
      const session = await getActiveAdminSession();
      if (!session || !session.access_token) {
        const err = new Error('请先登录管理员账号');
        err.code = 'UNAUTHENTICATED';
        throw err;
      }
      headers.Authorization = `Bearer ${session.access_token}`;
    } else if (authMode === 'optional') {
      if (getSession()) {
        try {
          const session = await ensureFreshSession();
          if (session && session.access_token) {
            headers.Authorization = `Bearer ${session.access_token}`;
          }
        } catch (_) {}
      }
    }

    if (navigator.onLine === false) {
      const err = new Error('反馈服务暂未连通或当前处于离线状态，不影响正常学习与本地存档');
      err.code = 'OFFLINE';
      throw err;
    }

    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timeoutMs = (opts && opts.timeoutMs) || 15000;
    const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;

    try {
      const res = await fetch(`${CONFIG.url}/functions/v1/feedback-submissions`, {
        method: 'POST',
        headers,
        body: JSON.stringify(Object.assign({ action }, payload || {})),
        signal: controller ? controller.signal : undefined
      });
      const text = await res.text();
      const json = safeParse(text, null);

      if (!res.ok) {
        if (res.status === 404 && (!json || !json.error)) {
          const err = new Error('反馈服务暂未连通或当前处于离线状态，不影响正常学习与本地存档');
          err.status = 404;
          err.code = 'SERVICE_UNAVAILABLE';
          throw err;
        }
        const rawMsg = json && (json.error || json.message || json.msg);
        const err = new Error(rawMsg ? String(rawMsg) : `反馈服务请求失败（HTTP ${res.status}）`);
        err.status = res.status;
        err.code = (json && json.code) || (res.status === 401 ? 'UNAUTHORIZED' : res.status === 403 ? 'FORBIDDEN' : 'FEEDBACK_ERROR');
        err.raw = rawMsg || text;
        throw err;
      }

      if (!json || typeof json !== 'object') {
        const err = new Error('反馈服务返回格式异常，请稍后重试');
        err.code = 'INVALID_RESPONSE';
        throw err;
      }
      if (json.ok === false) {
        const err = new Error(json.error || '操作失败，请稍后重试');
        err.status = res.status;
        err.code = json.code || 'FEEDBACK_ERROR';
        throw err;
      }
      return json;
    } catch (e) {
      if (e && (e.status || e.code)) throw e;
      const err = new Error('反馈服务暂未连通或当前处于离线状态，不影响正常学习与本地存档');
      err.code = 'NETWORK_ERROR';
      throw err;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  async function requestFeedbackUploadUrl(params) {
    const p = params && typeof params === 'object' ? params : {};
    return callFeedbackApi('create_upload_url', {
      draft_id: p.draft_id,
      file_name: p.file_name,
      file_size: p.file_size,
      mime_type: p.mime_type
    }, { authMode: 'optional', timeoutMs: 15000 });
  }

  async function submitFeedback(payload) {
    const res = await callFeedbackApi('submit', payload || {}, { authMode: 'optional', timeoutMs: 20000 });
    invalidateRpcCaches('feedback');
    return res;
  }

  function buildAdminFeedbackCacheKey(uid, cleanParams) {
    const keys = Object.keys(cleanParams).sort();
    const norm = {};
    for (const k of keys) norm[k] = cleanParams[k];
    return `${uid || ''}::${JSON.stringify(norm)}`;
  }

  async function adminListFeedback(params, opts) {
    const p = params && typeof params === 'object' ? params : {};
    const force = Boolean((opts && opts.force) || p._force);
    const cleanParams = {};
    for (const [k, v] of Object.entries(p)) {
      if (k !== '_force' && v !== undefined) cleanParams[k] = v;
    }
    const activeSession = adminSessionOverride || getSession();
    const uid = activeSession && activeSession.user_id ? activeSession.user_id : '';
    const cacheKey = buildAdminFeedbackCacheKey(uid, cleanParams);

    if (!force) {
      const cached = adminFeedbackCache.get(cacheKey);
      if (cached && (Date.now() - cached.fetchedAt < RPC_CACHE_TTL.adminFeedbackMs)) {
        return cached.data;
      }
      const inFlight = adminFeedbackInFlight.get(cacheKey);
      if (inFlight && inFlight.epoch === adminFeedbackEpoch) {
        return inFlight.promise;
      }
    }

    const reqEpoch = adminFeedbackEpoch;
    const reqPromise = (async () => {
      try {
        const res = await callFeedbackApi('admin_list', cleanParams, { authMode: 'admin', timeoutMs: 15000 });
        if (reqEpoch === adminFeedbackEpoch) {
          if (adminFeedbackCache.size >= RPC_CACHE_TTL.adminFeedbackMaxEntries) {
            const oldestKey = adminFeedbackCache.keys().next().value;
            if (oldestKey !== undefined) adminFeedbackCache.delete(oldestKey);
          }
          adminFeedbackCache.set(cacheKey, { data: res, fetchedAt: Date.now() });
        }
        return res;
      } finally {
        const cur = adminFeedbackInFlight.get(cacheKey);
        if (cur && cur.promise === reqPromise) {
          adminFeedbackInFlight.delete(cacheKey);
        }
      }
    })();

    adminFeedbackInFlight.set(cacheKey, { epoch: reqEpoch, promise: reqPromise });
    return reqPromise;
  }

  async function adminUpdateFeedback(params) {
    const p = params && typeof params === 'object' ? params : {};
    const body = { id: p.id, status: p.status };
    if ('admin_note' in p) body.admin_note = p.admin_note;
    if ('published_url' in p) body.published_url = p.published_url;
    const res = await callFeedbackApi('admin_update', body, { authMode: 'admin', timeoutMs: 15000 });
    invalidateRpcCaches('feedback');
    return res;
  }

  async function adminSignFeedbackAttachment(params) {
    const p = params && typeof params === 'object' ? params : {};
    return callFeedbackApi('admin_sign_attachment', {
      feedback_id: p.feedback_id,
      storage_path: p.storage_path,
      mode: p.mode || 'download'
    }, { authMode: 'admin', timeoutMs: 15000 });
  }

  async function adminCleanupFeedbackOrphans(limit) {
    const body = limit !== undefined && limit !== null ? { limit: Number(limit) } : {};
    const res = await callFeedbackApi('admin_cleanup_orphans', body, { authMode: 'admin', timeoutMs: 20000 });
    invalidateRpcCaches('feedback');
    return res;
  }

  function initSubpageIntegration() {
    startPresenceHeartbeat();
    const homeBack = document.querySelector('.home-back');
    if (!homeBack) return;
    ensureSubpageStyles();
    const chip = document.createElement('a');
    chip.className = 'sh-sync-chip';
    chip.href = '../index.html#account';
    homeBack.insertAdjacentElement('afterend', chip);
    subpageChipEl = chip;
    updateSubpageChip();

    // Auto-record recent visit for the 7 active material subpages (pure local, 0 KB cloud)
    recordCurrentSubpageVisit();
    // Re-capture sectionRef after sibling feedback-widget.js finishes mounting
    setTimeout(recordCurrentSubpageVisit, 0);

    if (getSession()) {
      syncNow({ notifySubpageReload: true });
    }
  }

  // Flush dirty progress cleanly on page hide / tab close (skip blind keepalive push when merge is required or >60 KiB)
  function flushOnExit() {
    recordCurrentSubpageVisit();
    const meta = getSyncMeta();
    if (getSession() && meta.dirty && !meta.needsMergeBeforePush) {
      clearTimeout(pushTimer);
      pushNow({ keepalive: true });
    }
  }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      flushOnExit();
    } else {
      sendHeartbeat().catch(() => {});
      const meta = getSyncMeta();
      if (getSession() && meta.dirty) {
        clearTimeout(pushTimer);
        pushNow();
      }
    }
  });
  window.addEventListener('pagehide', flushOnExit);
  window.addEventListener('hashchange', () => {
    explicitRecentState = null;
    if (isSubpage()) recordCurrentSubpageVisit();
  });
  window.addEventListener('online', () => {
    const meta = getSyncMeta();
    if (getSession() && meta.dirty) {
      clearTimeout(pushTimer);
      pushNow();
    }
  });

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initSubpageIntegration);
  } else {
    initSubpageIntegration();
  }

  global.StudyHubSync = {
    CONFIG,
    SYNC_KEYS,
    RECENT_STUDY_KEY,
    getUtf8ByteLength,
    getSession,
    getSyncMeta,
    getStatus: () => ({ status: syncStatus, error: syncErrorMsg }),
    hasMeaningfulProgress: () => hasMeaningfulProgress(captureLocalSnapshot()),
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    register,
    login,
    logout,
    syncNow,
    pushNow,
    sendHeartbeat,
    fetchPublicStats,
    getLastPublicStats: () => lastPublicStats,
    checkIsAdmin,
    loginAdmin,
    logoutAdmin,
    fetchAdminDashboard,
    hasAdminOverride: () => Boolean(adminSessionOverride),
    maskEmail,
    changePassword,
    getRecoveryStatus,
    getRecoveryEmailStatus: getRecoveryStatus,
    callAccountRecovery,
    sendBindEmailCode,
    verifyBindEmailCode,
    unbindRecoveryEmail,
    sendForgotCode,
    resetPasswordWithCode,
    adminResetUserPassword,
    callFeedbackApi,
    requestFeedbackUploadUrl,
    submitFeedback,
    adminListFeedback,
    adminUpdateFeedback,
    adminSignFeedbackAttachment,
    adminCleanupFeedbackOrphans,
    downloadBackupFile,
    importBackupObject,
    exportSyncCode,
    importSyncCode,
    clearLocalProgressOnly,
    clearLocalKeysOnly,
    clearLocalKeyOnly,
    recordRecentStudy,
    getRecentStudies,
    invalidateRpcCaches
  };
})(window);
