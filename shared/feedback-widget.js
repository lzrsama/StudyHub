/* ==========================================================================
   StudyHub Feedback & Contribution Widget (Zero External Dependencies)
   - Persistent bottom-right FAB ("反馈 / 投稿") across index + 7 material pages
   - Contextual ".scene-ribbon-inner" shortcut ("纠错 / 补充这份") on 7 material pages
   - 2-step dynamic form (5 categories) + Receipt view (4-stage status flow)
   - Multi-file upload: click / drag-drop / Ctrl+V paste, whitelist validation,
     thumbnail/badge preview, real XHR upload.onprogress bar
   - 100% in-memory form state (zero localStorage writes, zero external CDN)
   ========================================================================== */
(function (global) {
  'use strict';

  if (global.__STUDYHUB_FEEDBACK_MOUNTED__) return;
  global.__STUDYHUB_FEEDBACK_MOUNTED__ = true;

  const MAX_FILES = 5;
  const MAX_SINGLE_BYTES = 20 * 1024 * 1024; // 20 MB
  const MAX_TOTAL_BYTES = 50 * 1024 * 1024;  // 50 MB

  // Built-in fallback aligned with shared/catalog.js (used on subpages that do not load catalog.js)
  const FALLBACK_SUBJECTS = [
    { id: 'gaoshu', name: '高等数学' },
    { id: 'clang', name: 'C语言' },
    { id: 'xigai', name: '习概' },
    { id: 'academic-english', name: '学术英语' }
  ];

  const FALLBACK_MATERIALS = [
    {
      id: 'gaoshu-formulas',
      subject_id: 'gaoshu',
      title: '第 1–5 章公式速记手册',
      path: 'gaoshu/formulas.html'
    },
    {
      id: 'gaoshu-series-course',
      subject_id: 'gaoshu',
      title: '5.4–5.6 幂级数与傅里叶级数系统课',
      path: 'gaoshu/series-course.html'
    },
    {
      id: 'gaoshu-past-exams',
      subject_id: 'gaoshu',
      title: '东北大学高数历届期末真题刷题库',
      path: 'gaoshu/past-exams.html'
    },
    {
      id: 'clang-ch6-8-tutorial',
      subject_id: 'clang',
      title: 'C语言第 6–8 章系统学习教程',
      path: 'clang/ch6-8-tutorial.html'
    },
    {
      id: 'clang-past-exams',
      subject_id: 'clang',
      title: 'C语言期末历年真题汇编',
      path: 'clang/past-exams.html'
    },
    {
      id: 'xigai-quiz-728',
      subject_id: 'xigai',
      title: '习概 728 题离线刷题神器',
      path: 'xigai/quiz728.html'
    },
    {
      id: 'academic-english-vocab',
      subject_id: 'academic-english',
      title: '新时代大学生学术英语 · 高效复习工作台',
      path: 'academic-english/vocab.html'
    }
  ];

  function resolveCatalog() {
    const shared = global.StudyHubCatalog;
    if (
      shared &&
      Array.isArray(shared.subjects) &&
      shared.subjects.length > 0 &&
      Array.isArray(shared.materials) &&
      shared.materials.length > 0
    ) {
      return {
        source: 'shared',
        subjects: shared.subjects.map((s) => ({ id: s.id, name: s.name })),
        materials: shared.materials.map((m) => ({
          id: m.id,
          subject_id: m.subject_id || m.subjectId || m.subject || '',
          title: m.title,
          path: m.path
        }))
      };
    }
    return {
      source: 'fallback',
      subjects: FALLBACK_SUBJECTS,
      materials: FALLBACK_MATERIALS
    };
  }

  function getSubjects() {
    return resolveCatalog().subjects;
  }

  function getMaterials() {
    return resolveCatalog().materials;
  }

  const NEW_MATERIAL_OPTION = {
    id: '__new_material__',
    title: '该学科新增整份资料 / 通用补充'
  };

  const CATEGORIES = [
    {
      id: 'content_error',
      code: '01',
      title: '内容纠错',
      desc: '公式笔误、答案错误、解析不清、排版错位或错别字',
      icon: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>'
    },
    {
      id: 'material_supplement',
      code: '02',
      title: '补充现有学科',
      desc: '为当前在架学科补充笔记、真题、错题整理或新章节',
      icon: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2ZM12 7v6M9 10h6"/></svg>'
    },
    {
      id: 'new_subject',
      code: '03',
      title: '未收录科目投稿',
      desc: '投稿或推荐尚未收录的新科目复习资料（如线代、大物等）',
      icon: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12"/></svg>'
    },
    {
      id: 'feature_request',
      code: '04',
      title: '功能建议',
      desc: '新工具、交互优化、学习模式或界面体验改进想法',
      icon: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 18h6M10 22h4M12 2a7 7 0 0 0-4 12.7c.6.5 1 1.2 1 2h6c0-.8.4-1.5 1-2A7 7 0 0 0 12 2Z"/></svg>'
    },
    {
      id: 'bug_report',
      code: '05',
      title: 'Bug 反馈',
      desc: '页面白屏、按钮失效、同步异常、手机端错位等技术问题',
      icon: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 6h8M9 6V4a3 3 0 0 1 6 0v2M5 10h14M6 10v5a6 6 0 0 0 12 0v-5M3 13h3M18 13h3M4 18l3-2M20 18l-3-2"/></svg>'
    }
  ];

  const RESOURCE_TYPES = ['笔记', '真题', '公式', '题库', '其他'];

  const ALLOWED_FILE_SPECS = {
    pdf: { mimes: ['application/pdf'], canonical: 'application/pdf', badge: 'PDF', isImage: false },
    doc: { mimes: ['application/msword'], canonical: 'application/msword', badge: 'DOC', isImage: false },
    docx: {
      mimes: ['application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
      canonical: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      badge: 'DOC',
      isImage: false
    },
    ppt: { mimes: ['application/vnd.ms-powerpoint'], canonical: 'application/vnd.ms-powerpoint', badge: 'PPT', isImage: false },
    pptx: {
      mimes: ['application/vnd.openxmlformats-officedocument.presentationml.presentation'],
      canonical: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      badge: 'PPT',
      isImage: false
    },
    png: { mimes: ['image/png'], canonical: 'image/png', badge: 'IMG', isImage: true },
    jpg: { mimes: ['image/jpeg'], canonical: 'image/jpeg', badge: 'IMG', isImage: true },
    jpeg: { mimes: ['image/jpeg'], canonical: 'image/jpeg', badge: 'IMG', isImage: true },
    webp: { mimes: ['image/webp'], canonical: 'image/webp', badge: 'IMG', isImage: true },
    gif: { mimes: ['image/gif'], canonical: 'image/gif', badge: 'IMG', isImage: true },
    zip: {
      mimes: ['application/zip', 'application/x-zip-compressed'],
      canonical: 'application/zip',
      allowOctetFallback: true,
      badge: 'ZIP',
      isImage: false
    },
    rar: {
      mimes: ['application/vnd.rar', 'application/x-rar-compressed'],
      canonical: 'application/vnd.rar',
      allowOctetFallback: true,
      badge: 'RAR',
      isImage: false
    },
    '7z': {
      mimes: ['application/x-7z-compressed'],
      canonical: 'application/x-7z-compressed',
      allowOctetFallback: true,
      badge: '7Z',
      isImage: false
    }
  };

  const ACCEPT_ATTR = '.pdf,.doc,.docx,.ppt,.pptx,.png,.jpg,.jpeg,.webp,.gif,.zip,.rar,.7z';
  const QQ_RE = /^\d{5,15}$/;
  const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

  /* ========================================================================
     Utility Helpers
     ======================================================================== */
  function escHtml(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function generateUuid() {
    try {
      if (global.crypto && typeof global.crypto.randomUUID === 'function') {
        return global.crypto.randomUUID();
      }
      if (global.crypto && typeof global.crypto.getRandomValues === 'function') {
        const bytes = new Uint8Array(16);
        global.crypto.getRandomValues(bytes);
        bytes[6] = (bytes[6] & 0x0f) | 0x40;
        bytes[8] = (bytes[8] & 0x3f) | 0x80;
        const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
        return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
      }
    } catch (_) {}
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
      const r = (Math.random() * 16) | 0;
      const v = c === 'x' ? r : (r & 0x3) | 0x8;
      return v.toString(16);
    });
  }

  function formatBytes(bytes) {
    const n = Number(bytes) || 0;
    if (n < 1024) return `${n} B`;
    if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
    return `${(n / (1024 * 1024)).toFixed(2)} MB`;
  }

  function cleanText(el) {
    if (!el) return '';
    return String(el.textContent || '').replace(/\s+/g, ' ').trim();
  }

  function isVisible(el) {
    if (!el) return false;
    const style = global.getComputedStyle ? global.getComputedStyle(el) : null;
    if (style && (style.display === 'none' || style.visibility === 'hidden')) return false;
    return el.offsetWidth > 0 || el.offsetHeight > 0 || el.getClientRects().length > 0;
  }

  function getSubjectName(subjectId) {
    const found = getSubjects().find((s) => s.id === subjectId);
    return found ? found.name : '';
  }

  function getMaterialById(materialId) {
    if (materialId === NEW_MATERIAL_OPTION.id) return NEW_MATERIAL_OPTION;
    return getMaterials().find((m) => m.id === materialId) || null;
  }

  function detectCurrentMaterial() {
    const rawPath = String((global.location && global.location.pathname) || '').replace(/\\/g, '/').toLowerCase();
    for (const m of getMaterials()) {
      if (rawPath.endsWith('/' + m.path) || rawPath === m.path) {
        return m;
      }
    }
    return null;
  }

  function getCurrentTheme() {
    const rootTheme = document.documentElement.getAttribute('data-theme');
    if (rootTheme === 'eye' || rootTheme === 'dark' || rootTheme === 'light') return rootTheme;
    const bodyTheme = document.body && document.body.getAttribute('data-theme');
    if (bodyTheme === 'eye' || bodyTheme === 'dark' || bodyTheme === 'light') return bodyTheme;
    return 'light';
  }

  function getCurrentPageUrl() {
    try {
      const href = String(global.location.href || '');
      if (/^https?:\/\//i.test(href)) return href.slice(0, 500);
      const path = String(global.location.pathname || '').replace(/\\/g, '/');
      const mat = detectCurrentMaterial();
      if (mat) return `./${mat.path}${(global.location.hash || '').slice(0, 80)}`;
      if (path.endsWith('/index.html') || path === '/' || !path) return './index.html';
      const segs = path.split('/').filter(Boolean);
      const rel = segs.length >= 2 ? `./${segs[segs.length - 2]}/${segs[segs.length - 1]}` : `./${segs[segs.length - 1] || 'index.html'}`;
      return rel.slice(0, 500);
    } catch (_) {
      return './index.html';
    }
  }

  function collectClientMeta(sourceEntry) {
    return {
      ua: String((navigator && navigator.userAgent) || '').slice(0, 300),
      screen: `${(global.screen && global.screen.width) || 0}×${(global.screen && global.screen.height) || 0}`,
      viewport: `${global.innerWidth || 0}×${global.innerHeight || 0}`,
      dpr: Math.round(((global.devicePixelRatio || 1) * 100)) / 100,
      theme: getCurrentTheme(),
      source_entry: sourceEntry || 'fab'
    };
  }

  function extractSectionRef(materialId) {
    let ref = '';
    try {
      if (materialId === 'gaoshu-formulas') {
        const bc = cleanText(document.querySelector('#study-sheet .sheet-header .breadcrumb'));
        const pt = cleanText(document.querySelector('#study-sheet .paper-title'));
        if (bc && pt) ref = `${bc} · ${pt}`;
        else if (pt || bc) ref = pt || bc;
        if (!ref) ref = cleanText(document.querySelector('.nav-item.active'));
        if (!ref) ref = cleanText(document.querySelector('.mode-tab.active'));
      } else if (materialId === 'gaoshu-series-course') {
        const nav = cleanText(document.querySelector('.lesson-nav-btn.active'));
        const pt = cleanText(document.querySelector('#lesson-sheet .paper-title'));
        if (nav && pt && !pt.includes(nav)) ref = `${nav} · ${pt}`;
        else ref = pt || nav;
        if (!ref) {
          const visiblePt = Array.from(document.querySelectorAll('.paper-title')).find(isVisible);
          ref = cleanText(visiblePt);
        }
      } else if (materialId === 'gaoshu-past-exams') {
        ref = cleanText(document.querySelector('#mainContainer .paper-title'));
        if (!ref) ref = cleanText(document.querySelector('.exam-nav-item.active'));
      } else if (materialId === 'clang-ch6-8-tutorial') {
        const activeLesson = document.querySelector('article.lesson.active');
        const baseTitle = activeLesson
          ? (activeLesson.getAttribute('data-title') || cleanText(activeLesson.querySelector('h1, h2')))
          : '';
        let nearestHeading = '';
        if (activeLesson) {
          const headings = Array.from(activeLesson.querySelectorAll('h2, h3')).filter(isVisible);
          let bestDist = Infinity;
          for (const h of headings) {
            const rect = h.getBoundingClientRect();
            if (rect.top <= global.innerHeight * 0.65) {
              const dist = Math.abs(rect.top - 90);
              if (dist < bestDist) {
                bestDist = dist;
                nearestHeading = cleanText(h);
              }
            }
          }
        }
        if (baseTitle && nearestHeading && nearestHeading !== baseTitle) {
          ref = `${baseTitle} · ${nearestHeading}`;
        } else {
          ref = baseTitle || nearestHeading;
        }
      } else if (materialId === 'clang-past-exams') {
        const idx = cleanText(document.querySelector('#problemStage .p-idx'));
        const pt = cleanText(document.querySelector('#problemStage .paper-title'));
        if (idx && pt) ref = `${idx} · ${pt}`;
        else ref = pt || idx;
        if (!ref) ref = cleanText(document.querySelector('#mobileProbCurrent'));
        if (!ref) ref = cleanText(document.querySelector('.mode-tab.active'));
      } else if (materialId === 'xigai-quiz-728') {
        const quizBadge = document.querySelector('#quizRoot .q-ch-badge');
        if (quizBadge && isVisible(quizBadge)) {
          const badgeTxt = cleanText(quizBadge);
          const idxTxt = cleanText(document.querySelector('#quizRoot .q-idx, #quizRoot .q-num, #quizProg'));
          ref = idxTxt && !badgeTxt.includes(idxTxt) ? `${badgeTxt} · ${idxTxt}` : badgeTxt;
        }
        if (!ref) ref = cleanText(document.querySelector('.nav-tab.active'));
      } else if (materialId === 'academic-english-vocab') {
        const parts = [];
        const tab = cleanText(document.querySelector('.nav-tab.active'));
        if (tab) parts.push(tab);
        const scope = document.getElementById('scopeTags');
        if (scope && isVisible(scope)) {
          const scopeTxt = cleanText(scope);
          if (scopeTxt) parts.push(scopeTxt);
        }
        const fcWord = document.querySelector('.fc-word');
        const adWord = document.getElementById('adWord');
        const audioDock = document.getElementById('audioDock');
        if (fcWord && isVisible(fcWord)) {
          const w = cleanText(fcWord);
          if (w) parts.push(w);
        } else if (audioDock && audioDock.classList.contains('open') && adWord) {
          const w = cleanText(adWord);
          if (w) parts.push(w);
        }
        ref = parts.join(' · ');
      }
    } catch (_) {}
    return ref.replace(/\s+/g, ' ').trim().slice(0, 120);
  }

  function extractCurrentContext() {
    const mat = detectCurrentMaterial();
    return {
      material: mat,
      subject_id: mat ? mat.subject_id : '',
      subject_name: mat ? getSubjectName(mat.subject_id) : '',
      material_id: mat ? mat.id : '',
      material_title: mat ? mat.title : '',
      section_ref: mat ? extractSectionRef(mat.id) : '',
      page_url: getCurrentPageUrl()
    };
  }

  function validateClientFile(file) {
    if (!file || typeof file.name !== 'string') {
      return { ok: false, error: '无法读取所选文件' };
    }
    const name = file.name.trim();
    if (!name || name.length > 180) {
      return { ok: false, error: '文件名长度需在 1–180 字符之间' };
    }
    if (name.includes('/') || name.includes('\\') || name.includes('..') || /[\u0000-\u001F\u007F]/.test(name)) {
      return { ok: false, error: `文件名「${name}」包含非法字符` };
    }
    const lastDot = name.lastIndexOf('.');
    if (lastDot <= 0 || lastDot === name.length - 1) {
      return { ok: false, error: `文件「${name}」缺少有效扩展名` };
    }
    const ext = name.slice(lastDot + 1).toLowerCase();
    const spec = ALLOWED_FILE_SPECS[ext];
    if (!spec) {
      if (ext === 'svg') {
        return { ok: false, error: '出于安全原因禁止上传 SVG 图片，请改用 PNG / JPG / WEBP / GIF' };
      }
      return {
        ok: false,
        error: `不支持的文件类型（.${ext}），仅允许 PDF、Word、PPT、常见图片（禁 SVG）及 ZIP/RAR/7Z`
      };
    }

    const rawMime = String(file.type || '').trim().toLowerCase().split(';')[0].trim();
    let normalizedMime = '';
    if (rawMime && spec.mimes.includes(rawMime)) {
      normalizedMime = rawMime;
    } else if (spec.allowOctetFallback && (!rawMime || rawMime === 'application/octet-stream')) {
      normalizedMime = spec.canonical;
    } else {
      return {
        ok: false,
        error: `文件「${name}」类型（${rawMime || '未知'}）与扩展名 .${ext} 不匹配`
      };
    }

    if (!file.size || file.size <= 0) {
      return { ok: false, error: `文件「${name}」为空文件，无法上传` };
    }
    if (file.size > MAX_SINGLE_BYTES) {
      return { ok: false, error: `文件「${name}」超过单文件 20 MB 上限（当前 ${formatBytes(file.size)}）` };
    }

    return {
      ok: true,
      name,
      ext,
      normalizedMime,
      size: file.size,
      badge: spec.badge,
      isImage: spec.isImage
    };
  }

  function makePasteFileName(mime) {
    const now = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
    const extMap = {
      'image/png': 'png',
      'image/jpeg': 'jpg',
      'image/webp': 'webp',
      'image/gif': 'gif'
    };
    const ext = extMap[String(mime || '').toLowerCase()] || 'png';
    return `paste-${stamp}.${ext}`;
  }

  /* ========================================================================
     Styles Injection (StudyHub Endfield Industrial Minimalist · 3 Themes)
     ======================================================================== */
  function injectStyles() {
    if (document.getElementById('sh-fb-style')) return;
    const style = document.createElement('style');
    style.id = 'sh-fb-style';
    style.textContent = `
/* Scene ribbon shortcut button */
.scene-ribbon-inner.sh-fb-has-ribbon-btn {
  flex-wrap: wrap;
}
.scene-ribbon-inner.sh-fb-has-ribbon-btn > :first-child {
  flex: 1 1 280px;
  min-width: 0;
}
.sh-fb-ribbon-actions {
  display: inline-flex;
  align-items: center;
  flex-shrink: 0;
  position: relative;
  z-index: 2;
}
.sh-fb-ribbon-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 30px;
  padding: 0 11px;
  background: rgba(255, 255, 255, 0.88);
  color: #151719;
  border: 1px solid #b5b0a5;
  border-left: 3px solid #ffdb00;
  font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif;
  font-size: 12px;
  font-weight: 700;
  line-height: 1;
  cursor: pointer;
  white-space: nowrap;
  transition: background .15s ease, color .15s ease, border-color .15s ease;
}
.sh-fb-ribbon-btn svg {
  width: 13px;
  height: 13px;
  fill: none;
  stroke: currentColor;
  stroke-width: 2;
  stroke-linecap: square;
  stroke-linejoin: miter;
  flex: none;
}
.sh-fb-ribbon-btn:hover,
.sh-fb-ribbon-btn:focus-visible {
  background: #ffdb00;
  color: #171819;
  border-color: #171819;
}
.sh-fb-ribbon-btn:focus-visible {
  outline: 2px solid #171819;
  outline-offset: 2px;
}
[data-theme="eye"] .sh-fb-ribbon-btn {
  background: rgba(242, 246, 240, 0.92);
  color: #19261b;
  border-color: #aebfa9;
}
[data-theme="dark"] .sh-fb-ribbon-btn {
  background: rgba(34, 32, 29, 0.90);
  color: #f3f0e8;
  border-color: #4f4b44;
  border-left-color: #ffdb00;
}
[data-theme="dark"] .sh-fb-ribbon-btn:hover,
[data-theme="dark"] .sh-fb-ribbon-btn:focus-visible {
  background: #ffdb00;
  color: #171819;
  border-color: #ffdb00;
}
[data-theme="dark"] .sh-fb-ribbon-btn:focus-visible {
  outline: 2px solid #ffdb00;
  outline-offset: 2px;
}
@media (max-width: 640px) {
  .scene-ribbon-inner.sh-fb-has-ribbon-btn {
    gap: 8px 12px;
  }
  .sh-fb-ribbon-actions {
    width: 100%;
    margin-top: 2px;
  }
  .sh-fb-ribbon-btn {
    height: auto;
    min-height: 36px;
    padding: 6px 11px;
    font-size: 12px;
  }
}

/* Bottom-right persistent floating button */
.sh-fb-fab {
  position: fixed;
  right: 20px;
  bottom: 20px;
  z-index: 65;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 7px;
  height: 40px;
  padding: 0 14px 0 12px;
  background: #17181a;
  color: #ffffff;
  border: 1px solid #3a3d42;
  border-left: 3px solid #ffdb00;
  font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif;
  font-size: 13px;
  font-weight: 700;
  letter-spacing: 0.2px;
  cursor: pointer;
  box-shadow: 0 8px 22px rgba(0, 0, 0, 0.22);
  transition: background .15s ease, color .15s ease, border-color .15s ease, bottom .18s ease;
}
.sh-fb-fab svg {
  width: 15px;
  height: 15px;
  fill: none;
  stroke: currentColor;
  stroke-width: 2;
  stroke-linecap: square;
  stroke-linejoin: miter;
  flex: none;
}
.sh-fb-fab:hover,
.sh-fb-fab:focus-visible {
  background: #ffdb00;
  color: #171819;
  border-color: #171819;
  outline: 2px solid #ffdb00;
  outline-offset: 2px;
}
.sh-fb-fab-short { display: none; }
.sh-fb-fab.sh-fb-fab--lifted {
  bottom: calc(var(--sh-fb-lift, 96px) + env(safe-area-inset-bottom, 0px));
}
@media (max-width: 640px) {
  .sh-fb-fab {
    right: 12px;
    bottom: calc(14px + env(safe-area-inset-bottom, 0px));
    height: 36px;
    padding: 0 11px 0 9px;
    font-size: 12px;
  }
  .sh-fb-fab.sh-fb-fab--lifted {
    bottom: calc(var(--sh-fb-lift, 96px) + env(safe-area-inset-bottom, 0px));
  }
}
@media (max-width: 380px) {
  .sh-fb-fab {
    padding: 0 9px 0 8px;
    gap: 5px;
    max-width: 82px;
  }
  .sh-fb-fab-full { display: none; }
  .sh-fb-fab-short { display: inline; }
}
@media (max-width: 960px) {
  .sh-fb-fab.sh-fb-fab--quiz-avoid {
    position: static;
    right: auto;
    bottom: auto;
    display: flex;
    width: fit-content;
    max-width: none;
    height: 32px;
    padding: 0 11px 0 9px;
    margin: 4px 14px calc(16px + env(safe-area-inset-bottom, 0px)) auto;
    font-size: 12px;
    box-shadow: none;
  }
  .sh-fb-fab.sh-fb-fab--quiz-avoid .sh-fb-fab-full { display: inline; }
  .sh-fb-fab.sh-fb-fab--quiz-avoid .sh-fb-fab-short { display: none; }
}

/* Feedback modal dialog (Native Top Layer) */
#sh-fb-dialog {
  --fb-bg: #f4f2ec;
  --fb-surface: #ffffff;
  --fb-surface-2: #edeae2;
  --fb-border: #d7d2c6;
  --fb-border-strong: #b6b0a3;
  --fb-text: #151719;
  --fb-body: #32363c;
  --fb-muted: #525861;
  --fb-signal: #ffdb00;
  --fb-ink: #171819;
  --fb-focus: #171819;
  --fb-ok: #195b43;
  --fb-err: #a52d1e;
  --fb-warn-bg: #fff8d6;
  --fb-warn-border: #d4b000;
  --fb-mono: ui-monospace, "Cascadia Mono", "Consolas", monospace;
  --fb-sans: -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif;

  position: fixed;
  margin: auto;
  padding: 0;
  border: none;
  background: transparent;
  width: min(640px, calc(100% - 24px));
  max-width: none;
  max-height: 92dvh;
  color: var(--fb-text);
  font-family: var(--fb-sans);
  box-sizing: border-box;
}
[data-theme="eye"] #sh-fb-dialog {
  --fb-bg: #e6ede3;
  --fb-surface: #f4f8f2;
  --fb-surface-2: #dae4d6;
  --fb-border: #bfd0b9;
  --fb-border-strong: #9ab394;
  --fb-text: #162419;
  --fb-body: #2c3e30;
  --fb-muted: #455a49;
  --fb-focus: #162419;
  --fb-ok: #195b43;
  --fb-err: #a52d1e;
  --fb-warn-bg: #f4f0d0;
  --fb-warn-border: #b39b28;
}
[data-theme="dark"] #sh-fb-dialog {
  --fb-bg: #1a1917;
  --fb-surface: #23221f;
  --fb-surface-2: #2d2b27;
  --fb-border: #3d3a34;
  --fb-border-strong: #5c574e;
  --fb-text: #f3f0e8;
  --fb-body: #d3cec2;
  --fb-muted: #b6b0a4;
  --fb-focus: #ffdb00;
  --fb-ok: #7be0ab;
  --fb-err: #ff9c90;
  --fb-warn-bg: #322c18;
  --fb-warn-border: #9a8218;
}
#sh-fb-dialog::backdrop {
  background: rgba(11, 12, 15, 0.68);
  backdrop-filter: blur(4px);
}
#sh-fb-dialog *, #sh-fb-dialog *::before, #sh-fb-dialog *::after {
  box-sizing: border-box;
}
#sh-fb-dialog :focus-visible {
  outline: 2px solid var(--fb-focus);
  outline-offset: 2px;
}
.sh-fb-sheet {
  background: var(--fb-surface);
  border: 1px solid var(--fb-border-strong);
  border-top: 4px solid var(--fb-signal);
  max-height: 92dvh;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  box-shadow: 0 22px 54px rgba(0, 0, 0, 0.35);
}
.sh-fb-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  padding: 16px 20px 12px;
  border-bottom: 1px solid var(--fb-border);
  background: var(--fb-bg);
}
.sh-fb-eyebrow {
  font: 700 10.5px/1.2 var(--fb-mono);
  letter-spacing: 2px;
  color: var(--fb-muted);
  margin-bottom: 4px;
}
.sh-fb-title {
  margin: 0;
  font-size: 18px;
  font-weight: 800;
  color: var(--fb-text);
  line-height: 1.25;
}
.sh-fb-close {
  width: 34px;
  height: 34px;
  border: 1px solid var(--fb-border-strong);
  background: var(--fb-surface);
  color: var(--fb-text);
  font-size: 20px;
  line-height: 1;
  cursor: pointer;
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}
.sh-fb-close:hover,
.sh-fb-close:focus-visible {
  background: var(--fb-ink);
  color: var(--fb-signal);
  border-color: var(--fb-ink);
}
.sh-fb-close:focus-visible {
  outline: 2px solid var(--fb-signal);
  outline-offset: 2px;
}
.sh-fb-steps {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 9px 20px;
  background: var(--fb-surface-2);
  border-bottom: 1px solid var(--fb-border);
  font-size: 12px;
  color: var(--fb-muted);
  overflow-x: auto;
}
.sh-fb-step {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  white-space: nowrap;
  padding: 2px 6px;
  font-weight: 600;
}
.sh-fb-step b {
  font-family: var(--fb-mono);
  font-size: 11px;
}
.sh-fb-step.active {
  background: var(--fb-ink);
  color: var(--fb-signal);
}
.sh-fb-step.done {
  color: var(--fb-ok);
}
.sh-fb-step-sep {
  font-family: var(--fb-mono);
}
.sh-fb-body {
  padding: 16px 20px 20px;
  overflow-y: auto;
  overflow-x: hidden;
  flex: 1 1 auto;
}

/* Message bar */
.sh-fb-msg {
  display: none;
  margin-bottom: 12px;
  padding: 9px 12px;
  font-size: 12.5px;
  line-height: 1.5;
  border-left: 3px solid var(--fb-signal);
  background: var(--fb-bg);
  color: var(--fb-text);
}
.sh-fb-msg.show { display: block; }
.sh-fb-msg.err { border-left-color: var(--fb-err); color: var(--fb-err); }
.sh-fb-msg.ok { border-left-color: var(--fb-ok); color: var(--fb-ok); }

/* Step 1: 5 category cards */
.sh-fb-cat-intro {
  font-size: 13px;
  color: var(--fb-muted);
  margin: 0 0 12px;
}
.sh-fb-cat-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}
.sh-fb-cat-card {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  text-align: left;
  gap: 6px;
  padding: 13px 14px;
  background: var(--fb-bg);
  border: 1px solid var(--fb-border);
  color: var(--fb-text);
  cursor: pointer;
  transition: border-color .15s, background .15s;
}
.sh-fb-cat-card:last-child {
  grid-column: 1 / -1;
}
.sh-fb-cat-card:hover,
.sh-fb-cat-card:focus-visible {
  border-color: var(--fb-text);
  background: var(--fb-surface-2);
  outline: 2px solid var(--fb-signal);
  outline-offset: -2px;
}
.sh-fb-cat-top {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 8px;
}
.sh-fb-cat-code {
  font: 700 11px/1 var(--fb-mono);
  padding: 3px 5px;
  background: var(--fb-ink);
  color: var(--fb-signal);
}
.sh-fb-cat-icon {
  width: 16px;
  height: 16px;
  color: var(--fb-text);
  flex: none;
}
.sh-fb-cat-icon svg {
  width: 16px;
  height: 16px;
  fill: none;
  stroke: currentColor;
  stroke-width: 2;
  stroke-linecap: square;
}
.sh-fb-cat-title {
  font-size: 14.5px;
  font-weight: 750;
  color: var(--fb-text);
}
.sh-fb-cat-desc {
  font-size: 12px;
  line-height: 1.5;
  color: var(--fb-muted);
}

/* Step 2: Form & Quick switch */
.sh-fb-quickbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding-bottom: 11px;
  margin-bottom: 13px;
  border-bottom: 1px solid var(--fb-border);
}
.sh-fb-quick-tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.sh-fb-qbtn {
  height: 30px;
  padding: 0 10px;
  font-size: 12px;
  font-weight: 650;
  border: 1px solid var(--fb-border-strong);
  background: var(--fb-bg);
  color: var(--fb-body);
  cursor: pointer;
}
.sh-fb-qbtn.active {
  background: var(--fb-signal);
  color: var(--fb-ink);
  border-color: var(--fb-ink);
}
.sh-fb-qbtn:hover:not(.active) {
  border-color: var(--fb-text);
  color: var(--fb-text);
}
.sh-fb-form-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}
.sh-fb-field {
  margin-bottom: 12px;
}
.sh-fb-field label {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 12.5px;
  font-weight: 700;
  color: var(--fb-text);
  margin-bottom: 5px;
}
.sh-fb-req {
  color: var(--fb-err);
  margin-left: 2px;
}
.sh-fb-char-cnt {
  font: 600 11px/1 var(--fb-mono);
  color: var(--fb-muted);
}
.sh-fb-input,
.sh-fb-select,
.sh-fb-textarea {
  width: 100%;
  background: var(--fb-bg);
  color: var(--fb-text);
  border: 1px solid var(--fb-border-strong);
  padding: 8px 10px;
  font-family: var(--fb-sans);
  font-size: 13px;
  line-height: 1.5;
  border-radius: 0;
}
.sh-fb-input,
.sh-fb-select {
  height: 38px;
}
.sh-fb-textarea {
  min-height: 92px;
  resize: vertical;
}
.sh-fb-textarea.sm {
  min-height: 66px;
}
.sh-fb-input:focus,
.sh-fb-select:focus,
.sh-fb-textarea:focus {
  background: var(--fb-surface);
  border-color: var(--fb-text);
}
.sh-fb-input:focus-visible,
.sh-fb-select:focus-visible,
.sh-fb-textarea:focus-visible {
  outline: 2px solid var(--fb-focus);
  outline-offset: 1px;
}

/* Resource type chips & contact chips */
.sh-fb-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 7px;
}
.sh-fb-chip {
  height: 32px;
  padding: 0 12px;
  border: 1px solid var(--fb-border-strong);
  background: var(--fb-bg);
  color: var(--fb-body);
  font-size: 12.5px;
  font-weight: 600;
  cursor: pointer;
}
.sh-fb-chip.active {
  background: var(--fb-ink);
  color: var(--fb-signal);
  border-color: var(--fb-ink);
}

/* Bug environment card */
.sh-fb-env-card {
  margin-bottom: 12px;
  padding: 10px 12px;
  background: var(--fb-bg);
  border: 1px solid var(--fb-border);
  border-left: 3px solid var(--fb-border-strong);
  font-size: 11.8px;
  color: var(--fb-body);
}
.sh-fb-env-head {
  font-weight: 700;
  color: var(--fb-text);
  margin-bottom: 6px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.sh-fb-env-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 4px 10px;
  font-family: var(--fb-mono);
  font-size: 11px;
  word-break: break-all;
}
.sh-fb-env-full {
  grid-column: 1 / -1;
}
.sh-fb-env-k {
  color: var(--fb-muted);
}

/* Privacy warning & Dropzone */
.sh-fb-privacy-warn {
  display: flex;
  align-items: flex-start;
  gap: 7px;
  padding: 8px 10px;
  margin-bottom: 8px;
  background: var(--fb-warn-bg);
  border: 1px solid var(--fb-warn-border);
  border-left: 3px solid var(--fb-warn-border);
  font-size: 12px;
  font-weight: 650;
  color: var(--fb-text);
  line-height: 1.45;
}
.sh-fb-privacy-warn svg {
  width: 15px;
  height: 15px;
  flex: none;
  margin-top: 1px;
  fill: none;
  stroke: currentColor;
  stroke-width: 2;
}
.sh-fb-dropzone {
  padding: 14px 12px;
  border: 1px dashed var(--fb-border-strong);
  background: var(--fb-bg);
  text-align: center;
  cursor: pointer;
  transition: border-color .15s, background .15s;
}
.sh-fb-dropzone:hover,
.sh-fb-dropzone:focus-visible,
.sh-fb-dropzone.is-dragover {
  border-color: var(--fb-signal);
  border-style: dashed;
  background: var(--fb-surface-2);
  outline: 2px solid var(--fb-signal);
  outline-offset: -2px;
}
.sh-fb-drop-main {
  font-size: 13px;
  font-weight: 700;
  color: var(--fb-text);
}
.sh-fb-drop-sub {
  font-size: 11.5px;
  color: var(--fb-muted);
  margin-top: 4px;
}
.sh-fb-file-err {
  margin-top: 6px;
  font-size: 12px;
  color: var(--fb-err);
  display: none;
}
.sh-fb-file-err.show { display: block; }
.sh-fb-file-list {
  margin-top: 8px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.sh-fb-file-item {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 7px 9px;
  background: var(--fb-bg);
  border: 1px solid var(--fb-border);
}
.sh-fb-thumb {
  width: 48px;
  height: 48px;
  object-fit: cover;
  border: 1px solid var(--fb-border);
  background: var(--fb-surface);
  flex: none;
}
.sh-fb-doc-badge {
  width: 48px;
  height: 48px;
  display: flex;
  align-items: center;
  justify-content: center;
  background: var(--fb-ink);
  color: var(--fb-signal);
  font: 700 12px/1 var(--fb-mono);
  flex: none;
}
.sh-fb-file-meta {
  flex: 1 1 auto;
  min-width: 0;
}
.sh-fb-file-name {
  font-size: 12.5px;
  font-weight: 650;
  color: var(--fb-text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.sh-fb-file-sub {
  font: 500 11px/1.4 var(--fb-mono);
  color: var(--fb-muted);
  margin-top: 2px;
}
.sh-fb-file-sub.err { color: var(--fb-err); font-family: var(--fb-sans); }
.sh-fb-file-sub.ok { color: var(--fb-ok); }
.sh-fb-prog-track {
  margin-top: 5px;
  height: 5px;
  background: var(--fb-surface-2);
  border: 1px solid var(--fb-border);
  overflow: hidden;
}
.sh-fb-prog-fill {
  height: 100%;
  width: 0%;
  background: var(--fb-signal);
  transition: width .12s linear;
}
.sh-fb-file-actions {
  display: flex;
  align-items: center;
  gap: 5px;
  flex: none;
}
.sh-fb-mini-btn {
  height: 28px;
  padding: 0 8px;
  font-size: 11.5px;
  font-weight: 650;
  border: 1px solid var(--fb-border-strong);
  background: var(--fb-surface);
  color: var(--fb-text);
  cursor: pointer;
}
.sh-fb-mini-btn:hover {
  border-color: var(--fb-text);
  background: var(--fb-surface-2);
}
.sh-fb-mini-btn.danger:hover {
  border-color: var(--fb-err);
  color: var(--fb-err);
}

/* Contact, anonymity, credit */
.sh-fb-anon-note {
  margin-top: 8px;
  padding: 8px 10px;
  font-size: 12px;
  line-height: 1.45;
  background: var(--fb-bg);
  border: 1px dashed var(--fb-border-strong);
  color: var(--fb-body);
}
.sh-fb-credit-row {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 12.5px;
  font-weight: 650;
  color: var(--fb-text);
  cursor: pointer;
  margin-bottom: 6px;
}
.sh-fb-credit-row input {
  width: 15px;
  height: 15px;
  accent-color: var(--fb-ink);
}
.sh-fb-hint {
  font-size: 11.5px;
  color: var(--fb-muted);
  margin-top: 4px;
  line-height: 1.45;
}

/* Honeypot offscreen */
.sh-fb-hp {
  position: absolute !important;
  left: -9999px !important;
  width: 1px !important;
  height: 1px !important;
  overflow: hidden !important;
  opacity: 0 !important;
  pointer-events: none !important;
}

/* Footer buttons */
.sh-fb-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 16px;
  padding-top: 12px;
  border-top: 1px solid var(--fb-border);
}
.sh-fb-btn {
  min-height: 38px;
  padding: 0 16px;
  font-size: 13px;
  font-weight: 700;
  border: 1px solid var(--fb-border-strong);
  background: var(--fb-surface);
  color: var(--fb-text);
  cursor: pointer;
}
.sh-fb-btn:hover:not(:disabled) {
  background: var(--fb-surface-2);
  border-color: var(--fb-text);
}
.sh-fb-btn.primary {
  background: var(--fb-signal);
  color: var(--fb-ink);
  border-color: var(--fb-ink);
}
.sh-fb-btn.primary:hover:not(:disabled) {
  filter: brightness(0.95);
}
.sh-fb-btn:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}

/* Step 3: Receipt view */
.sh-fb-receipt {
  text-align: left;
}
.sh-fb-receipt-box {
  padding: 16px;
  background: var(--fb-bg);
  border: 1px solid var(--fb-border-strong);
  border-left: 4px solid var(--fb-signal);
  margin-bottom: 14px;
}
.sh-fb-receipt-label {
  font-size: 12px;
  color: var(--fb-muted);
  margin-bottom: 6px;
}
.sh-fb-code-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
}
.sh-fb-code-val {
  padding: 8px 12px;
  background: var(--fb-ink);
  color: var(--fb-signal);
  font: 700 18px/1.2 var(--fb-mono);
  letter-spacing: 1.5px;
  user-select: all;
}
.sh-fb-flow {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 6px;
  margin: 14px 0 10px;
}
.sh-fb-flow-item {
  padding: 8px 8px;
  border: 1px solid var(--fb-border);
  background: var(--fb-bg);
  text-align: center;
  font-size: 11.5px;
  color: var(--fb-muted);
}
.sh-fb-flow-item b {
  display: block;
  font-family: var(--fb-mono);
  font-size: 10.5px;
  margin-bottom: 2px;
}
.sh-fb-flow-item.current {
  background: var(--fb-signal);
  color: var(--fb-ink);
  border-color: var(--fb-ink);
  font-weight: 750;
}

@media (max-width: 600px) {
  #sh-fb-dialog {
    width: calc(100% - 16px);
  }
  .sh-fb-head { padding: 13px 14px 10px; }
  .sh-fb-steps { padding: 8px 14px; font-size: 11px; }
  .sh-fb-body { padding: 14px; }
  .sh-fb-cat-grid { grid-template-columns: 1fr; }
  .sh-fb-form-grid { grid-template-columns: 1fr; }
  .sh-fb-env-grid { grid-template-columns: 1fr; }
  .sh-fb-flow { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .sh-fb-actions { justify-content: stretch; }
  .sh-fb-actions .sh-fb-btn { flex: 1 1 auto; }
}

@media print {
  .sh-fb-fab,
  .sh-fb-ribbon-actions,
  #sh-fb-dialog {
    display: none !important;
  }
}
`;
    document.head.appendChild(style);
  }

  /* ========================================================================
     Widget State (Purely In-Memory — Zero localStorage Keys)
     ======================================================================== */
  const state = {
    step: 1, // 1 | 2 | 3
    category: null,
    sourceEntry: 'fab',
    draftId: generateUuid(),
    submitting: false,
    triggerEl: null,
    fields: {
      subject_id: '',
      material_id: '',
      section_ref: '',
      page_url: '',
      title: '',
      description: '',
      suggested_fix: '',
      subject_name_custom: '',
      exam_time: '',
      resource_type: '笔记',
      contact_type: 'none',
      contact_value: '',
      credit_opt_in: false,
      credit_name: ''
    },
    files: [], // { localId, file, name, ext, size, normalizedMime, badge, isImage, previewUrl, status, progress, upload_id, error }
    receipt: null
  };

  let dialogEl = null;
  let fabEl = null;

  function revokeAllPreviews() {
    for (const f of state.files) {
      if (f.previewUrl) {
        try { URL.revokeObjectURL(f.previewUrl); } catch (_) {}
        f.previewUrl = null;
      }
    }
  }

  function resetDraft(keepContext) {
    revokeAllPreviews();
    state.step = 1;
    state.category = null;
    state.draftId = generateUuid();
    state.submitting = false;
    state.files = [];
    state.receipt = null;

    const ctx = keepContext ? extractCurrentContext() : { subject_id: '', material_id: '', section_ref: '', page_url: getCurrentPageUrl() };
    const session = global.StudyHubSync && typeof global.StudyHubSync.getSession === 'function'
      ? global.StudyHubSync.getSession()
      : null;

    state.fields = {
      subject_id: ctx.subject_id || '',
      material_id: ctx.material_id || '',
      section_ref: ctx.section_ref || '',
      page_url: ctx.page_url || getCurrentPageUrl(),
      title: '',
      description: '',
      suggested_fix: '',
      subject_name_custom: '',
      exam_time: '',
      resource_type: '笔记',
      contact_type: 'none',
      contact_value: '',
      credit_opt_in: false,
      credit_name: session && session.username ? session.username : ''
    };
  }

  /* ========================================================================
     Dialog Creation & Rendering
     ======================================================================== */
  function getDialogFocusables(container) {
    if (!container) return [];
    const selector = 'a[href], area[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), summary, iframe, [tabindex]:not([tabindex="-1"])';
    const nodes = Array.from(container.querySelectorAll(selector));
    return nodes.filter((el) => {
      if (!el || el.hasAttribute('hidden') || el.getAttribute('aria-hidden') === 'true') return false;
      if (el.classList && el.classList.contains('sh-fb-hp')) return false;
      if (el.closest('[hidden], [aria-hidden="true"]')) return false;
      const closedDetails = el.closest('details:not([open])');
      if (closedDetails && !(el.tagName === 'SUMMARY' && el.parentElement === closedDetails)) return false;
      return isVisible(el);
    });
  }

  function focusDialogDefault() {
    if (!dialogEl || !dialogEl.open) return;
    const body = dialogEl.querySelector('#sh-fb-body');
    const bodyFocusables = getDialogFocusables(body);
    if (bodyFocusables.length) {
      try { bodyFocusables[0].focus({ preventScroll: true }); } catch (_) {}
      return;
    }
    const all = getDialogFocusables(dialogEl);
    if (all.length) {
      try { all[0].focus({ preventScroll: true }); } catch (_) {}
    }
  }

  function ensureDialog() {
    if (dialogEl) return dialogEl;
    const dlg = document.createElement('dialog');
    dlg.id = 'sh-fb-dialog';
    dlg.setAttribute('role', 'dialog');
    dlg.setAttribute('aria-modal', 'true');
    dlg.setAttribute('aria-labelledby', 'sh-fb-dialog-title');
    dlg.innerHTML = `
      <div class="sh-fb-sheet">
        <div class="sh-fb-head">
          <div>
            <div class="sh-fb-eyebrow">FEEDBACK &amp; CONTRIBUTION</div>
            <h2 class="sh-fb-title" id="sh-fb-dialog-title">反馈与投稿</h2>
          </div>
          <button type="button" class="sh-fb-close" id="sh-fb-close-btn" aria-label="关闭反馈窗口">×</button>
        </div>
        <div class="sh-fb-steps" id="sh-fb-steps" aria-label="填写进度"></div>
        <div class="sh-fb-body" id="sh-fb-body"></div>
      </div>
    `;
    document.body.appendChild(dlg);
    dialogEl = dlg;

    dlg.querySelector('#sh-fb-close-btn').addEventListener('click', () => closeModal());
    dlg.addEventListener('click', (e) => {
      if (e.target === dlg) closeModal();
    });
    dlg.addEventListener('cancel', (e) => {
      e.preventDefault();
      closeModal();
    });
    dlg.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        closeModal();
        return;
      }
      if (e.key === 'Tab') {
        const focusables = getDialogFocusables(dlg);
        if (!focusables.length) {
          e.preventDefault();
          return;
        }
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const active = document.activeElement;
        if (e.shiftKey) {
          if (active === first || active === dlg || !dlg.contains(active)) {
            e.preventDefault();
            last.focus();
          }
        } else {
          if (active === last || !dlg.contains(active)) {
            e.preventDefault();
            first.focus();
          }
        }
        e.stopPropagation();
        return;
      }
      e.stopPropagation();
    });

    // Global paste support while dialog is open (step 2 only, files/images only)
    document.addEventListener('paste', handleGlobalPaste);
    return dlg;
  }

  function renderSteps() {
    const el = dialogEl && dialogEl.querySelector('#sh-fb-steps');
    if (!el) return;
    const steps = [
      { n: 1, code: '01', label: '选择类型' },
      { n: 2, code: '02', label: '填写详情' },
      { n: 3, code: '03', label: '提交回执' }
    ];
    el.innerHTML = steps.map((s, idx) => {
      const cls = state.step === s.n ? 'active' : state.step > s.n ? 'done' : '';
      return `${idx > 0 ? '<span class="sh-fb-step-sep" aria-hidden="true">→</span>' : ''}<span class="sh-fb-step ${cls}"${state.step === s.n ? ' aria-current="step"' : ''}><b>${s.code}</b>${s.label}</span>`;
    }).join('');
  }

  function showFormMsg(text, kind) {
    const el = dialogEl && dialogEl.querySelector('#sh-fb-msg');
    if (!el) return;
    if (!text) {
      el.className = 'sh-fb-msg';
      el.textContent = '';
      return;
    }
    el.textContent = text;
    el.className = `sh-fb-msg show ${kind === 'err' ? 'err' : kind === 'ok' ? 'ok' : ''}`;
    el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  function showFileErr(text) {
    const el = dialogEl && dialogEl.querySelector('#sh-fb-file-err');
    if (!el) return;
    if (!text) {
      el.className = 'sh-fb-file-err';
      el.textContent = '';
      return;
    }
    el.textContent = text;
    el.className = 'sh-fb-file-err show';
  }

  function renderDialog() {
    ensureDialog();
    renderSteps();
    const body = dialogEl.querySelector('#sh-fb-body');
    if (!body) return;

    if (state.step === 1) {
      renderStep1(body);
    } else if (state.step === 2) {
      renderStep2(body);
    } else {
      renderStep3(body);
    }
  }

  function renderStep1(body) {
    body.innerHTML = `
      <p class="sh-fb-cat-intro">请选择本次反馈或投稿的类型，我们将按类型为你展开对应表单：</p>
      <div class="sh-fb-cat-grid">
        ${CATEGORIES.map((c) => `
          <button type="button" class="sh-fb-cat-card" data-fb-cat="${c.id}">
            <div class="sh-fb-cat-top">
              <span class="sh-fb-cat-code">${c.code}</span>
              <span class="sh-fb-cat-icon">${c.icon}</span>
              <span class="sh-fb-cat-title">${escHtml(c.title)}</span>
            </div>
            <div class="sh-fb-cat-desc">${escHtml(c.desc)}</div>
          </button>
        `).join('')}
      </div>
    `;

    body.querySelectorAll('[data-fb-cat]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const cat = btn.getAttribute('data-fb-cat');
        state.category = cat;
        state.step = 2;
        state.fields.page_url = getCurrentPageUrl();
        renderDialog();
        focusDialogDefault();
      });
    });
  }

  function buildMaterialOptions(subjectId, includeNewOption, includeBlankOption) {
    const mats = subjectId ? getMaterials().filter((m) => m.subject_id === subjectId) : [];
    const opts = [];
    if (includeBlankOption) {
      opts.push({ id: '', title: subjectId ? '未指定 / 整科通用' : '请先选择学科（可选）' });
    } else {
      opts.push({ id: '', title: subjectId ? '请选择对应资料' : '请先选择学科' });
    }
    for (const m of mats) opts.push({ id: m.id, title: m.title });
    if (includeNewOption && subjectId) {
      opts.push(NEW_MATERIAL_OPTION);
    }
    return opts;
  }

  function captureLiveFieldsFromDom() {
    if (!dialogEl) return;
    const q = (id) => dialogEl.querySelector('#' + id);
    if (q('sh-fb-subject')) state.fields.subject_id = q('sh-fb-subject').value;
    if (q('sh-fb-material')) state.fields.material_id = q('sh-fb-material').value;
    if (q('sh-fb-section')) state.fields.section_ref = q('sh-fb-section').value;
    if (q('sh-fb-title')) state.fields.title = q('sh-fb-title').value;
    if (q('sh-fb-desc')) state.fields.description = q('sh-fb-desc').value;
    if (q('sh-fb-suggested-fix')) state.fields.suggested_fix = q('sh-fb-suggested-fix').value;
    if (q('sh-fb-custom-subj')) state.fields.subject_name_custom = q('sh-fb-custom-subj').value;
    if (q('sh-fb-exam-time')) state.fields.exam_time = q('sh-fb-exam-time').value;
    if (q('sh-fb-contact-val')) state.fields.contact_value = q('sh-fb-contact-val').value;
    if (q('sh-fb-credit-check')) state.fields.credit_opt_in = q('sh-fb-credit-check').checked;
    if (q('sh-fb-credit-name')) state.fields.credit_name = q('sh-fb-credit-name').value;
  }

  function renderStep2(body) {
    const cat = state.category || 'content_error';
    const catObj = CATEGORIES.find((c) => c.id === cat) || CATEGORIES[0];
    const f = state.fields;
    const showQuickPair = state.sourceEntry === 'scene_ribbon' || cat === 'content_error' || cat === 'material_supplement';

    const subjects = getSubjects();
    let dynamicHtml = '';
    if (cat === 'content_error') {
      const matOpts = buildMaterialOptions(f.subject_id, false, true);
      dynamicHtml = `
        <div class="sh-fb-form-grid">
          <div class="sh-fb-field">
            <label for="sh-fb-subject">所属学科（选填）</label>
            <select id="sh-fb-subject" class="sh-fb-select">
              <option value="">未指定 / 选择学科</option>
              ${subjects.map((s) => `<option value="${s.id}" ${f.subject_id === s.id ? 'selected' : ''}>${escHtml(s.name)}</option>`).join('')}
            </select>
          </div>
          <div class="sh-fb-field">
            <label for="sh-fb-material">对应资料（选填）</label>
            <select id="sh-fb-material" class="sh-fb-select">
              ${matOpts.map((m) => `<option value="${m.id}" ${f.material_id === m.id ? 'selected' : ''}>${escHtml(m.title)}</option>`).join('')}
            </select>
          </div>
        </div>
        <div class="sh-fb-field">
          <label for="sh-fb-section">章节 / 题号 / 位置（选填，≤ 120 字）</label>
          <input id="sh-fb-section" class="sh-fb-input" type="text" maxlength="120" placeholder="例如：第 3 章 · 第 12 题 / 公式 5.4" value="${escHtml(f.section_ref)}" />
        </div>
        <div class="sh-fb-field">
          <label for="sh-fb-desc"><span>问题描述<span class="sh-fb-req">*</span></span><span class="sh-fb-char-cnt" id="sh-fb-desc-cnt">${f.description.length} / 3000</span></label>
          <textarea id="sh-fb-desc" class="sh-fb-textarea" maxlength="3000" required placeholder="请描述发现的公式笔误、答案错误、解析不清或排版问题（10–3000 字）">${escHtml(f.description)}</textarea>
        </div>
        <div class="sh-fb-field">
          <label for="sh-fb-suggested-fix">建议修正（选填，≤ 2000 字）</label>
          <textarea id="sh-fb-suggested-fix" class="sh-fb-textarea sm" maxlength="2000" placeholder="可直接写正确公式 / 答案或参考页码">${escHtml(f.suggested_fix)}</textarea>
        </div>
      `;
    } else if (cat === 'material_supplement') {
      const matOpts = buildMaterialOptions(f.subject_id, true, false);
      dynamicHtml = `
        <div class="sh-fb-form-grid">
          <div class="sh-fb-field">
            <label for="sh-fb-subject">补充学科<span class="sh-fb-req">*</span></label>
            <select id="sh-fb-subject" class="sh-fb-select" required>
              <option value="">请选择学科</option>
              ${subjects.map((s) => `<option value="${s.id}" ${f.subject_id === s.id ? 'selected' : ''}>${escHtml(s.name)}</option>`).join('')}
            </select>
          </div>
          <div class="sh-fb-field">
            <label for="sh-fb-material">目标资料<span class="sh-fb-req">*</span></label>
            <select id="sh-fb-material" class="sh-fb-select" required>
              ${matOpts.map((m) => `<option value="${m.id}" ${f.material_id === m.id ? 'selected' : ''}>${escHtml(m.title)}</option>`).join('')}
            </select>
          </div>
        </div>
        <div class="sh-fb-field">
          <label for="sh-fb-desc"><span>补充内容说明<span class="sh-fb-req">*</span></span><span class="sh-fb-char-cnt" id="sh-fb-desc-cnt">${f.description.length} / 3000</span></label>
          <textarea id="sh-fb-desc" class="sh-fb-textarea" maxlength="3000" required placeholder="请说明补充资料的适用章节/范围、题量或来源，也可直接在下方上传附件（10–3000 字）">${escHtml(f.description)}</textarea>
        </div>
      `;
    } else if (cat === 'new_subject') {
      dynamicHtml = `
        <div class="sh-fb-form-grid">
          <div class="sh-fb-field">
            <label for="sh-fb-custom-subj">科目名称<span class="sh-fb-req">*</span></label>
            <input id="sh-fb-custom-subj" class="sh-fb-input" type="text" maxlength="60" required placeholder="如：线性代数 / 概率统计 / 大学物理" value="${escHtml(f.subject_name_custom)}" />
          </div>
          <div class="sh-fb-field">
            <label for="sh-fb-exam-time">考试时间（选填）</label>
            <input id="sh-fb-exam-time" class="sh-fb-input" type="text" maxlength="40" placeholder="如：2026 年 6 月期末" value="${escHtml(f.exam_time)}" />
          </div>
        </div>
        <div class="sh-fb-field">
          <label>资料类型<span class="sh-fb-req">*</span></label>
          <div class="sh-fb-chips" id="sh-fb-res-chips" role="radiogroup" aria-label="资料类型">
            ${RESOURCE_TYPES.map((rt) => `
              <button type="button" class="sh-fb-chip ${f.resource_type === rt ? 'active' : ''}" data-fb-rtype="${rt}" aria-pressed="${f.resource_type === rt}">${rt}</button>
            `).join('')}
          </div>
        </div>
        <div class="sh-fb-field">
          <label for="sh-fb-desc"><span>资料与内容说明<span class="sh-fb-req">*</span></span><span class="sh-fb-char-cnt" id="sh-fb-desc-cnt">${f.description.length} / 3000</span></label>
          <textarea id="sh-fb-desc" class="sh-fb-textarea" maxlength="3000" required placeholder="请介绍该科目重点、希望收录的内容或你准备投稿的资料说明（10–3000 字）">${escHtml(f.description)}</textarea>
        </div>
      `;
    } else if (cat === 'feature_request') {
      dynamicHtml = `
        <div class="sh-fb-field">
          <label for="sh-fb-title">建议标题<span class="sh-fb-req">*</span></label>
          <input id="sh-fb-title" class="sh-fb-input" type="text" maxlength="80" required placeholder="简明概括你的想法（3–80 字）" value="${escHtml(f.title)}" />
        </div>
        <div class="sh-fb-field">
          <label for="sh-fb-desc"><span>使用场景与期望效果<span class="sh-fb-req">*</span></span><span class="sh-fb-char-cnt" id="sh-fb-desc-cnt">${f.description.length} / 3000</span></label>
          <textarea id="sh-fb-desc" class="sh-fb-textarea" maxlength="3000" required placeholder="当前遇到的痛点 + 期望实现的效果（10–3000 字）">${escHtml(f.description)}</textarea>
        </div>
      `;
    } else {
      const env = collectClientMeta(state.sourceEntry);
      const pageUrl = f.page_url || getCurrentPageUrl();
      dynamicHtml = `
        <div class="sh-fb-field">
          <label for="sh-fb-desc"><span>问题描述与复现步骤<span class="sh-fb-req">*</span></span><span class="sh-fb-char-cnt" id="sh-fb-desc-cnt">${f.description.length} / 3000</span></label>
          <textarea id="sh-fb-desc" class="sh-fb-textarea" maxlength="3000" required placeholder="请说明在哪个步骤遇到白屏、按钮失效、同步异常或排版错位（10–3000 字）">${escHtml(f.description)}</textarea>
        </div>
        <div class="sh-fb-env-card" id="sh-fb-env-card" aria-label="自动采集的环境信息">
          <div class="sh-fb-env-head">
            <span>自动采集环境信息（随 Bug 反馈一同提交）</span>
          </div>
          <div class="sh-fb-env-grid">
            <div class="sh-fb-env-full"><span class="sh-fb-env-k">页面 URL：</span>${escHtml(pageUrl)}</div>
            <div><span class="sh-fb-env-k">屏幕分辨率：</span>${escHtml(env.screen)} (DPR ${escHtml(env.dpr)})</div>
            <div><span class="sh-fb-env-k">当前视口：</span>${escHtml(env.viewport)} · 主题 ${escHtml(env.theme)}</div>
            <div class="sh-fb-env-full"><span class="sh-fb-env-k">浏览器 UA：</span>${escHtml(env.ua)}</div>
          </div>
        </div>
      `;
    }

    const contactPlaceholders = {
      qq: '请输入 5–15 位 QQ 号',
      wechat: '请输入微信号（2–64 字符）',
      email: '请输入常用邮箱，如 name@example.com'
    };

    body.innerHTML = `
      <div class="sh-fb-msg" id="sh-fb-msg" role="status"></div>
      <div class="sh-fb-quickbar">
        <div class="sh-fb-quick-tabs">
          ${showQuickPair ? `
            <button type="button" class="sh-fb-qbtn ${cat === 'content_error' ? 'active' : ''}" data-fb-switch="content_error" aria-pressed="${cat === 'content_error'}">内容纠错</button>
            <button type="button" class="sh-fb-qbtn ${cat === 'material_supplement' ? 'active' : ''}" data-fb-switch="material_supplement" aria-pressed="${cat === 'material_supplement'}">补充现有学科</button>
            <button type="button" class="sh-fb-qbtn" data-fb-back="1">更换其他类型</button>
          ` : `
            <span class="sh-fb-cat-code">${catObj.code}</span>
            <strong style="font-size:13.5px;">${escHtml(catObj.title)}</strong>
          `}
        </div>
        ${!showQuickPair ? `<button type="button" class="sh-fb-qbtn" data-fb-back="1">← 更换类型</button>` : ''}
      </div>

      <form id="sh-fb-form" novalidate>
        ${dynamicHtml}

        <!-- Attachments -->
        <div class="sh-fb-field">
          <label>附件上传（选填，最多 5 个 · 单文件 ≤ 20 MB · 总计 ≤ 50 MB）</label>
          <div class="sh-fb-privacy-warn" role="note">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 9v4m0 4h.01M10.3 3.8 1.8 18.5A2 2 0 0 0 3.5 21.5h17a2 2 0 0 0 1.7-3L13.7 3.8a2 2 0 0 0-3.4 0Z"/></svg>
            <span>请勿上传含身份证号、学号、手机号等个人敏感信息的文件。</span>
          </div>
          <div class="sh-fb-dropzone" id="sh-fb-dropzone" tabindex="0" role="button" aria-label="点击选择、拖拽文件或粘贴截图上传">
            <div class="sh-fb-drop-main">点击选择文件 / 拖拽到此 / 按 Ctrl+V 直接粘贴截图</div>
            <div class="sh-fb-drop-sub">支持 PDF、Word、PPT、PNG/JPG/WEBP/GIF（禁 SVG）、ZIP/RAR/7Z</div>
          </div>
          <input type="file" id="sh-fb-file-input" multiple accept="${ACCEPT_ATTR}" style="display:none" />
          <div class="sh-fb-file-err" id="sh-fb-file-err" role="alert"></div>
          <div class="sh-fb-file-list" id="sh-fb-file-list"></div>
        </div>

        <!-- Contact & Anonymity -->
        <div class="sh-fb-field">
          <label>联系方式（选填）</label>
          <div class="sh-fb-chips" id="sh-fb-contact-chips" role="group" aria-label="联系方式类型">
            <button type="button" class="sh-fb-chip ${f.contact_type === 'none' ? 'active' : ''}" data-fb-ctype="none" aria-pressed="${f.contact_type === 'none'}">不填写（匿名提交）</button>
            <button type="button" class="sh-fb-chip ${f.contact_type === 'qq' ? 'active' : ''}" data-fb-ctype="qq" aria-pressed="${f.contact_type === 'qq'}">QQ</button>
            <button type="button" class="sh-fb-chip ${f.contact_type === 'wechat' ? 'active' : ''}" data-fb-ctype="wechat" aria-pressed="${f.contact_type === 'wechat'}">微信</button>
            <button type="button" class="sh-fb-chip ${f.contact_type === 'email' ? 'active' : ''}" data-fb-ctype="email" aria-pressed="${f.contact_type === 'email'}">邮箱</button>
          </div>
          <div id="sh-fb-contact-wrap" style="margin-top:8px;" ${f.contact_type === 'none' ? 'hidden' : ''}>
            <input id="sh-fb-contact-val" class="sh-fb-input" type="text" maxlength="120" placeholder="${escHtml(contactPlaceholders[f.contact_type] || '')}" value="${escHtml(f.contact_value)}" />
          </div>
          <div class="sh-fb-anon-note" id="sh-fb-anon-note" ${f.contact_type !== 'none' ? 'hidden' : ''}>
            匿名提交无法通知处理结果，请妥善保存反馈编号。未登录也可直接提交。
          </div>
        </div>

        <!-- Credit opt-in -->
        <div class="sh-fb-field">
          <label class="sh-fb-credit-row" for="sh-fb-credit-check">
            <input type="checkbox" id="sh-fb-credit-check" ${f.credit_opt_in ? 'checked' : ''} />
            <span>愿意署名感谢</span>
          </label>
          <div id="sh-fb-credit-wrap" ${f.credit_opt_in ? '' : 'hidden'}>
            <input id="sh-fb-credit-name" class="sh-fb-input" type="text" maxlength="30" placeholder="请输入希望展示的署名昵称（1–30 字）" value="${escHtml(f.credit_name)}" />
            <div class="sh-fb-hint">仅用于后续更新说明或二期感谢墙署名，不公开你的联系方式。</div>
          </div>
        </div>

        <!-- Honeypot -->
        <input type="text" name="website" id="sh-fb-hp-website" class="sh-fb-hp" tabindex="-1" autocomplete="off" aria-hidden="true" value="" />

        <div class="sh-fb-actions">
          <button type="button" class="sh-fb-btn" id="sh-fb-cancel-btn">取消</button>
          <button type="submit" class="sh-fb-btn primary" id="sh-fb-submit-btn">提交反馈</button>
        </div>
      </form>
    `;

    bindStep2Events(body);
    renderFileList();
  }

  function bindStep2Events(body) {
    // Quick category switch
    body.querySelectorAll('[data-fb-switch]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (state.submitting) return;
        captureLiveFieldsFromDom();
        state.category = btn.getAttribute('data-fb-switch');
        renderDialog();
      });
    });

    body.querySelectorAll('[data-fb-back]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (state.submitting) return;
        captureLiveFieldsFromDom();
        state.step = 1;
        renderDialog();
        focusDialogDefault();
      });
    });

    // Cascading subject -> material
    const subjSel = body.querySelector('#sh-fb-subject');
    const matSel = body.querySelector('#sh-fb-material');
    if (subjSel && matSel) {
      subjSel.addEventListener('change', () => {
        state.fields.subject_id = subjSel.value;
        const isSupp = state.category === 'material_supplement';
        const opts = buildMaterialOptions(subjSel.value, isSupp, !isSupp);
        matSel.innerHTML = opts.map((m) => `<option value="${m.id}">${escHtml(m.title)}</option>`).join('');
        state.fields.material_id = '';
      });
      matSel.addEventListener('change', () => {
        state.fields.material_id = matSel.value;
      });
    }

    // Live character counter
    const descEl = body.querySelector('#sh-fb-desc');
    const descCnt = body.querySelector('#sh-fb-desc-cnt');
    if (descEl && descCnt) {
      descEl.addEventListener('input', () => {
        state.fields.description = descEl.value;
        descCnt.textContent = `${descEl.value.length} / 3000`;
      });
    }

    // Resource type chips
    body.querySelectorAll('[data-fb-rtype]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.fields.resource_type = btn.getAttribute('data-fb-rtype');
        body.querySelectorAll('[data-fb-rtype]').forEach((b) => {
          const active = b === btn;
          b.classList.toggle('active', active);
          b.setAttribute('aria-pressed', String(active));
        });
      });
    });

    // Contact type chips
    const contactWrap = body.querySelector('#sh-fb-contact-wrap');
    const contactInput = body.querySelector('#sh-fb-contact-val');
    const anonNote = body.querySelector('#sh-fb-anon-note');
    const placeholders = {
      qq: '请输入 5–15 位 QQ 号',
      wechat: '请输入微信号（2–64 字符）',
      email: '请输入常用邮箱，如 name@example.com'
    };
    body.querySelectorAll('[data-fb-ctype]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextType = btn.getAttribute('data-fb-ctype');
        state.fields.contact_type = nextType;
        body.querySelectorAll('[data-fb-ctype]').forEach((b) => {
          const active = b === btn;
          b.classList.toggle('active', active);
          b.setAttribute('aria-pressed', String(active));
        });
        const isNone = nextType === 'none';
        if (contactWrap) contactWrap.hidden = isNone;
        if (anonNote) anonNote.hidden = !isNone;
        if (contactInput && !isNone) {
          contactInput.placeholder = placeholders[nextType] || '';
          contactInput.focus();
        }
      });
    });

    // Credit checkbox
    const creditCheck = body.querySelector('#sh-fb-credit-check');
    const creditWrap = body.querySelector('#sh-fb-credit-wrap');
    const creditInput = body.querySelector('#sh-fb-credit-name');
    if (creditCheck && creditWrap) {
      creditCheck.addEventListener('change', () => {
        state.fields.credit_opt_in = creditCheck.checked;
        creditWrap.hidden = !creditCheck.checked;
        if (creditCheck.checked && creditInput && !creditInput.value.trim()) {
          const s = global.StudyHubSync && typeof global.StudyHubSync.getSession === 'function'
            ? global.StudyHubSync.getSession()
            : null;
          if (s && s.username) {
            creditInput.value = s.username;
            state.fields.credit_name = s.username;
          }
        }
      });
    }

    // Dropzone & file input
    const dropzone = body.querySelector('#sh-fb-dropzone');
    const fileInput = body.querySelector('#sh-fb-file-input');
    if (dropzone && fileInput) {
      dropzone.addEventListener('click', () => {
        if (!state.submitting) fileInput.click();
      });
      dropzone.addEventListener('keydown', (e) => {
        if ((e.key === 'Enter' || e.key === ' ') && !state.submitting) {
          e.preventDefault();
          fileInput.click();
        }
      });
      fileInput.addEventListener('change', () => {
        if (fileInput.files && fileInput.files.length) {
          addFiles(fileInput.files);
          fileInput.value = '';
        }
      });
      ['dragenter', 'dragover'].forEach((evName) => {
        dropzone.addEventListener(evName, (e) => {
          e.preventDefault();
          e.stopPropagation();
          dropzone.classList.add('is-dragover');
        });
      });
      ['dragleave', 'dragend'].forEach((evName) => {
        dropzone.addEventListener(evName, (e) => {
          e.preventDefault();
          e.stopPropagation();
          dropzone.classList.remove('is-dragover');
        });
      });
      dropzone.addEventListener('drop', (e) => {
        e.preventDefault();
        e.stopPropagation();
        dropzone.classList.remove('is-dragover');
        if (state.submitting) return;
        const dtFiles = e.dataTransfer && e.dataTransfer.files;
        if (dtFiles && dtFiles.length) addFiles(dtFiles);
      });
    }

    // Cancel & submit
    body.querySelector('#sh-fb-cancel-btn')?.addEventListener('click', () => closeModal());
    body.querySelector('#sh-fb-form')?.addEventListener('submit', handleFormSubmit);
  }

  function handleGlobalPaste(e) {
    if (!dialogEl || !dialogEl.open || state.step !== 2 || state.submitting) return;
    const cd = e.clipboardData;
    if (!cd) return;

    const pastedFiles = [];
    if (cd.items && cd.items.length) {
      for (let i = 0; i < cd.items.length; i++) {
        const item = cd.items[i];
        if (item.kind === 'file') {
          const f = item.getAsFile();
          if (f) {
            const hasValidName = f.name && f.name.includes('.') && f.name !== 'image.png';
            if (hasValidName) {
              pastedFiles.push(f);
            } else {
              const renamed = new File([f], makePasteFileName(f.type || 'image/png'), {
                type: f.type || 'image/png',
                lastModified: Date.now()
              });
              pastedFiles.push(renamed);
            }
          }
        }
      }
    } else if (cd.files && cd.files.length) {
      for (let i = 0; i < cd.files.length; i++) {
        pastedFiles.push(cd.files[i]);
      }
    }

    // Only intercept when clipboard actually holds files/images; never disrupt plain text paste
    if (pastedFiles.length > 0) {
      e.preventDefault();
      addFiles(pastedFiles);
    }
  }

  function addFiles(fileList) {
    const incoming = Array.from(fileList || []);
    if (!incoming.length) return;
    showFileErr('');

    const errors = [];
    let currentTotal = state.files.reduce((sum, item) => sum + item.size, 0);

    for (const rawFile of incoming) {
      if (state.files.length >= MAX_FILES) {
        errors.push(`单次最多上传 ${MAX_FILES} 个附件，超出部分已忽略`);
        break;
      }
      const checked = validateClientFile(rawFile);
      if (!checked.ok) {
        errors.push(checked.error);
        continue;
      }
      if (currentTotal + checked.size > MAX_TOTAL_BYTES) {
        errors.push(`附件总大小不能超过 50 MB，「${checked.name}」未添加`);
        continue;
      }
      currentTotal += checked.size;
      const previewUrl = checked.isImage ? URL.createObjectURL(rawFile) : null;
      state.files.push({
        localId: generateUuid(),
        file: rawFile,
        name: checked.name,
        ext: checked.ext,
        size: checked.size,
        normalizedMime: checked.normalizedMime,
        badge: checked.badge,
        isImage: checked.isImage,
        previewUrl,
        status: 'pending', // 'pending' | 'uploading' | 'uploaded' | 'error'
        progress: 0,
        upload_id: null,
        signed_url: null,
        signed_mime: null,
        error: ''
      });
    }

    if (errors.length) showFileErr(errors.join('；'));
    renderFileList();
  }

  function renderFileList() {
    const listEl = dialogEl && dialogEl.querySelector('#sh-fb-file-list');
    if (!listEl) return;
    if (!state.files.length) {
      listEl.innerHTML = '';
      return;
    }

    listEl.innerHTML = state.files.map((item) => {
      const thumbHtml = item.isImage && item.previewUrl
        ? `<img class="sh-fb-thumb" src="${escHtml(item.previewUrl)}" alt="${escHtml(item.name)}" />`
        : `<div class="sh-fb-doc-badge">${escHtml(item.badge)}</div>`;

      let statusText = `${formatBytes(item.size)} · 待上传`;
      let statusCls = '';
      if (item.status === 'uploading') {
        statusText = `${formatBytes(item.size)} · 上传中 ${item.progress}%`;
      } else if (item.status === 'uploaded') {
        statusText = `${formatBytes(item.size)} · 已上传 100%`;
        statusCls = 'ok';
      } else if (item.status === 'error') {
        statusText = item.error || '上传失败，请重试或移除';
        statusCls = 'err';
      }

      const showBar = item.status === 'uploading' || item.status === 'uploaded';
      return `
        <div class="sh-fb-file-item" data-fb-file="${item.localId}">
          ${thumbHtml}
          <div class="sh-fb-file-meta">
            <div class="sh-fb-file-name" title="${escHtml(item.name)}">${escHtml(item.name)}</div>
            <div class="sh-fb-file-sub ${statusCls}">${escHtml(statusText)}</div>
            ${showBar ? `<div class="sh-fb-prog-track"><div class="sh-fb-prog-fill" style="width:${item.progress}%"></div></div>` : ''}
          </div>
          <div class="sh-fb-file-actions">
            ${item.status === 'error' ? `<button type="button" class="sh-fb-mini-btn" data-fb-retry="${item.localId}">重试</button>` : ''}
            <button type="button" class="sh-fb-mini-btn danger" data-fb-remove="${item.localId}" ${state.submitting ? 'disabled' : ''}>移除</button>
          </div>
        </div>
      `;
    }).join('');

    listEl.querySelectorAll('[data-fb-remove]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (state.submitting) return;
        const lid = btn.getAttribute('data-fb-remove');
        const idx = state.files.findIndex((f) => f.localId === lid);
        if (idx >= 0) {
          if (state.files[idx].previewUrl) {
            try { URL.revokeObjectURL(state.files[idx].previewUrl); } catch (_) {}
          }
          state.files.splice(idx, 1);
          showFileErr('');
          renderFileList();
        }
      });
    });

    listEl.querySelectorAll('[data-fb-retry]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        if (state.submitting) return;
        const lid = btn.getAttribute('data-fb-retry');
        const target = state.files.find((f) => f.localId === lid);
        if (!target) return;
        try {
          await uploadSingleFile(target);
        } catch (_) {}
      });
    });
  }

  function updateFileProgressDom(item) {
    if (!dialogEl) return;
    const row = dialogEl.querySelector(`[data-fb-file="${item.localId}"]`);
    if (!row) return;
    const sub = row.querySelector('.sh-fb-file-sub');
    const fill = row.querySelector('.sh-fb-prog-fill');
    if (sub && item.status === 'uploading') {
      sub.textContent = `${formatBytes(item.size)} · 上传中 ${item.progress}%`;
    }
    if (fill) {
      fill.style.width = `${item.progress}%`;
    }
  }

  function xhrUploadBinary(signedUrl, file, contentType, onProgress) {
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('PUT', signedUrl, true);
      if (contentType) {
        xhr.setRequestHeader('Content-Type', contentType);
      }
      if (xhr.upload && typeof onProgress === 'function') {
        xhr.upload.onprogress = (ev) => {
          if (ev.lengthComputable && ev.total > 0) {
            const pct = Math.min(99, Math.max(1, Math.round((ev.loaded / ev.total) * 100)));
            onProgress(pct);
          }
        };
      }
      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) {
          if (typeof onProgress === 'function') onProgress(100);
          resolve();
        } else {
          const err = new Error(`附件直传失败（HTTP ${xhr.status}）`);
          err.status = xhr.status;
          reject(err);
        }
      };
      xhr.onerror = () => reject(new Error('附件直传网络中断，请点击重试'));
      xhr.onabort = () => reject(new Error('附件上传已取消'));
      xhr.ontimeout = () => reject(new Error('附件上传超时，请稍后重试'));
      xhr.timeout = 120000;
      xhr.send(file);
    });
  }

  async function uploadSingleFile(item) {
    const sync = global.StudyHubSync;
    if (!sync || typeof sync.requestFeedbackUploadUrl !== 'function') {
      throw new Error('反馈上传服务尚未就绪，请刷新页面后重试');
    }

    const requestAndCacheSignedUrl = async () => {
      const signed = await sync.requestFeedbackUploadUrl({
        draft_id: state.draftId,
        file_name: item.name,
        file_size: item.size,
        mime_type: item.normalizedMime
      });
      if (!signed || !signed.signed_url || !signed.upload_id) {
        throw new Error('未能获取有效的附件上传链接');
      }
      item.upload_id = signed.upload_id;
      item.signed_url = signed.signed_url;
      item.signed_mime = signed.normalized_mime || item.normalizedMime;
    };

    const clearCachedSignature = () => {
      item.upload_id = null;
      item.signed_url = null;
      item.signed_mime = null;
    };

    item.status = 'uploading';
    item.progress = 2;
    item.error = '';
    renderFileList();

    try {
      const reusedCached = Boolean(item.signed_url && item.upload_id);
      if (!reusedCached) {
        await requestAndCacheSignedUrl();
      }

      try {
        await xhrUploadBinary(
          item.signed_url,
          item.file,
          item.signed_mime || item.normalizedMime,
          (pct) => {
            item.progress = pct;
            updateFileProgressDom(item);
          }
        );
      } catch (uploadErr) {
        const isSignatureExpired = Boolean(uploadErr && (uploadErr.status === 400 || uploadErr.status === 403));
        if (isSignatureExpired) {
          clearCachedSignature();
          if (reusedCached) {
            item.progress = 2;
            updateFileProgressDom(item);
            await requestAndCacheSignedUrl();
            await xhrUploadBinary(
              item.signed_url,
              item.file,
              item.signed_mime || item.normalizedMime,
              (pct) => {
                item.progress = pct;
                updateFileProgressDom(item);
              }
            );
          } else {
            throw uploadErr;
          }
        } else {
          throw uploadErr;
        }
      }

      item.status = 'uploaded';
      item.progress = 100;
      renderFileList();
      return item.upload_id;
    } catch (err) {
      if (err && (err.status === 400 || err.status === 403)) {
        clearCachedSignature();
      }
      item.status = 'error';
      item.error = (err && err.message) || '上传失败，请重试';
      renderFileList();
      throw err;
    }
  }

  async function handleFormSubmit(e) {
    e.preventDefault();
    if (state.submitting) return;
    captureLiveFieldsFromDom();
    showFormMsg('', '');
    showFileErr('');

    const sync = global.StudyHubSync;
    if (!sync || typeof sync.submitFeedback !== 'function') {
      showFormMsg('反馈服务尚未加载，请刷新页面后重试', 'err');
      return;
    }

    const cat = state.category;
    const f = state.fields;
    const desc = String(f.description || '').trim();
    if (desc.length < 10 || desc.length > 3000) {
      showFormMsg('请填写 10–3000 字的详细说明', 'err');
      dialogEl.querySelector('#sh-fb-desc')?.focus();
      return;
    }

    const extraFields = {};
    let subjectId = f.subject_id || null;
    let subjectName = subjectId ? getSubjectName(subjectId) : null;
    let materialId = f.material_id || null;
    let materialObj = materialId ? getMaterialById(materialId) : null;
    let materialTitle = materialObj ? materialObj.title : null;
    let sectionRef = null;
    let title = null;

    if (cat === 'content_error') {
      sectionRef = String(f.section_ref || '').trim() || null;
      if (sectionRef && sectionRef.length > 120) {
        showFormMsg('章节 / 位置说明不能超过 120 字', 'err');
        return;
      }
      const fix = String(f.suggested_fix || '').trim();
      if (fix.length > 2000) {
        showFormMsg('建议修正不能超过 2000 字', 'err');
        return;
      }
      if (fix) extraFields.suggested_fix = fix;
    } else if (cat === 'material_supplement') {
      if (!subjectId) {
        showFormMsg('请选择要补充的学科', 'err');
        dialogEl.querySelector('#sh-fb-subject')?.focus();
        return;
      }
      if (!materialId) {
        showFormMsg('请选择对应资料或「该学科新增整份资料 / 通用补充」', 'err');
        dialogEl.querySelector('#sh-fb-material')?.focus();
        return;
      }
    } else if (cat === 'new_subject') {
      const customSubj = String(f.subject_name_custom || '').trim();
      if (customSubj.length < 2 || customSubj.length > 60) {
        showFormMsg('请填写 2–60 字的科目名称', 'err');
        dialogEl.querySelector('#sh-fb-custom-subj')?.focus();
        return;
      }
      const examTime = String(f.exam_time || '').trim();
      if (examTime.length > 40) {
        showFormMsg('考试时间不能超过 40 字', 'err');
        return;
      }
      if (!RESOURCE_TYPES.includes(f.resource_type)) {
        showFormMsg('请选择资料类型', 'err');
        return;
      }
      extraFields.subject_name_custom = customSubj;
      if (examTime) extraFields.exam_time = examTime;
      extraFields.resource_type = f.resource_type;
      subjectId = null;
      materialId = null;
      materialTitle = null;
      subjectName = customSubj;
    } else if (cat === 'feature_request') {
      title = String(f.title || '').trim();
      if (title.length < 3 || title.length > 80) {
        showFormMsg('请填写 3–80 字的建议标题', 'err');
        dialogEl.querySelector('#sh-fb-title')?.focus();
        return;
      }
      subjectId = null;
      subjectName = null;
      materialId = null;
      materialTitle = null;
    } else if (cat === 'bug_report') {
      // Keep current page context if detected, optional
    }

    // Contact validation
    let contactType = null;
    let contactValue = null;
    if (f.contact_type && f.contact_type !== 'none') {
      contactType = f.contact_type;
      contactValue = String(f.contact_value || '').trim();
      if (!contactValue) {
        showFormMsg('请填写联系方式，或切换为「不填写（匿名提交）」', 'err');
        dialogEl.querySelector('#sh-fb-contact-val')?.focus();
        return;
      }
      if (contactType === 'qq' && !QQ_RE.test(contactValue)) {
        showFormMsg('QQ 号需为 5–15 位纯数字', 'err');
        dialogEl.querySelector('#sh-fb-contact-val')?.focus();
        return;
      }
      if (contactType === 'wechat' && (contactValue.length < 2 || contactValue.length > 64)) {
        showFormMsg('微信号长度需在 2–64 字符之间', 'err');
        dialogEl.querySelector('#sh-fb-contact-val')?.focus();
        return;
      }
      if (contactType === 'email' && (contactValue.length > 120 || !EMAIL_RE.test(contactValue))) {
        showFormMsg('请输入有效的联系邮箱地址', 'err');
        dialogEl.querySelector('#sh-fb-contact-val')?.focus();
        return;
      }
    }

    // Credit validation
    const creditOptIn = Boolean(f.credit_opt_in);
    let creditName = null;
    if (creditOptIn) {
      creditName = String(f.credit_name || '').trim();
      if (creditName.length < 1 || creditName.length > 30) {
        showFormMsg('勾选愿意署名感谢后，请填写 1–30 字的署名昵称', 'err');
        dialogEl.querySelector('#sh-fb-credit-name')?.focus();
        return;
      }
    }

    const hpVal = (dialogEl.querySelector('#sh-fb-hp-website') || {}).value || '';
    const submitBtn = dialogEl.querySelector('#sh-fb-submit-btn');

    state.submitting = true;
    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.textContent = state.files.length ? '正在上传附件…' : '正在提交…';
    }
    renderFileList();

    try {
      // Step A: Upload pending attachments sequentially via XHR PUT
      const uploadIds = [];
      for (const item of state.files) {
        if (item.status === 'uploaded' && item.upload_id) {
          uploadIds.push(item.upload_id);
        } else {
          const uid = await uploadSingleFile(item);
          uploadIds.push(uid);
        }
      }

      if (submitBtn) submitBtn.textContent = '正在保存反馈…';

      // Step B: Submit feedback record
      const payload = {
        category: cat,
        subject_id: subjectId,
        subject_name: subjectName,
        material_id: materialId,
        material_title: materialTitle,
        section_ref: sectionRef,
        page_url: f.page_url || getCurrentPageUrl(),
        title,
        description: desc,
        extra_fields: extraFields,
        contact_type: contactType || 'none',
        contact_value: contactValue,
        credit_opt_in: creditOptIn,
        credit_name: creditName,
        draft_id: state.draftId,
        upload_ids: uploadIds,
        client_meta: collectClientMeta(state.sourceEntry),
        website: hpVal
      };

      const res = await sync.submitFeedback(payload);
      state.receipt = {
        tracking_code: res.tracking_code || '',
        status: res.status || 'received',
        created_at: res.created_at || new Date().toISOString(),
        is_anonymous: !contactValue
      };
      state.step = 3;
      state.submitting = false;
      revokeAllPreviews();
      renderDialog();
      focusDialogDefault();
    } catch (err) {
      state.submitting = false;
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = '提交反馈';
      }
      renderFileList();
      showFormMsg((err && err.message) || '提交失败，请稍后重试', 'err');
    }
  }

  function renderStep3(body) {
    const r = state.receipt || { tracking_code: '—', is_anonymous: true };
    body.innerHTML = `
      <div class="sh-fb-receipt">
        <div class="sh-fb-msg" id="sh-fb-msg" role="status"></div>
        <div class="sh-fb-receipt-box">
          <div class="sh-fb-receipt-label">提交成功 · 唯一反馈编号</div>
          <div class="sh-fb-code-row">
            <code class="sh-fb-code-val" id="sh-fb-receipt-code">${escHtml(r.tracking_code)}</code>
            <button type="button" class="sh-fb-btn primary" id="sh-fb-copy-code">一键复制编号</button>
          </div>
          ${r.is_anonymous ? `
            <div class="sh-fb-anon-note" style="margin-top:10px;">
              你选择了匿名提交，无法通过联系方式通知处理结果，请立即复制或截图保存上方编号。
            </div>
          ` : `
            <div class="sh-fb-hint" style="margin-top:8px;">站长核对并在采纳/上线后，将按你预留的联系方式同步结果。</div>
          `}
        </div>

        <div style="font-size:12.5px;font-weight:700;color:var(--fb-text);">处理进度流转说明</div>
        <div class="sh-fb-flow" aria-label="4 阶段处理流程">
          <div class="sh-fb-flow-item current"><b>01</b>已收到（当前）</div>
          <div class="sh-fb-flow-item"><b>02</b>评估中</div>
          <div class="sh-fb-flow-item"><b>03</b>已采纳</div>
          <div class="sh-fb-flow-item"><b>04</b>已上线</div>
        </div>
        <div class="sh-fb-hint">站长会在管理后台收件箱逐条核对处理，感谢你帮助 StudyHub 越来越完善。</div>

        <div class="sh-fb-actions">
          <button type="button" class="sh-fb-btn" id="sh-fb-submit-another">继续提交一条</button>
          <button type="button" class="sh-fb-btn primary" id="sh-fb-done-btn">完成并返回学习</button>
        </div>
      </div>
    `;

    body.querySelector('#sh-fb-copy-code')?.addEventListener('click', async () => {
      const code = r.tracking_code || '';
      let copied = false;
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          await navigator.clipboard.writeText(code);
          copied = true;
        }
      } catch (_) {}
      if (!copied) {
        const ta = document.createElement('textarea');
        ta.value = code;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        try { copied = document.execCommand('copy'); } catch (_) {}
        ta.remove();
      }
      showFormMsg(copied ? `已复制编号 ${code} 到剪贴板。` : '请手动选中上方编号复制。', 'ok');
    });

    body.querySelector('#sh-fb-submit-another')?.addEventListener('click', () => {
      resetDraft(true);
      renderDialog();
    });

    body.querySelector('#sh-fb-done-btn')?.addEventListener('click', () => closeModal());
  }

  /* ========================================================================
     Public Open / Close Controls
     ======================================================================== */
  function openModal(opts) {
    const o = opts && typeof opts === 'object' ? opts : {};
    if (!(dialogEl && dialogEl.open)) {
      state.triggerEl = o.triggerEl || document.activeElement;
    }
    resetDraft(true);
    state.sourceEntry = o.sourceEntry || 'fab';

    if (o.category) {
      state.category = o.category;
      state.step = 2;
    } else {
      state.step = 1;
    }

    if (o.context) {
      if (o.context.subject_id) state.fields.subject_id = o.context.subject_id;
      if (o.context.material_id) state.fields.material_id = o.context.material_id;
      if (o.context.section_ref) state.fields.section_ref = o.context.section_ref;
      if (o.context.page_url) state.fields.page_url = o.context.page_url;
    }

    ensureDialog();
    renderDialog();
    if (!dialogEl.open) dialogEl.showModal();
    focusDialogDefault();
  }

  function closeModal() {
    if (dialogEl && dialogEl.open) {
      dialogEl.close();
    }
    revokeAllPreviews();
    const target = (state.triggerEl && state.triggerEl.isConnected && isVisible(state.triggerEl))
      ? state.triggerEl
      : fabEl;
    if (target && typeof target.focus === 'function') {
      try { target.focus({ preventScroll: true }); } catch (_) {}
    }
    state.triggerEl = null;
  }

  /* ========================================================================
     Mount FAB, Scene Ribbon Shortcut, and AudioDock Avoidance Observer
     ======================================================================== */
  function mountFab() {
    if (document.getElementById('sh-fb-fab')) return;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.id = 'sh-fb-fab';
    btn.className = 'sh-fb-fab';
    btn.setAttribute('aria-label', '反馈与投稿');
    btn.setAttribute('aria-haspopup', 'dialog');
    btn.setAttribute('aria-controls', 'sh-fb-dialog');
    btn.innerHTML = `
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2zM8 9h8M8 13h5"/></svg>
      <span class="sh-fb-fab-full">反馈 / 投稿</span>
      <span class="sh-fb-fab-short">反馈</span>
    `;
    btn.addEventListener('click', () => {
      openModal({ sourceEntry: 'fab', triggerEl: btn });
    });
    document.body.appendChild(btn);
    fabEl = btn;
    setupAudioDockAvoidance();
    setupQuizViewAvoidance();
  }

  function setupQuizViewAvoidance() {
    if (!fabEl) return;
    const quizView = document.getElementById('view-quiz');
    const syncQuizAvoid = () => {
      if (!fabEl) return;
      const byView = Boolean(quizView && quizView.classList.contains('active'));
      const byAttr = document.body && document.body.getAttribute('data-sh-quiz-active') === '1';
      fabEl.classList.toggle('sh-fb-fab--quiz-avoid', byView || byAttr);
    };

    syncQuizAvoid();
    if (typeof MutationObserver !== 'undefined') {
      const obs = new MutationObserver(syncQuizAvoid);
      if (quizView) {
        obs.observe(quizView, { attributes: true, attributeFilter: ['class', 'style'] });
      }
      if (document.body) {
        obs.observe(document.body, { attributes: true, attributeFilter: ['data-sh-quiz-active'] });
      }
    }
    global.addEventListener('studyhub:quiz-state', syncQuizAvoid);
    global.addEventListener('resize', syncQuizAvoid);
  }

  function setupAudioDockAvoidance() {
    const dock = document.getElementById('audioDock');
    if (!dock || !fabEl) return;

    const syncDockOffset = () => {
      if (!fabEl) return;
      const isOpen = dock.classList.contains('open');
      if (isOpen) {
        const h = dock.offsetHeight || 74;
        const lift = Math.max(96, h + 22);
        fabEl.style.setProperty('--sh-fb-lift', `${lift}px`);
        fabEl.classList.add('sh-fb-fab--lifted');
      } else {
        fabEl.classList.remove('sh-fb-fab--lifted');
        fabEl.style.removeProperty('--sh-fb-lift');
      }
    };

    syncDockOffset();
    if (typeof MutationObserver !== 'undefined') {
      const obs = new MutationObserver(syncDockOffset);
      obs.observe(dock, { attributes: true, attributeFilter: ['class', 'style'] });
    }
    global.addEventListener('resize', syncDockOffset);
  }

  function mountSceneRibbonShortcut() {
    const mat = detectCurrentMaterial();
    if (!mat) return;
    const inner = document.querySelector('.scene-ribbon-inner');
    if (!inner || inner.querySelector('.sh-fb-ribbon-actions')) return;

    inner.classList.add('sh-fb-has-ribbon-btn');
    const wrap = document.createElement('div');
    wrap.className = 'sh-fb-ribbon-actions';

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'sh-fb-ribbon-btn';
    btn.id = 'sh-fb-ribbon-btn';
    btn.setAttribute('aria-haspopup', 'dialog');
    btn.setAttribute('aria-controls', 'sh-fb-dialog');
    btn.innerHTML = `
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>
      <span>纠错 / 补充这份</span>
    `;
    btn.addEventListener('click', () => {
      const ctx = extractCurrentContext();
      openModal({
        category: 'content_error',
        sourceEntry: 'scene_ribbon',
        context: ctx,
        triggerEl: btn
      });
    });

    wrap.appendChild(btn);
    inner.appendChild(wrap);
  }

  function initWidget() {
    injectStyles();
    mountFab();
    mountSceneRibbonShortcut();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initWidget);
  } else {
    initWidget();
  }

  global.StudyHubFeedback = {
    open: openModal,
    close: closeModal,
    extractCurrentContext,
    catalog: {
      get subjects() { return getSubjects(); },
      get materials() { return getMaterials(); },
      get source() { return resolveCatalog().source; }
    }
  };
})(window);
