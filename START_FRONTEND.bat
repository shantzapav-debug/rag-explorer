@echo off
echo Starting RAG Explorer Frontend on port 5173...
echo.
echo Access locally:  http://localhost:5173
echo Access on LAN:   http://YOUR_IP:5173  (find with: ipconfig)
echo.
cd frontend
npm run dev
