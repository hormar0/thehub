#!/data/data/com.termux/files/usr/bin/bash
# Copies The Hub error log to Google Drive (via rclone remote "gdrive:") every run.
# Install once on the tablet:
#   pkg install -y cronie rclone
#   rclone config            # add remote named "gdrive" (Google Drive)
#   bash ~/thehub/setup_error_backup.sh
set -e
cd "$(dirname "$0")/app"
STAMP=$(date +%Y%m%d_%H%M%S)
OUT=~/thehub_errorlog_$STAMP
mkdir -p "$OUT"
# 1) error_log table as JSON
python3 -c "
import sqlite3, json, os
if os.path.exists('milestonehub.db'):
    d = sqlite3.connect('milestonehub.db'); d.row_factory = sqlite3.Row
    try:
        rows = [dict(r) for r in d.execute('SELECT * FROM error_log ORDER BY rowid DESC')]
    except Exception:
        rows = []
    open('$OUT/error_log.json','w').write(json.dumps(rows, indent=1, default=str))
"
# 2) raw log files
[ -f server.log ] && cp server.log "$OUT/server.log"
[ -f logs/error-log.jsonl ] && cp logs/error-log.jsonl "$OUT/error-log.jsonl"
tar czf ~/thehub_errorlog_$STAMP.tgz -C "$OUT" . && rm -rf "$OUT"
rclone copy ~/thehub_errorlog_$STAMP.tgz gdrive:TheHubErrorLogs/ && echo "uploaded thehub_errorlog_$STAMP.tgz"
# keep only the newest 20 locally
ls -t ~/thehub_errorlog_*.tgz | tail -n +21 | xargs -r rm -f
