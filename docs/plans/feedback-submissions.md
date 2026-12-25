Status: READY_FOR_REVIEW

# 规划 · 反馈与投稿功能（第一期）

> 遵循 `AGENTS.md` 与 `docs/plans/TEMPLATE.md`。本阶段仅产出并提交本规划文档，**不编写任何功能代码、SQL 迁移或 Edge Function，不操作线上 Supabase，不合并 `main`，不推送远端**。
> 规划细化到实现方可直接按契约施工，无需临场做设计决策。

---

## 0. 目标、线上基线与设计约束

### 目标
为 StudyHub 建立一套轻量、离线友好、隐私安全的「内容纠错 + 资料补充 + 未收录科目投稿 + 功能建议 + Bug 反馈」闭环系统（第一期），让使用各学科资料的同学无需跳转外部工具即可随手报障或投稿，并让站长在现有 `#admin` 管理控制台内一站式收件、预览/下载附件、流转状态与沉淀备注。

### 已核实的线上 Supabase 基线（项目 `gsvvbiyrycxlwtxhrppp`）
- **现有 `public` 表（均已开启 RLS）**：`studyhub_saves`、`studyhub_admins`（当前 1 位管理员）、`studyhub_presence`、`studyhub_user_recovery`、`studyhub_email_codes`。
- **现有 `storage.buckets`**：**当前为空 `[]`**（尚未创建任何存储桶，实现与部署阶段绝不可假设已存在）。
- **现有 Edge Functions**：`account-recovery`（`ACTIVE`，`verify_jwt = false`，纯 Deno 零外部依赖）。
- **现有邮件通道 Secrets**：已配置 `BREVO_API_KEY` 与 `BREVO_SENDER_EMAIL`（Brevo 免费单邮箱 HTTP API，每日上限 300 封；站长无个人域名，**不使用 Resend**）。

### 设计与技术底线
- **统一视觉系统**：严格遵循 `studyhub-endfield-ui`（米白 `#f4f2ec` / 护眼 `#e6ede3` / 深褐 `#1a1917` 三主题联动、深色顶栏 `#17181a`、信号黄 `#ffdb00` + 暗墨 `#171819` 主按钮、直角细线边框、等宽编号，无玻璃拟态或花哨渐变）。
- **零外部 CDN**：前端纯静态原生 HTML/CSS/JS + 内联 SVG；Edge Function 仅使用 Deno 原生 `Deno.serve` + `fetch` + Web Crypto API。
- **零回归兼容**：保持 18 个既有 `SYNC_KEYS`、`studyhub_theme_v1` + `LEGACY_THEME_KEYS`、免邮箱 3 秒注册、跨设备云同步、7 天非模态未绑邮箱提醒横幅及离线备份 100% 不变；实现收尾同步更新 `index.html` 更新记录（`CHANGELOG`）。

---

## 1. 入口设计与页面结构

### 1.1 全站右下角常驻悬浮按钮「反馈 / 投稿」
- **挂载方式**：通过零依赖共享脚本 `shared/feedback-widget.js` 自动挂载至 `index.html` 及当前在架 7 份资料页（共 8 页；若用户直接访问暂隐页 `cet4/sprint.html`，脚本也可容错运行但默认不将其列入在架 7 份下拉选项）。脚本在加载时自动向 `<head>` 注入 `<style id="sh-fb-style">`（复用各页已有 CSS 变量并给足回退值），每页仅需在 `cloud-sync.js` 后追加 1 行 `<script>` 标签，避免引入额外 CSS 请求。
- **视觉与交互规格**：
  - 桌面端（`> 640px`）：固定定位 `right: 20px; bottom: 20px; z-index: 65`，深色工业按钮底板 `#17181a`、边框 `1px solid #3a3d42`、左侧 `3px` 信号黄 `#ffdb00` 定位条、内联 SVG 图标 + 文案 `反馈 / 投稿`，高度 `40px`，悬停/聚焦切换为信号黄 `#ffdb00` 底 + `#171819` 暗墨字；支持键盘 `Tab` 聚焦与 `Enter/Space` 打开。
  - 移动端（`<= 640px`）：贴靠 `right: 12px; bottom: calc(14px + env(safe-area-inset-bottom, 0px))`，高度 `36px`，紧凑内边距；在 `<= 380px` 极窄屏（含 320px）缩短文字为 `反馈`（保留完整 `aria-label="反馈与投稿"`），确保宽度 `<= 82px`，不遮挡刷题页底部「上一题 / 下一题」与页脚「管理员入口」。
  - 打印样式：`@media print { .sh-fb-fab, .sh-fb-ribbon-btn, #sh-fb-dialog { display: none !important; } }`。
- **既有悬浮/固定层核查与避让策略**（已逐页核对 `position: fixed` 与 `z-index`）：

| 页面 / 模块 | 现有固定控件与层级 | 避让方案 |
| --- | --- | --- |
| 全部 7 份子页侧滑目录抽屉 | `.sidebar-backdrop`（`z-index: 70`）、`.sidebar`（`z-index: 80`） | 悬浮按钮固定 `z-index: 65`，天然位于抽屉遮罩之下，打开目录时自动退居背景，不穿帮。 |
| `shared/cloud-sync.js` | `.sh-reload-toast`（`right: 20px; bottom: 20px; z-index: 9999`） | 将 `.sh-reload-toast` 的 `bottom` 抬升至 `72px`（移动端 `62px`），同时保持 `z-index: 9999`，两者上下错开互不遮挡。 |
| `gaoshu/formulas.html` | `.toast`（`right: 24px; bottom: 24px; z-index: 95`） | 将该页 `.toast` 的 `bottom` 调整为 `74px`（保持 `z-index: 95`），避免操作提示与右下角按钮重叠。 |
| `academic-english/vocab.html` | `.audio-dock`（`bottom: 14px; left: 50%; z-index: 55`，展开时带 `.open`）与 `.toast`（`bottom: 22px; left: 50%; z-index: 99`） | `feedback-widget.js` 监听 `#audioDock` 的 `class` 变化（`MutationObserver` + 初始检测）：当 `.audio-dock.open` 激活时，给悬浮按钮添加 `.sh-fb-fab--lifted`，自动抬升至 `bottom: calc(96px + env(safe-area-inset-bottom, 0px))`（390/320px 窄屏按 `audioDock.offsetHeight + 22px` 动态计算），绝不压住音频播放栏。 |
| `index.html` 与其余 5 页 | 无右下角固定控件；`index.html` 页脚右侧 `#admin-entry-btn` 为文档流按钮 | 给 `index.html` 的 `.site-footer` 在移动端增加 `padding-bottom: 52px`，确保滚到底部时页脚「管理员入口」与悬浮按钮留足安全间距。 |
| 反馈弹窗本身 `#sh-fb-dialog` | 原生 `<dialog>` 调用 `showModal()` | 处于浏览器 Top Layer，天然高于全站所有 `z-index`（含 `topbar` 与抽屉），关闭后还原触发元素焦点。 |

