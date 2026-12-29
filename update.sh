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
RUNTIME_SAVE=""
restore_runtime_files() {
  if [ -z "$RUNTIME_SAVE" ] || [ ! -f "$RUNTIME_SAVE/files" ]; then
    return
  fi
  while IFS= read -r runtime_file; do
    saved_file="$RUNTIME_SAVE/$runtime_file"
    if [ -f "$saved_file" ]; then
      mkdir -p "$(dirname "$runtime_file")"
      mv -f -- "$saved_file" "$runtime_file"
    fi
  done < "$RUNTIME_SAVE/files"
  rm -f "$RUNTIME_SAVE/files"
  rmdir "$RUNTIME_SAVE/app" "$RUNTIME_SAVE" 2>/dev/null || true
  RUNTIME_SAVE=""
}
trap restore_runtime_files EXIT

echo "==> Fetching latest from GitHub"
git fetch origin --tags

echo "==> Backing up the live database to $HUB_OUT"
python3 - "$HUB_OUT" <<'PY'
import os
import sqlite3
import sys
from datetime import datetime

source_path = os.path.join("app", "milestonehub.db")
if os.path.exists(source_path):
    target_path = os.path.join(sys.argv[1], "milestonehub_backup_" + datetime.now().strftime("%Y%m%d_%H%M%S_%f") + ".db")
    source = sqlite3.connect(source_path)
    target = sqlite3.connect(target_path)
    try:
        source.backup(target)
    finally:
        target.close()
        source.close()
PY

echo "==> Stopping Milestone Hub before update"
pkill -f "python3 server.py" 2>/dev/null || true
pkill -f "vite" 2>/dev/null || true
sleep 1

echo "==> Switching to $BRANCH and pulling"
RUNTIME_SAVE=$(mktemp -d ".update-runtime.XXXXXXXX")
: > "$RUNTIME_SAVE/files"
for runtime_file in app/mail_outbox.log app/server.log app/milestonehub.db app/*.db-wal app/*.db-shm app/*.db-journal; do
  if [ -f "$runtime_file" ]; then
    printf '%s\n' "$runtime_file" >> "$RUNTIME_SAVE/files"
    mkdir -p "$RUNTIME_SAVE/$(dirname "$runtime_file")"
    mv -- "$runtime_file" "$RUNTIME_SAVE/$runtime_file"
  fi
done
while IFS= read -r runtime_file; do
  if git cat-file -e "HEAD:$runtime_file" 2>/dev/null; then
    git restore --source=HEAD --staged --worktree -- "$runtime_file"
  fi
done < "$RUNTIME_SAVE/files"
git checkout -- ui/dist 2>/dev/null || true
git clean -fd ui/dist 2>/dev/null || true
git checkout "$BRANCH"
git pull --ff-only origin "$BRANCH"
for pattern in app/milestonehub.db app/mail_outbox.log app/server.log 'app/*.db-wal' 'app/*.db-shm' 'app/*.db-journal'; do
  grep -Fqx "$pattern" .gitignore 2>/dev/null || echo "$pattern" >> .gitignore
done
git ls-files -z -- app/mail_outbox.log app/server.log app/milestonehub.db 'app/*.db-wal' 'app/*.db-shm' 'app/*.db-journal' |
  while IFS= read -r -d '' runtime_file; do
    git rm -q --cached -f -- "$runtime_file" 2>/dev/null || true
  done
restore_runtime_files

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
grep -q '# The Hub — run nightly tests' "$HOME/.bashrc" 2>/dev/null || cat >> "$HOME/.bashrc" <<'EOS'
# The Hub — run nightly tests
test() {
  if [ "$#" -eq 0 ]; then
    bash "$HOME/thehub/run_nightly_tests.sh"
    return $?
  fi
  case "$1" in
    --*|TP-*)
      bash "$HOME/thehub/run_nightly_tests.sh" "$@"
      ;;
    *)
      builtin test "$@"
      ;;
  esac
}
EOS

echo "==> Version: $(git describe --tags --always)"

echo "==> Building UI (if node available)"
if command -v npm >/dev/null 2>&1 && [ -d ui ] && [ -d ui/node_modules ]; then
  if (cd ui && npm run build); then
    echo "==> UI build complete; generated ui/dist changes will be cleaned before the next pull"
  else
    echo "(rebuild failed; restoring committed ui/dist)" >&2
    git restore --worktree --staged -- ui/dist
    git clean -fdq -- ui/dist
  fi
fi

echo "==> Restarting Milestone Hub"
pkill -f "python3 server.py" 2>/dev/null || true
pkill -f "vite" 2>/dev/null || true   # stop stale redesign dev server on 4173
sleep 1
bash install.sh
