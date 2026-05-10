@echo off
echo ============================================
echo   RAG Explorer - Install Dependencies
echo ============================================

echo.
echo [1/2] Installing Python packages...
cd backend
py -3 -m pip install -r requirements.txt
cd ..

echo.
echo [2/2] Installing Node packages...
cd frontend
npm install
cd ..

echo.
echo ============================================
echo   Install complete!
echo   Run START_BACKEND.bat then START_FRONTEND.bat
echo ============================================
pause