### 1.2 7 份在架资料页「纠错 / 补充这份」快捷入口
- **统一挂载位置**：经核查，全部 7 份在架资料页均具备完全一致的 `<section class="scene-ribbon"><div class="scene-ribbon-inner">...<div class="scene-tag">...</div></div></section>` 结构。
  - `shared/feedback-widget.js` 识别当前处于 7 份在架资料页之一时，自动在 `.scene-ribbon-inner` 右侧插入 `.sh-fb-ribbon-actions` 容器（与 `.scene-tag` 纵向或水平并列），内含工业风小按钮 **`纠错 / 补充这份`**（图标 + 文字，边框细线 + 悬停信号黄高亮）。
  - **移动端适配**：各页在窄屏下会隐藏 `.scene-tag`，但 `.sh-fb-ribbon-actions` 独立于 `.scene-tag` 之外，在窄屏下折行至标题下方左对齐紧凑展示（单行高度 `28px`），确保 390/320px 手机端仍可一键纠错，且完全不拥挤 `.topbar` 导航栏。
- **点击行为**：直接打开反馈弹窗并跳过第一步，进入第二步表单：
  - 默认选中类型为 **`内容纠错`**（顶部提供快捷切换条：`内容纠错` / `补充现有学科` / `更换其他类型`）；
  - 自动预填当前页面的**学科**、**资料 ID/名称**、**当前阅读章节/题号**（可由用户微调）与**页面 URL**。
- **7 份在架资料页上下文自动提取规则表**：

| 资料 ID | 页面路径 | 学科 (`subject_id`) | 当前阅读章节 / 位置 (`section_ref`) 动态提取规则（按优先级回退） |
| --- | --- | --- | --- |
| `gaoshu-formulas` | `gaoshu/formulas.html` | `gaoshu`（高等数学） | 1) `#study-sheet .sheet-header .breadcrumb` + `.paper-title`；2) `.nav-item.active` 文本；3) 当前顶部 `.mode-tab.active` 名称 |
| `gaoshu-series-course` | `gaoshu/series-course.html` | `gaoshu`（高等数学） | 1) `.lesson-nav-btn.active` 文本 + `#lesson-sheet .paper-title`；2) 当前激活实验/测验面板标题（`.paper-title`） |
| `gaoshu-past-exams` | `gaoshu/past-exams.html` | `gaoshu`（高等数学） | 1) `#mainContainer .paper-title`（如 `2024—2025 学年秋季学期高等数学（上）B卷`）；2) `.exam-nav-item.active` 文本 |
| `clang-ch6-8-tutorial` | `clang/ch6-8-tutorial.html` | `clang`（C语言） | 1) `article.lesson.active` 的 `data-title` 属性；2) 附带视口内最近的可见 `h2/h3` 子节标题 |
| `clang-past-exams` | `clang/past-exams.html` | `clang`（C语言） | 1) `#problemStage .p-idx` + `#problemStage .paper-title`（如 `T012 · ...`）；2) `#mobileProbCurrent` 或当前激活 `.mode-tab.active` |
| `xigai-quiz-728` | `xigai/quiz728.html` | `xigai`（习概） | 1) 若在刷题视图：`#quizRoot .q-ch-badge`（如 `第 3 章 · 第12题`）；2) 否则取 `.nav-tab.active` 文本（如 `红蓝押题` / `帽子对比`） |
| `academic-english-vocab` | `academic-english/vocab.html` | `academic-english`（学术英语） | 1) `.nav-tab.active` + 可见的 `#scopeTags` 范围摘要；2) 若当前处于闪卡/测验/音频播放，追加 `.fc-word` 或 `#adWord` 当前词条 |

---

## 2. 动态表单流程与内容规范

弹窗采用两步式渐进交互，标题区显示步骤指示（`01 选择类型` → `02 填写详情` → `03 提交回执`），切换类型时保留已填写的联系方式、署名与已选附件不丢失。

### 第一步：5 张类型选择卡片
网格布局（桌面 2 列 + 末项跨列或自适应 2~3 列，移动端单列紧凑卡片），每张卡片含类型编码、图标、标题与一句话引导：

| `category` 枚举值 | 卡片标题 | 一句话说明 |
| --- | --- | --- |
| `content_error` | **内容纠错** | 公式笔误、答案错误、解析不清、排版错位或错别字 |
| `material_supplement` | **补充现有学科** | 为当前在架学科补充笔记、真题、错题整理或新章节 |
| `new_subject` | **未收录科目投稿** | 投稿或推荐尚未收录的新科目复习资料（如线代、大物等） |
| `feature_request` | **功能建议** | 新工具、交互优化、学习模式或界面体验改进想法 |
| `bug_report` | **Bug 反馈** | 页面白屏、按钮失效、同步异常、手机端错位等技术问题 |

### 第二步：按类型动态展开字段

| 类型 (`category`) | 专属动态字段（`*` 为必填） | 校验与预填规则 |
| --- | --- | --- |
| **`content_error`**（内容纠错） | 1. 学科 & 资料二级联动下拉（选填，从资料页进入时自动预填）<br>2. 章节 / 题号 / 位置（`section_ref`，选填，自动预填并可编辑，≤ 120 字）<br>3. 问题描述*（`description`，10–3000 字）<br>4. 建议修正（`extra_fields.suggested_fix`，选填，≤ 2000 字，提示“可直接写正确公式/答案或页码”） | 从资料页进入时自动锁定对应学科与资料并允许改选；从首页进入时默认“未指定/选择学科” |
| **`material_supplement`**（补充现有学科） | 1. 学科* → 资料* 二级联动下拉（数据源严格对齐 `index.html` 在架 4 学科 7 份资料；每科资料列表末尾额外提供一项 `__new_material__`「该学科新增整份资料 / 通用补充」）<br>2. 补充内容说明*（`description`，10–3000 字，提示说明适用范围、题量或来源） | 选定学科后动态刷新资料下拉；从资料页进入时自动预填当前学科与资料 |
| **`new_subject`**（未收录科目投稿） | 1. 科目名称*（`extra_fields.subject_name_custom`，2–60 字，占位提示如“线性代数 / 概率统计 / 大学物理”）<br>2. 考试时间（`extra_fields.exam_time`，选填，≤ 40 字，占位提示如“2026 年 6 月期末”）<br>3. 资料类型*（`extra_fields.resource_type`，单选芯片：`笔记` / `真题` / `公式` / `题库` / `其他`）<br>4. 资料与内容说明*（`description`，10–3000 字） | 服务端将 `subject_name` 同步记为填写的科目名称，便于后台检索 |
| **`feature_request`**（功能建议） | 1. 建议标题*（`title`，3–80 字）<br>2. 使用场景与期望效果*（`description`，10–3000 字，内含结构化占位引导：“当前遇到的痛点 + 期望实现的效果”） | 无需填学科/资料，简化填写路径 |
| **`bug_report`**（Bug 反馈） | 1. 问题描述与复现步骤*（`description`，10–3000 字）<br>2. **自动采集环境信息只读卡片（界面明确可见）**：展示当前页面 URL、浏览器 UA、屏幕分辨率（`screen.width × height`）、当前视口尺寸（`innerWidth × innerHeight`）、DPR 与当前配色主题（`light/eye/dark`） | 环境信息自动随 `client_meta` 提交；用户可见采集内容，透明无隐蔽上报 |

