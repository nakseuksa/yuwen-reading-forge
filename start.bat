@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"
echo ===================================================
echo   正在启动「6-9年级语文阅读五步精炼台」...
echo   本地数据目录: %~dp0data
echo   访问地址: http://127.0.0.1:3721
echo ===================================================

where node >nul 2>nul
if errorlevel 1 (
  echo [错误] 未检测到 Node.js，请先安装 Node.js 20 或更高版本：https://nodejs.org/
  goto :fail
)

if not exist "node_modules" (
  echo 首次运行，正在安装依赖...
  call npm install
  if errorlevel 1 (
    echo [错误] 依赖安装失败，请检查网络或 npm 配置后重试。
    goto :fail
  )
)

rem 前端产物缺失，或 src / index.html / vite.config.ts 比产物更新时自动重新构建
set "NEED_BUILD=0"
if not exist "dist\index.html" (
  set "NEED_BUILD=1"
) else (
  powershell -NoProfile -Command "$d=(Get-Item 'dist\index.html').LastWriteTime; $n=Get-ChildItem -Recurse -File src,index.html,vite.config.ts,package.json | Where-Object { $_.LastWriteTime -gt $d } | Select-Object -First 1; if ($n) { exit 1 } else { exit 0 }"
  if errorlevel 1 set "NEED_BUILD=1"
)
if "%NEED_BUILD%"=="1" (
  echo 正在构建前端界面...
  call npm run build
  if errorlevel 1 (
    echo [错误] 前端构建失败，请查看上方错误信息。
    goto :fail
  )
)

rem 后台等待服务就绪后再打开浏览器（避免首屏连接失败）；启动失败时删除哨兵文件让轮询立即退出
set "START_FLAG=%TEMP%\yuwen-reading-forge-%RANDOM%%RANDOM%.starting"
type nul > "%START_FLAG%"
start "" /b powershell -NoProfile -WindowStyle Hidden -Command "$f=$env:START_FLAG; for ($i = 0; $i -lt 120 -and (Test-Path -LiteralPath $f); $i++) { try { Invoke-WebRequest -UseBasicParsing -TimeoutSec 1 'http://127.0.0.1:3721/api/health' | Out-Null; Start-Process 'http://127.0.0.1:3721'; break } catch { Start-Sleep -Milliseconds 500 } }; Remove-Item -LiteralPath $f -ErrorAction SilentlyContinue"

call npm start
set "START_EXIT=%ERRORLEVEL%"
if exist "%START_FLAG%" del /q "%START_FLAG%" >nul 2>nul
if not "%START_EXIT%"=="0" goto :fail
goto :eof

:fail
echo.
pause
exit /b 1
