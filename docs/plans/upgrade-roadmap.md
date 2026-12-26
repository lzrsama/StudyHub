# 规划：StudyHub 考前 12 天高 ROI 升级与中长期演进路线图

> **定位与基线**：基于 2026-12-26 完成的四线只读深度调研（核心学习与刷题闭环、体验/IA/搜索/深链/窄屏/无障碍、性能体积/PWA/云同步载荷、竞品对标与 ROI 校准）及仓库 `5b8b381` 源码逐行交叉核验形成，面向 **2027-01-07 期末考试前 12 天冲刺窗口**。
> **规范遵循**：严格遵守 `AGENTS.md` 与 `docs/plans/TEMPLATE.md`（终末地工业极简设计系统 `studyhub-endfield-ui`、零外部 CDN、保留全部既有 18 个 `SYNC_KEYS` 与原 `localStorage` 键名、宿舍凌晨 1:00 断电检查点规则、功能上线同步更新 `index.html` 更新记录、实现与独立只读复核分离、单任务独立 worktree 分支、不自动合入 `main`/推送远端）。

---

## 一、现状基线与核心实测数据摘要

### 1.1 4 学科 7 份在架资料与静态资产基线
全站共 32 个在站静态文件，原始总计 **5.83 MB / Gzip ~2.93 MB**（8 份在架 HTML 共 3,459.8 KB / 921.6 KB gz，9 张 `2172×724` 横幅 WebP 共 1,828.3 KB，4 个共享脚本；另有意暂隐保留 `cet4/sprint.html` 94.9 KB 与 `cloud-ship.webp` 164.8 KB，无孤儿废弃文件）。全站 8 页实测零 JS 运行时报错，三主题 × 1440/390/320px 横向溢出均为 `0px`。

| 学科 | 在架资料与磁盘体积（原 / gz） | 现有学习闭环 | 核心短板（源码与无头 Chrome 实测） |
| :--- | :--- | :--- | :--- |
| **高等数学** | `gaoshu/formulas.html`（257 / 73 KB）<br>`gaoshu/series-course.html`（164 / 47 KB）<br>`gaoshu/past-exams.html`（**1,242 / 395 KB**） | 110 公式+遮盖+33 测；9 课+3 Canvas+18 测；31 卷 555 题+KaTeX | 公式默认范围残留第 4 章且闪卡无回炉；级数随堂题不持久化且点「下一课」强制标完；真题首屏 **20,504 DOM / 3G 4.60s**、缺三级自评与错题队列、无快捷键 |
| **C 语言** | `clang/ch6-8-tutorial.html`（247 / 67 KB）<br>`clang/past-exams.html`（191 / 54 KB） | 9 课+4 图解+45 选+15 编；105 真题+按需懒加载 WASM C99 IDE | 教程 45 选择题错题不可重刷且直接剧透；真题**全站唯一无错题/收藏标记**，搜索/未刷/勘误筛选漏调 `renderStage()` 致舞台停在旧题，打印强展全部参考代码 |
| **习概** | `xigai/quiz728.html`（621 / 120 KB） | 728 题+红蓝押题+帽子对比表 | 错题本两处直接剧透答案；`quiz.isExam` 死变量致模考无计时/即时泄题/无分章诊断；交卷分母算错、UTC 日期错位；728 题零搜索；390px FAB 压选项 D、320px 裁切第 5 页签 |
| **学术英语** | `academic-english/vocab.html`（499 / 109 KB） | 904 词+SM-2+听写+限时模考+仪表盘 | 闭环最全但到期复习/每日任务/倒计时深埋第 7 Tab 未升首页；SM-2 间隔很快飙至考后 15–25 天；移动端 435/436 热区 `<36px`、`frow-lbl` 对比度 3.51:1、4 弹窗缺 ARIA |

### 1.2 CDP 性能与云同步载荷量化红线（调研 1 × 调研 3 交叉核验）

**A. 手机弱网 Fast 3G（390×844，1.6 Mbps / 150 ms RTT + 4x CPU）关键瓶颈**

| 页面 | 传输 KB | 横幅图占比 | DOM 节点（深） | FCP | DCL / Load | 最大长任务 / TBT | 核心根因 |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | :--- |
| `gaoshu/past-exams.html` | **633.7** | 33.8% (214 KB) | **20,504 (38)** | 544 ms | **4,529 / 4,596 ms** | **401 / 351 ms** | 折叠 `<details>` 同步全量 KaTeX + 默认 `htmlAndMathml` 双倍 DOM + 3 张 base64 PNG 169.6 KB |
| `index.html` | 258.0 | **64.7%** (167 KB) | 757 (12) | 520 ms | 1,238 / 1,451 ms | 214 / 164 ms | 2172×724 桌面横幅大图直下 + 重复发 `heartbeat` 与 `public_stats` RPC |
| `xigai/quiz728.html` | 382.0 | **60.5%** (231 KB) | 435 (9) | 712 ms | 2,087 / 2,149 ms | 61 / 12 ms | 横幅占 6 成传输；首屏仅渲染概览（结构健康） |
| `academic-english/vocab.html` | 386.3 | **64.0%** (247 KB) | 1,789 (11) | 436 ms | 2,089 / 2,126 ms | 52 / 2 ms | 横幅占 64% 传输；分页 60 词结构健康 |

**B. 云同步 480 KB / 64 KiB `keepalive` 载荷边界实测（双重 JSON 序列化膨胀 +7%～+28%）**

