// ============================================================================
// StudyHub Feedback & Contribution Submissions Edge Function
// Pure Deno Web Standard APIs (Zero External Dependencies):
//   Deno.serve, Deno.env.get, fetch, Web Crypto (crypto.subtle / getRandomValues)
//
// Actions (POST /functions/v1/feedback-submissions):
//   - create_upload_url      (public, optional Bearer JWT)
//   - submit                 (public, optional Bearer JWT)
//   - admin_list             (authenticated studyhub_admins only)
//   - admin_update           (authenticated studyhub_admins only)
//   - admin_sign_attachment  (authenticated studyhub_admins only)
//   - admin_cleanup_orphans  (authenticated studyhub_admins only)
// ============================================================================

declare const Deno:
  | {
      env: { get(key: string): string | undefined };
      serve(handler: (req: Request) => Response | Promise<Response>): void;
    }
  | undefined;

declare const EdgeRuntime:
  | {
      waitUntil(promise: Promise<unknown>): void;
    }
  | undefined;

export interface FeedbackEnv {
  supabaseUrl: string;
  serviceRoleKey: string;
  anonKey?: string;
  brevoApiKey?: string;
  brevoSenderEmail?: string;
  brevoSenderName?: string;
  adminNotifyEmail?: string;
  feedbackIpPepper?: string;
  siteUrl?: string;
}

export interface FeedbackDeps {
  env?: FeedbackEnv;
  fetchImpl?: typeof fetch;
  now?: () => number;
  waitUntil?: (promise: Promise<unknown>) => void;
}

interface VerifiedUser {
  id: string;
  email: string;
  username: string;
}

export interface UploadRow {
  id: string;
  draft_id: string;
  storage_path: string;
  original_name: string;
  mime_type: string;
  ext: string;
  file_size: number;
  feedback_id: string | null;
  user_id: string | null;
  request_ip_hash: string | null;
  created_at: string;
}

export interface FeedbackAttachment {
  upload_id: string;
  path: string;
  name: string;
  size: number;
  mime: string;
  ext: string;
}

export const FEEDBACK_BUCKET = 'studyhub-feedback';
export const MAX_FILES_PER_SUBMISSION = 5;
export const MAX_SINGLE_FILE_BYTES = 20 * 1024 * 1024; // 20 MB (20,971,520)
export const MAX_TOTAL_FILE_BYTES = 50 * 1024 * 1024; // 50 MB (52,428,800)
export const SIGNED_URL_TTL_SEC = 300; // 5 minutes
export const ORPHAN_AGE_MS = 24 * 60 * 60 * 1000;
export const BREVO_HOURLY_NOTIFY_CAP = 20;
export const BREVO_TIMEOUT_MS = 4000;
export const GENTLE_ORPHAN_CLEANUP_LIMIT = 5;

const SUBMIT_IP_LIMIT_1M = 2;
const SUBMIT_IP_LIMIT_1H = 8;
const SUBMIT_IP_LIMIT_24H = 20;
const SUBMIT_USER_LIMIT_1H = 10;
const SUBMIT_USER_LIMIT_24H = 25;

const UPLOAD_IP_LIMIT_1M = 10;
const UPLOAD_IP_LIMIT_1H = 30;
const UPLOAD_IP_LIMIT_24H = 60;

export const VALID_CATEGORIES = [
  'content_error',
  'material_supplement',
  'new_subject',
  'feature_request',
  'bug_report',
] as const;
export type FeedbackCategory = (typeof VALID_CATEGORIES)[number];

export const VALID_STATUSES = ['received', 'reviewing', 'accepted', 'published'] as const;
export type FeedbackStatus = (typeof VALID_STATUSES)[number];

export const VALID_CONTACT_TYPES = ['qq', 'wechat', 'email'] as const;
export type ContactType = (typeof VALID_CONTACT_TYPES)[number];

export const VALID_RESOURCE_TYPES = ['笔记', '真题', '公式', '题库', '其他'] as const;

const CATEGORY_LABELS: Record<FeedbackCategory, string> = {
  content_error: '内容纠错',
  material_supplement: '补充现有学科',
  new_subject: '未收录科目投稿',
  feature_request: '功能建议',
  bug_report: 'Bug 反馈',
};

const KNOWN_SUBJECTS: Record<string, string> = {
  gaoshu: '高等数学',
  clang: 'C语言',
  xigai: '习概',
  'academic-english': '学术英语',
};

const KNOWN_MATERIALS: Record<string, { subject_id: string; title: string }> = {
  'gaoshu-formulas': { subject_id: 'gaoshu', title: '第 1–5 章公式速记手册' },
  'gaoshu-series-course': { subject_id: 'gaoshu', title: '5.4–5.6 幂级数与傅里叶级数系统课' },
  'gaoshu-past-exams': { subject_id: 'gaoshu', title: '东北大学高数历届期末真题刷题库' },
  'clang-ch6-8-tutorial': { subject_id: 'clang', title: 'C 语言第 6–8 章数组指针结构体微课' },
  'clang-past-exams': { subject_id: 'clang', title: 'C 语言期末历年真题刷题库' },
  'xigai-quiz-728': { subject_id: 'xigai', title: '习概 728 题智能刷题库' },
  'academic-english-vocab': { subject_id: 'academic-english', title: '新时代大学生学术英语 904 词精背' },
  __new_material__: { subject_id: '', title: '该学科新增整份资料 / 通用补充' },
};

export interface AllowedFileSpec {
  readonly mimes: readonly string[];
  readonly canonicalMime: string;
  readonly allowOctetStreamFallback?: boolean;
  readonly previewable?: boolean;
}

export const ALLOWED_FILE_SPECS: Record<string, AllowedFileSpec> = {
  pdf: {
    mimes: ['application/pdf'],
    canonicalMime: 'application/pdf',
    previewable: true,
  },
  doc: {
    mimes: ['application/msword'],
    canonicalMime: 'application/msword',
  },
  docx: {
    mimes: ['application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
    canonicalMime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  },
  ppt: {
    mimes: ['application/vnd.ms-powerpoint'],
    canonicalMime: 'application/vnd.ms-powerpoint',
  },
  pptx: {
    mimes: ['application/vnd.openxmlformats-officedocument.presentationml.presentation'],
    canonicalMime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  },
  png: {
    mimes: ['image/png'],
    canonicalMime: 'image/png',
    previewable: true,
  },
  jpg: {
    mimes: ['image/jpeg'],
    canonicalMime: 'image/jpeg',
    previewable: true,
  },
  jpeg: {
    mimes: ['image/jpeg'],
    canonicalMime: 'image/jpeg',
    previewable: true,
  },
  webp: {
    mimes: ['image/webp'],
    canonicalMime: 'image/webp',
    previewable: true,
  },
  gif: {
    mimes: ['image/gif'],
    canonicalMime: 'image/gif',
    previewable: true,
  },
  zip: {
    mimes: ['application/zip', 'application/x-zip-compressed'],
    canonicalMime: 'application/zip',
    allowOctetStreamFallback: true,
  },
  rar: {
    mimes: ['application/vnd.rar', 'application/x-rar-compressed'],
    canonicalMime: 'application/vnd.rar',
    allowOctetStreamFallback: true,
  },
  '7z': {
    mimes: ['application/x-7z-compressed'],
    canonicalMime: 'application/x-7z-compressed',
    allowOctetStreamFallback: true,
  },
};

const TRACKING_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const STORAGE_PATH_RE =
  /^\d{4}\/(0[1-9]|1[0-2])\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(pdf|docx?|pptx?|png|jpe?g|webp|gif|zip|rar|7z)$/i;
const QQ_RE = /^\d{5,15}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const SAFE_ID_RE = /^[a-z0-9_-]{1,64}$/i;

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Content-Type': 'application/json; charset=utf-8',
};

function jsonResponse(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: CORS_HEADERS });
}

function errorResponse(error: string, status: number, code?: string): Response {
  const payload: Record<string, unknown> = { ok: false, error };
  if (code) payload.code = code;
  return jsonResponse(payload, status);
}

function readEnv(override?: FeedbackEnv): FeedbackEnv {
  if (override) {
    return {
      ...override,
      supabaseUrl: override.supabaseUrl.replace(/\/+$/, ''),
    };
  }
  const get = (k: string): string => (typeof Deno !== 'undefined' ? Deno.env.get(k) || '' : '');
  return {
    supabaseUrl: get('SUPABASE_URL').replace(/\/+$/, ''),
    serviceRoleKey: get('SUPABASE_SERVICE_ROLE_KEY'),
    anonKey: get('SUPABASE_ANON_KEY') || undefined,
    brevoApiKey: get('BREVO_API_KEY') || undefined,
    brevoSenderEmail: get('BREVO_SENDER_EMAIL') || undefined,
    brevoSenderName: get('BREVO_SENDER_NAME') || undefined,
    adminNotifyEmail: get('ADMIN_NOTIFY_EMAIL') || undefined,
    feedbackIpPepper: get('FEEDBACK_IP_PEPPER') || get('EMAIL_CODE_PEPPER') || undefined,
    siteUrl: get('SITE_URL') || get('STUDYHUB_SITE_URL') || undefined,
  };
}

