#!/data/data/com.termux/files/usr/bin/bash
# One-time setup: run every-5-min error-log upload to Google Drive via cron.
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
printf -v CRON_LOG '%q' "$HUB_OUT/backup_errors.cron.log"
chmod +x backup_errors.sh
( crontab -l 2>/dev/null | grep -v 'backup_errors.sh' || true; echo "*/5 * * * * ~/thehub/backup_errors.sh >> $CRON_LOG 2>&1" ) | crontab -
echo "Cron installed: every 5 min -> ~/thehub/backup_errors.sh (uploads to gdrive:TheHubErrorLogs/; log: $HUB_OUT/backup_errors.cron.log)"
crontab -l | grep backup_errors
