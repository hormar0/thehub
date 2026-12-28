#!/data/data/com.termux/files/usr/bin/bash
# Pushes the Hub error log to GitHub branch "error-logs" — NO interactive login.
# Token is read from ~/thehub/.github_token (local only, gitignored), set once via:
#   bash ~/thehub/setup_error_backup_github.sh   (it will ask for the token once)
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
TOKEN=$(cat .github_token 2>/dev/null || true)
[ -n "$TOKEN" ] && git -c "http.https://github.com/.extraHeader=AUTHORIZATION: basic $(printf "x-access-token:%s" "$TOKEN" | base64 | tr -d '\n')" push -q origin error-logs || git push -q origin error-logs
git checkout -q -B error-logs 2>/dev/null || git checkout -q error-logs
git add errorlogs
git -c user.name="The Hub" -c user.email="thehub@localhost" commit -q -m "error log $STAMP" || true
echo "pushed error log $STAMP"
git checkout -q vibe/milestone-hub-c4557a