| 用户画像 | 原始总大小 | 请求体 UTF-16 `.length` | 请求体 UTF-8 字节 | 占 480 KB 上限 | 超 64 KiB `keepalive`? |
| :--- | ---: | ---: | ---: | ---: | :---: |
| **典型学生**（高数 150 + 习概 350 + 英语 350 词 + 少量笔记） | 82.8 KB | 98,761 | **97.4 KB** | 20.8% | **是（1.5x）** |
| **重度全刷（现状 18 键）**（全题库 + 英语 1/4 笔记 + C 25 笔记） | 212.6 KB | 245,066 | **247.7 KB** | 52.8% | **是（3.9x）** |
| **重度 + 全部新增功能**（预算 ≤ 80 KB 增量） | 276.5 KB | 317,858 | **322.0 KB** | **68.7%** | **是（5.0x）** |
| **极端重度 + 新增功能**（904 词全长笔记 + 80 自定义公式 + 40 C 笔记） | 433.5 KB | **407,190（误放行!）** | **483.7 KB（超限）** | **103.2%** | **是（7.6x）** |

- **数据安全前置红线**：① `shared/cloud-sync.js:301-307` 对 `neu-calc-editorial-progress-v1` 硬编码只返回 `{ done, flagged }`，直接加子字段会被跨设备同步静默抹除；`c_final_past_exams_v1`（L320-325）与 `xigai_728_study_v1`（L327-350）顶层浅合并会整块覆盖新增对象/数组。② `L581, 1688-1695` `flushOnExit()` `keepalive: true` 在 >64 KiB 即被浏览器静默拒绝（典型用户已 97.4 KB）。③ `L576` 用 UTF-16 `.length` 校验 480 KB 会在中文笔记占比高时绕过前端校验撞碎 Postgres 512 KB CHECK。④ 全站 8 页 `localStorage.setItem` 均空 `catch {}` 静默吞掉 `QuotaExceededError`。
- **窄屏与视觉交互硬伤**：6 份子页吸顶顶栏在 390/320px 折成 3 行高 **141–146px**；首页切入 `#subject/*` 后 360px/261px Hero 不折叠，首张资料卡压至桌面 `y=581px`（64.5%）/ 移动 `y=483px`（57.2%）；`shared/cloud-sync.js:1001-1011` `.sh-sync-chip` 残留旧 Claude 浅卡暖陶色且 `.sh-reload-toast` 与抬升态 FAB 冲突。

### 1.3 4 学科差异化冲刺闭环（拒绝一刀切）
1. **高等数学（速背识别 → 纸笔盲算 → 错题二刷）**：`formulas.html` 强化闪卡三档回炉与默认全章；`past-exams.html` 坚持默认藏解析手算，不做客观题判分，补齐三级自评、错题队列、键盘流与 A4 无答案空白卷打印。
2. **C 语言（先写/口算 → 本地 WASM IDE 跑测对比 → 标记盲区）**：`past-exams.html` 默认收起参考代码，补齐三级自评/重点标记、修复筛选舞台联动 Bug、修复打印强展代码；`ch6-8-tutorial.html` 补齐 45 选择题错题藏答案重刷。
3. **习概（排雷刷题 → 错题连对 2 次消灭 → 50 题真模考定心）**：最吃客观题刷题闭环，必须打通错题防剧透、连对 2 次自动移出、激活 `quiz.isExam` 限时延迟批改与分章/题型诊断、728 题内存秒搜。
4. **学术英语（考前 3–4 天间隔封顶 + 3 档直觉评分 + 今日到期升首页清零）**：不重写 FSRS，在现有 SM-2 上加考前间隔封顶，并将「今日到期词数 + 今日词次 + 倒计时」升至首页，形成一键清零日课。

### 1.4 四线调研交叉裁决（冲突折中与前置红线）
1. **数据安全前置红线（调研 1 × 调研 3 交叉证实）**：由于 `shared/cloud-sync.js:301-307` 白名单抹除 `neu-calc-editorial-progress-v1` 扩展字段、L320-350 浅合并覆盖对象/数组、L581/1688-1695 `keepalive: true` 在 >64 KiB 静默失效且 L576 误用 UTF-16 `.length`，**P0-1 云同步底盘加固必须最先落地**，全部新增同步增量总预算锁死 **≤ 80 KB**，且不改任何既有 18 个 `SYNC_KEYS` 键名。
2. **跨站搜索与深链的分层折中（调研 2 × 调研 4 交叉校准）**：采纳调研 4 对重型全文引擎的否决意见，同时吸收调研 2 实测（2,575+ 条目静态索引仅 378.5 KB 原文 / 107.7 KB gz、可 4 分片零首屏增量懒加载且兼容 `file://`），拆为两层：**P0** 先以零成本补习概 728 题内存内搜 + 本地续学；**P1** 再上全站 4 分片懒加载深度搜索与统一 2 级面包屑。
3. **PWA / Service Worker 一致共识（调研 3 × 调研 4 双线一致）**：1 月 7 日考前**坚决不做 Service Worker**（双托管 `/StudyHub/` vs `/` 路径陷阱、无自定义 `Service-Worker-Allowed` 头、三层缓存叠杀卡旧错答案；单页打开本已断网可刷）；考前仅 P1 补内联 SVG favicon，SW 延至 P2-3 考后推进。
4. **分科差异化冲刺（调研 1 × 调研 4 一致）**：拒绝为 4 科硬套统一模考/SRS 模板，严格按第 1.3 节各科考场输出形式最小闭环推进。

---

## 二、P0 / P1 / P2 分档优化升级清单

### P0｜考前必做（12 天内最高提分 ROI + 数据/交互硬伤止血）

