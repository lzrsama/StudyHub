# StudyHub · 个人多学科复习资料手账

工业极简风（`studyhub-endfield-ui`）零依赖纯静态学习资料站：无需任何外部 CDN，国内直连秒开、下载离线亦可用；支持**米白 / 护眼 / 深褐**三套主题，**免登录即可本地保存进度，也支持注册免费云端账号跨设备自动同步**（基于 Supabase Auth + PostgreSQL RLS 行级隔离，账号间互不串数据）。

- **在线访问（GitHub Pages 永久地址）**：https://lzrsama.github.io/StudyHub/

## 目录结构（当前在架 4 学科 · 7 份资料，另保留暂隐四级 1 份）

```text
StudyHub/
├── index.html                           # 多学科总站门户（筛选、检索、本地进度看板、云端账号与备份中心）
├── shared/
│   ├── cloud-sync.js                    # 全站公用云端账号同步 + 智能合并 + JSON/口令备份 + 反馈 API 引擎（零外部依赖）
│   ├── feedback-widget.js               # 全站右下角「反馈 / 投稿」悬浮组件与 7 页横幅「纠错 / 补充这份」快捷入口（零外部依赖）
│   ├── c-ide.js                         # C 语言本地 C99 WebAssembly 调试自测 IDE 组件（Worker 超时保护 + 双栏输出对比）
│   ├── wcc/                             # 本地封装的 tyfkda/xcc（MIT）C99 WASM 编译器与补齐 libc 运行时（~241 KB，按需加载）
│   └── scenes/                          # 8 张终末地工业极简风场景横幅（WebP 本地静态资源）
├── gaoshu/                              # 高等数学
│   ├── formulas.html                    # 第 1–5 章公式速记手册（74 组公式 / 遮盖默背 / 闪卡 / 33 题自测）
│   ├── series-course.html               # 5.4–5.6 幂级数与傅里叶级数零基础系统课（9 节精讲 / 3 个 Canvas 实验）
│   └── past-exams.html                  # 东北大学高数历届期末真题刷题库（2003–2026 · 555 题）
├── clang/                               # C语言
│   ├── ch6-8-tutorial.html              # C语言第 6–8 章系统学习教程（现代 C99 · 全 9 课）
│   └── past-exams.html                  # C语言期末历年真题汇编（105 题精排精解与勘误）
├── xigai/                               # 习概
│   └── quiz728.html                     # 习概 728 题离线刷题神器（智能排雷 / 红蓝押题 / 帽子对比）
├── academic-english/                    # 学术英语
│   └── vocab.html                       # 新时代大学生学术英语高效复习工作台（904 词 / SM-2 / 词族防混）
├── cet4/                                # 四级
│   └── sprint.html                      # CET-4 考前终极一体机（122 核心词 / 易混辨析 / 冲刺清单）
├── .github/workflows/
│   └── supabase-keepalive.yml           # 每 4 天自动保活 Supabase 免费项目，防止 7 天无访问休眠
├── deploy.ps1                           # 一键提交并推送到 GitHub 的 PowerShell 脚本
├── 一键提交并推送.bat                    # Windows 双击快捷入口
├── .gitignore
└── README.md
```

## 跨设备账号与云同步说明

- **用户名 + 密码 3 秒注册**：无需邮箱验证即可创建个人云端账号；点击总站右上角 **「登录 / 云同步」** 即可登录或注册。
- **可选绑定找回邮箱与账号安全**：注册时可按需选填找回邮箱（填后自动发 6 位验证码验证，也可随时跳过），未绑邮箱的账号会在首页顶部以非模态横幅友好提醒（点击「暂不绑定」后 7 天内不再提示）；支持 6 位邮箱验证码自助找回密码、已登录自主修改密码与换绑/解绑邮箱。
- **全站自动静默同步**：登录后，在任意子页背公式、刷题、打卡约 2 秒后自动同步至云端；换设备登录同一账号会自动智能合并两边进度，切换不同账号则自动隔离上一账号缓存。
- **离线备份兜底**：同一弹窗内同时提供 **JSON 文件导出/导入** 与 **Gzip 跨设备同步口令**，不注册账号也能自由迁移进度。
- **反馈与资料投稿**：全站右下角提供「反馈 / 投稿」入口，7 份在架资料页顶部横幅支持一键「纠错 / 补充这份」（自动带出学科、资料、当前章节与 URL），支持多文件/截图上传与匿名提交；站长可在 `#admin` 控制台收件箱一站式处理。

## 如何新增学科或复习资料

1. **放入静态网页**：在对应学科目录放入独立 HTML，顶栏加上 `<a class="home-back" href="../index.html">← 首页</a>`，并在 `</body>` 前引入同步脚本：
   ```html
   <script src="../shared/cloud-sync.js" defer></script>
   ```
2. **登记配置**：在 [index.html](index.html) 的 `MATERIALS` 数组中新增一条资料对象，并把该资料的 `localStorage` 键名补充到 [shared/cloud-sync.js](shared/cloud-sync.js) 的 `SYNC_KEYS` 数组中即可自动纳入云同步与本地备份。

## 日常更新与自动上线

编辑或新增页面后，直接双击 `一键提交并推送.bat`（或运行 `.\deploy.ps1 -Message "更新说明"`），绑定的 **GitHub Pages** 与 **腾讯云 EdgeOne Pages** 会在约 20–30 秒内同步自动上线最新版。