> **数据源单一事实源约束**：`shared/feedback-widget.js` 内置与 `index.html` 一致的在架 4 学科 7 份资料映射表（`gaoshu` 3 份、`clang` 2 份、`xigai` 1 份、`academic-english` 1 份）；在 `index.html` 上加载时可直接校验一致性，确保「补充现有学科」下拉与首页在架目录完全同步。

---

## 3. 附件上传与校验规范

所有 5 种类型均支持可选附件上传（`bug_report` / `content_error` 便于贴截图，`material_supplement` / `new_subject` 便于交资料文件）。

### 3.1 上传交互与限制
- **三种添加方式**：
  1. 点击上传区调起系统文件选择器（支持 `multiple` 多选）；
  2. 拖拽文件进入上传区（`dragenter` / `dragover` / `dragleave` / `drop`，拖拽悬浮态高亮信号黄虚线框）；
  3. 弹窗打开期间支持全局 **`Ctrl+V` / `Cmd+V` 粘贴截图**：仅当 `clipboardData.items` 含文件/图片时拦截并生成 `File`（自动命名 `paste-YYYYMMDD-HHMMSS.png`），粘贴纯文本到输入框时不拦截、不干扰正常编辑。
- **数量与体积红线**：
  - 单次提交最多 **5 个** 文件；
  - 单文件上限 **20 MB**（`20,971,520` 字节）；
  - 单次提交总计上限 **50 MB**（`52,428,800` 字节）；
  - 超出时在上传区下方给出明确中文错误提示，保留已选合法文件不清空表单。
- **预览、移除与真实进度条**：
  - 图片（`.png/.jpg/.jpeg/.webp/.gif`）使用 `URL.createObjectURL(file)` 渲染 `48×48` 缩略图（移除或关闭弹窗时调用 `URL.revokeObjectURL` 防内存泄漏）；
  - 文档/压缩包渲染直角类型徽章（`PDF` / `DOC` / `PPT` / `ZIP`）+ 文件名 + 人类可读体积（如 `3.4 MB`）；
  - 每个文件项提供独立「移除」按钮，并在点击「提交」时按序直传 Supabase Signed Upload URL：使用 **`XMLHttpRequest` 监听 `xhr.upload.onprogress`** 实时更新单文件进度条与百分比，单文件失败时支持单文件重试或移除后重试。
- **隐私红线提示**：上传区上方固定展示工业警示条（带警告图标）：
  > **请勿上传含身份证号、学号、手机号等个人敏感信息的文件。**

### 3.2 前后端双重白名单校验

| 类别 | 允许扩展名（小写） | 允许 MIME 类型 | 说明与安全约束 |
| --- | --- | --- | --- |
| PDF | `.pdf` | `application/pdf` | 支持后台在线预览 |
| Word | `.doc`, `.docx` | `application/msword`, `application/vnd.openxmlformats-officedocument.wordprocessingml.document` | 仅安全下载 |
| PPT | `.ppt`, `.pptx` | `application/vnd.ms-powerpoint`, `application/vnd.openxmlformats-officedocument.presentationml.presentation` | 仅安全下载 |
| 图片 | `.png`, `.jpg`, `.jpeg`, `.webp`, `.gif` | `image/png`, `image/jpeg`, `image/webp`, `image/gif` | **严禁 `.svg`**（防存储型 XSS）；支持后台在线预览 |
| 压缩包 | `.zip`, `.rar`, `.7z` | `application/zip`, `application/x-zip-compressed`, `application/vnd.rar`, `application/x-rar-compressed`, `application/x-7z-compressed` | Windows/部分浏览器对 `.rar`/`.7z` 常上报空 MIME 或 `application/octet-stream`：前端与 Edge Function 在扩展名命中 `.zip/.rar/.7z` 且原始 MIME 为空或 `application/octet-stream` 时，规范化映射为对应标准压缩包 MIME 再签发上传，既兼容浏览器又阻止非法扩展名 |

- **严格禁止**：`.html`, `.htm`, `.svg`, `.js`, `.mjs`, `.css`, `.exe`, `.bat`, `.cmd`, `.sh`, `.ps1`, `.apk`, `.dmg` 等任何可执行或脚本类文件。
- **上传路径隔离**：存储对象路径由服务端强制生成，**绝不使用用户原始文件名拼接路径**：
  `YYYY/MM/<draft_uuid>/<file_uuid>.<safe_ext>`（原始文件名仅作元数据存在 `original_name` 并经转义展示，下载时做头字符清理）。

---

## 4. 联系方式、匿名、署名与提交回执

### 4.1 联系方式与匿名策略
- **联系方式（选填）**：
  - 渠道选择：`不填写（匿名提交）`（默认） / `QQ` / `微信` / `邮箱`；
  - 选中具体渠道后展开号码/地址输入框（`QQ` 校验 `5–15` 位数字，`微信` 校验 `2–64` 字符，`邮箱` 校验标准邮箱格式）。
- **匿名提示**：当未填写联系方式（或选择「不填写」）时，表单底部显眼位置显示提示条：
  > **匿名提交无法通知处理结果，请妥善保存反馈编号。**
  未登录且未填联系方式也可直接提交。

### 4.2 署名致谢选项
- 提供可选复选框：**「愿意署名感谢」**（默认不勾选）；
- 勾选后展开「署名昵称」输入框（1–30 字；若当前已登录 StudyHub 账号则默认预填用户名，可修改）；
- 紧邻标注小字说明：“仅用于后续更新说明或二期感谢墙署名，不公开你的联系方式”。

### 4.3 提交成功回执与 4 阶段状态流转
提交成功后弹窗切换至「回执视图」，展示：
1. **唯一反馈编号**：格式 **`SH-YYYYMMDD-XXXX`**（日期按北京时间 `Asia/Shanghai` 生成，后缀 4 位从去易混字符集 `ABCDEFGHJKLMNPQRSTUVWXYZ23456789` 密码学随机抽取，数据库加 `UNIQUE` 约束冲突自动重试最多 5 次）；
2. **「一键复制编号」按钮**（优先 `navigator.clipboard.writeText`，回退 `execCommand('copy')`）+ 若为匿名提交再次强调“请复制或截图保存此编号”；
3. **4 阶段状态流转条**（首阶段高亮信号黄，明确预期流程）：
   `01 已收到（当前）` → `02 评估中` → `03 已采纳` → `04 已上线`
   附简明说明：站长会在后台核对与处理，若留有联系方式将在采纳/上线后通知。
4. 底部操作按钮：「继续提交一条」（重置表单回到第一步）与「完成并返回学习」（关闭弹窗）。

---

## 5. 后端架构（Supabase 表、RLS、私有桶、频控与提醒）