#### P0-1：云同步底盘止血与稳定性加固（前置必做）
- **问题与实测证据**：① `shared/cloud-sync.js:581, 1688-1695` `flushOnExit()` 的 `keepalive: true` 在 >64 KiB 被浏览器拒绝（典型用户 97.4 KB 已超限）；② `L576` 用 UTF-16 `body.length` 代替 UTF-8 字节数校验 480 KB 上限；③ `L301-307` `neu-calc-editorial-progress-v1` 合并器白名单静默丢弃扩展子字段，`L320-350` `c_final_past_exams_v1` / `xigai_728_study_v1` 顶层浅合并整块覆盖新对象/数组；④ `L867` 及全站 8 页 `localStorage.setItem` 静默吞掉 `QuotaExceededError`；⑤ `L1001-1011` `.sh-sync-chip` 残留 Claude `#FAF9F5 / #C96442` 样式且 `.sh-reload-toast` 与抬升态 FAB 重叠。
- **预期收益**：彻底消除跨设备丢字段、关页丢末次同步、爆盘静默丢数据三大底盘雷区，同时统一 7 页顶栏终末地工业视觉。
- **成本**：**小**（0.5 天）
- **风险与兼容约束**：18 个 `SYNC_KEYS` 零改名；UTF-8 校验改用 `new TextEncoder().encode(body).length` 并在 ≥400 KB 柔性预警；>60 KB 跳过 `keepalive` 并将普通防抖缩至 1000 ms、保持 `dirty` 标记下次补推；`mergeKeyValue` 按下表合约升级字段级时间戳 LWW 合并并 100% 兼容老存档；`QuotaExceededError` 拦截加一次性节流防弹窗死循环；`.sh-sync-chip` 切 `#17181a` 深色工业胶囊配 `#ffdb00` 强调态，`.sh-reload-toast` 避让 FAB 抬升区。
- **涉及文件**：`shared/cloud-sync.js`

#### P0-2：习概 728 题考前冲刺闭环与移动端遮挡止血
- **问题与实测证据**：① 错题本两处剧透：`xigai/quiz728.html:1435-1450` 列表直接标绿正确选项并明文露 `答案：` 与解析，`L1053-1064, 1120` 进入错题重刷未屏蔽持久化 `state.studyMode` 残留；② `L1075-1077` 移出规则 `p.wrong <= 1 || p.right >= p.wrong` 导致错 1 对 1 即秒移出；③ `L1044-1056` `startMockExam()` 传 `isExam = true` 但全文件 0 处读取，无倒计时/延迟批改/分章题型诊断；④ `L1345` 交卷分母误用 `submitted.length`（做对 1 题交卷即 100%）；⑤ `L785, 796` 用 UTC 日期致凌晨 00:00–08:00 刷题归错天；⑥ `L656-717` 728 题主库零搜索；⑦ 实测 390px 右下角 `#sh-fb-fab` 遮挡选项 D（`87×32px`），320px 顶栏第 5 页签「帽子对比」被右边界裁切。
- **预期收益**：把最吃刷题闭环的习概 728 题一步拉齐「粉笔/考试宝」真模考 + 无剧透排雷消错体验，根治手机误触、算分与日期 Bug。
- **成本**：**中**（0.8–1 天）
- **风险与兼容约束**：`view-mistakes` 默认开启「默看藏答案」开关（逐题点开解析）；错题重刷会话设 `forceTestMode: true` 不覆盖用户原 `studyMode` 偏好；`progress[id]` 兼容扩展 `streak`（答错归零、连对 2 次自动移出并显示「再对 1 次移出」）；激活 `quiz.isExam`（默认 50 题 / 45–60 分钟可调、答题中禁背题与即时揭晓、三态答题卡拦截未答交卷、分母改用 `total`、交卷输出 4 题型正确率 + 18 章薄弱排序与一键重刷错题）；`todayDate` 改用本地时区日期（对齐 `vocab.html:763`）；大厅与错题本加 120ms 防抖纯内存检索；刷题区底部留足安全距离并避让 FAB，320px `.nav-tabs` 加紧凑内边距与右边缘滑动指示。
- **涉及文件**：`xigai/quiz728.html`、`shared/feedback-widget.js`（刷题态 FAB 避让）、`shared/cloud-sync.js`（与 P0-1 协同合并 `streak`/`examHistory`）

#### P0-3：首页考前冲刺心流与「继续学习」统一恢复
- **问题与实测证据**：① `index.html` 无「继续学习」入口，每次复习固定多点一次；② 切入 `#subject/*` 后 360px/261px Hero 未折叠，首张资料卡被压至桌面 `y=581px`（64.5%）/ 手机 `y=483px`（57.2%）；③ 英语今日到期复习数（`ns_acad_eng_progress_v1` `due <= Date.now()`）、今日词次/连卡（`ns_acad_eng_daily_v1` / `ns_acad_eng_prefs_v1`）与考期倒计时深埋第 7 Tab 未升首页；④ 5/7 子页不记上次位置，且 `gaoshu/formulas.html:3679, 3684, 5101-5102` 残留周六测验硬编码默认第 4 章。
- **预期收益**：打开首页 1 秒一键续学上次断点 + 看见跨科今日待清（英语到期词 / 习概错题 / 高数重点 / C 错题）与可关闭倒计时，切学科首屏直达资料卡。
- **成本**：**小–中**（0.5–0.8 天）
- **风险与兼容约束**：断点续学采用纯本地轻键 `studyhub_recent_v1`（最近 3 条 `{ materialId, title, subjectId, sectionRef, href, pct, ts }`，**不加入 `SYNC_KEYS`**），复用 `shared/feedback-widget.js:272-361` 的 `extractSectionRef` 在子页进入/切节点/`pagehide` 写入，跨设备则只读推断既有键降级兜底；首页冲刺条（高 64–72px，无记录时不占位）纯只读既有 18 键（零新增云键），英语到期直跳 `./academic-english/vocab.html#flash`；倒计时默认提示 `2027-01-07` 支持自定义与一键关闭防焦虑；`gaoshu/formulas.html` 默切 `all`（第 1–5 章）并记录上次模块。
- **涉及文件**：`index.html`、`shared/cloud-sync.js`（本地 `studyhub_recent_v1` 轻钩子）、`gaoshu/formulas.html`

