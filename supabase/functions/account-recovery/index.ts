// ============================================================================
// StudyHub Account Recovery Edge Function (Zero External Dependencies)
// Pure Deno Web Standard APIs: Deno.serve, fetch, Web Crypto
// Actions:
//   - bind_send_code         (authenticated user)
//   - bind_verify            (authenticated user)
//   - unbind_email           (authenticated user)
//   - forgot_send_code       (anonymous, anti-enumeration)
//   - forgot_reset_password  (anonymous, 6-digit code)
//   - admin_reset_password   (authenticated admin; cannot reset admins)
// ============================================================================

declare const Deno:
  | {
      env: { get(key: string): string | undefined };
      serve(handler: (req: Request) => Response | Promise<Response>): void;
    }
  | undefined;

export interface RecoveryEnv {
  supabaseUrl: string;
  serviceRoleKey: string;
  anonKey?: string;
  emailProvider?: string;
  brevoApiKey?: string;
  brevoSenderEmail?: string;
  brevoSenderName?: string;
  resendApiKey?: string;
  resendFromEmail?: string;
  emailCodePepper?: string;
}

export interface RecoveryDeps {
  env?: RecoveryEnv;
  fetchImpl?: typeof fetch;
  now?: () => number;
}

interface VerifiedUser {
  id: string;
  email: string;
  username: string;
}

interface RecoveryTarget {
  user_id: string;
  username: string;
  email: string | null;
}

interface EmailCodeRow {
  id: string;
  user_id: string;
  target_email: string;
  code_hash: string;
  expires_at: string;
  attempts: number;
  consumed_at: string | null;
  created_at: string;
}

const CODE_TTL_MS = 10 * 60 * 1000;
const RESEND_COOLDOWN_SEC = 60;
const MAX_SENDS_PER_USER_HOUR = 5;
const MAX_SENDS_PER_EMAIL_HOUR = 5;
const MAX_SENDS_PER_IP_HOUR = 10;
const MAX_VERIFY_ATTEMPTS = 5;
const INTERNAL_EMAIL_DOMAIN = 'users.studyhub.app';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SIX_DIGIT_RE = /^\d{6}$/;

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Content-Type': 'application/json; charset=utf-8',
};

const GENERIC_FORGOT_MESSAGE =
  '如果该账号存在且已绑定找回邮箱，6 位验证码已发送至对应邮箱（10 分钟内有效）。';

function jsonResponse(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: CORS_HEADERS });
}

function errorResponse(error: string, status: number, code?: string): Response {
  const payload: Record<string, unknown> = { ok: false, error };
  if (code) payload.code = code;
  return jsonResponse(payload, status);
}

function readEnv(override?: RecoveryEnv): RecoveryEnv {
  if (override) return override;
  const get = (k: string): string => (typeof Deno !== 'undefined' ? Deno.env.get(k) || '' : '');
  return {
    supabaseUrl: get('SUPABASE_URL').replace(/\/+$/, ''),
    serviceRoleKey: get('SUPABASE_SERVICE_ROLE_KEY'),
    anonKey: get('SUPABASE_ANON_KEY') || undefined,
    emailProvider: get('EMAIL_PROVIDER') || undefined,
    brevoApiKey: get('BREVO_API_KEY') || undefined,
    brevoSenderEmail: get('BREVO_SENDER_EMAIL') || undefined,
    brevoSenderName: get('BREVO_SENDER_NAME') || undefined,
    resendApiKey: get('RESEND_API_KEY') || undefined,
    resendFromEmail: get('RESEND_FROM_EMAIL') || undefined,
    emailCodePepper: get('EMAIL_CODE_PEPPER') || undefined,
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
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(parsedEmail)) return null;
    return { name: parsedName, email: parsedEmail };
  }
  const plainEmail = raw.toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(plainEmail)) return null;
  return { name: fallbackName, email: plainEmail };
}

export function resolveEmailProvider(env: RecoveryEnv): 'brevo' | 'resend' | null {
  const explicit = String(env.emailProvider ?? '').trim().toLowerCase();
  const hasBrevo = Boolean(
    env.brevoApiKey && env.brevoApiKey.trim() && parseSender(env.brevoSenderEmail, env.brevoSenderName)
  );
  const hasResend = Boolean(
    env.resendApiKey && env.resendApiKey.trim() && env.resendFromEmail && env.resendFromEmail.trim()
  );
  if (explicit === 'brevo') return hasBrevo ? 'brevo' : null;
  if (explicit === 'resend') return hasResend ? 'resend' : null;
  if (hasBrevo) return 'brevo';
  if (hasResend) return 'resend';
  return null;
}