export function parseSender(
  rawSenderEmail?: string,
  rawSenderName?: string
): { name: string; email: string } | null {
  const raw = String(rawSenderEmail ?? '').trim();
  if (!raw) return null;
  const fallbackName = String(rawSenderName ?? '').trim() || 'StudyHub';
  const bracketMatch = raw.match(/^(.+?)\s*<([^<>\s]+@[^<>\s]+)>$/);
  if (bracketMatch) {
    const parsedName = bracketMatch[1].trim().replace(/^["']|["']$/g, '').trim() || fallbackName;
    const parsedEmail = bracketMatch[2].trim().toLowerCase();
    if (!EMAIL_RE.test(parsedEmail)) return null;
    return { name: parsedName, email: parsedEmail };
  }
  const plainEmail = raw.toLowerCase();
  if (!EMAIL_RE.test(plainEmail)) return null;
  return { name: fallbackName, email: plainEmail };
}

export async function hmacSha256Hex(secret: string, message: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(message));
  return Array.from(new Uint8Array(sig), (b) => b.toString(16).padStart(2, '0')).join('');
}

function randomInt(maxExclusive: number): number {
  const limit = Math.floor(0x100000000 / maxExclusive) * maxExclusive;
  const buf = new Uint32Array(1);
  while (true) {
    crypto.getRandomValues(buf);
    if (buf[0] < limit) return buf[0] % maxExclusive;
  }
}

export function getBeijingDateParts(nowMs: number): { year: string; month: string; day: string } {
  // Asia/Shanghai is fixed UTC+8 with no DST.
  const d = new Date(nowMs + 8 * 60 * 60 * 1000);
  const year = String(d.getUTCFullYear());
  const month = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return { year, month, day };
}

export function generateTrackingCode(nowMs: number): string {
  const { year, month, day } = getBeijingDateParts(nowMs);
  let suffix = '';
  for (let i = 0; i < 4; i++) {
    suffix += TRACKING_ALPHABET[randomInt(TRACKING_ALPHABET.length)];
  }
  return `SH-${year}${month}${day}-${suffix}`;
}

export function extractClientIp(req: Request): string | null {
  const cfIp = req.headers.get('cf-connecting-ip');
  if (cfIp && cfIp.trim()) return cfIp.trim();
  const xff = req.headers.get('x-forwarded-for');
  if (xff && xff.trim()) {
    const first = xff.split(',')[0].trim();
    if (first) return first;
  }
  const realIp = req.headers.get('x-real-ip');
  if (realIp && realIp.trim()) return realIp.trim();
  return null;
}

function getBearerToken(req: Request): string | null {
  const auth = req.headers.get('authorization') || req.headers.get('Authorization') || '';
  const match = auth.match(/^Bearer\s+(.+)$/i);
  return match && match[1] ? match[1].trim() : null;
}

function stripControlChars(s: string): string {
  return s.replace(/[\u0000-\u001F\u007F]/g, '');
}

function stripMultilineControlChars(s: string): string {
  return s.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '');
}

export function validateAndNormalizeAttachmentInput(
  rawFileName: unknown,
  rawFileSize: unknown,
  rawMimeType: unknown
):
  | { ok: true; originalName: string; ext: string; normalizedMime: string; fileSize: number }
  | { ok: false; error: string; code: string } {
  if (typeof rawFileName !== 'string') {
    return { ok: false, error: '文件名缺失或格式无效', code: 'INVALID_FILE_NAME' };
  }
  if (/[\u0000-\u001F\u007F]/.test(rawFileName)) {
    return { ok: false, error: '文件名包含非法控制字符', code: 'INVALID_FILE_NAME' };
  }
  if (rawFileName.includes('/') || rawFileName.includes('\\') || rawFileName.includes('..')) {
    return { ok: false, error: '文件名不能包含路径分隔符或路径穿越字符', code: 'INVALID_FILE_PATH' };
  }

  const trimmedName = rawFileName.trim();
  if (!trimmedName || trimmedName.length > 180) {
    return { ok: false, error: '文件名长度需在 1–180 字符之间', code: 'INVALID_FILE_NAME' };
  }

  const lastDot = trimmedName.lastIndexOf('.');
  if (lastDot <= 0 || lastDot === trimmedName.length - 1) {
    return { ok: false, error: '文件缺少有效扩展名', code: 'INVALID_FILE_TYPE' };
  }
  const ext = trimmedName.slice(lastDot + 1).toLowerCase();
  const spec = ALLOWED_FILE_SPECS[ext];
  if (!spec) {
    return {
      ok: false,
      error: `不支持的文件类型（.${ext}），仅允许 PDF、Word、PPT、常见图片（不含 SVG）及 ZIP/RAR/7Z 压缩包`,
      code: 'DISALLOWED_FILE_TYPE',
    };
  }

  const rawMime = typeof rawMimeType === 'string' ? rawMimeType.trim().toLowerCase().split(';')[0].trim() : '';
  let normalizedMime = '';
  if (rawMime && spec.mimes.includes(rawMime)) {
    normalizedMime = rawMime;
  } else if (spec.allowOctetStreamFallback && (!rawMime || rawMime === 'application/octet-stream')) {
    normalizedMime = spec.canonicalMime;
  } else {
    return {
      ok: false,
      error: `文件 MIME 类型（${rawMime || '空'}）与扩展名（.${ext}）不匹配或不在安全白名单内`,
      code: 'DISALLOWED_MIME_TYPE',
    };
  }

  const fileSize = typeof rawFileSize === 'number' ? rawFileSize : Number(rawFileSize);
  if (!Number.isFinite(fileSize) || !Number.isInteger(fileSize) || fileSize <= 0) {
    return { ok: false, error: '文件大小无效', code: 'INVALID_FILE_SIZE' };
  }
  if (fileSize > MAX_SINGLE_FILE_BYTES) {
    return { ok: false, error: '单个附件大小不能超过 20 MB', code: 'FILE_TOO_LARGE' };
  }

  return {
    ok: true,
    originalName: trimmedName,
    ext,
    normalizedMime,
    fileSize,
  };
}

export function isValidStoragePath(storagePath: string, expectedDraftId?: string): boolean {
  if (!storagePath || storagePath.includes('..') || storagePath.includes('\\') || storagePath.includes('%')) {
    return false;
  }
  const match = storagePath.match(STORAGE_PATH_RE);
  if (!match) return false;
  if (expectedDraftId && match[2].toLowerCase() !== expectedDraftId.toLowerCase()) {
    return false;
  }
  return true;
}

export function isPreviewableMime(mime: string): boolean {
  const lower = String(mime || '').trim().toLowerCase();
  return (
    lower === 'application/pdf' ||
    lower === 'image/png' ||
    lower === 'image/jpeg' ||
    lower === 'image/webp' ||
    lower === 'image/gif'
  );
}

export function isSafeHttpOrRelativeUrl(raw: string): boolean {
  if (!raw || raw.length > 500) return false;
  if (/[\u0000-\u001F\u007F\s]/.test(raw)) return false;
  if (raw.startsWith('./')) return true;
  if (raw === '/') return true;
  if (raw.startsWith('/') && !raw.startsWith('//')) return true;
  if (/^https?:\/\//i.test(raw)) {
    try {
      const parsed = new URL(raw);
      return parsed.protocol === 'https:' || parsed.protocol === 'http:';
    } catch {
      return false;
    }
  }
  return false;
}

