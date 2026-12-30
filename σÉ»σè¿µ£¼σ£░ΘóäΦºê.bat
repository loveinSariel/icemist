@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo ========================================
echo          Icemist 3.0 本地预览
echo ========================================
echo.
where py >nul 2>nul
if %errorlevel%==0 (
  echo 正在启动本地网页服务……
  start "Icemist 3.0" cmd /k "cd /d "%~dp0" && py -m http.server 8000"
  timeout /t 2 >nul
  start "" http://localhost:8000
  exit /b 0
)
where python >nul 2>nul
if %errorlevel%==0 (
  echo 正在启动本地网页服务……
  start "Icemist 3.0" cmd /k "cd /d "%~dp0" && python -m http.server 8000"
  timeout /t 2 >nul
  start "" http://localhost:8000
  exit /b 0
)
echo 未检测到 Python。
echo 请先安装 Python，或使用 VS Code 的 Live Server 插件运行本项目。
echo 注意：不要直接双击 index.html，项目使用 JavaScript 模块，需要通过本地网页服务打开。
pause
