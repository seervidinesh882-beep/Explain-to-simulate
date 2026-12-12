#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BACKEND_DIR="$ROOT_DIR/backend"
FRONTEND_DIR="$ROOT_DIR/frontend"

free_port() {
  local port="$1"
  local pids
  pids="$(lsof -ti tcp:"$port" 2>/dev/null || true)"
  if [ -n "$pids" ]; then
    echo "Freeing port $port (PIDs: $pids)..."
    echo "$pids" | xargs kill -9 2>/dev/null || true
    sleep 0.5
  fi
}

cleanup() {
  echo ""
  echo "Shutting down Explain-to-Simulate servers..."
  if [ -n "${BACKEND_PID:-}" ] && kill -0 "$BACKEND_PID" 2>/dev/null; then
    kill "$BACKEND_PID" 2>/dev/null || true
  fi
  if [ -n "${FRONTEND_PID:-}" ] && kill -0 "$FRONTEND_PID" 2>/dev/null; then
    kill "$FRONTEND_PID" 2>/dev/null || true
  fi
}

trap cleanup EXIT INT TERM

echo "=========================================="
echo "  Explain-to-Simulate | Team Code Crafters"
echo "=========================================="

free_port 8000
free_port 5173

if [ ! -f "$BACKEND_DIR/venv/bin/activate" ]; then
  echo "Error: Virtual environment not found at $BACKEND_DIR/venv"
  echo "Run: python3 -m venv backend/venv && source backend/venv/bin/activate && pip install -r backend/requirements.txt"
  exit 1
fi

# Activate backend virtual environment
# shellcheck disable=SC1091
source "$BACKEND_DIR/venv/bin/activate"

echo "Starting FastAPI backend on http://localhost:8000 ..."
(
  cd "$BACKEND_DIR"
  exec uvicorn main:app --host 0.0.0.0 --port 8000 --reload
) &
BACKEND_PID=$!

# Give uvicorn a moment to bind cleanly
sleep 1

if [ -d "$FRONTEND_DIR" ] && [ -f "$FRONTEND_DIR/package.json" ]; then
  if [ ! -d "$FRONTEND_DIR/node_modules" ]; then
    echo "Installing frontend dependencies..."
    (cd "$FRONTEND_DIR" && npm install --legacy-peer-deps)
  fi
  echo "Starting Vite frontend on http://localhost:5173 ..."
  (
    cd "$FRONTEND_DIR"
    exec npm run dev -- --port 5173 --host
  ) &
  FRONTEND_PID=$!
  echo "Backend:  http://localhost:8000 (Docs: http://localhost:8000/docs)"
  echo "Frontend: http://localhost:5173"
  wait "$BACKEND_PID" "$FRONTEND_PID"
else
  echo "Notice: frontend/ not found yet — running backend only."
  echo "Backend: http://localhost:8000 (Docs: http://localhost:8000/docs)"
  wait "$BACKEND_PID"
fi