### 5.1 数据库迁移契约
计划文件：`supabase/migrations/<YYYYMMDDHHMMSS>_feedback_submissions.sql`（幂等编写，不改动现有 5 张表结构与函数）。

#### 表 1：`public.studyhub_feedback`

| 列名 | 类型与约束 | 说明 |
| --- | --- | --- |
| `id` | `uuid PRIMARY KEY DEFAULT gen_random_uuid()` | 主键 |
| `tracking_code` | `text NOT NULL UNIQUE CHECK (tracking_code ~ '^SH-[0-9]{8}-[A-Z2-9]{4}$')` | 唯一反馈编号 |
| `category` | `text NOT NULL CHECK (category IN ('content_error','material_supplement','new_subject','feature_request','bug_report'))` | 5 种类型枚举 |
| `status` | `text NOT NULL DEFAULT 'received' CHECK (status IN ('received','reviewing','accepted','published'))` | 4 阶段状态枚举 |
| `subject_id` | `text` | 学科 ID（如 `gaoshu` / `clang` / `xigai` / `academic-english`，可空） |
| `subject_name` | `text` | 学科中文名或未收录科目名 |
| `material_id` | `text` | 资料 ID（如 `gaoshu-formulas` 或 `__new_material__`，可空） |
| `material_title` | `text` | 资料名称快照 |
| `section_ref` | `text` | 章节 / 题号 / 位置（≤ 160 字） |
| `page_url` | `text` | 来源页面 URL（≤ 500 字） |
| `title` | `text` | 标题（功能建议必填，其他类型可由服务端生成摘要或留空，≤ 120 字） |
| `description` | `text NOT NULL CHECK (char_length(description) BETWEEN 5 AND 4000)` | 主正文说明 |
| `extra_fields` | `jsonb NOT NULL DEFAULT '{}'::jsonb` | 类型扩展字段（如 `suggested_fix`、`exam_time`、`resource_type`） |
| `contact_type` | `text CHECK (contact_type IS NULL OR contact_type IN ('qq','wechat','email'))` | 联系方式渠道 |
| `contact_value` | `text` | 联系方式内容（≤ 120 字） |
| `is_anonymous` | `boolean NOT NULL DEFAULT true` | 是否匿名（`contact_value` 为空时为 `true`） |
| `credit_opt_in` | `boolean NOT NULL DEFAULT false` | 是否愿意署名感谢 |
| `credit_name` | `text` | 署名昵称（≤ 40 字） |
| `client_meta` | `jsonb NOT NULL DEFAULT '{}'::jsonb` | `ua`、`screen`、`viewport`、`dpr`、`theme`、`source_entry` |
| `attachments` | `jsonb NOT NULL DEFAULT '[]'::jsonb` | 附件数组（≤ 5 项），每项含 `{ upload_id, path, name, size, mime, ext }` |
| `admin_note` | `text` | 管理员处理备注（≤ 2000 字） |
| `published_url` | `text` | 上线链接（仅允许 `https://`、`http://` 或站内 `./` `/` 相对路径） |
| `reviewed_by` | `uuid REFERENCES auth.users(id) ON DELETE SET NULL` | 最近处理管理员 ID |
| `reviewed_at` | `timestamptz` | 最近处理时间 |
| `user_id` | `uuid REFERENCES auth.users(id) ON DELETE SET NULL` | 登录提交者 `auth.users.id`（未登录为 `NULL`） |
| `username` | `text` | 登录提交者用户名快照 |
| `request_ip_hash` | `text` | IP 的 HMAC-SHA256 哈希（不存明文 IP） |
| `created_at` | `timestamptz NOT NULL DEFAULT now()` | 提交时间 |
| `updated_at` | `timestamptz NOT NULL DEFAULT now()` | 更新时间 |

**索引**：
- `studyhub_feedback_status_created_idx (status, created_at DESC)`
- `studyhub_feedback_cat_status_created_idx (category, status, created_at DESC)`
- `studyhub_feedback_subject_created_idx (subject_id, created_at DESC) WHERE subject_id IS NOT NULL`
- `studyhub_feedback_ip_created_idx (request_ip_hash, created_at DESC) WHERE request_ip_hash IS NOT NULL`
- `studyhub_feedback_user_created_idx (user_id, created_at DESC) WHERE user_id IS NOT NULL`

#### 表 2：`public.studyhub_feedback_uploads`（上传凭证与孤儿附件追踪表）

| 列名 | 类型与约束 | 说明 |
| --- | --- | --- |
| `id` | `uuid PRIMARY KEY DEFAULT gen_random_uuid()` | `upload_id` |
| `draft_id` | `uuid NOT NULL` | 前端单次表单会话生成的 UUID，防跨工单冒用附件 |
| `storage_path` | `text NOT NULL UNIQUE` | 存储桶内相对路径 `YYYY/MM/<draft_id>/<uuid>.<ext>` |
| `original_name` | `text NOT NULL` | 清理后的原始文件名（≤ 180 字） |
| `mime_type` | `text NOT NULL` | 规范化白名单 MIME |
| `ext` | `text NOT NULL` | 小写扩展名（不含点或统一含点，全链路一致） |
| `file_size` | `bigint NOT NULL CHECK (file_size > 0 AND file_size <= 20971520)` | 声明字节数（≤ 20 MB） |
| `feedback_id` | `uuid REFERENCES public.studyhub_feedback(id) ON DELETE CASCADE` | 最终提交绑定后回填；`NULL` 表示尚未提交 |
| `user_id` | `uuid REFERENCES auth.users(id) ON DELETE SET NULL` | 可选提交者 |
| `request_ip_hash` | `text` | IP 哈希（用于上传签名频控） |
| `created_at` | `timestamptz NOT NULL DEFAULT now()` | 创建时间 |

**索引**：
- `studyhub_fb_uploads_draft_idx (draft_id, created_at DESC)`
- `studyhub_fb_uploads_ip_created_idx (request_ip_hash, created_at DESC) WHERE request_ip_hash IS NOT NULL`
- `studyhub_fb_uploads_orphan_idx (created_at) WHERE feedback_id IS NULL`

#### RLS 与最小权限
- 两张表均开启 RLS：`ALTER TABLE ... ENABLE ROW LEVEL SECURITY;`
- 彻底收回公开与登录角色权限：
  - `REVOKE ALL ON TABLE public.studyhub_feedback FROM PUBLIC, anon, authenticated;`
  - `REVOKE ALL ON TABLE public.studyhub_feedback_uploads FROM PUBLIC, anon, authenticated;`
  - 仅 `GRANT ALL ON TABLE ... TO service_role;`
- **效果保证**：任何未登录用户或普通已登录用户直接请求 `/rest/v1/studyhub_feedback` 或 `/rest/v1/studyhub_feedback_uploads` 均被 Postgres 权限层 + RLS 双重拒绝（`401/403`），绝无泄漏他人反馈的可能。

### 5.2 私有存储桶 `studyhub-feedback`
- **桶配置**：
  - `id` / `name`：`studyhub-feedback`
  - `public`：**`false`（严格私有桶）**
  - `file_size_limit`：`20971520`（20 MB）
  - `allowed_mime_types`：覆盖第 3.2 节白名单中的 13 种标准 MIME 类型（不含 `image/svg+xml` 与 `text/html`）
