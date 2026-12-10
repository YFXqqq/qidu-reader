@echo off
chcp 65001 >nul
cd /d "%~dp0"
title 栖读 · 本地网页体验版
if not exist node_modules (
  call npm install
  if errorlevel 1 goto failed
)
if not exist "dist\index.html" (
  call npm run build
  if errorlevel 1 goto failed
)
call npm start -- %*
if errorlevel 1 goto failed
goto end
:failed
echo.
echo 启动失败，请查看上方提示。
pause
:end
