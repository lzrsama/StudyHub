Status: READY_FOR_AGY

# 规划 · 可选邮箱找回密码、自主改密与管理后台重置系统

> 遵循 `AGENTS.md` 与 `docs/plans/TEMPLATE.md`。本阶段仅提交本规划，不写功能代码；不操作线上 Supabase、不合并 `main`、不推送远端。

## 1. 目标与边界

- **范围**：全套实现可选绑定/换绑/解绑邮箱、6 位验证码找回密码、已登录自主改密、管理后台一键重置密码；发信默认支持 **Brevo 单邮箱 HTTP API**，同时保留 **Resend HTTP API** 兼容（日后有个人域名可无缝切换）。
- **不变式与兼容**：
  - 保留 **3 秒免邮箱纯用户名注册**（`<username>@users.studyhub.app`），老用户与未绑邮箱用户 100% 无感兼容。
  - **零外部 CDN**（全站离线静态 HTML/CSS/JS，Edge Function 仅用 Deno 原生 API）。
  - **不改任何 `localStorage` 进度键（`SYNC_KEYS`）及学科子页**；后端未部署时安全功能优雅降级，不影响登录、同步与离线备份。
  - UI 严格遵循 `studyhub-endfield-ui`（`#f4f2ec` / `#e6ede3` / `#1a1917` 三主题、`#17181a` 顶栏、`#ffdb00` 信号黄 + `#171819` 暗墨）及 1440 / 390 / 320 响应式。

## 2. 数据库迁移契约

计划文件：`supabase/migrations/20261224180000_email_recovery.sql`（幂等编写，不动现有三张业务表结构）。

- **`public.studyhub_user_recovery`**：
  - 列：`user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE`、`email text NOT NULL CHECK (email = lower(btrim(email)))`、`verified_at timestamptz NOT NULL DEFAULT now()`、`updated_at timestamptz NOT NULL DEFAULT now()`。
  - 索引：`UNIQUE (email)`（因列约束已强制规范小写，天然唯一）。
  - 安全：开启 RLS；`REVOKE ALL FROM PUBLIC, anon, authenticated`；仅 `GRANT SELECT TO authenticated` 并建策略 `(SELECT auth.uid()) = user_id`；写入/删除仅限 `service_role`。
- **`public.studyhub_email_codes`**：
  - 列：`id uuid PRIMARY KEY DEFAULT gen_random_uuid()`、`purpose text NOT NULL CHECK (purpose IN ('bind','reset'))`、`user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE`、`target_email text NOT NULL`、`code_hash text NOT NULL`、`expires_at timestamptz NOT NULL`、`attempts int NOT NULL DEFAULT 0`、`consumed_at timestamptz`、`request_ip_hash text`、`created_at timestamptz NOT NULL DEFAULT now()`。
  - 索引：`(user_id, purpose, created_at DESC)`、`(request_ip_hash, created_at DESC)`、`(expires_at)`。
  - 安全：开启 RLS；`REVOKE ALL FROM PUBLIC, anon, authenticated`，仅 `service_role` 可访问。
- **内部查找 RPC `public.studyhub_resolve_recovery_target(p_identifier text)`**：
  - `SECURITY DEFINER`，`SET search_path = ''`；`REVOKE ALL FROM PUBLIC, anon, authenticated`，仅 `GRANT EXECUTE TO service_role`。
  - 返回 `TABLE (user_id uuid, username text, email text)`：入参含 `@` 时按 `lower(btrim(p_identifier))` 查 `studyhub_user_recovery` 并连 `auth.users`；否则按 `lower(btrim(p_identifier)) || '@users.studyhub.app'` 定位 `auth.users` 并左连绑定邮箱。
- **增量升级 `public.get_studyhub_admin_dashboard()`**：
  - 完整保留原 `generated_at / admin_username / summary / online_pages / users` 字段及 `studyhub_admins` 校验。
  - `summary` 新增 `email_bound_users`（int）；`users[]` 每项新增 `user_id`（uuid）、`has_email`（boolean）、`masked_email`（服务端脱敏如 `a***@domain.com`，未绑为 `null`，禁止返回明文邮箱）。

## 3. 单一 Edge Function 契约