- **存储策略**：`storage.objects` 上**不添加任何面向 `anon` 或 `authenticated` 的策略**。
  - 上传流程：前端向 Edge Function 申请短效 Signed Upload URL（底层调用 `POST /storage/v1/object/upload/sign/studyhub-feedback/<path>`）→ 前端通过 `XHR PUT` 附带 `Content-Type`（规范化 MIME）直接上传至该签名 URL（绕开 Edge Function 请求体大小限制，稳定支持 20 MB 单文件与真实上传进度）。
  - 预览/下载流程：管理员点击预览或下载 → Edge Function 校验 `studyhub_admins` 与附件归属 → 调用 `POST /storage/v1/object/sign/studyhub-feedback/<path>` 签发 **5 分钟（300 秒）** 短效 Signed Download URL 返回给管理员前端。

### 5.3 单一 Edge Function：`feedback-submissions`
- 计划文件：`supabase/functions/feedback-submissions/index.ts`；在 `supabase/config.toml` 新增：
  ```toml
  [functions.feedback-submissions]
  verify_jwt = false
  ```
- 运行时：纯 Deno 原生 API（`Deno.serve` + `fetch` + `crypto.subtle`），复用 `account-recovery` 的 CORS 头、Bearer JWT 校验（调 `/auth/v1/user`）、`studyhub_admins` 白名单校验、客户端 IP 提取与 HMAC-SHA256 哈希实现。
- 统一入口 `POST /functions/v1/feedback-submissions`，响应约定 `{ ok: true, ... }` 或 `{ ok: false, error: "<中文提示>", code?: "..." }`：

| `action` | 鉴权 | 核心输入 | 服务端校验与返回 |
| --- | --- | --- | --- |
| `create_upload_url` | 公开（若带有效 Bearer JWT 则关联 `user_id`） | `draft_id`, `file_name`, `file_size`, `mime_type` | 校验扩展名 + MIME 白名单、单文件 `<= 20 MB`、同 `draft_id` 已申请数 `< 5` 且总字节 `<= 50 MB`、IP 频控 → 写 `studyhub_feedback_uploads` → 签发 Signed Upload URL → 返回 `{ ok, upload_id, storage_path, signed_url, token, normalized_mime }` |
| `submit` | 公开（若带有效 Bearer JWT 则验证并记录 `user_id`/`username`） | 表单字段、`draft_id`、`upload_ids[]`（≤ 5）、`client_meta`、蜜罐字段 `website` | 校验蜜罐为空、必填字段与长度、IP/用户频控；若含 `upload_ids`，核对全部归属同一 `draft_id` 且 `feedback_id IS NULL`，并通过 Storage 接口校验对象已真实存在 → 生成唯一 `SH-YYYYMMDD-XXXX` → 插入 `studyhub_feedback` 并回填 `feedback_id` → 异步发 Brevo 站长邮件 + 顺带抽样清理 ≤ 5 条超 24h 孤儿附件 → 返回 `{ ok, tracking_code, status: 'received', created_at }` |
| `admin_list` | **管理员 JWT**（`studyhub_admins`） | `status?`, `category?`, `subject_id?`, `q?`, `page?`, `page_size?`, `summary_only?` | 返回筛选后的反馈列表（按 `created_at DESC` 分页，默认每页 20 条）、4 状态实时统计计数 `counts: { total, received, reviewing, accepted, published }`、及超 24h 孤儿附件数 `orphan_uploads_count` |
| `admin_update` | **管理员 JWT** | `id`, `status`, `admin_note`, `published_url` | 校验 `status` 枚举与 `published_url` 协议白名单（仅 `https://`、`http://`、`./`、`/` 或空）→ 更新 `status`/`admin_note`/`published_url`/`reviewed_by`/`reviewed_at`/`updated_at` → 返回更新后的完整行 |
| `admin_sign_attachment` | **管理员 JWT** | `feedback_id`, `storage_path`, `mode`（`'preview' \| 'download'`） | 核对 `storage_path` 确在该条 `studyhub_feedback.attachments` 列表中 → 签发 300s 短效 URL（`download` 模式携带安全文件名）→ 返回 `{ ok, signed_url, expires_in: 300, mime, name }` |
| `admin_cleanup_orphans` | **管理员 JWT** | 无（或 `limit` ≤ 100） | 查 `studyhub_feedback_uploads` 中 `feedback_id IS NULL AND created_at < now() - interval '24 hours'` 的记录 → 逐批从 `studyhub-feedback` 桶删除对象并删除记录 → 返回 `{ ok, deleted_count, remaining_count }` |

### 5.4 防刷策略与孤儿附件兜底（暂不加验证码）
- **多维度频率限制（服务端强校验，超限返回 HTTP `429` + 友好中文提示）**：
  - `submit` 接口：同 `request_ip_hash` **1 分钟内最多 2 次**、**1 小时内最多 8 次**、**24 小时内最多 20 次**；已登录用户同 `user_id` **1 小时内最多 10 次**、**24 小时内最多 25 次**。
  - `create_upload_url` 接口：同 `request_ip_hash` **1 分钟内最多 10 次**、**1 小时内最多 30 次**、**24 小时内最多 60 次**。
- **零打扰附加防护**：隐藏蜜罐字段 `website`（通过 CSS 离屏隐藏、`tabindex="-1"`、`autocomplete="off"`，非空直接拒绝）+ 前端提交中禁用按钮防双击重复提交。
- **孤儿附件双层兜底**：
  1. **自动温和自洁**：每次 `submit` 完成后在后台异步清理最多 5 条 `feedback_id IS NULL` 且创建时间超过 24 小时的孤儿对象与记录，无需依赖额外 Cron 服务即可持续回收空间；
  2. **后台一键清理**：管理后台收件箱显示当前超 24h 孤儿附件数量，站长可一键调用 `admin_cleanup_orphans` 批量清理。

### 5.5 站长提醒机制（Brevo + 后台未读角标）
- **Brevo 邮件通知**：
  - 复用已配置的 `BREVO_API_KEY` 与 `BREVO_SENDER_EMAIL`（无需新服务商、无需个人域名）；
  - 收件地址读取可选 Secret **`ADMIN_NOTIFY_EMAIL`**，若未设置则默认发往 `BREVO_SENDER_EMAIL`；
  - 邮件内容包含：编号 `SH-...`、类型、学科/资料/章节、正文前 300 字摘要、附件数、联系方式（或匿名）、署名昵称及直达管理后台链接（`https://<站点域>/#admin` 或提示前往首页「管理员入口」）；
  - **非阻塞与额度保护**：发信逻辑包裹在 `try/catch` + `4s` 超时控制（支持 `EdgeRuntime.waitUntil` 后台完成），任何发信异常仅记录日志，**绝不阻塞或导致用户提交失败**；同时设轻量保护：若过去 1 小时内已提交超过 20 条新反馈，则跳过单封邮件通知并依赖后台未读角标，避免极端情况下刷投稿耗尽每日 300 封 Brevo 额度而影响找回密码验证码。
