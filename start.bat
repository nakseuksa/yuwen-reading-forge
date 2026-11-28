@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo ===================================================
echo   正在启动「6-9年级语文阅读五步精炼台」...
echo   本地数据目录: %~dp0data
echo   访问地址: http://127.0.0.1:3721
echo ===================================================
if not exist "node_modules" (
  echo 首次运行，正在安装依赖...
  call npm install
)
if not exist "dist\index.html" (
  echo 正在构建前端界面...
  call npm run build
)
start "" "http://127.0.0.1:3721"
call npm start
pause