计划文件：`supabase/functions/account-recovery/index.ts`、`supabase/config.toml`（配置 `[functions.account-recovery]` 下 `verify_jwt = false`）。

- **运行时与安全**：纯 Deno 原生 `Deno.serve` + `fetch` + Web Crypto（零外部 npm 依赖），完整 CORS（含 `OPTIONS` 预检及 `apikey, authorization, content-type`）。
- **鉴权规则**：需登录动作在函数内调 `${SUPABASE_URL}/auth/v1/user` 校验真实 Bearer JWT；管理员动作再查 `public.studyhub_admins`（不信任 `user_metadata`），且**禁止重置管理员账号**。
- **验证码与频控**：6 位数字、10 分钟有效、单次消费（`consumed_at`）、最多 5 次验证失败即失效；重发使同 `(user_id, purpose)` 未消费旧码作废；60s 发送冷却 + 单账号每小时最多 5 次 + 匿名找回单 IP 哈希每小时最多 10 次；HMAC-SHA256 密钥优先 `EMAIL_CODE_PEPPER`，未设时回退 `SUPABASE_SERVICE_ROLE_KEY`，常量时间比对。
- **发信通道与 Secrets**：支持双通道自动路由（优先 `EMAIL_PROVIDER` 显式指定，未指定时有 Brevo 配置优先 Brevo、否则回退 Resend）：
  - **Brevo 单邮箱 HTTP API（默认推荐，无需个人域名）**：`BREVO_API_KEY`、`BREVO_SENDER_EMAIL`（兼容纯邮箱与 `StudyHub <xxx@gmail.com>` 格式）、可选 `BREVO_SENDER_NAME`（默认 `StudyHub`）。
  - **Resend HTTP API（保留兼容）**：`RESEND_API_KEY`、`RESEND_FROM_EMAIL`。
  - 可选 `EMAIL_PROVIDER`（`brevo` / `resend`）、`EMAIL_CODE_PEPPER`；复用内置 `SUPABASE_URL` / `SUPABASE_SERVICE_ROLE_KEY` / `SUPABASE_ANON_KEY`。
- **动作契约**（统一 `POST /functions/v1/account-recovery`，响应 `{ ok: true, ... }` 或 `{ ok: false, error, code? }`）：

| `action` | 鉴权 | 请求字段 | 行为与关键返回 |
| --- | --- | --- | --- |
| `bind_send_code` | 用户 JWT | `current_password`, `email` | 验当前密码 + 邮箱格式/未占用 + 频控 → 存哈希并经 Brevo/Resend 发 6 位码 → `{ ok, cooldown_sec, masked_email }` |
| `bind_verify` | 用户 JWT | `email`, `code` | 验码哈希与 `attempts < 5` → 消费码 → `upsert studyhub_user_recovery`（支持首绑与换绑）→ `{ ok, masked_email }` |
| `unbind_email` | 用户 JWT | `current_password` | 验当前密码 → 删除本人 `studyhub_user_recovery` 行 → `{ ok }` |
| `forgot_send_code` | 匿名 | `identifier`（用户名或邮箱） | 调内部 RPC 解析 + 账号/IP 双频控；匹配已绑邮箱则发码；**一律返回统一防枚举文案** `{ ok, message }` |
| `forgot_reset_password` | 匿名 | `identifier`, `code`, `new_password` | 校验新密码 ≥6 位 + 验码并消费 → Auth Admin API 改密（保持原 `user_id` 与云存档不变）→ `{ ok }` |
| `admin_reset_password` | 管理员 JWT | `target_user_id` | 验管理员且目标非管理员 → 生成 12 位易读一次性临时密码 → Auth Admin API 改密 → `{ ok, username, temp_password }` |

## 4. 前端改动与现有代码适配点

仅改 `shared/cloud-sync.js` 与 `index.html`，不改任何学科子页。