- **后台未读角标**：
  - `admin_list` 返回 `counts.received`（状态为 `received`「已收到」的待处理总数）；
  - 管理后台「反馈 / 投稿收件箱」Tab 上显示信号黄/醒目数字角标；已登录账号如经 `checkIsAdmin()` 确认为管理员，亦可在首页账号弹窗的「进入站点管理控制台」按钮旁静默展示待处理数（普通用户零请求、零可见）。

### 5.6 Liu 本人在 Supabase 后台的操作与核对清单

> 明确划分「可由协调者经 Liu 确认后代执行」与「需 Liu 在 Supabase Dashboard 手动操作/核查」两类，**绝不假设存储桶或 Secret 已就绪**。

**A. 经 Liu 确认后可由协调者代执行（CLI / Supabase MCP）**
1. 应用迁移 `supabase/migrations/<timestamp>_feedback_submissions.sql`（创建两张表、索引、RLS，并尝试幂等创建 `studyhub-feedback` 私有桶）。
2. 部署 Edge Function `feedback-submissions`（保持 `verify_jwt = false`）。
3. 只读验证表权限（`anon` / 普通 `authenticated` 均不可查）与函数接口连通性。

**B. 需 Liu 本人在 Supabase Dashboard（项目 `gsvvbiyrycxlwtxhrppp`）手动操作 / 核查**
1. **核查或新建私有存储桶 `studyhub-feedback`**（当前确认 `storage.buckets` 为空 `[]`）：
   - 路径：`Dashboard → Storage → Buckets`；
   - 若迁移已自动创建，点击该桶检查配置；若因权限未自动创建，则点击 **New bucket**：
     - Bucket name：`studyhub-feedback`
     - **Public bucket：务必保持关闭（Private）**
     - Restrict file size：`20 MB`（`20971520` bytes）
     - Allowed MIME types：填入 PDF / Word / PPT / PNG, JPEG, WEBP, GIF / ZIP, RAR, 7Z 的 13 种白名单 MIME（不要添加 `image/svg+xml` 或 `text/html`）。
2. **核查 Free 套餐 1 GB 存储额度与全局上传上限**：
   - 路径：`Dashboard → Storage → Settings`；
   - 确认 Global file size limit ≥ `20 MB`（Supabase Free 套餐默认支持单文件最高 50 MB、总容量 1 GB）；留意项目 Storage 总用量，建议达 70% 时在后台清理过期未提交附件或下载归档旧大附件。
3. **核查 `studyhub-feedback` 桶访问策略**：
   - 路径：`Dashboard → Storage → Policies`；
   - 确认 `studyhub-feedback` 桶下 **没有任何针对 `anon` 或 `authenticated` 的公开 `SELECT/INSERT/UPDATE/DELETE` 策略**（保持 0 条公开策略，全部由服务端 `service_role` 签发短效 URL）。
4. **按需新增站长收信 Secret `ADMIN_NOTIFY_EMAIL`**：
   - 路径：`Dashboard → Edge Functions → Secrets`；
   - 确认已有 `BREVO_API_KEY` 与 `BREVO_SENDER_EMAIL`；
   - 若希望新投稿提醒发送到**另一个常用收件邮箱**，新增 Secret `ADMIN_NOTIFY_EMAIL`；若直接由 `BREVO_SENDER_EMAIL` 自己收信则无需新增。
5. **核对管理员白名单表 `studyhub_admins`**：
   - 路径：`Dashboard → Table Editor → studyhub_admins`；
   - 确认当前 1 位管理员记录对应的 `user_id` 确为站长本人常用管理员账号。
6. **确认 Brevo 邮件送达与日常维护**：
   - 上线后提交 1 条测试反馈，确认站长邮箱收到提醒邮件（若进垃圾箱则将 `BREVO_SENDER_EMAIL` 标为可信联系人）；
   - 知悉 Brevo 免费版每日 300 封限额与邮箱找回共享（后端已内置每小时 ≤ 20 封通知保护）。

---

## 6. 管理员后台收件箱设计

### 6.1 身份判定与入口集成
- **身份判定**：严格沿用 `public.studyhub_admins` 白名单表与 `shared/cloud-sync.js` 中的 `getActiveAdminSession()`（完整兼容独立的内存态 `adminSessionOverride`，绝不覆盖本机学习进度，绝不读取/信任 `user_metadata`）。
- **入口位置**：直接集成在现有 `index.html` 的 `#admin-modal` 控制台内（页脚「管理员入口」、`#admin` 哈希直达、账号弹窗「进入站点管理控制台」均共用同一弹窗）。
- **弹窗宽度适配**：保持 `#admin-modal.is-dashboard { width: min(960px, calc(100% - 28px)); }`（略扩宽 80px 便于收件箱筛选与详情阅读，移动端 390/320px 仍自动占满可用宽度）。

### 6.2 双视图切换与未读角标
在 `#admin-dashboard-view` 工具栏下方新增工业风分段 Tab 栏：
- **Tab 1：`站点概览与用户`**（默认展示现有全部 KPI、在线页面分布、注册用户表与重置密码功能，零破坏）；
- **Tab 2：`反馈 / 投稿收件箱`** + 实时未处理角标（如 `已收到 3`，为 0 时弱化隐藏）；切入时自动加载最新收件箱列表，顶部「刷新」按钮同时刷新当前激活的 Tab 数据。

### 6.3 收件箱交互功能明细
1. **状态速览与维护栏**：
   - 5 个快速过滤胶囊：`全部 (N)` / `已收到 (N)` / `评估中 (N)` / `已采纳 (N)` / `已上线 (N)`；
   - 右侧提供 `清理过期附件 (M)` 次按钮（当 `orphan_uploads_count > 0` 时可点击并二次确认清理）。
2. **组合筛选栏**：
   - 类型下拉（全部 + 5 种类型）；
   - 学科下拉（全部 + 4 在架学科 + 未收录科目 + 未指定）；
   - 状态下拉（全部 + 4 阶段状态）；
   - 关键词搜索框（匹配反馈编号、标题、描述、学科/资料、联系方式、署名昵称，防抖 300ms 触发查询）。
