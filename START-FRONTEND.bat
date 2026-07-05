@echo off
title Jarvis FRONTEND (port 8000) - KEEP THIS WINDOW OPEN
echo Starting Jarvis frontend on http://localhost:8000/index.html ...
echo (Closing this window stops the frontend.)
echo.
cd /d "C:\Users\AJ\Applied-NLP-Project\frontend"
python -m http.server 8000
echo.
echo === Frontend stopped. Press any key to close this window. ===
pause >nul
