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
rm -f app/milestonehub.db                                    # runtime DB never blocks updates
git rm -q --cached app/milestonehub.db 2>/dev/null || true
grep -q 'app/milestonehub.db' .gitignore 2>/dev/null || echo 'app/milestonehub.db' >> .gitignore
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
if command -v npm >/dev/null 2>&1 && [ -d ui ] && [ -d ui/node_modules ]; then
  (cd ui && npm run build) || echo "(rebuild failed; using committed ui/dist)"
fi

echo "==> Restarting Milestone Hub"
pkill -f "python3 server.py" 2>/dev/null || true
pkill -f "vite" 2>/dev/null || true   # stop stale redesign dev server on 4173
sleep 1
bash install.sh
