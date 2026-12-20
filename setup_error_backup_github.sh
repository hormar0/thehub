#!/data/data/com.termux/files/usr/bin/bash
# One-time: every-5-min error log push to GitHub branch error-logs.
set -e
cd "$(dirname "$0")"
chmod +x backup_errors_github.sh
command -v gh >/dev/null || pkg install -y gh
( crontab -l 2>/dev/null | grep -v 'backup_errors_github.sh'; echo '*/5 * * * * ~/thehub/backup_errors_github.sh >> ~/thehub/backup_errors_github.cron.log 2>&1' ) | crontab -
echo "Cron installed: every 5 min -> GitHub branch error-logs"
