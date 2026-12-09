#!/bin/zsh

# Stops the local HTTP server on the given port (default 8080)

PORT=${1:-8080}

PIDS=$(lsof -Pi :${PORT} -sTCP:LISTEN -t 2>/dev/null)

if [ -z "$PIDS" ]; then
  echo "No process is listening on port ${PORT}."
  exit 0
fi

echo "Stopping process(es) on port ${PORT}: $PIDS"
kill $PIDS >/dev/null 2>&1 || true

# Wait briefly, then force-kill if needed
sleep 0.3
PIDS_AFTER=$(lsof -Pi :${PORT} -sTCP:LISTEN -t 2>/dev/null)
if [ -n "$PIDS_AFTER" ]; then
  echo "Process(es) did not exit, sending SIGKILL: $PIDS_AFTER"
  kill -9 $PIDS_AFTER >/dev/null 2>&1 || true
fi

echo "Server on port ${PORT} stopped."


