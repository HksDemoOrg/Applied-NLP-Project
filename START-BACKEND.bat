@echo off
title Jarvis BACKEND (port 5000) - KEEP THIS WINDOW OPEN
echo Starting Jarvis backend on http://127.0.0.1:5000 ...
echo (Closing this window stops the backend.)
echo.
set "PATH=C:\Program Files\swipl\bin;%PATH%"
cd /d "C:\Users\AJ\Applied-NLP-Project\backend\api"
"..\venv\Scripts\python.exe" server.py
echo.
echo === Backend stopped. Press any key to close this window. ===
pause >nul
