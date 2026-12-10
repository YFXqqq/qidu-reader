@echo off
chcp 65001 >nul
cd /d "%~dp0"
title 栖读 · 构建安卓安装包
call npm run android:build
if errorlevel 1 (
  echo.
  echo 构建失败，请保留窗口中的提示。
) else (
  echo.
  echo 安装包已保存到 release 文件夹。
)
pause
