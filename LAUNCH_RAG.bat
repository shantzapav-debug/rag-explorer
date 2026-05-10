@echo off
title RAG Explorer Launcher
color 0A

echo.
echo  ================================================
echo    RAG Explorer - Starting All Services
echo  ================================================
echo.

:: Start Backend
echo  [1/2] Starting Backend (FastAPI on port 8000)...
start "RAG Backend" cmd /k "cd /d C:\Users\2025\rag_explorer\backend && py -3 -m uvicorn main:app --host 0.0.0.0 --port 8000"

:: Wait for backend to be ready
echo  [2/2] Starting Frontend (React on port 5173)...
timeout /t 3 /nobreak >nul
start "RAG Frontend" cmd /k "cd /d C:\Users\2025\rag_explorer\frontend && npm run dev"

:: Wait for frontend to be ready then open browser
echo.
echo  Waiting for services to start...
timeout /t 6 /nobreak >nul

:: Open browser
start "" "http://localhost:5173"

echo.
echo  ================================================
echo    RAG Explorer is running!
echo    Browser opened at http://localhost:5173
echo    Close the Backend and Frontend windows to stop
echo  ================================================
echo.
timeout /t 5 /nobreak >nul
exit
