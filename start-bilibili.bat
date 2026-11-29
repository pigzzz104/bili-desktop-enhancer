@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo === 启动哔哩哔哩客户端增强插件 (Bili Desktop Enhancer) ===
node launcher.mjs --restart
if errorlevel 1 pause