export function normalizeEmail(raw: unknown): string {
  return String(raw ?? '').trim().toLowerCase();
}

export function isValidRecoveryEmail(email: string): boolean {
  if (!email || email.length < 5 || email.length > 254) return false;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return false;
  const at = email.lastIndexOf('@');
  const domain = email.slice(at + 1);
  if (domain === INTERNAL_EMAIL_DOMAIN || domain.endsWith('.' + INTERNAL_EMAIL_DOMAIN)) {
    return false;
  }
  return true;
}

export function maskEmail(email: string): string {
  const norm = normalizeEmail(email);
  const at = norm.indexOf('@');
  if (at <= 0) return '***';
  const local = norm.slice(0, at);
  const domain = norm.slice(at + 1);
  const prefix = local.length <= 2 ? local.slice(0, 1) : local.slice(0, 2);
  return `${prefix}***@${domain}`;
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

export function timingSafeEqualHex(a: string, b: string): boolean {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length || a.length === 0) {
    return false;
  }
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function randomInt(maxExclusive: number): number {
  const limit = Math.floor(0x100000000 / maxExclusive) * maxExclusive;
  const buf = new Uint32Array(1);
  while (true) {
    crypto.getRandomValues(buf);
    if (buf[0] < limit) return buf[0] % maxExclusive;
  }
}

export function generateSixDigitCode(): string {
  return String(randomInt(1_000_000)).padStart(6, '0');
}

export function generateTempPassword(length = 12): string {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghjkmnpqrstuvwxyz';
  const digits = '23456789';
  const all = upper + lower + digits;
  const chars: string[] = [
    upper[randomInt(upper.length)],
    lower[randomInt(lower.length)],
    digits[randomInt(digits.length)],
  ];
  while (chars.length < length) {
    chars.push(all[randomInt(all.length)]);
  }
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    const tmp = chars[i];
    chars[i] = chars[j];
    chars[j] = tmp;
  }
  return chars.join('');
}