#### P0-4：高数 & C 语言真题错题队列、三级自评与性能/联动止血
- **问题与实测证据**：① `gaoshu/past-exams.html:779, 1095-1104` 对默认关闭的 `<details>` 同步全量 KaTeX 渲染且默认 `htmlAndMathml`，致首屏 **20,504 DOM / Fast 3G 4.60s**；`L1139` 切状态全量重建 DOM，`L1463` 搜索在复盘视图无效；② `clang/past-exams.html:1340-1356, 1084-1089` 搜索/未刷/勘误筛选漏调 `renderStage()` 致右侧舞台停留在旧题（甚至已掌握的 `E01`）且 `→` 切出过滤范围；③ `gaoshu/past-exams.html:1106-1117` 缺三级自评与错题重刷队列，`clang/past-exams.html:903-908` 仅有 `done` 二态，既无 `flagged`/错题队列也缺 `q.core` 高频与 `q.sub` 1/2/3 题位筛选。
- **预期收益**：高数真题首屏 DOM 砍掉 **65%–75%**、弱网加载砍半以上；高数 555 题与 C 105 题双双具备「不会 / 模糊 / 掌握」三级自评、错题顺序/随机重刷队列与精准筛选。
- **成本**：**中**（0.8–1 天）
- **风险与兼容约束**：高数 KaTeX 传 `output: 'html'` 且 `<details>` 在首次 `toggle` 展开时懒渲染（同步兼容「展开全部解析」与 `beforeprint` 事件补渲染），切掌握/重点仅局部更新节点；高数与 C 真题分别在既有键内扩展稀疏 `level: { [id]: { v: 'hard'|'fuzzy'|'done', at: ts } }`（C 真题另补 `flagged: {}`）并双向维护 `done` 兼容首页统计，**强依赖 P0-1 合并器同步落地**；C 真题修复 `renderStage()` 联动并补「仅看高频重点」「1/2/3 题位」筛选；高数复盘页补「展开全部解析」「顺序/随机重刷」与搜索提示。
- **涉及文件**：`gaoshu/past-exams.html`、`clang/past-exams.html`、`shared/cloud-sync.js`（与 P0-1 协同）

---

### P1｜考前强烈推荐（明显提效且成本可控）

#### P1-1：学术英语考前 12 天间隔封顶 + 3 档直觉评分 + 移动端/无障碍补齐
- **问题与实测证据**：`academic-english/vocab.html` 标准 SM-2 间隔很快升至 10–25 天（直接排到考后）；4 档按钮决策负荷高；移动端 435/436 触控热区 `<36px`（`home-back` `62×27`、页签 `40×28`、同步条 `87×26`）且返回钮为纯文本 `← 首页`；`span.frow-lbl` 在 light `3.51:1` / eye `3.86:1` 不达 WCAG AA；`L711-737` 4 个弹窗为普通 `<div>` 缺 `role="dialog"`、`aria-modal="true"` 与焦点陷阱/归还；`examDate`（L777）默认空串。
- **预期收益**：考前 12 天高频滚动复现薄弱词、大幅降低刷词决策疲劳，彻底补齐词表页手机可点性与无障碍短板。
- **成本**：**小–中**（0.5–0.8 天）
- **风险与兼容约束**：复用既有 `ns_acad_eng_progress_v1` / `ns_acad_eng_prefs_v1`，新增「考前冲刺封顶（间隔 ≤ 3–4 天，默认可一键开关）」与 3 档直觉评分（不会 10m / 模糊 1d / 掌握 3d，按钮旁标出下次间隔，保留底层 SM-2 兼容）；触控热区抬升至 ≥36–44px、统一 SVG 返回钮、`frow-lbl` 对比度 ≥4.5:1、4 弹窗补完整 ARIA 与关闭焦点归还。
- **涉及文件**：`academic-english/vocab.html`

#### P1-2：C 教程 45 选择题错题重刷 + 高数公式闪卡回炉 + 级数课闭环修复
- **问题与实测证据**：① `clang/ch6-8-tutorial.html:4540-4594` 27 随堂选择答完永久禁用无错题汇总，18 期末综合「只看错题」仍暴露答案且禁用，重刷只能清空全部 18 题；② `gaoshu/formulas.html:4496-4499, 4706-4726` 闪卡仅二态无 4 张后回炉重插，33 题自测错题答对 1 次即移出；③ `gaoshu/series-course.html:2456-2483, 2510-2515, 3113-3126` 随堂 `miniCheck` 切课即丢且不入错题本、点「下一课」无条件标已完成、18 题结页无本轮错题明细。
- **预期收益**：打通 C 教程选择陷阱、高数公式盲区与级数压轴课的最后 3 处刷题闭环断层。
- **成本**：**小**（0.5 天）
- **风险与兼容约束**：全部基于既有存储键实现，不改 `gaoshu_claude_mastered_v1` / `gaoshu_claude_wrong_quiz_v1` / `series_course_wrong_v1` 纯 ID 数组结构（公式闪卡三档回炉走会话队列，自测错题连对 2 次移出用会话/轻本地计数）；级数课改用显式「标记本课已学完」或随堂答对自动标完；零新增云键。
- **涉及文件**：`clang/ch6-8-tutorial.html`、`gaoshu/formulas.html`、`gaoshu/series-course.html`

