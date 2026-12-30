#!/data/data/com.termux/files/usr/bin/bash
# One-time setup, no GitHub login: stores a PAT locally (gitignored) and installs the 5-min cron.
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
printf -v CRON_LOG '%q' "$HUB_OUT/backup_errors_github.cron.log"
chmod +x backup_errors_github.sh
grep -q '^\.github_token$' .gitignore 2>/dev/null || echo '.github_token' >> .gitignore
if [ ! -s .github_token ]; then
  echo "Create a token at https://github.com/settings/tokens (repo scope) and paste it:"
  read -s TOKEN
  echo -n "$TOKEN" > .github_token
  chmod 600 .github_token
fi
( crontab -l 2>/dev/null | grep -v 'backup_errors_github.sh' || true; echo "*/5 * * * * ~/thehub/backup_errors_github.sh >> $CRON_LOG 2>&1" ) | crontab -
echo "Cron installed: every 5 min pushes error log to branch error-logs (no login, token in .github_token; log: $HUB_OUT/backup_errors_github.cron.log)"
