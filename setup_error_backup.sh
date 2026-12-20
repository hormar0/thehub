#!/data/data/com.termux/files/usr/bin/bash
# One-time setup: run every-5-min error-log upload to Google Drive via cron.
set -e
cd "$(dirname "$0")"
chmod +x backup_errors.sh
( crontab -l 2>/dev/null | grep -v 'backup_errors.sh'; echo '*/5 * * * * ~/thehub/backup_errors.sh >> ~/thehub/backup_errors.cron.log 2>&1' ) | crontab -
echo "Cron installed: every 5 min -> ~/thehub/backup_errors.sh (uploads to gdrive:TheHubErrorLogs/)"
crontab -l | grep backup_errors
