#!/data/data/com.termux/files/usr/bin/bash
# One-time setup, no GitHub login: stores a PAT locally (gitignored) and installs the 5-min cron.
set -e
cd "$(dirname "$0")"
chmod +x backup_errors_github.sh
grep -q '^\.github_token$' .gitignore 2>/dev/null || echo '.github_token' >> .gitignore
if [ ! -s .github_token ]; then
  echo "Create a token at https://github.com/settings/tokens (repo scope) and paste it:"
  read -s TOKEN
  echo -n "$TOKEN" > .github_token
  chmod 600 .github_token
fi
( crontab -l 2>/dev/null | grep -v 'backup_errors_github.sh'; echo '*/5 * * * * ~/thehub/backup_errors_github.sh >> ~/thehub/backup_errors_github.cron.log 2>&1' ) | crontab -
echo "Cron installed: every 5 min pushes error log to branch error-logs (no login, token in .github_token)"