3. **列表与展开详情**：
   - 列表行展示：等宽编号 `SH-...`、类型徽章、状态徽章、学科/资料标签、标题/摘要（单行截断）、附件数量图标、提交时间（相对时间 + 悬浮完整时间）；
   - 点击任意行展开详情卡片（同屏内手风琴展开或返回式详情区，不嵌套第二个 `<dialog>` 防止 ESC 冲突），完整显示：
     - 来源信息：学科、资料、自动提取的章节/位置、来源 URL（可点击新窗口打开，仅允许 `http/https/相对路径`）；
     - 提交正文与全部 `extra_fields`（如「建议修正」「考试时间」「资料类型」）；
     - 联系与署名：联系方式渠道与号码（或「匿名提交」）、署名昵称（若勾选「愿意署名感谢」）、提交者账号（用户名或「未登录访客」）；
     - 客户端元信息（折叠/紧凑展示 UA、屏幕/视口、主题，Bug 反馈默认展开）；
     - **附件区**：逐项列出附件名、大小、扩展名；
       - 图片（`image/*`）与 PDF（`application/pdf`）提供 **`在线预览`** 按钮：点击后调用 `admin_sign_attachment(mode='preview')` 获取 5 分钟短效 URL，在详情内联预览容器展示图片（支持点击新标签看原图）或 PDF 内嵌/新标签打开；
       - 所有附件均提供 **`安全下载`** 按钮：点击后调用 `admin_sign_attachment(mode='download')` 获取短效签名下载 URL 触发下载；
     - **处理表单区**：
       - 4 阶段状态一键切换按钮组（`已收到` / `评估中` / `已采纳` / `已上线`）；
       - `处理备注` 多行文本框（`admin_note`）；
       - `上线链接` 输入框（`published_url`，占位提示如 `./gaoshu/formulas.html` 或外部链接）；
       - `保存处理结果` 主按钮（信号黄）+ 最近处理时间显示；保存成功后实时刷新列表行状态与未处理角标。

---

## 7. 一期不做范围与安全/兼容底线

### 7.1 一期明确不做（留作第二期）
- **不做**「未收录科目公开投票榜」；
- **不做**「贡献者公开感谢墙」（一期仅收集并落库 `credit_opt_in` 与 `credit_name`，前端不对外展示）；
- **不做**面向普通用户的「凭编号公开查进度页面」（一期以提交回执 + 4 阶段说明 + 可选联系方式通知为准，避免开放额外公开查询面）；
- **不做**第三方人机验证码 / Turnstile / 外部风控 SDK（保持 100% 零外部 CDN）。

### 7.2 安全与兼容性底线
1. **数据存储零污染**：**严禁修改 18 个既有 `SYNC_KEYS` 及任何现有 `localStorage` 键结构**；反馈表单状态保持在当前页面内存（不新增任何持久化 `localStorage` 键），杜绝影响多账号隔离与清空本机进度逻辑。
2. **XSS 与链接安全**：收件箱渲染反馈正文、文件名、联系方式、署名昵称与备注时全部经 `escHtml()` 转义；`page_url` 与 `published_url` 仅放行 `https://`、`http://`、`./`、`/`，拦截 `javascript:` / `data:` 协议；附件白名单严格排除 `.svg` 与 `.html`。
3. **优雅降级**：若用户离线或后端 Edge Function 尚未部署，页面正常加载且现有学习功能完全不受影响；点击提交时返回友好中文提示“反馈服务暂未连通或当前处于离线状态，不影响正常学习与本地存档”。
4. **更新记录同步**：功能实现收尾时，在 `index.html` 的 `CHANGELOG` 数组顶部新增一条版本更新记录（标明日期、版本号与「反馈与投稿」核心能力）。

---

## 8. 实现拆分、预计改动文件、工作者分工与验收清单

### 8.1 分阶段实现拆分

| 阶段 | 内容 | 交付物与依赖 |
| --- | --- | --- |
| **阶段 1：后端基础设施** | 编写幂等迁移 SQL、更新 `supabase/config.toml`、实现零依赖 Edge Function `feedback-submissions`（6 个 action + 双重白名单 + 频控 + Brevo 非阻塞通知 + 孤儿清理），编写本地单元/Mock 测试 | 契约完全对齐本规划第 5 节，无前端依赖，可最先完成 |
| **阶段 2：共享前端组件与 8 页接入** | 在 `shared/cloud-sync.js` 新增反馈与后台 API 封装（复用 `getActiveAdminSession()` 与 `ensureFreshSession()`）；新建 `shared/feedback-widget.js`（右下角悬浮按钮 + 7 页 `.scene-ribbon` 入口 + 逐页上下文提取 + 2 步动态表单 + 拖拽/`Ctrl+V`/XHR 进度上传 + 回执）；在 `index.html` 与 7 份在架资料页接入脚本并微调避让样式 | 依赖阶段 1 接口契约 |
| **阶段 3：管理员后台收件箱** | 在 `index.html` 的 `#admin-modal` 集成「站点概览与用户 / 反馈与投稿收件箱」双视图、未处理角标、组合筛选、详情展开、附件安全预览/下载、4 态保存与孤儿清理 | 依赖阶段 2 的 `StudyHubSync` 封装 |
| **阶段 4：更新记录、自检与独立复核** | 更新 `index.html` `CHANGELOG`；完成 Mock 端到端验证与 1440/390/320 三主题检查；交由独立只读复核工作者做安全与回归审计；待 Liu 确认后部署线上并执行线上验收 | 依赖阶段 1–3 完成 |

### 8.2 预计改动 / 新增文件清单

| 文件路径 | 操作 | 职责说明 |
| --- | --- | --- |
| `supabase/migrations/<timestamp>_feedback_submissions.sql` | 新增 | `studyhub_feedback`、`studyhub_feedback_uploads` 建表、索引、RLS/最小授权、幂等创建 `studyhub-feedback` 私有桶 |
| `supabase/functions/feedback-submissions/index.ts` | 新增 | 零依赖纯 Deno Edge Function（上传签名、提交、频控、Brevo 提醒、管理员收件箱读写与附件签名、孤儿清理） |
| `supabase/config.toml` | 修改 | 新增 `[functions.feedback-submissions]` 与 `verify_jwt = false` |
| `shared/cloud-sync.js` | 修改 | 新增反馈服务调用封装（`callFeedbackApi`、`requestFeedbackUploadUrl`、`submitFeedback`、`adminListFeedback`、`adminUpdateFeedback`、`adminSignFeedbackAttachment`、`adminCleanupFeedbackOrphans`），复用 `ensureFreshSession()` 与 `getActiveAdminSession()`；**绝不修改 `SYNC_KEYS`** |
| `shared/feedback-widget.js` | 新增 | 全站右下角「反馈 / 投稿」悬浮按钮、7 页 `.scene-ribbon`「纠错 / 补充这份」入口、上下文自动提取、2 步动态表单、拖拽/`Ctrl+V`/XHR 进度上传、提交回执与内联三主题样式 |
| `index.html` | 修改 | 底部引入 `./shared/feedback-widget.js`；移动端页脚底部避让留白；`#admin-modal` 集成反馈收件箱双视图与未读角标；`CHANGELOG` 追加本期更新记录 |
| `gaoshu/formulas.html` | 修改 | 底部追加 `<script src="../shared/feedback-widget.js"></script>`；微调 `.toast` `bottom` 至 `74px` 避让悬浮按钮 |
| `gaoshu/series-course.html` | 修改 | 底部追加 `<script src="../shared/feedback-widget.js"></script>` |
| `gaoshu/past-exams.html` | 修改 | 底部追加 `<script src="../shared/feedback-widget.js"></script>` |
| `clang/ch6-8-tutorial.html` | 修改 | 底部追加 `<script src="../shared/feedback-widget.js"></script>` |
| `clang/past-exams.html` | 修改 | 底部追加 `<script src="../shared/feedback-widget.js"></script>` |
| `xigai/quiz728.html` | 修改 | 底部追加 `<script src="../shared/feedback-widget.js"></script>` |
| `academic-english/vocab.html` | 修改 | 底部追加 `<script src="../shared/feedback-widget.js"></script>` |

