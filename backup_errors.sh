#!/data/data/com.termux/files/usr/bin/bash
# Copies The Hub error log to Google Drive (via rclone remote "gdrive:") every run.
# Install once on the tablet:
#   pkg install -y cronie rclone
#   rclone config            # add remote named "gdrive" (Google Drive)
#   bash ~/thehub/setup_error_backup.sh
set -e
HUB_OUT="$HOME/storage/shared/Download/thehub"
if ! mkdir -p "$HUB_OUT" 2>/dev/null || [ ! -w "$HUB_OUT" ]; then
  HUB_OUT="/sdcard/Download/thehub"
fi
if ! mkdir -p "$HUB_OUT" 2>/dev/null || [ ! -w "$HUB_OUT" ]; then
  echo "No writable Download/thehub directory" >&2
  exit 1
fi
export HUB_EXPORT_DIR="$HUB_OUT"
cd "$(dirname "$0")/app"
STAMP=$(date +%Y%m%d_%H%M%S)
OUT="$HUB_OUT/thehub_errorlog_$STAMP"
mkdir -p "$OUT"
export OUT
# 1) error_log table as JSON
python3 -c "
import sqlite3, json, os
if os.path.exists('milestonehub.db'):
    d = sqlite3.connect('milestonehub.db'); d.row_factory = sqlite3.Row
    try:
        rows = [dict(r) for r in d.execute('SELECT * FROM error_log ORDER BY rowid DESC')]
    except Exception:
        rows = []
    open(os.path.join(os.environ['OUT'], 'error_log.json'), 'w', encoding='utf-8').write(json.dumps(rows, indent=1, default=str))
"
# 2) raw log files
if [ -f "$HUB_OUT/server.log" ]; then
  cp "$HUB_OUT/server.log" "$OUT/server.log"
elif [ -f server.log ]; then
  cp server.log "$OUT/server.log"
fi
[ -f logs/error-log.jsonl ] && cp logs/error-log.jsonl "$OUT/error-log.jsonl"
tar czf "$HUB_OUT/thehub_errorlog_$STAMP.tgz" -C "$OUT" . && rm -rf "$OUT"
rclone copy "$HUB_OUT/thehub_errorlog_$STAMP.tgz" gdrive:TheHubErrorLogs/ && echo "uploaded thehub_errorlog_$STAMP.tgz"
# keep only the newest 20 locally
python3 -c "
import os
from pathlib import Path
bundles = sorted(Path(os.environ['HUB_EXPORT_DIR']).glob('thehub_errorlog_*.tgz'), key=lambda path: path.stat().st_mtime, reverse=True)
for path in bundles[20:]:
    path.unlink()
"
