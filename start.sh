#!/bin/sh
# Lecture Notes launcher (Mac and Linux)
#   Serves the app at http://127.0.0.1:8765 on this computer only and opens it in Chrome or Edge.
#   Run it with:  sh start.sh   (on a Mac you can also double-click start.command)

PORT=8765   # keep this the same: your saved lectures belong to this address
URL="http://127.0.0.1:$PORT"
cd "$(dirname "$0")" || exit 1

up() { "$PY" -c "import urllib.request,sys; urllib.request.urlopen(sys.argv[1], timeout=2)" "$1" >/dev/null 2>&1; }

# Use the first Python 3 that actually runs (some systems have placeholder "python3" commands that only offer to install it)
PY=""
for p in python3 python; do
  if command -v "$p" >/dev/null 2>&1 && "$p" -c "import sys; sys.exit(sys.version_info < (3, 7))" >/dev/null 2>&1; then PY=$(command -v "$p"); break; fi
done
if [ -z "$PY" ]; then
  echo "Python 3 isn't installed. Install it from https://www.python.org, then run this again."
  exit 1
fi

SERVER=""
if up "$URL"; then
  echo "The app is already running at $URL"
else
  echo "Serving the app at $URL"
  "$PY" serve.py "$PORT" &
  SERVER=$!
  i=0; while [ $i -lt 10 ] && ! up "$URL"; do sleep 0.3; i=$((i + 1)); done
  up "$URL" || echo "The app server didn't start. Is another program using port $PORT?"
fi

# Live transcription only works in Chrome or Edge
if [ "$(uname)" = "Darwin" ]; then
  open -a "Google Chrome" "$URL" 2>/dev/null || open -a "Microsoft Edge" "$URL" 2>/dev/null || open "$URL"
else
  opened=""
  for b in google-chrome google-chrome-stable chromium chromium-browser microsoft-edge microsoft-edge-stable; do
    if command -v "$b" >/dev/null 2>&1; then "$b" "$URL" >/dev/null 2>&1 & opened=1; break; fi
  done
  [ -n "$opened" ] || xdg-open "$URL" >/dev/null 2>&1 || echo "Open $URL in Chrome or Edge."
fi

echo ""
if up "http://127.0.0.1:11434/api/version"; then
  echo "Ollama is running on this computer."
else
  echo "Ollama isn't running. That's fine if you make notes with LM Studio or a cloud provider; otherwise start Ollama."
fi

echo ""
echo "Lecture Notes is running. Leave this window open during class."
printf "Press Enter here to shut it down "
read -r _
[ -n "$SERVER" ] && kill "$SERVER" 2>/dev/null
exit 0
