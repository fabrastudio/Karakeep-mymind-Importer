#!/bin/zsh

# Starts a local HTTP server and opens the browser

PORT=${1:-8080}
ROOT_DIR="$(cd "$(dirname "$0")" && pwd)"

echo "Starting local server at http://localhost:${PORT} ..."

# Check if the port is already in use
if lsof -Pi :${PORT} -sTCP:LISTEN -t >/dev/null 2>&1; then
  echo "Port ${PORT} is already in use. Terminating existing process..."
  PID=$(lsof -Pi :${PORT} -sTCP:LISTEN -t | head -n 1)
  if [ -n "$PID" ]; then
    kill -9 $PID >/dev/null 2>&1 || true
  fi
fi

# Start server in background
cd "$ROOT_DIR"
python3 -m http.server ${PORT} --directory "$ROOT_DIR" >/dev/null 2>&1 &
SERVER_PID=$!

# Wait until the server is listening
TRIES=0
until curl -sSf "http://localhost:${PORT}/index.html" >/dev/null 2>&1 || [ $TRIES -ge 25 ]; do
  sleep 0.2
  TRIES=$((TRIES+1))
done

URL="http://localhost:${PORT}/index.html"
echo "Opening browser: $URL"

# macOS: open default browser
open "$URL"

echo "Server PID: ${SERVER_PID} (to stop: kill ${SERVER_PID})"
echo "Logs: python http.server (stdout suppressed)"

wait ${SERVER_PID}


