#!/usr/bin/env bash
set -e

echo "========================================"
echo "  RAG Explorer — Render Build Script"
echo "========================================"

echo ""
echo "[1/2] Building React frontend..."
cd frontend
npm install
npm run build
cd ..
echo "Frontend build complete."

echo ""
echo "[2/2] Installing Python dependencies..."
pip install -r backend/requirements.txt
echo "Python dependencies installed."

echo ""
echo "Build complete!"
