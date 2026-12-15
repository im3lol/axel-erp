@echo off
cd /d "%~dp0"
echo Amazon app: http://localhost:3000   (keep this window open; close it to stop the app)
rem open the browser once the server has had a moment to start
start "" /min cmd /c "timeout /t 2 >nul & start http://localhost:3000"
"C:\Program Files\nodejs\node.exe" --no-warnings server.js
pause
