param(
  [string]$Message = "",
  [switch]$NoPush
)

$ErrorActionPreference = "Stop"
$repoDir = Split-Path -Parent $MyInvocation.MyCommand.Path

Push-Location $repoDir
try {
  if (-not (Test-Path (Join-Path $repoDir ".git"))) {
    Write-Host "[Error] 当前目录尚未初始化 Git 仓库，请先运行 git init -b main。" -ForegroundColor Red
    exit 1
  }

  $userName = (git config user.name 2>$null)
  $userEmail = (git config user.email 2>$null)
  if (-not $userName -or -not $userEmail) {
    Write-Host "[Error] 尚未配置 Git 用户名或邮箱，请先执行：" -ForegroundColor Yellow
    Write-Host '  git config --global user.name "你的GitHub用户名"'
    Write-Host '  git config --global user.email "你的GitHub邮箱"'
    exit 1
  }

  $branch = (git rev-parse --abbrev-ref HEAD 2>$null).Trim()
  if (-not $branch) { $branch = "main" }

  Write-Host "[StudyHub] 当前分支: $branch" -ForegroundColor Cyan

  $status = git status --porcelain
  if ($status) {
    Write-Host "`n检测到以下文件变动：" -ForegroundColor Cyan
    git status --short

    if (-not $Message) {
      $defaultMsg = "Update study materials (" + (Get-Date -Format "yyyy-MM-dd HH:mm") + ")"
      if ([Environment]::UserInteractive) {
        $inputMsg = Read-Host "`n请输入本次更新说明（直接回车使用默认: $defaultMsg）"
        if ($inputMsg -and $inputMsg.Trim()) {
          $Message = $inputMsg.Trim()
        } else {
          $Message = $defaultMsg
        }
      } else {
        $Message = $defaultMsg
      }
    }

    git add -A
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

    git commit -m $Message
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
    Write-Host "[Git] 已完成本地提交：$Message" -ForegroundColor Green
  } else {
    Write-Host "[Git] 工作区没有新的未提交改动。" -ForegroundColor Gray
  }

  if ($NoPush) {
    Write-Host "[Info] 已指定 -NoPush，跳过远程推送。" -ForegroundColor Yellow
    exit 0
  }

  $remotes = (git remote 2>$null)
  if (-not $remotes) {
    Write-Host "`n[提示] 尚未绑定 GitHub 远程仓库。" -ForegroundColor Yellow
    Write-Host "请先在 GitHub 创建仓库后执行一次："
    Write-Host "  git remote add origin https://github.com/<你的用户名>/<仓库名>.git"
    Write-Host "  git push -u origin $branch"
    exit 0
  }

  Write-Host "`n[Git] 正在推送到远程仓库 origin/$branch ..." -ForegroundColor Cyan
  git push -u origin $branch
  if ($LASTEXITCODE -ne 0) {
    Write-Host "[Error] 推送失败，请检查网络连接或 GitHub 登录凭证后重试。" -ForegroundColor Red
    exit $LASTEXITCODE
  }

  Write-Host "`n[Done] 已成功推送到 GitHub！" -ForegroundColor Green
  Write-Host "绑定的腾讯云 EdgeOne Pages / Cloudflare Pages 约 30 秒内会自动更新上线。" -ForegroundColor Green
} finally {
  Pop-Location
}