export function sanitizeDownloadFilename(name: string, ext: string): string {
  const cleaned = stripControlChars(String(name || ''))
    .replace(/[/\\:"*?<>|;]/g, '_')
    .trim();
  const safeExt = String(ext || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  if (!cleaned) return safeExt ? `attachment.${safeExt}` : 'attachment';
  return cleaned.slice(0, 120);
}

function encodeStoragePath(storagePath: string): string {
  return storagePath
    .split('/')
    .map((seg) => encodeURIComponent(seg))
    .join('/');
}

function buildAbsoluteStorageUrl(supabaseUrl: string, rawSignedPath: string): string {
  if (/^https?:\/\//i.test(rawSignedPath)) return rawSignedPath;
  if (rawSignedPath.startsWith('/storage/v1/')) return `${supabaseUrl}${rawSignedPath}`;
  if (rawSignedPath.startsWith('/')) return `${supabaseUrl}/storage/v1${rawSignedPath}`;
  return `${supabaseUrl}/storage/v1/${rawSignedPath}`;
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function sanitizeSearchKeyword(raw: string): string {
  return stripControlChars(raw)
    .replace(/[,()*%\\]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
}

function sanitizeClientMeta(raw: unknown): Record<string, unknown> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const src = raw as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  const strKeys: Array<[string, number]> = [
    ['ua', 300],
    ['screen', 40],
    ['viewport', 40],
    ['theme', 24],
    ['source_entry', 64],
  ];
  for (const [k, maxLen] of strKeys) {
    if (typeof src[k] === 'string' && src[k].trim()) {
      out[k] = stripControlChars(src[k]).trim().slice(0, maxLen);
    }
  }
  if (typeof src.dpr === 'number' && Number.isFinite(src.dpr) && src.dpr > 0 && src.dpr <= 16) {
    out.dpr = Math.round(src.dpr * 100) / 100;
  } else if (typeof src.dpr === 'string' && /^\d+(\.\d{1,2})?$/.test(src.dpr.trim())) {
    const n = Number(src.dpr.trim());
    if (n > 0 && n <= 16) out.dpr = n;
  }
  return out;
}

async function safeJson(res: Response): Promise<unknown> {
  const text = await res.text();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function parseContentRangeTotal(res: Response, fallbackData: unknown): number {
  const header = res.headers.get('content-range') || res.headers.get('Content-Range') || '';
  const match = header.match(/\/(\d+)$/);
  if (match) return Number(match[1]);
  return Array.isArray(fallbackData) ? fallbackData.length : 0;
}

async function serviceRest(
  env: FeedbackEnv,
  fetchImpl: typeof fetch,
  path: string,
  init?: RequestInit & { prefer?: string }
): Promise<{ ok: boolean; status: number; data: unknown; total: number }> {
  const headers: Record<string, string> = {
    apikey: env.serviceRoleKey,
    Authorization: `Bearer ${env.serviceRoleKey}`,
    'Content-Type': 'application/json',
    ...((init && init.headers ? (init.headers as Record<string, string>) : {}) || {}),
  };
  if (init && init.prefer) headers.Prefer = init.prefer;
  const res = await fetchImpl(`${env.supabaseUrl}${path}`, {
    method: (init && init.method) || 'GET',
    headers,
    body: init ? init.body : undefined,
  });
  const data = await safeJson(res);
  const total = parseContentRangeTotal(res, data);
  return { ok: res.ok, status: res.status, data, total };
}

async function verifyBearerUser(
  req: Request,
  env: FeedbackEnv,
  fetchImpl: typeof fetch
): Promise<VerifiedUser | null> {
  const token = getBearerToken(req);
  if (!token) return null;
  const authApiKey = env.anonKey || req.headers.get('apikey') || env.serviceRoleKey;
  const res = await fetchImpl(`${env.supabaseUrl}/auth/v1/user`, {
    method: 'GET',
    headers: {
      apikey: authApiKey,
      Authorization: `Bearer ${token}`,
    },
  });
  if (!res.ok) return null;
  const data = (await safeJson(res)) as Record<string, unknown> | null;
  if (!data || typeof data.id !== 'string' || typeof data.email !== 'string') return null;
  const meta = (data.user_metadata as Record<string, unknown> | undefined) || {};
  const username =
    (typeof meta.username === 'string' && meta.username.trim()) ||
    data.email.split('@')[0] ||
    'user';
  return { id: data.id, email: data.email, username };
}

async function isAdminUser(
  userId: string,
  env: FeedbackEnv,
  fetchImpl: typeof fetch
): Promise<boolean> {
  const res = await serviceRest(
    env,
    fetchImpl,
    `/rest/v1/studyhub_admins?user_id=eq.${encodeURIComponent(userId)}&select=user_id&limit=1`
  );
  return res.ok && Array.isArray(res.data) && res.data.length > 0;
}

async function requireAdmin(
  req: Request,
  env: FeedbackEnv,
  fetchImpl: typeof fetch
): Promise<{ ok: true; user: VerifiedUser } | { ok: false; response: Response }> {
  const user = await verifyBearerUser(req, env, fetchImpl);
  if (!user) {
    return {
      ok: false,
      response: errorResponse('管理员会话已失效，请重新登录控制台', 401, 'UNAUTHORIZED'),
    };
  }
  const admin = await isAdminUser(user.id, env, fetchImpl);
  if (!admin) {
    return {
      ok: false,
      response: errorResponse('当前账号无管理员权限', 403, 'FORBIDDEN'),
    };
  }
  return { ok: true, user };
}

function countTimestampsInWindow(rows: Array<{ created_at?: string }>, nowMs: number, windowMs: number): number {
  const cutoff = nowMs - windowMs;
  let count = 0;
  for (const r of rows) {
    if (!r.created_at) continue;
    const t = Date.parse(r.created_at);
    if (Number.isFinite(t) && t >= cutoff) count++;
  }
  return count;
}

async function checkUploadRateLimit(
  env: FeedbackEnv,
  fetchImpl: typeof fetch,
  nowMs: number,
  ipHash: string | null
): Promise<{ limited: boolean; error?: string }> {
  if (!ipHash) return { limited: false };
  const dayAgoIso = encodeURIComponent(new Date(nowMs - 24 * 3600_000).toISOString());
  const res = await serviceRest(
    env,
    fetchImpl,
    `/rest/v1/studyhub_feedback_uploads?request_ip_hash=eq.${encodeURIComponent(ipHash)}&created_at=gte.${dayAgoIso}&select=created_at&order=created_at.desc&limit=${UPLOAD_IP_LIMIT_24H}`
  );
  if (!res.ok || !Array.isArray(res.data)) return { limited: false };
  const rows = res.data as Array<{ created_at?: string }>;
  if (countTimestampsInWindow(rows, nowMs, 60_000) >= UPLOAD_IP_LIMIT_1M) {
    return { limited: true, error: '附件上传过于频繁，请 1 分钟后再试' };
  }
  if (countTimestampsInWindow(rows, nowMs, 3600_000) >= UPLOAD_IP_LIMIT_1H) {
    return { limited: true, error: '当前小时上传附件次数已达上限，请稍后再试' };
  }
  if (rows.length >= UPLOAD_IP_LIMIT_24H) {
    return { limited: true, error: '今日上传附件次数已达上限，请明日再试' };
  }
  return { limited: false };
}

async function checkSubmitRateLimit(
  env: FeedbackEnv,
  fetchImpl: typeof fetch,
  nowMs: number,
  ipHash: string | null,
  userId: string | null
): Promise<{ limited: boolean; error?: string }> {
  const dayAgoIso = encodeURIComponent(new Date(nowMs - 24 * 3600_000).toISOString());

  if (ipHash) {
    const ipRes = await serviceRest(
      env,
      fetchImpl,
      `/rest/v1/studyhub_feedback?request_ip_hash=eq.${encodeURIComponent(ipHash)}&created_at=gte.${dayAgoIso}&select=created_at&order=created_at.desc&limit=${SUBMIT_IP_LIMIT_24H}`
    );
    if (ipRes.ok && Array.isArray(ipRes.data)) {
      const rows = ipRes.data as Array<{ created_at?: string }>;
      if (countTimestampsInWindow(rows, nowMs, 60_000) >= SUBMIT_IP_LIMIT_1M) {
        return { limited: true, error: '提交过于频繁，请 1 分钟后再试' };
      }
      if (countTimestampsInWindow(rows, nowMs, 3600_000) >= SUBMIT_IP_LIMIT_1H) {
        return { limited: true, error: '1 小时内提交次数过多，请稍后再试' };
      }
      if (rows.length >= SUBMIT_IP_LIMIT_24H) {
        return { limited: true, error: '24 小时内提交次数已达上限，请明日再试' };
      }
    }
  }

  if (userId) {
    const userRes = await serviceRest(
      env,
      fetchImpl,
      `/rest/v1/studyhub_feedback?user_id=eq.${encodeURIComponent(userId)}&created_at=gte.${dayAgoIso}&select=created_at&order=created_at.desc&limit=${SUBMIT_USER_LIMIT_24H}`
    );
    if (userRes.ok && Array.isArray(userRes.data)) {
      const rows = userRes.data as Array<{ created_at?: string }>;
      if (countTimestampsInWindow(rows, nowMs, 3600_000) >= SUBMIT_USER_LIMIT_1H) {
        return { limited: true, error: '当前账号 1 小时内提交次数已达上限，请稍后再试' };
      }
      if (rows.length >= SUBMIT_USER_LIMIT_24H) {
        return { limited: true, error: '当前账号今日提交次数已达上限，请明日再试' };
      }
    }
  }

  return { limited: false };
}

async function verifyStorageObjectExists(
  env: FeedbackEnv,
  fetchImpl: typeof fetch,
  storagePath: string
): Promise<{ exists: boolean; contentLength?: number }> {
  const res = await fetchImpl(
    `${env.supabaseUrl}/storage/v1/object/${FEEDBACK_BUCKET}/${encodeStoragePath(storagePath)}`,
    {
      method: 'HEAD',
      headers: {
        apikey: env.serviceRoleKey,
        Authorization: `Bearer ${env.serviceRoleKey}`,
      },
    }
  );
  if (!res.ok) return { exists: false };
  const lenHeader = res.headers.get('content-length') || res.headers.get('Content-Length');
  const len = lenHeader ? Number(lenHeader) : undefined;
  return {
    exists: true,
    contentLength: typeof len === 'number' && Number.isFinite(len) ? len : undefined,
  };
}

async function deleteStorageObjects(
  env: FeedbackEnv,
  fetchImpl: typeof fetch,
  paths: string[]
): Promise<boolean> {
  if (paths.length === 0) return true;
  const res = await fetchImpl(`${env.supabaseUrl}/storage/v1/object/${FEEDBACK_BUCKET}`, {
    method: 'DELETE',
    headers: {
      apikey: env.serviceRoleKey,
      Authorization: `Bearer ${env.serviceRoleKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ prefixes: paths }),
  });
  return res.ok;
}

async function cleanupOrphanUploads(
  env: FeedbackEnv,
  fetchImpl: typeof fetch,
  nowMs: number,
  limit: number
): Promise<{ deletedCount: number; remainingCount: number }> {
  const cutoffIso = new Date(nowMs - ORPHAN_AGE_MS).toISOString();
  const listRes = await serviceRest(
    env,
    fetchImpl,
    `/rest/v1/studyhub_feedback_uploads?feedback_id=is.null&created_at=lt.${encodeURIComponent(cutoffIso)}&select=id,storage_path&order=created_at.asc&limit=${limit}`
  );
  const rows = listRes.ok && Array.isArray(listRes.data) ? (listRes.data as Array<{ id: string; storage_path: string }>) : [];
  let deletedCount = 0;

  if (rows.length > 0) {
    const paths = rows.map((r) => r.storage_path).filter((p) => isValidStoragePath(p));
    const storageDeleted = await deleteStorageObjects(env, fetchImpl, paths);

    if (storageDeleted) {
      const ids = rows.map((r) => r.id).filter((id) => UUID_RE.test(id));
      if (ids.length > 0) {
        const delRes = await serviceRest(
          env,
          fetchImpl,
          `/rest/v1/studyhub_feedback_uploads?id=in.(${ids.join(',')})&feedback_id=is.null`,
          { method: 'DELETE', prefer: 'return=representation' }
        );
        deletedCount = delRes.ok && Array.isArray(delRes.data) ? delRes.data.length : ids.length;
      }
    }
  }

  const remainRes = await serviceRest(
    env,
    fetchImpl,
    `/rest/v1/studyhub_feedback_uploads?feedback_id=is.null&created_at=lt.${encodeURIComponent(cutoffIso)}&select=id&limit=1`,
    { prefer: 'count=exact' }
  );
  const remainingCount = remainRes.ok ? remainRes.total : 0;

  return { deletedCount, remainingCount };
}

async function sendAdminBrevoNotification(
  env: FeedbackEnv,
  fetchImpl: typeof fetch,
  nowMs: number,
  submission: {
    tracking_code: string;
    category: FeedbackCategory;
    subject_name: string | null;
    material_title: string | null;
    section_ref: string | null;
    title: string | null;
    description: string;
    attachments_count: number;
    contact_type: string | null;
    contact_value: string | null;
    is_anonymous: boolean;
    credit_opt_in: boolean;
    credit_name: string | null;
    username: string | null;
  }
): Promise<{ sent: boolean; skippedReason?: string }> {
  const sender = parseSender(env.brevoSenderEmail, env.brevoSenderName);
  if (!env.brevoApiKey || !env.brevoApiKey.trim() || !sender) {
    return { sent: false, skippedReason: 'MAIL_NOT_CONFIGURED' };
  }
  const recipient = parseSender(env.adminNotifyEmail)?.email || sender.email;

  // Hourly cap protection: skip email if > 20 submissions in past hour (protects Brevo 300/day quota)
  const hourAgoIso = encodeURIComponent(new Date(nowMs - 3600_000).toISOString());
  const recentRes = await serviceRest(
    env,
    fetchImpl,
    `/rest/v1/studyhub_feedback?created_at=gte.${hourAgoIso}&select=id&limit=${BREVO_HOURLY_NOTIFY_CAP + 1}`,
    { prefer: 'count=exact' }
  );
  if (recentRes.ok && recentRes.total > BREVO_HOURLY_NOTIFY_CAP) {
    return { sent: false, skippedReason: 'HOURLY_NOTIFY_CAP' };
  }

  const catLabel = CATEGORY_LABELS[submission.category] || submission.category;
  const snippet =
    submission.description.length > 300
      ? `${submission.description.slice(0, 300)}...`
      : submission.description;
  const locationParts = [submission.subject_name, submission.material_title, submission.section_ref].filter(Boolean);
  const locationText = locationParts.length > 0 ? locationParts.join(' / ') : '未指定';
  const contactText = submission.is_anonymous
    ? '匿名提交'
    : `${submission.contact_type?.toUpperCase() || ''}: ${submission.contact_value || ''}`;
  const creditText = submission.credit_opt_in && submission.credit_name ? submission.credit_name : '不署名';
  const adminLink = env.siteUrl
    ? `${env.siteUrl.replace(/\/+$/, '')}/#admin`
    : '请前往 StudyHub 首页页脚「管理员入口」(#admin) 查看详情';

  const subject = `[StudyHub 新${catLabel}] ${submission.tracking_code}${submission.title ? ` · ${submission.title.slice(0, 32)}` : ''}`;
  const text = [
    `反馈编号：${submission.tracking_code}`,
    `反馈类型：${catLabel}`,
    `学科/资料/位置：${locationText}`,
    submission.title ? `标题：${submission.title}` : '',
    `附件数量：${submission.attachments_count}`,
    `联系方式：${contactText}`,
    `署名致谢：${creditText}`,
    `提交账号：${submission.username || '未登录访客'}`,
    '',
    '内容摘要：',
    snippet,
    '',
    `后台处理：${adminLink}`,
  ]
    .filter((line, idx, arr) => !(line === '' && arr[idx - 1] === ''))
    .join('\n');

  const adminHtml = env.siteUrl
    ? `<a href="${escapeHtml(adminLink)}" style="color:#151719;background:#ffdb00;padding:8px 14px;text-decoration:none;font-weight:700;display:inline-block;">前往管理后台收件箱</a>`
    : `<span>${escapeHtml(adminLink)}</span>`;

  const html = `
    <div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI','PingFang SC','Microsoft YaHei',sans-serif;max-width:560px;margin:0 auto;padding:24px;background:#f4f2ec;color:#151719;border-top:4px solid #ffdb00;">
      <div style="font-size:11px;letter-spacing:2px;color:#5c6066;font-weight:700;margin-bottom:6px;">STUDYHUB FEEDBACK INBOX</div>
      <h2 style="margin:0 0 12px;font-size:18px;">收到新的${escapeHtml(catLabel)} · ${escapeHtml(submission.tracking_code)}</h2>
      <table style="width:100%;border-collapse:collapse;font-size:13px;margin-bottom:14px;">
        <tr><td style="padding:4px 0;color:#5c6066;width:110px;">学科/资料/位置</td><td style="padding:4px 0;">${escapeHtml(locationText)}</td></tr>
        ${submission.title ? `<tr><td style="padding:4px 0;color:#5c6066;">标题</td><td style="padding:4px 0;"><strong>${escapeHtml(submission.title)}</strong></td></tr>` : ''}
        <tr><td style="padding:4px 0;color:#5c6066;">附件数量</td><td style="padding:4px 0;">${submission.attachments_count} 个</td></tr>
        <tr><td style="padding:4px 0;color:#5c6066;">联系方式</td><td style="padding:4px 0;">${escapeHtml(contactText)}</td></tr>
        <tr><td style="padding:4px 0;color:#5c6066;">署名致谢</td><td style="padding:4px 0;">${escapeHtml(creditText)}</td></tr>
        <tr><td style="padding:4px 0;color:#5c6066;">提交账号</td><td style="padding:4px 0;">${escapeHtml(submission.username || '未登录访客')}</td></tr>
      </table>
      <div style="background:#ffffff;border:1px solid #d7d2c6;padding:12px 14px;font-size:13.5px;line-height:1.65;white-space:pre-wrap;margin-bottom:16px;">${escapeHtml(snippet)}</div>
      <div style="font-size:13px;">${adminHtml}</div>
    </div>
  `.trim();

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), BREVO_TIMEOUT_MS);
  try {
    const res = await fetchImpl('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: {
        accept: 'application/json',
        'content-type': 'application/json',
        'api-key': env.brevoApiKey.trim(),
      },
      body: JSON.stringify({
        sender: { name: sender.name, email: sender.email },
        to: [{ email: recipient }],
        subject,
        htmlContent: html,
        textContent: text,
      }),
      signal: controller.signal,
    });
    return { sent: res.ok, skippedReason: res.ok ? undefined : `BREVO_HTTP_${res.status}` };
  } catch {
    return { sent: false, skippedReason: 'BREVO_EXCEPTION_OR_TIMEOUT' };
  } finally {
    clearTimeout(timer);
  }
}

function scheduleBackground(deps: FeedbackDeps | undefined, task: () => Promise<unknown>): void {
  const promise = Promise.resolve()
    .then(task)
    .catch(() => undefined);
  if (deps && typeof deps.waitUntil === 'function') {
    deps.waitUntil(promise);
    return;
  }
  if (typeof EdgeRuntime !== 'undefined' && typeof EdgeRuntime.waitUntil === 'function') {
    EdgeRuntime.waitUntil(promise);
  }
}

export async function handleFeedbackSubmissionsRequest(
  req: Request,
  deps?: FeedbackDeps
): Promise<Response> {
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }
  if (req.method !== 'POST') {
    return errorResponse('仅支持 POST 请求', 405, 'METHOD_NOT_ALLOWED');
  }

  const env = readEnv(deps?.env);
  const fetchImpl = deps?.fetchImpl || fetch;
  const nowMs = (deps?.now || Date.now)();
  const nowIso = new Date(nowMs).toISOString();

  if (!env.supabaseUrl || !env.serviceRoleKey) {
    return errorResponse('服务端配置缺失，请联系站点管理员', 500, 'SERVER_MISCONFIGURED');
  }

  const pepper = env.feedbackIpPepper || env.serviceRoleKey;

  let body: Record<string, unknown>;
  try {
    const parsed = await req.json();
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return errorResponse('请求体格式错误', 400, 'INVALID_BODY');
    }
    body = parsed as Record<string, unknown>;
  } catch {
    return errorResponse('请求体必须为合法 JSON', 400, 'INVALID_JSON');
  }

  const action = typeof body.action === 'string' ? body.action.trim() : '';
  const clientIp = extractClientIp(req);
  const ipHash = clientIp ? await hmacSha256Hex(pepper, `feedback-ip:${clientIp}`) : null;

  try {
    // ------------------------------------------------------------------
    // 1. create_upload_url (Public; optional Bearer JWT)
    // ------------------------------------------------------------------
    if (action === 'create_upload_url') {
      const draftId = String(body.draft_id ?? '').trim();
      if (!UUID_RE.test(draftId)) {
        return errorResponse('上传会话标识（draft_id）无效', 400, 'INVALID_DRAFT_ID');
      }

      const fileCheck = validateAndNormalizeAttachmentInput(
        body.file_name,
        body.file_size,
        body.mime_type
      );
      if (!fileCheck.ok) {
        return errorResponse(fileCheck.error, 400, fileCheck.code);
      }

      const uploadRate = await checkUploadRateLimit(env, fetchImpl, nowMs, ipHash);
      if (uploadRate.limited) {
        return errorResponse(uploadRate.error || '上传过于频繁，请稍后再试', 429, 'RATE_LIMITED');
      }

      // Check existing uploads under this draft_id
      const existingRes = await serviceRest(
        env,
        fetchImpl,
        `/rest/v1/studyhub_feedback_uploads?draft_id=eq.${encodeURIComponent(draftId)}&feedback_id=is.null&select=id,file_size&limit=${MAX_FILES_PER_SUBMISSION + 1}`
      );
      if (!existingRes.ok) {
        return errorResponse('校验上传配额失败，请稍后重试', 500, 'QUOTA_CHECK_FAILED');
      }
      const existingRows = Array.isArray(existingRes.data)
        ? (existingRes.data as Array<{ id: string; file_size: number }>)
        : [];
      if (existingRows.length >= MAX_FILES_PER_SUBMISSION) {
        return errorResponse('单次提交最多上传 5 个附件', 400, 'TOO_MANY_FILES');
      }
      const existingTotalBytes = existingRows.reduce((acc, r) => acc + (Number(r.file_size) || 0), 0);
      if (existingTotalBytes + fileCheck.fileSize > MAX_TOTAL_FILE_BYTES) {
        return errorResponse('单次提交附件总大小不能超过 50 MB', 400, 'TOTAL_SIZE_EXCEEDED');
      }

      const user = await verifyBearerUser(req, env, fetchImpl);
      const { year, month } = getBeijingDateParts(nowMs);
      const fileUuid = crypto.randomUUID();
      const storagePath = `${year}/${month}/${draftId.toLowerCase()}/${fileUuid}.${fileCheck.ext}`;

      const signRes = await fetchImpl(
        `${env.supabaseUrl}/storage/v1/object/upload/sign/${FEEDBACK_BUCKET}/${encodeStoragePath(storagePath)}`,
        {
          method: 'POST',
          headers: {
            apikey: env.serviceRoleKey,
            Authorization: `Bearer ${env.serviceRoleKey}`,
            'Content-Type': 'application/json',
            'x-upsert': 'false',
          },
          body: JSON.stringify({}),
        }
      );
      const signData = (await safeJson(signRes)) as Record<string, unknown> | null;
      const rawUrl =
        signData && typeof signData.url === 'string'
          ? signData.url
          : signData && typeof signData.signedURL === 'string'
            ? signData.signedURL
            : '';
      if (!signRes.ok || !rawUrl) {
        return errorResponse('签发附件上传链接失败，请确认存储桶已就绪或稍后重试', 502, 'UPLOAD_SIGN_FAILED');
      }

      const signedUrl = buildAbsoluteStorageUrl(env.supabaseUrl, rawUrl);
      let token = signData && typeof signData.token === 'string' ? signData.token : '';
      if (!token) {
        try {
          token = new URL(signedUrl).searchParams.get('token') || '';
        } catch {
          token = '';
        }
      }

      const insertRes = await serviceRest(env, fetchImpl, '/rest/v1/studyhub_feedback_uploads', {
        method: 'POST',
        prefer: 'return=representation',
        body: JSON.stringify({
          draft_id: draftId.toLowerCase(),
          storage_path: storagePath,
          original_name: fileCheck.originalName,
          mime_type: fileCheck.normalizedMime,
          ext: fileCheck.ext,
          file_size: fileCheck.fileSize,
          user_id: user ? user.id : null,
          request_ip_hash: ipHash,
        }),
      });
      if (!insertRes.ok || !Array.isArray(insertRes.data) || insertRes.data.length === 0) {
        return errorResponse('记录上传凭证失败，请稍后重试', 500, 'UPLOAD_RECORD_FAILED');
      }
      const inserted = insertRes.data[0] as { id: string };

      return jsonResponse({
        ok: true,
        upload_id: inserted.id,
        storage_path: storagePath,
        signed_url: signedUrl,
        token,
        normalized_mime: fileCheck.normalizedMime,
        ext: fileCheck.ext,
        original_name: fileCheck.originalName,
        file_size: fileCheck.fileSize,
      });
    }

    // ------------------------------------------------------------------
    // 2. submit (Public; optional Bearer JWT)
    // ------------------------------------------------------------------
    if (action === 'submit') {
      // Honeypot check
      if (String(body.website ?? '').trim().length > 0) {
        return errorResponse('提交校验未通过', 400, 'SPAM_DETECTED');
      }

      const categoryRaw = String(body.category ?? '').trim();
      if (!(VALID_CATEGORIES as readonly string[]).includes(categoryRaw)) {
        return errorResponse('反馈类型无效', 400, 'INVALID_CATEGORY');
      }
      const category = categoryRaw as FeedbackCategory;

      const description = stripMultilineControlChars(String(body.description ?? '')).trim();
      if (description.length < 10 || description.length > 3000) {
        return errorResponse('详细说明需在 10–3000 字之间', 400, 'INVALID_DESCRIPTION');
      }

      let subjectId = stripControlChars(String(body.subject_id ?? '')).trim() || null;
      let subjectName = stripControlChars(String(body.subject_name ?? '')).trim().slice(0, 80) || null;
      let materialId = stripControlChars(String(body.material_id ?? '')).trim() || null;
      let materialTitle = stripControlChars(String(body.material_title ?? '')).trim().slice(0, 120) || null;
      const sectionRef = stripControlChars(String(body.section_ref ?? '')).trim() || null;
      const pageUrl = stripControlChars(String(body.page_url ?? '')).trim() || null;
      const title = stripControlChars(String(body.title ?? '')).trim() || null;

      if (subjectId && !SAFE_ID_RE.test(subjectId)) {
        return errorResponse('学科标识格式无效', 400, 'INVALID_SUBJECT_ID');
      }
      if (materialId && !SAFE_ID_RE.test(materialId)) {
        return errorResponse('资料标识格式无效', 400, 'INVALID_MATERIAL_ID');
      }
      if (sectionRef && sectionRef.length > 160) {
        return errorResponse('章节/位置说明不能超过 160 字', 400, 'INVALID_SECTION_REF');
      }
      if (pageUrl && !isSafeHttpOrRelativeUrl(pageUrl)) {
        return errorResponse('来源页面 URL 格式无效', 400, 'INVALID_PAGE_URL');
      }
      if (title && title.length > 120) {
        return errorResponse('标题不能超过 120 字', 400, 'INVALID_TITLE');
      }

      // Fill canonical subject/material labels when known
      if (subjectId && !subjectName && KNOWN_SUBJECTS[subjectId]) {
        subjectName = KNOWN_SUBJECTS[subjectId];
      }
      if (materialId && !materialTitle && KNOWN_MATERIALS[materialId]) {
        materialTitle = KNOWN_MATERIALS[materialId].title;
      }

      const rawExtra =
        body.extra_fields && typeof body.extra_fields === 'object' && !Array.isArray(body.extra_fields)
          ? (body.extra_fields as Record<string, unknown>)
          : {};
      const extraFields: Record<string, string> = {};

      // Per-category field validation
      if (category === 'content_error') {
        const suggestedFix = stripMultilineControlChars(String(rawExtra.suggested_fix ?? '')).trim();
        if (suggestedFix.length > 2000) {
          return errorResponse('建议修正内容不能超过 2000 字', 400, 'INVALID_SUGGESTED_FIX');
        }
        if (suggestedFix) extraFields.suggested_fix = suggestedFix;
      } else if (category === 'material_supplement') {
        if (!subjectId) {
          return errorResponse('请选择要补充的学科', 400, 'MISSING_SUBJECT');
        }
        if (!materialId) {
          return errorResponse('请选择对应资料或「新增整份资料 / 通用补充」', 400, 'MISSING_MATERIAL');
        }
      } else if (category === 'new_subject') {
        const customSubject = stripControlChars(
          String(rawExtra.subject_name_custom ?? body.subject_name ?? '')
        ).trim();
        if (customSubject.length < 2 || customSubject.length > 60) {
          return errorResponse('请填写 2–60 字的科目名称', 400, 'INVALID_CUSTOM_SUBJECT');
        }
        const examTime = stripControlChars(String(rawExtra.exam_time ?? '')).trim();
        if (examTime.length > 40) {
          return errorResponse('考试时间不能超过 40 字', 400, 'INVALID_EXAM_TIME');
        }
        const resourceType = stripControlChars(String(rawExtra.resource_type ?? '')).trim();
        if (!(VALID_RESOURCE_TYPES as readonly string[]).includes(resourceType)) {
          return errorResponse('请选择有效的资料类型（笔记 / 真题 / 公式 / 题库 / 其他）', 400, 'INVALID_RESOURCE_TYPE');
        }
        extraFields.subject_name_custom = customSubject;
        if (examTime) extraFields.exam_time = examTime;
        extraFields.resource_type = resourceType;
        subjectId = null;
        materialId = null;
        materialTitle = null;
        subjectName = customSubject;
      } else if (category === 'feature_request') {
        if (!title || title.length < 3 || title.length > 80) {
          return errorResponse('请填写 3–80 字的建议标题', 400, 'INVALID_TITLE');
        }
      }

      // Contact & anonymity validation
      const rawContactType = String(body.contact_type ?? '').trim().toLowerCase();
      const rawContactValue = stripControlChars(String(body.contact_value ?? '')).trim();
      let contactType: ContactType | null = null;
      let contactValue: string | null = null;
      let isAnonymous = true;

      if (rawContactType && rawContactType !== 'none') {
        if (!(VALID_CONTACT_TYPES as readonly string[]).includes(rawContactType)) {
          return errorResponse('联系方式渠道无效', 400, 'INVALID_CONTACT_TYPE');
        }
        contactType = rawContactType as ContactType;
        if (!rawContactValue) {
          return errorResponse('请填写对应的联系方式，或选择匿名提交', 400, 'MISSING_CONTACT_VALUE');
        }
        if (contactType === 'qq' && !QQ_RE.test(rawContactValue)) {
          return errorResponse('QQ 号需为 5–15 位数字', 400, 'INVALID_CONTACT_VALUE');
        }
        if (contactType === 'wechat' && (rawContactValue.length < 2 || rawContactValue.length > 64)) {
          return errorResponse('微信号长度需在 2–64 字符之间', 400, 'INVALID_CONTACT_VALUE');
        }
        if (contactType === 'email' && (rawContactValue.length > 120 || !EMAIL_RE.test(rawContactValue))) {
          return errorResponse('请输入有效的联系邮箱', 400, 'INVALID_CONTACT_VALUE');
        }
        contactValue = rawContactValue;
        isAnonymous = false;
      }

      // Credit opt-in validation
      const creditOptIn = Boolean(body.credit_opt_in);
      let creditName: string | null = null;
      if (creditOptIn) {
        const cleanedCredit = stripControlChars(String(body.credit_name ?? '')).trim();
        if (cleanedCredit.length < 1 || cleanedCredit.length > 30) {
          return errorResponse('勾选愿意署名感谢后，请填写 1–30 字的署名昵称', 400, 'INVALID_CREDIT_NAME');
        }
        creditName = cleanedCredit;
      }

      // Optional authenticated user
      const user = await verifyBearerUser(req, env, fetchImpl);

      // Rate limiting
      const submitRate = await checkSubmitRateLimit(env, fetchImpl, nowMs, ipHash, user ? user.id : null);
      if (submitRate.limited) {
        return errorResponse(submitRate.error || '提交过于频繁，请稍后再试', 429, 'RATE_LIMITED');
      }

      // Attachments validation & verification
      const rawUploadIds = Array.isArray(body.upload_ids) ? body.upload_ids : [];
      if (rawUploadIds.length > MAX_FILES_PER_SUBMISSION) {
        return errorResponse('单次提交最多附带 5 个附件', 400, 'TOO_MANY_FILES');
      }
      const uploadIds: string[] = [];
      const seenUploadIds = new Set<string>();
      for (const item of rawUploadIds) {
        const uid = String(item ?? '').trim().toLowerCase();
        if (!UUID_RE.test(uid)) {
          return errorResponse('附件凭证 ID 格式无效', 400, 'INVALID_UPLOAD_ID');
        }
        if (!seenUploadIds.has(uid)) {
          seenUploadIds.add(uid);
          uploadIds.push(uid);
        }
      }

      const draftId = String(body.draft_id ?? '').trim().toLowerCase();
      const verifiedAttachments: FeedbackAttachment[] = [];

      if (uploadIds.length > 0) {
        if (!UUID_RE.test(draftId)) {
          return errorResponse('携带附件提交时缺少有效的 draft_id', 400, 'INVALID_DRAFT_ID');
        }
        const uploadsRes = await serviceRest(
          env,
          fetchImpl,
          `/rest/v1/studyhub_feedback_uploads?id=in.(${uploadIds.join(',')})&select=id,draft_id,storage_path,original_name,mime_type,ext,file_size,feedback_id`
        );
        if (!uploadsRes.ok || !Array.isArray(uploadsRes.data)) {
          return errorResponse('校验附件记录失败，请稍后重试', 500, 'ATTACHMENT_CHECK_FAILED');
        }
        const foundRows = uploadsRes.data as UploadRow[];
        if (foundRows.length !== uploadIds.length) {
          return errorResponse('部分附件凭证不存在或已失效，请重新上传', 400, 'ATTACHMENT_NOT_FOUND');
        }

        const rowById = new Map<string, UploadRow>();
        for (const r of foundRows) rowById.set(r.id.toLowerCase(), r);

        let totalBytes = 0;
        for (const uid of uploadIds) {
          const row = rowById.get(uid);
          if (!row) {
            return errorResponse('附件凭证校验失败', 400, 'ATTACHMENT_NOT_FOUND');
          }
          if (row.draft_id.toLowerCase() !== draftId) {
            return errorResponse('附件不属于当前提交会话，已拒绝绑定', 403, 'ATTACHMENT_DRAFT_MISMATCH');
          }
          if (row.feedback_id !== null) {
            return errorResponse('附件已被其他提交使用，请重新上传', 400, 'ATTACHMENT_ALREADY_BOUND');
          }
          if (!isValidStoragePath(row.storage_path, draftId)) {
            return errorResponse('附件存储路径异常，已拒绝绑定', 400, 'INVALID_STORAGE_PATH');
          }
          const spec = ALLOWED_FILE_SPECS[String(row.ext || '').toLowerCase()];
          if (!spec || !spec.mimes.includes(String(row.mime_type || '').toLowerCase())) {
            return errorResponse('附件类型不在安全白名单内', 400, 'DISALLOWED_FILE_TYPE');
          }
          const size = Number(row.file_size);
          if (!Number.isFinite(size) || size <= 0 || size > MAX_SINGLE_FILE_BYTES) {
            return errorResponse('附件大小超出限制（单文件上限 20 MB）', 400, 'FILE_TOO_LARGE');
          }
          totalBytes += size;
          if (totalBytes > MAX_TOTAL_FILE_BYTES) {
            return errorResponse('附件总大小超出限制（上限 50 MB）', 400, 'TOTAL_SIZE_EXCEEDED');
          }

          const objCheck = await verifyStorageObjectExists(env, fetchImpl, row.storage_path);
          if (!objCheck.exists) {
            return errorResponse(`附件「${row.original_name}」尚未完成上传，请重试上传后再提交`, 400, 'ATTACHMENT_NOT_UPLOADED');
          }
          if (objCheck.contentLength && objCheck.contentLength > MAX_SINGLE_FILE_BYTES) {
            return errorResponse(`附件「${row.original_name}」实际大小超过 20 MB 限制`, 400, 'FILE_TOO_LARGE');
          }

          verifiedAttachments.push({
            upload_id: row.id,
            path: row.storage_path,
            name: row.original_name,
            size: objCheck.contentLength && objCheck.contentLength > 0 ? objCheck.contentLength : size,
            mime: row.mime_type,
            ext: row.ext,
          });
        }
      }

      const clientMeta = sanitizeClientMeta(body.client_meta);

      // Insert with tracking_code retry (up to 5 attempts on unique conflict)
      let insertedRow: { id: string; tracking_code: string; status: string; created_at: string } | null = null;
      for (let attempt = 0; attempt < 5; attempt++) {
        const trackingCode = generateTrackingCode(nowMs);
        const insRes = await serviceRest(env, fetchImpl, '/rest/v1/studyhub_feedback', {
          method: 'POST',
          prefer: 'return=representation',
          body: JSON.stringify({
            tracking_code: trackingCode,
            category,
            status: 'received',
            subject_id: subjectId,
            subject_name: subjectName,
            material_id: materialId,
            material_title: materialTitle,
            section_ref: sectionRef,
            page_url: pageUrl,
            title,
            description,
            extra_fields: extraFields,
            contact_type: contactType,
            contact_value: contactValue,
            is_anonymous: isAnonymous,
            credit_opt_in: creditOptIn,
            credit_name: creditName,
            client_meta: clientMeta,
            attachments: verifiedAttachments,
            user_id: user ? user.id : null,
            username: user ? user.username : null,
            request_ip_hash: ipHash,
            created_at: nowIso,
            updated_at: nowIso,
          }),
        });
        if (insRes.ok && Array.isArray(insRes.data) && insRes.data.length > 0) {
          insertedRow = insRes.data[0] as {
            id: string;
            tracking_code: string;
            status: string;
            created_at: string;
          };
          break;
        }
        if (insRes.status === 409) {
          continue;
        }
        return errorResponse('保存反馈失败，请稍后重试', 500, 'SUBMIT_SAVE_FAILED');
      }

      if (!insertedRow) {
        return errorResponse('生成反馈编号冲突，请重试提交', 500, 'TRACKING_CODE_CONFLICT');
      }

      // Bind uploads to feedback row
      if (uploadIds.length > 0) {
        await serviceRest(
          env,
          fetchImpl,
          `/rest/v1/studyhub_feedback_uploads?id=in.(${uploadIds.join(',')})&draft_id=eq.${encodeURIComponent(draftId)}&feedback_id=is.null`,
          {
            method: 'PATCH',
            prefer: 'return=minimal',
            body: JSON.stringify({ feedback_id: insertedRow.id }),
          }
        );
      }

      // Non-blocking background tasks: Brevo admin email + gentle orphan cleanup (<= 5 rows)
      const submittedForMail = {
        tracking_code: insertedRow.tracking_code,
        category,
        subject_name: subjectName,
        material_title: materialTitle,
        section_ref: sectionRef,
        title,
        description,
        attachments_count: verifiedAttachments.length,
        contact_type: contactType,
        contact_value: contactValue,
        is_anonymous: isAnonymous,
        credit_opt_in: creditOptIn,
        credit_name: creditName,
        username: user ? user.username : null,
      };
      scheduleBackground(deps, async () => {
        await Promise.allSettled([
          sendAdminBrevoNotification(env, fetchImpl, nowMs, submittedForMail),
          cleanupOrphanUploads(env, fetchImpl, nowMs, GENTLE_ORPHAN_CLEANUP_LIMIT),
        ]);
      });

      return jsonResponse({
        ok: true,
        id: insertedRow.id,
        tracking_code: insertedRow.tracking_code,
        status: insertedRow.status || 'received',
        created_at: insertedRow.created_at || nowIso,
      });
    }

    // ------------------------------------------------------------------
    // 3. admin_list (Authenticated studyhub_admins only)
    // ------------------------------------------------------------------
    if (action === 'admin_list') {
      const authCheck = await requireAdmin(req, env, fetchImpl);
      if (!authCheck.ok) return authCheck.response;

      const statusFilter = String(body.status ?? '').trim();
      const categoryFilter = String(body.category ?? '').trim();
      const subjectFilter = String(body.subject_id ?? '').trim();
      const keyword = sanitizeSearchKeyword(String(body.q ?? ''));
      const summaryOnly = Boolean(body.summary_only);

      const rawPage = Number(body.page ?? 1);
      const rawPageSize = Number(body.page_size ?? 20);
      const page = Number.isInteger(rawPage) && rawPage >= 1 ? rawPage : 1;
      const pageSize =
        Number.isInteger(rawPageSize) && rawPageSize >= 1 && rawPageSize <= 100 ? rawPageSize : 20;

      if (statusFilter && statusFilter !== 'all' && !(VALID_STATUSES as readonly string[]).includes(statusFilter)) {
        return errorResponse('状态筛选参数无效', 400, 'INVALID_STATUS');
      }
      if (categoryFilter && categoryFilter !== 'all' && !(VALID_CATEGORIES as readonly string[]).includes(categoryFilter)) {
        return errorResponse('类型筛选参数无效', 400, 'INVALID_CATEGORY');
      }

      const cutoff24hIso = encodeURIComponent(new Date(nowMs - ORPHAN_AGE_MS).toISOString());

      // Fetch 4 status counts + orphan count in parallel
      const [receivedRes, reviewingRes, acceptedRes, publishedRes, orphanRes] = await Promise.all([
        serviceRest(env, fetchImpl, '/rest/v1/studyhub_feedback?status=eq.received&select=id&limit=1', {
          prefer: 'count=exact',
        }),
        serviceRest(env, fetchImpl, '/rest/v1/studyhub_feedback?status=eq.reviewing&select=id&limit=1', {
          prefer: 'count=exact',
        }),
        serviceRest(env, fetchImpl, '/rest/v1/studyhub_feedback?status=eq.accepted&select=id&limit=1', {
          prefer: 'count=exact',
        }),
        serviceRest(env, fetchImpl, '/rest/v1/studyhub_feedback?status=eq.published&select=id&limit=1', {
          prefer: 'count=exact',
        }),
        serviceRest(
          env,
          fetchImpl,
          `/rest/v1/studyhub_feedback_uploads?feedback_id=is.null&created_at=lt.${cutoff24hIso}&select=id&limit=1`,
          { prefer: 'count=exact' }
        ),
      ]);

      const counts = {
        received: receivedRes.ok ? receivedRes.total : 0,
        reviewing: reviewingRes.ok ? reviewingRes.total : 0,
        accepted: acceptedRes.ok ? acceptedRes.total : 0,
        published: publishedRes.ok ? publishedRes.total : 0,
        total: 0,
      };
      counts.total = counts.received + counts.reviewing + counts.accepted + counts.published;
      const orphanUploadsCount = orphanRes.ok ? orphanRes.total : 0;

      if (summaryOnly) {
        return jsonResponse({
          ok: true,
          items: [],
          page,
          page_size: pageSize,
          filtered_total: counts.total,
          counts,
          orphan_uploads_count: orphanUploadsCount,
        });
      }

      const filters: string[] = [];
      if (statusFilter && statusFilter !== 'all') {
        filters.push(`status=eq.${encodeURIComponent(statusFilter)}`);
      }
      if (categoryFilter && categoryFilter !== 'all') {
        filters.push(`category=eq.${encodeURIComponent(categoryFilter)}`);
      }
      if (subjectFilter && subjectFilter !== 'all') {
        if (subjectFilter === '__unlisted__') {
          filters.push('category=eq.new_subject');
        } else if (subjectFilter === '__none__') {
          filters.push('subject_id=is.null');
        } else if (SAFE_ID_RE.test(subjectFilter)) {
          filters.push(`subject_id=eq.${encodeURIComponent(subjectFilter)}`);
        } else {
          return errorResponse('学科筛选参数无效', 400, 'INVALID_SUBJECT_ID');
        }
      }
      if (keyword) {
        const encodedPattern = `*${encodeURIComponent(keyword)}*`;
        const orFields = [
          'tracking_code',
          'title',
          'description',
          'subject_name',
          'material_title',
          'contact_value',
          'credit_name',
          'username',
        ]
          .map((col) => `${col}.ilike.${encodedPattern}`)
          .join(',');
        filters.push(`or=(${orFields})`);
      }

      const selectCols = [
        'id',
        'tracking_code',
        'category',
        'status',
        'subject_id',
        'subject_name',
        'material_id',
        'material_title',
        'section_ref',
        'page_url',
        'title',
        'description',
        'extra_fields',
        'contact_type',
        'contact_value',
        'is_anonymous',
        'credit_opt_in',
        'credit_name',
        'client_meta',
        'attachments',
        'admin_note',
        'published_url',
        'reviewed_by',
        'reviewed_at',
        'user_id',
        'username',
        'created_at',
        'updated_at',
      ].join(',');

      const offset = (page - 1) * pageSize;
      const queryParts = [
        ...filters,
        `select=${selectCols}`,
        'order=created_at.desc',
        `limit=${pageSize}`,
        `offset=${offset}`,
      ];

      const listRes = await serviceRest(env, fetchImpl, `/rest/v1/studyhub_feedback?${queryParts.join('&')}`, {
        prefer: 'count=exact',
      });
      if (!listRes.ok || !Array.isArray(listRes.data)) {
        return errorResponse('读取反馈列表失败，请稍后重试', 500, 'LIST_FAILED');
      }

      return jsonResponse({
        ok: true,
        items: listRes.data,
        page,
        page_size: pageSize,
        filtered_total: listRes.total,
        counts,
        orphan_uploads_count: orphanUploadsCount,
      });
    }

    // ------------------------------------------------------------------
    // 4. admin_update (Authenticated studyhub_admins only)
    // ------------------------------------------------------------------
    if (action === 'admin_update') {
      const authCheck = await requireAdmin(req, env, fetchImpl);
      if (!authCheck.ok) return authCheck.response;

      const id = String(body.id ?? '').trim();
      if (!UUID_RE.test(id)) {
        return errorResponse('反馈记录 ID 无效', 400, 'INVALID_ID');
      }

      const status = String(body.status ?? '').trim();
      if (!(VALID_STATUSES as readonly string[]).includes(status)) {
        return errorResponse('目标状态无效（仅支持 received / reviewing / accepted / published）', 400, 'INVALID_STATUS');
      }

      const patchPayload: Record<string, unknown> = {
        status,
        reviewed_by: authCheck.user.id,
        reviewed_at: nowIso,
        updated_at: nowIso,
      };

      if ('admin_note' in body) {
        const rawNote = body.admin_note === null || body.admin_note === undefined ? '' : String(body.admin_note);
        const adminNote = stripMultilineControlChars(rawNote).trim() || null;
        if (adminNote && adminNote.length > 2000) {
          return errorResponse('处理备注不能超过 2000 字', 400, 'INVALID_ADMIN_NOTE');
        }
        patchPayload.admin_note = adminNote;
      }

      if ('published_url' in body) {
        const rawUrl =
          body.published_url === null || body.published_url === undefined ? '' : String(body.published_url);
        const publishedUrl = stripControlChars(rawUrl).trim() || null;
        if (publishedUrl && !isSafeHttpOrRelativeUrl(publishedUrl)) {
          return errorResponse('上线链接仅允许 https://、http:// 或站内 ./ / 相对路径', 400, 'INVALID_PUBLISHED_URL');
        }
        patchPayload.published_url = publishedUrl;
      }

      const patchRes = await serviceRest(
        env,
        fetchImpl,
        `/rest/v1/studyhub_feedback?id=eq.${encodeURIComponent(id)}`,
        {
          method: 'PATCH',
          prefer: 'return=representation',
          body: JSON.stringify(patchPayload),
        }
      );
      if (!patchRes.ok || !Array.isArray(patchRes.data)) {
        return errorResponse('更新反馈状态失败，请稍后重试', 500, 'UPDATE_FAILED');
      }
      if (patchRes.data.length === 0) {
        return errorResponse('未找到对应的反馈记录', 404, 'NOT_FOUND');
      }

      return jsonResponse({
        ok: true,
        item: patchRes.data[0],
      });
    }

    // ------------------------------------------------------------------
    // 5. admin_sign_attachment (Authenticated studyhub_admins only)
    // ------------------------------------------------------------------
    if (action === 'admin_sign_attachment') {
      const authCheck = await requireAdmin(req, env, fetchImpl);
      if (!authCheck.ok) return authCheck.response;

      const feedbackId = String(body.feedback_id ?? '').trim();
      if (!UUID_RE.test(feedbackId)) {
        return errorResponse('反馈记录 ID 无效', 400, 'INVALID_FEEDBACK_ID');
      }

      const storagePath = String(body.storage_path ?? '').trim();
      if (!isValidStoragePath(storagePath)) {
        return errorResponse('附件路径非法', 400, 'INVALID_STORAGE_PATH');
      }

      const modeRaw = body.mode === undefined || body.mode === null ? 'download' : String(body.mode).trim();
      if (modeRaw !== 'preview' && modeRaw !== 'download') {
        return errorResponse('mode 仅支持 preview 或 download', 400, 'INVALID_MODE');
      }

      const fbRes = await serviceRest(
        env,
        fetchImpl,
        `/rest/v1/studyhub_feedback?id=eq.${encodeURIComponent(feedbackId)}&select=id,attachments&limit=1`
      );
      if (!fbRes.ok || !Array.isArray(fbRes.data) || fbRes.data.length === 0) {
        return errorResponse('未找到对应的反馈记录', 404, 'NOT_FOUND');
      }
      const row = fbRes.data[0] as { id: string; attachments?: unknown };
      const attachments = Array.isArray(row.attachments) ? (row.attachments as FeedbackAttachment[]) : [];
      const target = attachments.find((a) => a && typeof a.path === 'string' && a.path === storagePath);
      if (!target) {
        return errorResponse('该附件不属于此反馈记录', 404, 'ATTACHMENT_NOT_FOUND');
      }

      if (modeRaw === 'preview' && !isPreviewableMime(target.mime)) {
        return errorResponse('该文件类型不支持在线预览，请使用安全下载', 400, 'PREVIEW_NOT_SUPPORTED');
      }

      const signRes = await fetchImpl(
        `${env.supabaseUrl}/storage/v1/object/sign/${FEEDBACK_BUCKET}/${encodeStoragePath(storagePath)}`,
        {
          method: 'POST',
          headers: {
            apikey: env.serviceRoleKey,
            Authorization: `Bearer ${env.serviceRoleKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ expiresIn: SIGNED_URL_TTL_SEC }),
        }
      );
      const signData = (await safeJson(signRes)) as Record<string, unknown> | null;
      const rawSigned =
        signData && typeof signData.signedURL === 'string'
          ? signData.signedURL
          : signData && typeof signData.signedUrl === 'string'
            ? signData.signedUrl
            : '';
      if (!signRes.ok || !rawSigned) {
        return errorResponse('签发附件访问链接失败，请稍后重试', 502, 'SIGN_FAILED');
      }

      let signedUrl = buildAbsoluteStorageUrl(env.supabaseUrl, rawSigned);
      if (modeRaw === 'download') {
        const downloadName = sanitizeDownloadFilename(target.name, target.ext);
        const sep = signedUrl.includes('?') ? '&' : '?';
        signedUrl = `${signedUrl}${sep}download=${encodeURIComponent(downloadName)}`;
      }

      return jsonResponse({
        ok: true,
        signed_url: signedUrl,
        expires_in: SIGNED_URL_TTL_SEC,
        mime: target.mime,
        name: target.name,
        mode: modeRaw,
      });
    }

    // ------------------------------------------------------------------
    // 6. admin_cleanup_orphans (Authenticated studyhub_admins only)
    // ------------------------------------------------------------------
    if (action === 'admin_cleanup_orphans') {
      const authCheck = await requireAdmin(req, env, fetchImpl);
      if (!authCheck.ok) return authCheck.response;

      const rawLimit = body.limit === undefined || body.limit === null ? 50 : Number(body.limit);
      if (!Number.isInteger(rawLimit) || rawLimit < 1 || rawLimit > 100) {
        return errorResponse('清理条数 limit 需为 1–100 的整数', 400, 'INVALID_LIMIT');
      }

      const result = await cleanupOrphanUploads(env, fetchImpl, nowMs, rawLimit);
      return jsonResponse({
        ok: true,
        deleted_count: result.deletedCount,
        remaining_count: result.remainingCount,
      });
    }

    return errorResponse('不支持的操作类型', 400, 'UNKNOWN_ACTION');
  } catch {
    return errorResponse('服务内部异常，请稍后重试', 500, 'INTERNAL_ERROR');
  }
}

if (typeof Deno !== 'undefined' && typeof Deno.serve === 'function') {
  Deno.serve((req: Request) => handleFeedbackSubmissionsRequest(req));
}