#### P1-3：零依赖 A4「无答案冲刺卷 / 含解析版」双模式打印 + 真题全键盘刷题流
- **问题与实测证据**：`clang/past-exams.html:1366-1371` 点击打印强制展开全部参考代码；`xigai/quiz728.html` 全无 `@media print`（押题与帽子表无法打印）；`gaoshu/formulas.html` 有 `@media print` 却缺打印按钮；`gaoshu/past-exams.html:1476` 除 `Esc` 外无快捷键、`clang/past-exams.html:1374` 仅支持 `←/→`。
- **预期收益**：精准满足自习室草稿纸手算、离机口算指针与考前 2 天薄纸速背需求；桌面刷真题全程脱手鼠标。
- **成本**：**小**（0.5 天）
- **风险与兼容约束**：纯 CSS `@page { size: A4; margin: 14mm }` + `break-inside: avoid` + `body.print-no-ans` 类切换，直接 `window.print()` 零外部库（高数真题含解析打印须先触发 P0-4 懒渲染补全，并在 `afterprint` 清理类名）；真题统一键盘流：`Space` 展/收解析、`J`/`K` 或 `←`/`→` 切题、`D` 标掌握、`F` 标重点/错题（输入/编辑器聚焦时自动放行），页角提供可折叠快捷键提示条。
- **涉及文件**：`gaoshu/past-exams.html`、`clang/past-exams.html`、`xigai/quiz728.html`、`gaoshu/formulas.html`

#### P1-4：7 份资料页轻量深链 + 统一 2 级面包屑 + 横幅 WebP 移动端瘦身 + 子页 favicon
- **问题与实测证据**：① `clang/ch6-8-tutorial`、`clang/past-exams`、`xigai/quiz728` 零深链支持，其余 4 页缺单题/单公式/单词直达粒度；② 7 子页顶栏一律返回 `../index.html` 绕过学科层，且仅 2/7 页有面包屑；③ 8 张 `2172×724` 横幅占 3G 流量 60%–66%；④ 8 个子页缺 `<link rel="icon">` 每次打开触发 `/favicon.ico` 404。
- **预期收益**：实现同学微信互发单题直达与精确断点续学；全站 3G 加载流量再降 **40%–50%**；消除 404 与跨页迷失。
- **成本**：**中**（0.6–0.8 天）
- **风险与兼容约束**：**必须保留 `<a class="home-back" href="../index.html">` 供 `cloud-sync.js:991` 识别子页**，在正文顶部统一提供 2 级面包屑（`首页 / 学科（../index.html#subject/<id>） / 资料`）；7 页深链协议见下表；横幅新增 `1080w` 移动端 WebP（55–85 KB）经 `srcset`/`sizes` 渐进加载（保持 3:1，兼容 `file://` 回退原图）；子页内联复用 `index.html` SVG data URI favicon。
- **涉及文件**：7 份在架子页 HTML、既有横幅目录新增移动端 `-m.webp`

#### P1-5：跨站零 CDN 4 分片懒加载深度搜索
- **问题与实测证据**：`index.html:2319-2339` 仅检索 7 张资料卡元数据，无法直达 110 公式 / 555 高数真题 / 105 C 真题 / 728 习概题 / 965 英语词（共 2,575+ 条）；`gaoshu/series-course.html` 无页内搜索。
- **预期收益**：首页搜任意公式、题干片段或单词直接分组跳转目标子页深链（联动 P1-4），首屏 **0 KB** 增量，全库 Gzip 仅 **107.7 KB**。
- **成本**：**中**（0.8 天）
- **风险与兼容约束**：离线 Node 抽取脚本生成 4 个静态分片 JS（`core.js` 25.4 KB gz、`xigai.js` ~30 KB gz、`gaoshu-exams.js` 31.3 KB gz、`vocab.js` 24.8 KB gz），以 `window.__SH_SEARCH_CHUNKS__` JSONP 形态动态插 `<script>` 懒加载，100% 兼容 HTTPS 与本地 `file://`（规避 `fetch` CORS 限制）；不引入任何运行时构建或外部依赖。
- **涉及文件**：`index.html`、`shared/search/*.js`（新建）、`scripts/build-search-index.mjs`（离线生成脚本）

---

### P2｜考后优化 / 长期技术债（2027-01-08 后推进）

| 编号与名称 | 问题与实测证据（含文件行号） | 预期收益 | 成本 | 风险与兼容约束 | 涉及文件 |
| :--- | :--- | :--- | :---: | :--- | :--- |
| **P2-1：全站移动端吸顶顶栏瘦身与全站 A11y 补全** | 6 子页 390/320px 吸顶顶栏 3 行达 **141–146px**（叠横幅占 320×568 屏高 46.3%）；全站 0 Skip-link、7 子页缺 `prefers-reduced-motion`、`clang/ch6-8-tutorial` 有 12 个 `<h1>` 且缺 `<nav>`、抽屉缺 `aria-expanded`、`feedback-widget.js:497` 缺焦点环 | 手机正文可视区增 70–90px，键盘与辅助技术全面达标 | **中** | 涉及 7 页顶栏结构，考后集中三主题 × 三视口回归验收 | 7 份子页 HTML、`shared/feedback-widget.js`、`shared/cloud-sync.js` |
| **P2-2：高数 base64 图外置 + 首页 RPC 去重 + 公共样式/目录单源化** | `gaoshu/past-exams.html:759` 3 张 base64 PNG 占 169.6 KB（119.7 KB gz）；`index.html:4145` 首屏重复发 `heartbeat` + `public_stats`；8 页内联 310.7 KB 重复 CSS 且 `index.html` 与 `feedback-widget.js` 双源维护 `SUBJECTS/MATERIALS` | 高数单页 gz 再减 ~115 KB；首页 RPC 减半；跨页缓存与长期维护成本骤降 | **中–大** | 考前禁做公共 CSS 大重构防视觉回归；外置图须确认单文件离线打开策略 | `gaoshu/past-exams.html`、`gaoshu/assets/*`、`index.html`、`shared/feedback-widget.js`、`shared/base.css` |
| **P2-3：考后 PWA 离线化（Network-First SW）** | 双托管路径差异 + 考前高频勘误不宜上 SW | 考后低频期提供断网全站缓存与版本更新提示条 | **中–大** | 必须配套自动版本号注入脚本、相对路径 manifest、Supabase 接口绕过与回滚自杀 SW，双托管全量实测 | `sw.js`、`manifest.webmanifest`、`deploy.ps1`、`index.html` |
| **P2-4：反馈二期与高数/C 内容深度联动** | 555 道高数真题缺结构化考点标签（考前可用预设关键词快捷芯片低成本替代）；C 教程↔真题零互链；未收录科目投票榜与贡献者感谢墙待建设 | 提升专项刷题精度与下学期共建粘性 | **大** | 内容人工标注工作量大，严禁挤占考前 12 天开发窗口 | `gaoshu/past-exams.html`、`clang/*`、`index.html`、`supabase/` |

