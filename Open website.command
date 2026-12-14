#!/bin/bash
# Opens the ACKO DriveCam website in your browser. Keep this window open while you look at it; close it to stop.
cd "$(dirname "$0")"
PORT=8765
while lsof -iTCP:$PORT -sTCP:LISTEN >/dev/null 2>&1; do PORT=$((PORT+1)); done
python3 -m http.server $PORT --bind 127.0.0.1 >/dev/null 2>&1 &
SERVER=$!
trap "kill $SERVER 2>/dev/null" EXIT
sleep 1
open "http://127.0.0.1:$PORT/?hero=v2"
echo "The website is open at http://127.0.0.1:$PORT/?hero=v2"
echo "Keep this window open while you look at it. Close it to stop."
wait $SERVER