- **`shared/cloud-sync.js`**：
  - 新增 `changePassword(currentPassword, newPassword)`：用 `${session.username.toLowerCase()}@${CONFIG.emailDomain}` 调 `/auth/v1/token?grant_type=password` 校验旧密码并更新会话，再调 `PUT /auth/v1/user` 更新密码。
  - 新增 `getRecoveryStatus()`：查本人 `studyhub_user_recovery`；若远端未建表（404/表缺失）降级返回 `{ supported: false, bound: false, email: null, maskedEmail: null }`。
  - 新增 `callAccountRecovery(action, payload, opts)` 及语义方法：`sendBindEmailCode`、`verifyBindEmailCode`、`unbindRecoveryEmail`、`sendForgotCode`、`resetPasswordWithCode`、`adminResetUserPassword`。
  - **关键适配**：`adminResetUserPassword` 须走 `getActiveAdminSession()`（兼容 `adminSessionOverride`）；Edge Function 请求须透传后端中文 `error`（避免被现有 `translateError` 的通用 `status === 403` 覆盖）；接口 404/不可达时返回友好降级提示。
- **`index.html`**：
  - **登录/注册（`#cloud-signed-out`）**：登录态新增「忘记密码？」切换至验证码找回子视图（发码倒计时 + 输码改密 + 返回登录）；注册 `.privacy-sub` 更新为“仍免邮箱 3 秒注册，登录后可随时可选绑定/换绑/解绑邮箱”。
  - **已登录账号（`#cloud-signed-in`）**：新增可折叠「账号安全」区块（邮箱状态 + 绑定/换绑/解绑 + 自主修改密码）。**CSS 适配**：补充 `.field input[type="email"]` 样式，并为 `#account-modal .modal-sheet` 增加 `max-height: 92dvh; overflow-y: auto` 避免窄屏裁切。
  - **管理后台（`#admin-modal`）**：KPI 副文补充已绑邮箱人数（保持 4 卡网格）；用户表新增「找回邮箱」（脱敏展示且纳入搜索）与「操作」列（非管理员行支持二次确认「重置密码」+ 弹窗内一次性临时密码一键复制面板，管理员行禁操作）；同步更新空表 `colspan`（5→7）及底部 `.admin-privacy-foot` 说明。

## 5. 改动文件清单

| 文件路径 | 类型 | 职责 |
| --- | --- | --- |
| `supabase/migrations/20261224180000_email_recovery.sql` | 新增 | 安全表、RLS/最小授权、内部查找 RPC、增量升级管理看板 RPC |
| `supabase/config.toml` | 新增 | 声明 `[functions.account-recovery]` `verify_jwt = false` |
| `supabase/functions/account-recovery/index.ts` | 新增 | 6 个账号安全与找回动作的零依赖 Deno Edge Function |
| `shared/cloud-sync.js` | 修改 | 自主改密、绑定状态查询、Edge Function 封装与优雅降级 |
| `index.html` | 修改 | 忘记密码、账号安全区块、管理后台邮箱状态与重置密码 UI |

## 6. 精简验收清单

**本地实现与 Mock 验证：**
- [ ] `shared/cloud-sync.js`、`index.html` 内联脚本与 `account-recovery/index.ts` 语法无报错，零外部 CDN。
- [ ] Mock 走通全部 6 条核心路径：绑定/换绑/解绑邮箱、6 位码找回改密、自主改密、管理后台重置非管理员密码与复制临时密码。
- [ ] 老用户与未绑邮箱用户登录、注册、云同步、离线备份 100% 正常；`SYNC_KEYS` 与子页零改动；后端未部署时安全功能优雅降级。
- [ ] 安全边界核验：两表 RLS 正确、`forgot_send_code` 防枚举、管理员禁止重置管理员、管理看板无明文邮箱。
- [ ] 三主题（`#f4f2ec` / `#e6ede3` / `#1a1917`）与 1440 / 390 / 320 宽度下弹窗、表单与管理表格无错位溢出。

**上线前验证（依赖真实 Supabase 迁移、Edge Function 部署与 Brevo/Resend 发信）：**
- [ ] 线上应用迁移 SQL、部署 `account-recovery` 并配置 Brevo（`BREVO_API_KEY`、`BREVO_SENDER_EMAIL`，可选 `BREVO_SENDER_NAME`）或 Resend（`RESEND_API_KEY`、`RESEND_FROM_EMAIL`）。
- [ ] 真实邮箱端到端验证：绑定 → 找回改密 → 新密码登录且云端进度完整保留 → 管理后台重置非管理员密码。