---

### 附表：关键数据格式、同步合并合约与 7 页深链规范（供实现方直接落地）

**A. 存储与云同步增量合约（18 个 `SYNC_KEYS` 零改名，新增云同步载荷总预算 ≤ 80 KB）**

| 键名 | 是否入 `SYNC_KEYS` | 兼容扩展字段 / 结构 | `cloud-sync.js` 合并策略 | 估算增量 |
| :--- | :---: | :--- | :--- | ---: |
| `neu-calc-editorial-progress-v1` | 既有（保持） | 保留 `{ done, flagged }`，扩展稀疏 `level: { [qid]: { v:'hard'\|'fuzzy'\|'done', at } }` | `done/flagged` 保持 `orMap`，`level` 按单题 `at` LWW 合并（不再丢弃未知字段） | ~16 KB |
| `c_final_past_exams_v1` | 既有（保持） | 保留 `{ theme, activeId, done }`，扩展 `flagged: {}` 与稀疏 `level: { [id]: { v, at } }` | `done/flagged` 用 `orMap`，`level` 按单题 `at` LWW 合并 | ~5 KB |
| `xigai_728_study_v1` | 既有（保持） | `progress[id]` 兼容加 `streak`；可选 `examHistory`（截断最近 20 条摘要，不含题干） | `progress[id]` 按 `last` 取新 `streak`；`examHistory` 按 `ts` 去重并截断 20 条 | ~6 KB |
| `ns_acad_eng_prefs_v1` | 既有（保持） | 兼容加可选布尔 `cramCap`（考前封顶开关）与 `ratingMode: 3\|4` | 既有对象合并策略直接兼容 | <0.1 KB |
| `studyhub_recent_v1`（新） | **否（纯本地）** | 最近 3 条 `{ materialId, title, subjectId, sectionRef, href, pct, ts }` | 不入云（0 KB 云载荷），跨设备只读既有键降级兜底 | **0 KB** |
| **全部新增云同步增量合计** | — | 其余功能（习概内搜、C 教程错题重刷、打印、深链、分片搜索）**0 云同步增量** | **远低于 ≤ 80 KB 预算红线（安全余量 ≥ 50 KB）** | **~27 KB** |

**B. 7 份资料页深链协议（P0-3 续学 + P1-4 深链 + P1-5 搜索统一复用）**

| 页面 | 统一深链格式 | 落地行为（加载后自动执行） |
| :--- | :--- | :--- |
| `gaoshu/formulas.html` | `#mod=<id>&item=<fid>`（兼容既有 `#quiz/#flash/#mask`） | 切至目标模块，滚动到公式卡片并高亮闪烁 1.5s |
| `gaoshu/series-course.html` | `#L1`–`#L9`（可选 `&sec=<id>`，兼容 `#labs/#quiz`） | 切至目标课时并定位到对应小节 |
| `gaoshu/past-exams.html` | `?exam=<id>&q=<qid>&mode=practice\|review` | 切至试卷与视图，滚动到题卡并自动展开 `<details>`（触发懒渲染） |
| `clang/ch6-8-tutorial.html` | `#l4`（可选 `&sec=<anchorId>`） | 直接复用既有 `showLesson(id, anchorId)`（L3678） |
| `clang/past-exams.html` | `#E12`（可选 `?filter=hard\|flagged`） | 定位题号并刷新侧栏+主舞台 |
| `xigai/quiz728.html` | `#q=<id>` / `#ch=<0-17>` / `#mistakes` / `#yati` / `#hats` | 单题直达练习或切至对应章节/页签 |
| `academic-english/vocab.html` | `#word=<key>` / `#unit=<n>`（兼容既有 `#flash/#dash` 等 7 视图） | 切至词表或打开对应词条速查卡片 |

---

## 三、推荐分批实施路线图（面向 2027-01-07 期末倒计时）

> **协作与防断电操作规程**：
> 1. **文件所有权隔离**：单批次按独立 worktree 分支开发（`agy-build-batch-a/b/c`），共享文件（`shared/cloud-sync.js`、`shared/feedback-widget.js`、`index.html`）同一时间仅由一个任务修改。
> 2. **宿舍凌晨 1:00 断电检查点**：每个 Batch 拆为 2–3 个可独立编译/打开验证的原子提交，**每晚最晚 00:45 完成当日阶段自测与本地 `git commit` 落盘**，避免断电导致未提交代码受损或半成品跨夜。
> 3. **更新记录同步**：每批准备合入 `main` 前，必须同步在 `index.html:2105` `CHANGELOG` 数组顶部新增本次版本记录，向同学清晰说明新增冲刺能力与修复点。