function extractClientIp(req: Request): string | null {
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

async function safeJson(res: Response): Promise<unknown> {
  const text = await res.text();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

async function serviceRest(
  env: RecoveryEnv,
  fetchImpl: typeof fetch,
  path: string,
  init?: RequestInit & { prefer?: string }
): Promise<{ ok: boolean; status: number; data: unknown }> {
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
  return { ok: res.ok, status: res.status, data: await safeJson(res) };
}

async function verifyBearerUser(
  req: Request,
  env: RecoveryEnv,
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

async function verifyCurrentPassword(
  userAuthEmail: string,
  password: string,
  req: Request,
  env: RecoveryEnv,
  fetchImpl: typeof fetch
): Promise<boolean> {
  if (!password) return false;
  const authApiKey = env.anonKey || req.headers.get('apikey') || env.serviceRoleKey;
  const res = await fetchImpl(`${env.supabaseUrl}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: {
      apikey: authApiKey,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ email: userAuthEmail, password }),
  });
  return res.ok;
}

async function isAdminUser(
  userId: string,
  env: RecoveryEnv,
  fetchImpl: typeof fetch
): Promise<boolean> {
  const res = await serviceRest(
    env,
    fetchImpl,
    `/rest/v1/studyhub_admins?user_id=eq.${encodeURIComponent(userId)}&select=user_id&limit=1`
  );
  return res.ok && Array.isArray(res.data) && res.data.length > 0;
}

async function resolveRecoveryTarget(
  identifier: string,
  env: RecoveryEnv,
  fetchImpl: typeof fetch
): Promise<RecoveryTarget | null> {
  const res = await serviceRest(env, fetchImpl, '/rest/v1/rpc/studyhub_resolve_recovery_target', {
    method: 'POST',
    body: JSON.stringify({ p_identifier: identifier }),
  });
  if (!res.ok || !Array.isArray(res.data) || res.data.length === 0) return null;
  const row = res.data[0] as Record<string, unknown>;
  if (typeof row.user_id !== 'string') return null;
  return {
    user_id: row.user_id,
    username: typeof row.username === 'string' ? row.username : 'user',
    email: typeof row.email === 'string' ? row.email : null,
  };
}

async function sendVerificationEmail(
  env: RecoveryEnv,
  fetchImpl: typeof fetch,
  params: { to: string; code: string; purpose: 'bind' | 'reset'; username: string }
): Promise<{ ok: boolean; provider?: 'brevo' | 'resend'; error?: string }> {
  const provider = resolveEmailProvider(env);
  if (!provider) {
    return { ok: false, error: 'MAIL_NOT_CONFIGURED' };
  }
  const isBind = params.purpose === 'bind';
  const actionLabel = isBind ? '绑定找回邮箱' : '重置登录密码';
  const subject = isBind
    ? `[StudyHub] 绑定找回邮箱验证码：${params.code}`
    : `[StudyHub] 重置密码验证码：${params.code}`;
  const text = [
    `你好，${params.username}：`,
    '',
    `你正在 StudyHub 申请${actionLabel}，本次 6 位验证码为：${params.code}`,
    '验证码 10 分钟内有效，单次使用且最多可输入验证 5 次。',
    '',
    '如果这不是你本人操作，请忽略此邮件。',
  ].join('\n');
  const html = `
    <div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI','PingFang SC','Microsoft YaHei',sans-serif;max-width:520px;margin:0 auto;padding:24px;background:#f4f2ec;color:#151719;border-top:4px solid #ffdb00;">
      <div style="font-size:11px;letter-spacing:2px;color:#5c6066;font-weight:700;margin-bottom:6px;">STUDYHUB ACCOUNT SECURITY</div>
      <h2 style="margin:0 0 14px;font-size:20px;">${actionLabel}验证码</h2>
      <p style="margin:0 0 14px;line-height:1.65;font-size:14px;">你好，<strong>${escapeHtml(params.username)}</strong>：你正在申请${actionLabel}，请在页面输入以下 6 位验证码：</p>
      <div style="background:#17181a;color:#ffdb00;font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:28px;font-weight:800;letter-spacing:8px;padding:16px 20px;text-align:center;margin:16px 0;">${params.code}</div>
      <p style="margin:0;font-size:12.5px;color:#5c6066;line-height:1.6;">验证码 <strong>10 分钟内有效</strong>，单次使用。如非本人操作，请忽略本邮件，你的账号不会发生任何变更。</p>
    </div>
  `.trim();

  if (provider === 'brevo') {
    const sender = parseSender(env.brevoSenderEmail, env.brevoSenderName);
    if (!sender || !env.brevoApiKey) {
      return { ok: false, error: 'MAIL_NOT_CONFIGURED' };
    }
    const res = await fetchImpl('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: {
        accept: 'application/json',
        'content-type': 'application/json',
        'api-key': env.brevoApiKey.trim(),
      },
      body: JSON.stringify({
        sender: { name: sender.name, email: sender.email },
        to: [{ email: params.to }],
        subject,
        htmlContent: html,
        textContent: text,
      }),
    });
    if (!res.ok) {
      return { ok: false, provider: 'brevo', error: `BREVO_HTTP_${res.status}` };
    }
    return { ok: true, provider: 'brevo' };
  }

  const res = await fetchImpl('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.resendApiKey!.trim()}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from: env.resendFromEmail!.trim(),
      to: [params.to],
      subject,
      text,
      html,
    }),
  });
  if (!res.ok) {
    return { ok: false, provider: 'resend', error: `RESEND_HTTP_${res.status}` };
  }
  return { ok: true, provider: 'resend' };
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

async function checkRateLimits(
  env: RecoveryEnv,
  fetchImpl: typeof fetch,
  nowMs: number,
  opts: { userId?: string; purpose: 'bind' | 'reset'; targetEmail?: string; ipHash?: string | null }
): Promise<{ limited: boolean; reason?: 'cooldown' | 'user_hour' | 'email_hour' | 'ip_hour'; waitSec?: number }> {
  const hourAgoIso = encodeURIComponent(new Date(nowMs - 3600_000).toISOString());

  if (opts.ipHash) {
    const ipRes = await serviceRest(
      env,
      fetchImpl,
      `/rest/v1/studyhub_email_codes?request_ip_hash=eq.${encodeURIComponent(opts.ipHash)}&created_at=gte.${hourAgoIso}&select=id&limit=${MAX_SENDS_PER_IP_HOUR}`
    );
    if (ipRes.ok && Array.isArray(ipRes.data) && ipRes.data.length >= MAX_SENDS_PER_IP_HOUR) {
      return { limited: true, reason: 'ip_hour' };
    }
  }

  if (opts.userId) {
    const userRes = await serviceRest(
      env,
      fetchImpl,
      `/rest/v1/studyhub_email_codes?user_id=eq.${encodeURIComponent(opts.userId)}&purpose=eq.${opts.purpose}&created_at=gte.${hourAgoIso}&select=id,created_at&order=created_at.desc&limit=${MAX_SENDS_PER_USER_HOUR}`
    );
    if (userRes.ok && Array.isArray(userRes.data)) {
      if (userRes.data.length > 0) {
        const latest = userRes.data[0] as { created_at?: string };
        if (latest.created_at) {
          const elapsedSec = Math.floor((nowMs - Date.parse(latest.created_at)) / 1000);
          if (elapsedSec >= 0 && elapsedSec < RESEND_COOLDOWN_SEC) {
            return { limited: true, reason: 'cooldown', waitSec: RESEND_COOLDOWN_SEC - elapsedSec };
          }
        }
      }
      if (userRes.data.length >= MAX_SENDS_PER_USER_HOUR) {
        return { limited: true, reason: 'user_hour' };
      }
    }
  }

  if (opts.targetEmail) {
    const emailRes = await serviceRest(
      env,
      fetchImpl,
      `/rest/v1/studyhub_email_codes?target_email=eq.${encodeURIComponent(opts.targetEmail)}&purpose=eq.${opts.purpose}&created_at=gte.${hourAgoIso}&select=id&limit=${MAX_SENDS_PER_EMAIL_HOUR}`
    );
    if (emailRes.ok && Array.isArray(emailRes.data) && emailRes.data.length >= MAX_SENDS_PER_EMAIL_HOUR) {
      return { limited: true, reason: 'email_hour' };
    }
  }

  return { limited: false };
}

async function invalidatePendingCodes(
  env: RecoveryEnv,
  fetchImpl: typeof fetch,
  userId: string,
  purpose: 'bind' | 'reset',
  nowIso: string
): Promise<void> {
  await serviceRest(
    env,
    fetchImpl,
    `/rest/v1/studyhub_email_codes?user_id=eq.${encodeURIComponent(userId)}&purpose=eq.${purpose}&consumed_at=is.null`,
    {
      method: 'PATCH',
      prefer: 'return=minimal',
      body: JSON.stringify({ consumed_at: nowIso }),
    }
  );
}

async function verifyAndConsumeCode(
  env: RecoveryEnv,
  fetchImpl: typeof fetch,
  pepper: string,
  nowMs: number,
  params: { userId: string; purpose: 'bind' | 'reset'; targetEmail: string; code: string }
): Promise<{ ok: boolean; error?: string }> {
  const nowIso = new Date(nowMs).toISOString();
  const query =
    `/rest/v1/studyhub_email_codes?user_id=eq.${encodeURIComponent(params.userId)}` +
    `&purpose=eq.${params.purpose}` +
    `&target_email=eq.${encodeURIComponent(params.targetEmail)}` +
    `&consumed_at=is.null&expires_at=gt.${encodeURIComponent(nowIso)}` +
    `&select=id,user_id,target_email,code_hash,expires_at,attempts,consumed_at,created_at` +
    `&order=created_at.desc&limit=1`;

  const res = await serviceRest(env, fetchImpl, query);
  if (!res.ok || !Array.isArray(res.data) || res.data.length === 0) {
    return { ok: false, error: '验证码无效或已过期，请重新获取' };
  }

  const row = res.data[0] as EmailCodeRow;
  if (row.attempts >= MAX_VERIFY_ATTEMPTS) {
    await serviceRest(env, fetchImpl, `/rest/v1/studyhub_email_codes?id=eq.${encodeURIComponent(row.id)}`, {
      method: 'PATCH',
      prefer: 'return=minimal',
      body: JSON.stringify({ consumed_at: nowIso }),
    });
    return { ok: false, error: '验证码错误次数过多，请重新获取' };
  }

  const expectedHash = await hmacSha256Hex(
    pepper,
    `${params.purpose}:${params.userId}:${params.targetEmail}:${params.code}`
  );

  if (!timingSafeEqualHex(row.code_hash, expectedHash)) {
    const nextAttempts = (Number(row.attempts) || 0) + 1;
    const patchBody: Record<string, unknown> = { attempts: nextAttempts };
    if (nextAttempts >= MAX_VERIFY_ATTEMPTS) {
      patchBody.consumed_at = nowIso;
    }
    await serviceRest(env, fetchImpl, `/rest/v1/studyhub_email_codes?id=eq.${encodeURIComponent(row.id)}`, {
      method: 'PATCH',
      prefer: 'return=minimal',
      body: JSON.stringify(patchBody),
    });
    const remaining = MAX_VERIFY_ATTEMPTS - nextAttempts;
    return {
      ok: false,
      error: remaining > 0 ? `验证码不正确，还可重试 ${remaining} 次` : '验证码错误次数过多，请重新获取',
    };
  }

  // Atomic conditional consume prevents concurrent double-use
  const consumeRes = await serviceRest(
    env,
    fetchImpl,
    `/rest/v1/studyhub_email_codes?id=eq.${encodeURIComponent(row.id)}&consumed_at=is.null`,
    {
      method: 'PATCH',
      prefer: 'return=representation',
      body: JSON.stringify({ consumed_at: nowIso }),
    }
  );
  if (!consumeRes.ok || !Array.isArray(consumeRes.data) || consumeRes.data.length === 0) {
    return { ok: false, error: '验证码已被使用，请重新获取' };
  }

  return { ok: true };
}

export async function handleAccountRecoveryRequest(
  req: Request,
  deps?: RecoveryDeps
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

  const pepper = env.emailCodePepper || env.serviceRoleKey;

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
  const ipHash = clientIp ? await hmacSha256Hex(pepper, `ip:${clientIp}`) : null;

  try {
    // ------------------------------------------------------------------
    // 1. bind_send_code (Authenticated user)
    // ------------------------------------------------------------------
    if (action === 'bind_send_code') {
      const user = await verifyBearerUser(req, env, fetchImpl);
      if (!user) return errorResponse('登录状态已失效，请重新登录后再试', 401, 'UNAUTHORIZED');

      const currentPassword = String(body.current_password ?? '');
      const email = normalizeEmail(body.email);
      if (!currentPassword) return errorResponse('请输入当前登录密码以确认身份', 400, 'MISSING_PASSWORD');
      if (!isValidRecoveryEmail(email)) {
        return errorResponse('请输入有效的常用邮箱地址（不能使用站内占位域名）', 400, 'INVALID_EMAIL');
      }

      const pwdOk = await verifyCurrentPassword(user.email, currentPassword, req, env, fetchImpl);
      if (!pwdOk) return errorResponse('当前密码不正确', 400, 'WRONG_PASSWORD');

      const existingRes = await serviceRest(
        env,
        fetchImpl,
        `/rest/v1/studyhub_user_recovery?email=eq.${encodeURIComponent(email)}&select=user_id&limit=1`
      );
      if (existingRes.ok && Array.isArray(existingRes.data) && existingRes.data.length > 0) {
        const owner = existingRes.data[0] as { user_id?: string };
        if (owner.user_id === user.id) {
          return errorResponse('当前账号已绑定该邮箱，无需重复绑定', 400, 'ALREADY_BOUND_SAME');
        }
        return errorResponse('该邮箱已被其他账号绑定，请更换邮箱', 409, 'EMAIL_TAKEN');
      }

      const rate = await checkRateLimits(env, fetchImpl, nowMs, {
        userId: user.id,
        purpose: 'bind',
        targetEmail: email,
        ipHash,
      });
      if (rate.limited) {
        const msg =
          rate.reason === 'cooldown' && rate.waitSec
            ? `发送过于频繁，请在 ${rate.waitSec} 秒后重试`
            : '发送验证码过于频繁，请 1 小时后再试';
        return errorResponse(msg, 429, 'RATE_LIMITED');
      }

      if (!resolveEmailProvider(env)) {
        return errorResponse('邮件发信服务尚未配置，请联系管理员处理', 503, 'MAIL_NOT_CONFIGURED');
      }

      const code = generateSixDigitCode();
      const codeHash = await hmacSha256Hex(pepper, `bind:${user.id}:${email}:${code}`);
      const expiresAt = new Date(nowMs + CODE_TTL_MS).toISOString();

      await invalidatePendingCodes(env, fetchImpl, user.id, 'bind', nowIso);

      const insRes = await serviceRest(env, fetchImpl, '/rest/v1/studyhub_email_codes', {
        method: 'POST',
        prefer: 'return=representation',
        body: JSON.stringify({
          purpose: 'bind',
          user_id: user.id,
          target_email: email,
          code_hash: codeHash,
          expires_at: expiresAt,
          request_ip_hash: ipHash,
        }),
      });
      if (!insRes.ok || !Array.isArray(insRes.data) || insRes.data.length === 0) {
        return errorResponse('生成验证码失败，请稍后重试', 500, 'CODE_STORE_FAILED');
      }
      const inserted = insRes.data[0] as { id: string };

      const mail = await sendVerificationEmail(env, fetchImpl, {
        to: email,
        code,
        purpose: 'bind',
        username: user.username,
      });
      if (!mail.ok) {
        await serviceRest(env, fetchImpl, `/rest/v1/studyhub_email_codes?id=eq.${encodeURIComponent(inserted.id)}`, {
          method: 'PATCH',
          prefer: 'return=minimal',
          body: JSON.stringify({ consumed_at: nowIso }),
        });
        return errorResponse('验证邮件发送失败，请检查邮箱地址或稍后重试', 502, 'MAIL_SEND_FAILED');
      }

      const masked = maskEmail(email);
      return jsonResponse({
        ok: true,
        cooldown_sec: RESEND_COOLDOWN_SEC,
        masked_email: masked,
        message: `验证码已发送至 ${masked}，10 分钟内有效`,
      });
    }

    // ------------------------------------------------------------------
    // 2. bind_verify (Authenticated user)
    // ------------------------------------------------------------------
    if (action === 'bind_verify') {
      const user = await verifyBearerUser(req, env, fetchImpl);
      if (!user) return errorResponse('登录状态已失效，请重新登录后再试', 401, 'UNAUTHORIZED');

      const email = normalizeEmail(body.email);
      const code = String(body.code ?? '').trim();
      if (!isValidRecoveryEmail(email)) return errorResponse('邮箱格式无效', 400, 'INVALID_EMAIL');
      if (!SIX_DIGIT_RE.test(code)) return errorResponse('请输入 6 位数字验证码', 400, 'INVALID_CODE');

      const verified = await verifyAndConsumeCode(env, fetchImpl, pepper, nowMs, {
        userId: user.id,
        purpose: 'bind',
        targetEmail: email,
        code,
      });
      if (!verified.ok) return errorResponse(verified.error || '验证码校验失败', 400, 'CODE_VERIFY_FAILED');

      const existingRes = await serviceRest(
        env,
        fetchImpl,
        `/rest/v1/studyhub_user_recovery?email=eq.${encodeURIComponent(email)}&select=user_id&limit=1`
      );
      if (existingRes.ok && Array.isArray(existingRes.data) && existingRes.data.length > 0) {
        const owner = existingRes.data[0] as { user_id?: string };
        if (owner.user_id && owner.user_id !== user.id) {
          return errorResponse('该邮箱已被其他账号绑定，请更换邮箱', 409, 'EMAIL_TAKEN');
        }
      }

      const upsertRes = await serviceRest(env, fetchImpl, '/rest/v1/studyhub_user_recovery?on_conflict=user_id', {
        method: 'POST',
        prefer: 'resolution=merge-duplicates,return=minimal',
        body: JSON.stringify({
          user_id: user.id,
          email,
          verified_at: nowIso,
          updated_at: nowIso,
        }),
      });
      if (!upsertRes.ok) {
        return errorResponse('保存找回邮箱失败，请稍后重试', 500, 'BIND_SAVE_FAILED');
      }

      const masked = maskEmail(email);
      return jsonResponse({
        ok: true,
        email,
        masked_email: masked,
        verified_at: nowIso,
        message: `找回邮箱 ${masked} 已绑定成功`,
      });
    }

    // ------------------------------------------------------------------
    // 3. unbind_email (Authenticated user)
    // ------------------------------------------------------------------
    if (action === 'unbind_email') {
      const user = await verifyBearerUser(req, env, fetchImpl);
      if (!user) return errorResponse('登录状态已失效，请重新登录后再试', 401, 'UNAUTHORIZED');

      const currentPassword = String(body.current_password ?? '');
      if (!currentPassword) return errorResponse('请输入当前密码以确认解绑', 400, 'MISSING_PASSWORD');

      const pwdOk = await verifyCurrentPassword(user.email, currentPassword, req, env, fetchImpl);
      if (!pwdOk) return errorResponse('当前密码不正确', 400, 'WRONG_PASSWORD');

      const delRes = await serviceRest(
        env,
        fetchImpl,
        `/rest/v1/studyhub_user_recovery?user_id=eq.${encodeURIComponent(user.id)}`,
        { method: 'DELETE', prefer: 'return=minimal' }
      );
      if (!delRes.ok) {
        return errorResponse('解绑邮箱失败，请稍后重试', 500, 'UNBIND_FAILED');
      }
      await invalidatePendingCodes(env, fetchImpl, user.id, 'bind', nowIso);

      return jsonResponse({ ok: true, message: '已解除找回邮箱绑定' });
    }

    // ------------------------------------------------------------------
    // 4. forgot_send_code (Anonymous, anti-enumeration)
    // ------------------------------------------------------------------
    if (action === 'forgot_send_code') {
      const identifier = String(body.identifier ?? '').trim();
      if (!identifier || identifier.length > 254) {
        return errorResponse('请输入用户名或已绑定的邮箱', 400, 'MISSING_IDENTIFIER');
      }

      // IP-level rate limit is safe to return 429 (does not leak whether account exists)
      const ipRate = await checkRateLimits(env, fetchImpl, nowMs, {
        purpose: 'reset',
        ipHash,
      });
      if (ipRate.limited) {
        return errorResponse('请求过于频繁，请稍后再试', 429, 'RATE_LIMITED');
      }

      if (!resolveEmailProvider(env)) {
        return errorResponse('邮件发信服务尚未配置，请联系管理员处理', 503, 'MAIL_NOT_CONFIGURED');
      }

      const target = await resolveRecoveryTarget(identifier, env, fetchImpl);
      if (!target || !target.email) {
        return jsonResponse({ ok: true, cooldown_sec: RESEND_COOLDOWN_SEC, message: GENERIC_FORGOT_MESSAGE });
      }

      // Per-user / per-email throttling silently returns generic 200 to avoid account enumeration
      const userRate = await checkRateLimits(env, fetchImpl, nowMs, {
        userId: target.user_id,
        purpose: 'reset',
        targetEmail: target.email,
      });
      if (userRate.limited) {
        return jsonResponse({ ok: true, cooldown_sec: RESEND_COOLDOWN_SEC, message: GENERIC_FORGOT_MESSAGE });
      }

      const code = generateSixDigitCode();
      const codeHash = await hmacSha256Hex(pepper, `reset:${target.user_id}:${target.email}:${code}`);
      const expiresAt = new Date(nowMs + CODE_TTL_MS).toISOString();

      await invalidatePendingCodes(env, fetchImpl, target.user_id, 'reset', nowIso);

      const insRes = await serviceRest(env, fetchImpl, '/rest/v1/studyhub_email_codes', {
        method: 'POST',
        prefer: 'return=representation',
        body: JSON.stringify({
          purpose: 'reset',
          user_id: target.user_id,
          target_email: target.email,
          code_hash: codeHash,
          expires_at: expiresAt,
          request_ip_hash: ipHash,
        }),
      });
      if (!insRes.ok || !Array.isArray(insRes.data) || insRes.data.length === 0) {
        return errorResponse('发送失败，请稍后重试', 500, 'CODE_STORE_FAILED');
      }
      const inserted = insRes.data[0] as { id: string };

      const mail = await sendVerificationEmail(env, fetchImpl, {
        to: target.email,
        code,
        purpose: 'reset',
        username: target.username,
      });
      if (!mail.ok) {
        await serviceRest(env, fetchImpl, `/rest/v1/studyhub_email_codes?id=eq.${encodeURIComponent(inserted.id)}`, {
          method: 'PATCH',
          prefer: 'return=minimal',
          body: JSON.stringify({ consumed_at: nowIso }),
        });
        return errorResponse('邮件服务暂时不可用，请稍后重试或联系管理员', 502, 'MAIL_SEND_FAILED');
      }

      return jsonResponse({ ok: true, cooldown_sec: RESEND_COOLDOWN_SEC, message: GENERIC_FORGOT_MESSAGE });
    }

    // ------------------------------------------------------------------
    // 5. forgot_reset_password (Anonymous, code verified)
    // ------------------------------------------------------------------
    if (action === 'forgot_reset_password') {
      const identifier = String(body.identifier ?? '').trim();
      const code = String(body.code ?? '').trim();
      const newPassword = String(body.new_password ?? '');

      if (!identifier) return errorResponse('请输入用户名或已绑定的邮箱', 400, 'MISSING_IDENTIFIER');
      if (!SIX_DIGIT_RE.test(code)) return errorResponse('请输入 6 位数字验证码', 400, 'INVALID_CODE');
      if (newPassword.length < 6 || newPassword.length > 128) {
        return errorResponse('新密码长度需为 6–128 位字符', 400, 'INVALID_PASSWORD');
      }

      const target = await resolveRecoveryTarget(identifier, env, fetchImpl);
      if (!target || !target.email) {
        return errorResponse('验证码无效或已过期，请重新获取', 400, 'CODE_VERIFY_FAILED');
      }

      const verified = await verifyAndConsumeCode(env, fetchImpl, pepper, nowMs, {
        userId: target.user_id,
        purpose: 'reset',
        targetEmail: target.email,
        code,
      });
      if (!verified.ok) return errorResponse(verified.error || '验证码校验失败', 400, 'CODE_VERIFY_FAILED');

      // Update password via Auth Admin API; preserves user_id, placeholder email, and studyhub_saves
      const updRes = await serviceRest(
        env,
        fetchImpl,
        `/auth/v1/admin/users/${encodeURIComponent(target.user_id)}`,
        {
          method: 'PUT',
          body: JSON.stringify({ password: newPassword }),
        }
      );
      if (!updRes.ok) {
        return errorResponse('重置密码失败，请稍后重试', 500, 'PASSWORD_UPDATE_FAILED');
      }

      return jsonResponse({
        ok: true,
        username: target.username,
        message: '密码已重置成功，请使用新密码登录',
      });
    }

    // ------------------------------------------------------------------
    // 6. admin_reset_password (Authenticated admin; target cannot be admin)
    // ------------------------------------------------------------------
    if (action === 'admin_reset_password') {
      const caller = await verifyBearerUser(req, env, fetchImpl);
      if (!caller) return errorResponse('管理员会话已失效，请重新登录控制台', 401, 'UNAUTHORIZED');

      const callerIsAdmin = await isAdminUser(caller.id, env, fetchImpl);
      if (!callerIsAdmin) {
        return errorResponse('当前账号无管理员权限，禁止执行重置操作', 403, 'FORBIDDEN');
      }

      const targetUserId = String(body.target_user_id ?? '').trim();
      if (!UUID_RE.test(targetUserId)) {
        return errorResponse('目标用户 ID 无效', 400, 'INVALID_USER_ID');
      }

      if (targetUserId === caller.id || (await isAdminUser(targetUserId, env, fetchImpl))) {
        return errorResponse('为防止管理员账号自锁，禁止重置管理员密码', 403, 'CANNOT_RESET_ADMIN');
      }

      const targetRes = await serviceRest(
        env,
        fetchImpl,
        `/auth/v1/admin/users/${encodeURIComponent(targetUserId)}`
      );
      if (!targetRes.ok || !targetRes.data || typeof targetRes.data !== 'object') {
        return errorResponse('目标账号不存在或已被删除', 404, 'USER_NOT_FOUND');
      }
      const targetUser = targetRes.data as Record<string, unknown>;
      const targetMeta = (targetUser.user_metadata as Record<string, unknown> | undefined) || {};
      const targetEmail = typeof targetUser.email === 'string' ? targetUser.email : '';
      const targetUsername =
        (typeof targetMeta.username === 'string' && targetMeta.username.trim()) ||
        (targetEmail ? targetEmail.split('@')[0] : targetUserId.slice(0, 8));

      const tempPassword = generateTempPassword(12);
      const updRes = await serviceRest(
        env,
        fetchImpl,
        `/auth/v1/admin/users/${encodeURIComponent(targetUserId)}`,
        {
          method: 'PUT',
          body: JSON.stringify({ password: tempPassword }),
        }
      );
      if (!updRes.ok) {
        return errorResponse('重置目标账号密码失败，请稍后重试', 500, 'PASSWORD_UPDATE_FAILED');
      }

      await invalidatePendingCodes(env, fetchImpl, targetUserId, 'reset', nowIso);

      return jsonResponse({
        ok: true,
        user_id: targetUserId,
        username: targetUsername,
        temp_password: tempPassword,
        message: '已重置密码，请立即复制一次性临时密码并提醒用户登录后修改',
      });
    }

    return errorResponse('不支持的操作类型', 400, 'UNKNOWN_ACTION');
  } catch {
    return errorResponse('服务内部异常，请稍后重试', 500, 'INTERNAL_ERROR');
  }
}

if (typeof Deno !== 'undefined' && typeof Deno.serve === 'function') {
  Deno.serve((req: Request) => handleAccountRecoveryRequest(req));
}
