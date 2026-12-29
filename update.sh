#!/data/data/com.termux/files/usr/bin/bash
# Milestone Hub — one-command updater for Termux.
# Run from anywhere:  bash ~/thehub/update.sh
set -e

cd "$(dirname "$0")"

BRANCH="${1:-vibe/milestone-hub-c4557a}"
HUB_OUT="$HOME/storage/shared/Download/thehub"
if ! mkdir -p "$HUB_OUT" 2>/dev/null || [ ! -w "$HUB_OUT" ]; then
  HUB_OUT="/sdcard/Download/thehub"
fi
if ! mkdir -p "$HUB_OUT" 2>/dev/null || [ ! -w "$HUB_OUT" ]; then
  echo "No writable Download/thehub directory" >&2
  exit 1
fi
export HUB_EXPORT_DIR="$HUB_OUT"

echo "==> Backing up the live database to $HUB_OUT"
python3 - "$HUB_OUT" <<'PY'
import os
import sqlite3
import sys
from datetime import datetime

source_path = os.path.join("app", "milestonehub.db")
if os.path.exists(source_path):
    target_path = os.path.join(sys.argv[1], "milestonehub_backup_" + datetime.now().strftime("%Y%m%d_%H%M%S") + ".db")
    source = sqlite3.connect(source_path)
    target = sqlite3.connect(target_path)
    try:
        source.backup(target)
    finally:
        target.close()
        source.close()
PY

echo "==> Fetching latest from GitHub"
git fetch origin --tags

echo "==> Switching to $BRANCH and pulling"
if [ -n "$(git status --porcelain -- ui/dist)" ]; then
  STASH_MESSAGE="update.sh pre-pull ui/dist $(date -u +%Y%m%dT%H%M%SZ)"
  git stash push --include-untracked -m "$STASH_MESSAGE" -- ui/dist
  echo "==> Preserved pre-existing ui/dist changes in stash: $STASH_MESSAGE"
fi
git checkout "$BRANCH"
git rm -q --cached app/milestonehub.db 2>/dev/null || true
grep -q 'app/milestonehub.db' .gitignore 2>/dev/null || echo 'app/milestonehub.db' >> .gitignore
git pull origin "$BRANCH"

echo "==> Exporting backend_code.txt and frontend_code.txt to $HUB_OUT"
python3 - "$HUB_OUT" <<'PY'
import sys
from pathlib import Path

out_dir = Path(sys.argv[1])

def write_bundle(name, files):
    with (out_dir / name).open("w", encoding="utf-8", newline="\n") as target:
        for path in files:
            content = path.read_bytes()
            target.write(f"\n===== {path.as_posix()} =====\n")
            target.write(content.decode("utf-8"))
            if not content.endswith(b"\n"):
                target.write("\n")

write_bundle("backend_code.txt", sorted(Path("app").glob("*.py")))
write_bundle("frontend_code.txt", sorted(path for path in Path("ui", "src").rglob("*") if path.is_file() and path.suffix in {".ts", ".tsx", ".css"}))
PY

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
  git restore --worktree --staged -- ui/dist
  git clean -fdq -- ui/dist
fi

echo "==> Restarting Milestone Hub"
pkill -f "python3 server.py" 2>/dev/null || true
pkill -f "vite" 2>/dev/null || true   # stop stale redesign dev server on 4173
sleep 1
bash install.sh