| 批次与节奏 | 包含升级项 | 文件修改范围（无冲突切分） | 凌晨 00:45 检查点切分建议 | 独立可验收里程碑 |
| :--- | :--- | :--- | :--- | :--- |
| **★ Batch A（推荐首选，1–2 天上线）** | **P0-1** 云同步底盘止血<br>**P0-2** 习概 728 冲刺闭环<br>**P0-3** 首页冲刺心流与续学 | `shared/cloud-sync.js`、`xigai/quiz728.html`、`shared/feedback-widget.js`、`index.html`、`gaoshu/formulas.html` | **CP-1**：`cloud-sync.js`（P0-1 + `studyhub_recent_v1` + chip 视觉）先提交自测<br>**CP-2**：`xigai/quiz728.html` + FAB 避让提交<br>**CP-3**：`index.html` + `gaoshu/formulas.html` + `CHANGELOG` 提交 | 同步底盘无静默丢数据；习概具备防剧透/连对2次/真模考/内搜/390px零遮挡；首页 1 秒续学+英语到期+学科折叠 Hero |
| **Batch B（推荐紧接，1–2 天上线）** | **P0-4** 高数 & C 真题闭环与性能优化<br>**P1-1** 学术英语考前封顶与移动/A11y | `gaoshu/past-exams.html`、`clang/past-exams.html`、`academic-english/vocab.html`（+ `index.html` 更新记录） | **CP-1**：`gaoshu/past-exams.html`（KaTeX 懒渲染 + 三级自评）提交<br>**CP-2**：`clang/past-exams.html`（联动修复 + 三级自评 + 高频筛选）提交<br>**CP-3**：`academic-english/vocab.html`（P1-1）+ `CHANGELOG` 提交 | 4 学科差异化冲刺闭环**全部闭合**；高数真题首屏 DOM 降 ≥65%、3G 耗时砍半；英语锁在考前 3–4 天滚动复习 |
| **Batch C（考前加餐，按需挑选，1–2 天）** | **P1-3** A4 双模式打印 + 真题快捷键<br>**P1-2** C 教程/公式/级数闭环<br>**P1-4** 深链/面包屑/横幅瘦身/favicon<br>**P1-5** 4 分片懒加载深搜 | 子页打印与键盘流 → 7 页深链与横幅 `-m.webp` → `shared/search/*.js` + `index.html` | 距考期 ≤5 天时优先只做 **CP-1（P1-3 + P1-2）**；时间充裕再顺序做 **CP-2（P1-4）→ CP-3（P1-5）** | 自习室无答案 A4 打印 + 全键盘刷题；3G 传输再降 40%–50%；全站 2,575+ 条目秒搜直达 |
| **考后 Backlog（2027-01-08 后）** | **P2-1 → P2-2 → P2-3 → P2-4** | 全站顶栏与 A11y → 公共 CSS/单源化/base64 外置 → 带自动版本构建的 Network-First SW → 反馈二期与内容联动 | 按月度迭代推进，不抢考前窗口 | 架构债务清零、完整 PWA 离线化、下学期共建扩展 |

- **为何首推 Batch A**：先解决 P0-1 数据安全红线（否则后续高数/C 新增自评跨设备必丢），同批立刻兑现提分 ROI 最高的习概 728 真模考与防剧透闭环，并用首页续学与英语到期汇总把全站 4 科回访阻力降到最低；整个 Batch A 触及面可控、1–2 天内即可上线让同学在最后 10 天受益。

### 分批实现与独立验收重点
- **Batch A 专项验收**：
  - 模拟 100 KB 与 485 KB 中文载荷，确认 UTF-8 字节校验生效、>60 KB 自动跳过 `keepalive` 且防抖 1000 ms 正常补推；模拟老版本存档与含 `level`/`streak`/`examHistory` 新存档合并，确认零字段丢失；
  - 习概错题本在列表页与开启背题模式后切入重刷均零剧透；错题连对 2 次自动移出、答错归零；50 题模考计时、禁即时泄题、分母按 `total` 计分、交卷输出 4 题型与 18 章薄弱排行；北京时间凌晨日期不错位；390px 选项 D 无 FAB 遮挡、320px「帽子对比」可顺畅抵达；
  - 首页有记录时显示单行「继续学习 + 今日待清 + 可关闭倒计时」，无记录时不占首屏高度；切入 `#subject/gaoshu` 后 Hero 折叠，首张资料卡直接落入首屏；高数公式默切全章且记住上次模块。
- **Batch B 专项验收**：
  - `gaoshu/past-exams.html` 无头 Chrome 实测首屏 DOM 较 20,504 下降 ≥65%、Fast 3G DCL/Load 显著下降；展开单题 `<details>`、「展开全部解析」与触发打印时 KaTeX 公式 100% 完整渲染；三级自评与 `done`/`flagged` 双向一致；
  - `clang/past-exams.html` 搜索 `B35` 或勾选「未刷/高频/题位」后右侧主舞台立即同步且 `←/→` 仅在过滤列表内切换；支持「不会/模糊/掌握」与重点标记；
  - `academic-english/vocab.html` 开启考前封顶后间隔 ≤ 3–4 天，3 档按钮清晰展示下次间隔；390px 热区 ≥36px、`frow-lbl` 对比度 ≥4.5:1、4 个弹窗具备 `role="dialog"`/`aria-modal` 与关闭焦点归还。
- **Batch C 专项验收**：
  - A4 打印预览核验「无答案冲刺卷」零答案/代码泄露、「含解析版」完整不断行；高数/C 真题 `Space/J/K/D/F` 全键盘流正常且输入框内不抢焦；
  - 7 页深链直达与 2 级面包屑跳转正确、`<a class="home-back">` 保留完整；3G 横幅传输下降 40%–50%、子页零 `/favicon.ico` 404；4 分片搜索在 `file://` 与 HTTPS 均首屏 0 KB 增量、输入后正确懒加载直达目标题。

