@echo off
echo ============================================
echo   RAG Explorer - Remote Access via ngrok
echo ============================================
echo.
echo This opens a public URL for office/remote access.
echo.
echo STEP 1: Make sure backend is running (START_BACKEND.bat)
echo STEP 2: Make sure frontend is running (START_FRONTEND.bat)
echo STEP 3: Run ngrok below
echo.
echo Starting ngrok tunnel on port 5173...
echo (Install ngrok from https://ngrok.com if not installed)
echo.
ngrok http 5173
pause
