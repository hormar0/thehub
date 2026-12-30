#!/data/data/com.termux/files/usr/bin/bash
# Pushes the Hub error log to GitHub branch "error-logs" — NO interactive login.
# Token is read from ~/thehub/.github_token (local only, gitignored), set once via:
#   bash ~/thehub/setup_error_backup_github.sh   (it will ask for the token once)
set -e
cd "$(dirname "$0")"
HUB_OUT="$HOME/storage/shared/Download/thehub"
if ! mkdir -p "$HUB_OUT" 2>/dev/null || [ ! -w "$HUB_OUT" ]; then
  HUB_OUT="/sdcard/Download/thehub"
fi
if ! mkdir -p "$HUB_OUT" 2>/dev/null || [ ! -w "$HUB_OUT" ]; then
  echo "No writable Download/thehub directory" >&2
  exit 1
fi
export HUB_EXPORT_DIR="$HUB_OUT"
STAMP=$(date +%Y%m%d_%H%M%S)
OUT="$HUB_OUT/errorlogs"
mkdir -p "$OUT"
export OUT STAMP
cd app && python3 -c "
import sqlite3, json, os
rows = []
if os.path.exists('milestonehub.db'):
    d = sqlite3.connect('milestonehub.db'); d.row_factory = sqlite3.Row
    try: rows = [dict(r) for r in d.execute('SELECT * FROM error_log ORDER BY rowid DESC LIMIT 200')]
    except Exception: rows = []
open(os.path.join(os.environ['OUT'], 'latest_error_log.json'), 'w', encoding='utf-8').write(json.dumps({'captured_at': os.environ['STAMP'], 'entries': rows}, indent=1, default=str))
"
cd ..
if [ -f "$HUB_OUT/server.log" ]; then
  cp "$HUB_OUT/server.log" "$OUT/server.log"
elif [ -f app/server.log ]; then
  cp app/server.log "$OUT/server.log"
fi
[ -f app/logs/error-log.jsonl ] && cp app/logs/error-log.jsonl "$OUT/error-log.jsonl"
echo "$STAMP" > "$OUT/last_upload.txt"
TOKEN=$(cat .github_token 2>/dev/null || true)
GIT_INDEX_FILE="$HUB_OUT/.error-logs-index-$$"
export GIT_INDEX_FILE
rm -f "$GIT_INDEX_FILE"
if git show-ref --verify --quiet refs/heads/error-logs; then
  git read-tree error-logs
  PARENT=(-p error-logs)
else
  git read-tree --empty
  PARENT=()
fi
git --work-tree="$HUB_OUT" add errorlogs
TREE=$(git write-tree)
COMMIT=$(git -c user.name="The Hub" -c user.email="thehub@localhost" commit-tree "$TREE" "${PARENT[@]}" -m "error log $STAMP")
git update-ref refs/heads/error-logs "$COMMIT"
rm -f "$GIT_INDEX_FILE"
unset GIT_INDEX_FILE
if [ -n "$TOKEN" ]; then
  git -c "http.https://github.com/.extraHeader=AUTHORIZATION: basic $(printf "x-access-token:%s" "$TOKEN" | base64 | tr -d '\n')" push -q origin error-logs
else
  git push -q origin error-logs
fi
echo "pushed error log $STAMP"
