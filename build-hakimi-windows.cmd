@echo off
setlocal
rem 哈基米 Windows 桌面客户端构建入口（等价 npm run build:hakimi-windows）
node "%~dp0scripts\windows\build-windows.js" %*
exit /b %ERRORLEVEL%
