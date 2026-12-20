#!/data/data/com.termux/files/usr/bin/bash
# Pushes the Hub error log to GitHub branch "error-logs" (readable by the assistant).
# Requires once on tablet:  gh auth login   (or git credential configured)
set -e
cd "$(dirname "$0")"
STAMP=$(date +%Y%m%d_%H%M%S)
mkdir -p errorlogs
cd app && python3 -c "
import sqlite3, json, os
rows = []
if os.path.exists('milestonehub.db'):
    d = sqlite3.connect('milestonehub.db'); d.row_factory = sqlite3.Row
    try: rows = [dict(r) for r in d.execute('SELECT * FROM error_log ORDER BY rowid DESC LIMIT 200')]
    except Exception: rows = []
open('../errorlogs/latest_error_log.json','w').write(json.dumps({'captured_at': '$STAMP', 'entries': rows}, indent=1, default=str))
"
cd ..
[ -f app/server.log ] && cp app/server.log errorlogs/server.log
[ -f app/logs/error-log.jsonl ] && cp app/logs/error-log.jsonl errorlogs/error-log.jsonl
echo "$STAMP" > errorlogs/last_upload.txt
git checkout -q -B error-logs 2>/dev/null || git checkout -q error-logs
git add errorlogs
git commit -q -m "error log $STAMP" || true
git push -q origin error-logs && echo "pushed error log $STAMP to origin/error-logs"
git checkout -q vibe/milestone-hub-c4557a
