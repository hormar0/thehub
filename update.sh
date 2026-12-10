#!/data/data/com.termux/files/usr/bin/bash
# Milestone Hub — one-command updater for Termux.
# Run from anywhere:  bash ~/thehub/update.sh
set -e

cd "$(dirname "$0")"

BRANCH="${1:-vibe/milestone-hub-c4557a}"

echo "==> Fetching latest from GitHub"
git fetch origin --tags

echo "==> Switching to $BRANCH and pulling"
git checkout "$BRANCH"
git checkout -- app/milestonehub.db 2>/dev/null || true   # runtime DB never blocks updates
git pull origin "$BRANCH"

echo "==> Ensuring 'update' command"
mkdir -p "$HOME/bin"
cat > "$HOME/bin/update" <<'EOS'
#!/data/data/com.termux/files/usr/bin/bash
bash "$HOME/thehub/update.sh"
EOS
chmod +x "$HOME/bin/update"
grep -q '$HOME/bin' "$HOME/.bashrc" 2>/dev/null || echo 'export PATH="$HOME/bin:$PATH"' >> "$HOME/.bashrc"

echo "==> Version: $(git describe --tags --always)"

echo "==> Building UI (if node available)"
if command -v npm >/dev/null 2>&1 && [ -d ui ] && [ ! -d ui/dist ]; then
  (cd ui && npm install --silent && npm run build) || echo "(UI build skipped; classic UI will be served)"
fi

echo "==> Restarting Milestone Hub"
pkill -f "python3 server.py" 2>/dev/null || true
pkill -f "vite" 2>/dev/null || true   # stop stale redesign dev server on 4173
sleep 1
bash install.sh