---

## 四、明确「不建议做 / 过度设计」清单（考前 12 天坚决不做）

| 否决项 | 坚决不做的核心理由（四线交叉实证） |
| :--- | :--- |
| **1. 考前 PWA / Service Worker 离线缓存** | GitHub Pages `/StudyHub/` 与 EdgeOne `/` 双托管路径差异 + 无自定义 `Service-Worker-Allowed` 头 + EdgeOne/HTTP/SW 三层缓存叠杀，考前高频勘误期极易把学生卡在旧版错误答案或脚本版本错配；单页纯静态打开后本就断网可刷，且 iOS 微信不支持 PWA 安装。 |
| **2. 完整 FSRS 19 维算法移植与调参** | FSRS 依赖数百条长期日志，核心收益在 30 天～数年的长周期记忆减负；考前 12 天连 Anki/RemNote 官方实践都是绕过长调度改用考期封顶突击，现有 SM-2 加 3–4 天封顶即可拿 95% 收益。 |
| **3. 游戏化打卡连胜（Streak）、全站排行榜、积分勋章** | 个位数至数十人熟人池做排行榜沦为公开处刑或冷清鬼城；强制每日连胜制造断签焦虑，专攻高数纸质卷一天断签反而引发破罐破摔弃用。 |
| **4. GitHub 年度热力图 / 复杂统计图表大屏** | 距考试仅 12 天，365 格 97% 空白无趋势价值且挤压首屏空间；考生考前只关心「还剩多少错题未清」与「今天该点哪继续」。 |
| **5. 社区讨论区 / 评论盖楼 / AI 自动批改大题** | 小规模社区冷启动荒漠且增审核负担（已有反馈投稿闭环）；AI 批改需要服务端密钥、计费与防刷，破坏纯静态低运维底线，且 C 语言已有本地 WASM IDE 跑测对比。 |
| **6. 跨 4 科统一的重量级通用模考引擎** | 高数手写推演、C 编程跑测、习概客观题、英语听写交互完全不同，强行抽象徒增双倍复杂度；仅在最刚需的 `xigai/quiz728.html` 激活现成 `isExam` 即可。 |
| **7. 考前全站公共 CSS / 目录单源化大重构** | 抽离 8 页 310.7 KB 内联 CSS 牵动全站三主题与窄屏布局，考前 12 天样式回归风险远高于跨页缓存收益，坚决延至 P2-2 考后统一重构。 |

---

## 五、跨功能共性架构硬规则与总体验收门禁

### 5.1 架构硬规则（所有实现分支强制执行）
1. **数据与云同步铁律**：
   - 严禁修改、删除或破坏既有 **18 个 `SYNC_KEYS`** 键名及旧结构（纯 ID 数组键严禁改为对象）；
   - 新增云同步数据合计载荷增量硬封顶 **≤ 80 KB**（确保重度用户总请求体 ≤ 340 KB，为自由笔记留足 ≥ 140 KB 余量）；体验态数据（`studyhub_recent_v1`、C-IDE 草稿）严禁入云；
   - 凡扩展 `SYNC_KEYS` 内部字段，必须同步升级 `shared/cloud-sync.js` 对应 `mergeKeyValue()` 为字段级时间戳 LWW 合并，严禁浅合并覆盖或白名单丢字段。
2. **纯静态与离线铁律**：100% 零外部 CDN，全部资源相对路径引用；保留所有子页 `<a class="home-back" href="../index.html">`、底部 `<script src="../shared/cloud-sync.js"></script>` 与 `window.StudyHubSync` 协议；严禁出现本地绝对路径或技能目录引用。
3. **终末地视觉铁律**：全部新增 UI（同步胶囊、冲刺条、错题筛选、模考计时条、打印控件、搜索分组）统一遵循 `studyhub-endfield-ui`（`#17181a` 深黑顶栏、`#ffdb00` 信号黄配 `#171819` 深墨、`#f4f2ec` / `#e6ede3` / `#1a1917` 三主题），严禁混用暖陶色或圆角编辑风。

### 5.2 总体验收门禁（每批合入前由独立只读复核逐项勾选）
- [ ] **运行时与数据安全**：改动页及首页零 Console Error / 未捕获异常；刷新后所有本地进度不丢失；模拟双设备（含旧存档）合并验证无字段被抹除或整块覆盖；UTF-8 字节校验、>60 KB 跳过 `keepalive` 降级与 `QuotaExceededError` 一次性提示均实测通过。
- [ ] **三主题 × 三视口视觉验收**：`light` / `eye` / `dark` × `1440×900` / `390×844` / `320×568` 全矩阵横向溢出 `0px`，关键文案对比度 ≥ WCAG AA（4.5:1），移动端无 FAB 遮挡核心作答按钮、无顶栏页签静默裁切、`.sh-sync-chip` 与 `.sh-reload-toast` 无叠压。
- [ ] **核心功能逐项复测**：习概错题本两处零剧透 + 连对 2 次移出 + 模考计时/延迟批改/分母口径/本地日期 + 728 题检索；首页续学与跨科待清 + 学科折叠 Hero；高数真题 KaTeX 懒渲染 DOM/耗时显著下降 + 三级自评 + `beforeprint` 补渲染；C 真题筛选联动与高频/题位过滤；英语 3–4 天封顶 + 3 档评分 + 4 弹窗 ARIA；A4 双模式打印与真题快捷键（输入态不拦截）。
- [ ] **协作与发布纪律**：`index.html` `CHANGELOG` 已同步更新；`git status` 干净无密钥/临时文件/未授权修改；实现分支与独立只读复核分离，验收通过后汇总变更摘要等待仓库所有者确认合入 `main` 与推送。
