@echo off
echo Starting RAG Explorer Backend on port 8000...
cd backend
py -3 -m uvicorn main:app --host 0.0.0.0 --port 8000 --reload