> **素材清单**：本期不新增任何位图/外部素材文件，全部图标使用内联 SVG 矢量图形，保持仓库体积精简与 100% 离线可用。

### 8.3 工作者分工方案（全部 Antigravity，不派 Codex）

严格遵守 `AGENTS.md` 文件所有权规则（同一共享文件同一时间仅由一名工作者修改）以及“实现与独立只读复核分离”原则：

1. **Antigravity 实现工作者 A（后端 · `supabase/`）**：
   - 负责：`supabase/migrations/<timestamp>_feedback_submissions.sql`、`supabase/config.toml`、`supabase/functions/feedback-submissions/index.ts` 及后端单元测试（覆盖 6 个 action、白名单、频控、孤儿校验、管理员鉴权与 Brevo 失败容错）。
   - 不触碰 `shared/`、`index.html` 与学科子页。
2. **Antigravity 实现工作者 B（前端 · `shared/` + `index.html` + 7 份资料页）**：
   - 在工作者 A 后端契约就绪（或基于本规划契约并行后统一集成）时，独占修改 `shared/cloud-sync.js`、新建 `shared/feedback-widget.js`、更新 `index.html`（收件箱 + `CHANGELOG`）与 7 份资料页挂载，并完成本地 Mock 全流程、三主题与 1440/390/320 窄屏自检。
3. **Antigravity 独立只读复核工作者 C（独立实例 · 只读审查）**：
   - **必须为不同于 A/B 的独立 Antigravity 实例**，全程只读不改业务代码；
   - 逐项核对本规划验收清单、安全边界（RLS / 私有桶 / `studyhub_admins` / XSS / 文件白名单）、18 个 `SYNC_KEYS` 零改动与既有功能回归，输出复核结论与问题清单。

### 8.4 完整验收清单

#### A. 功能与入口验收
- [ ] 全站 8 页（`index.html` + 7 份在架资料页）右下角均正确显示「反馈 / 投稿」悬浮按钮，点击弹出两步式表单且控制台无报错。
- [ ] 7 份在架资料页的 `.scene-ribbon` 均展示「纠错 / 补充这份」入口，点击后直接进入第二步且准确自动带出：当前学科、资料名称、当前阅读章节/题号与页面 URL。
- [ ] 5 种类型（`内容纠错` / `补充现有学科` / `未收录科目投稿` / `功能建议` / `Bug 反馈`）各自成功提交 1 条测试数据：
  - [ ] `补充现有学科` 二级联动下拉与首页在架 4 学科 7 份资料完全一致；
  - [ ] `Bug 反馈` 界面清晰展示自动采集的 URL、UA、屏幕/视口尺寸；
  - [ ] 提交成功后均展示唯一编号 `SH-YYYYMMDD-XXXX`、可一键复制，并显示 4 阶段状态流转说明；
  - [ ] 5 条提交记录在管理后台收件箱全部可见，字段与扩展信息完整无误。

#### B. 附件上传、校验与安全预览/下载验收
- [ ] 点击选择、拖拽文件、弹窗内 `Ctrl+V` 粘贴截图三种方式均正常工作；输入框粘贴纯文本不受干扰。
- [ ] 支持多文件预览（图片缩略图 + 文档/压缩包图标）与单个移除；上传时显示基于 XHR `upload.onprogress` 的真实进度条。
- [ ] 校验红线生效：超过 5 个文件、单文件 `> 20 MB`、总计 `> 50 MB`、以及 `.svg`/`.html`/`.exe` 等非白名单类型在前后端均被拒绝并给出清晰中文提示。
- [ ] 表单显眼位置清晰展示“请勿上传含身份证号、学号、手机号等个人敏感信息的文件”提示。
- [ ] 管理员后台可对图片与 PDF 附件进行在线预览，对全部白名单类型附件进行安全下载（均走短效签名 URL）。

#### C. 匿名、署名、后台管理与站长提醒验收
- [ ] 未登录访客且不填联系方式可顺利匿名提交，界面明确提示“匿名提交无法通知处理结果，请妥善保存反馈编号”。
- [ ] 填写联系方式与勾选「愿意署名感谢」+ 署名昵称后，后台详情页正确展示。
- [ ] 管理员在 `#admin` 控制台（含独立 `adminSessionOverride` 会话）可按类型/学科/状态组合筛选、搜索、展开详情、一键切换 4 个状态、填写处理备注与上线链接并保存生效，刷新后持久化；未处理「已收到」角标准确增减。
- [ ] 新提交触发 Brevo 站长邮件提醒（线上验证）；模拟 Brevo 报错或超时时，用户提交仍正常返回回执编号不阻塞。

#### D. 安全三层隔离验证（API / 数据表 / 存储桶）
- [ ] **数据表层**：未登录（`anon`）与普通已登录用户（`authenticated`）直接请求 `/rest/v1/studyhub_feedback` 与 `/rest/v1/studyhub_feedback_uploads` 均返回拒绝，无法读取或篡改任何记录。
- [ ] **API 层**：普通用户携带自身 JWT 调用 `admin_list` / `admin_update` / `admin_sign_attachment` / `admin_cleanup_orphans` 均返回 `403`；伪造 `user_metadata.role = 'admin'` 无效；跨工单冒用他人 `upload_id` 或非法 `storage_path` 被拒绝。
- [ ] **存储桶层**：`studyhub-feedback` 为私有桶（`public = false`），直接访问公开对象 URL 或用普通用户 JWT 请求对象下载均失败，仅管理员签发的短效签名 URL 在有效期内可访问。
- [ ] 频率限制生效：同 IP 连续高频提交/签名触发 `429` 中文提示；`published_url` 注入 `javascript:` 被后端与前端双拦截。

#### E. 视觉、移动端与既有功能零回归验收
- [ ] 三主题（米白 `#f4f2ec` / 护眼 `#e6ede3` / 深褐 `#1a1917`）下悬浮按钮、快捷入口、反馈弹窗与后台收件箱对比度清晰、无白块或文字不可读。
- [ ] `1440px`、`390px`、`320px` 宽度下全站无横向滚动溢出；`gaoshu/formulas.html` 的 `.toast`、`academic-english/vocab.html` 的 `.audio-dock`、各页移动端侧滑抽屉及 `index.html` 页脚「管理员入口」均无重叠遮挡。
- [ ] 零外部 CDN 依赖（离线打开页面无外链请求报错）。
- [ ] 18 个既有 `SYNC_KEYS` 与所有原 `localStorage` 键零改动；老用户免邮箱登录/注册、学习进度、云同步、7 天非模态未绑邮箱提醒横幅与离线备份 100% 正常无回归。
- [ ] `index.html` 的 `CHANGELOG` 已同步新增本期更新记录。
