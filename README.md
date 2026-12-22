# StudyHub · 个人多学科复习资料手账

克劳德编辑风（Claude Editorial UI）零依赖纯静态学习资料站：无需任何外部 CDN，国内直连秒开、下载离线亦可用；支持**米白 / 护眼 / 深褐**三套暖色主题，每位访问者的背诵进度、课时打卡与错题本均通过浏览器 `localStorage` 本地独立保存，互不干扰。

- **在线访问（GitHub Pages 永久地址）**：https://lzrsama.github.io/StudyHub/

## 目录结构（共 5 学科 · 8 份资料）

```text
StudyHub/
├── index.html                    # 多学科总站门户（学科/类型筛选、全文检索、本地进度看板、更新日志）
├── gaoshu/                       # 高等数学
│   ├── formulas.html             # 第 1–5 章公式速记手册（74 组公式 / 遮盖默背 / 闪卡 / 33 题自测）
│   ├── series-course.html        # 5.4–5.6 幂级数与傅里叶级数零基础系统课（9 节精讲 / 3 个 Canvas 实验）
│   └── past-exams.html           # 东北大学高数历届期末真题刷题库（2003–2026 · 555 题）
├── clang/                        # C语言
│   ├── ch6-8-tutorial.html       # C语言第 6–8 章系统学习教程（现代 C99 · 全 9 课）
│   └── past-exams.html           # C语言期末历年真题汇编（105 题精排精解与勘误）
├── xigai/                        # 习概
│   └── quiz728.html              # 习概 728 题离线刷题神器（智能排雷 / 红蓝押题 / 帽子对比）
├── academic-english/             # 学术英语
│   └── vocab.html                # 新时代大学生学术英语高效复习工作台（904 词 / SM-2 / 词族防混）
├── cet4/                         # 四级
│   └── sprint.html               # CET-4 考前终极一体机（122 核心词 / 易混辨析 / 冲刺清单）
├── deploy.ps1                    # 一键提交并推送到 GitHub 的 PowerShell 脚本
├── 一键提交并推送.bat             # Windows 双击快捷入口
├── .gitignore                    # 忽略系统垃圾文件与大体积原版教材 PDF/压缩包
└── README.md
```

## 如何新增学科或复习资料

本站点采用**按学科分目录 + 首页配置驱动**的架构，后续新增任何资料只需两步：

1. **放入静态网页**：在对应学科目录（如 `gaoshu/`、`clang/`，或新建 `xiandai/`、`gailv/`、`dawu/`、`major/`）放入独立 HTML 文件，并在子页顶栏加上返回总站链接：
   ```html
   <a class="home-back" href="../index.html" title="返回复习资料总站">← 首页</a>
   ```
   > 每份资料使用独立的 `localStorage` 键名保存个人进度，避免与其他资料冲突；三主题页可同步读写 `studyhub_theme_v1`。

2. **在 `index.html` 登记一条配置**：打开根目录 `index.html` 底部 `<script>` 顶部的 `MATERIALS` 数组（必要时在 `SUBJECTS` 与 `CHANGELOG` 中补充），新增一条对象即可自动出现在筛选栏、搜索索引与进度看板中。

## 日常更新与自动上线

编辑或新增页面后，直接双击 `一键提交并推送.bat`（或在终端运行 `.\deploy.ps1 -Message "更新说明"`），脚本会自动 `git add`、`git commit` 并 `git push` 到 GitHub；绑定的 **GitHub Pages** 与 **腾讯云 EdgeOne Pages** 会在约 20–30 秒内同步自动上线最新版。
