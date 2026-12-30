import os
from pathlib import Path
import shutil
import sqlite3
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[1]
BRANCH = "vibe/milestone-hub-c4557a"
REAL_BASH = shutil.which("bash") or "/bin/bash"
REAL_SH = shutil.which("sh") or "/bin/sh"
TEMP = Path(tempfile.mkdtemp(prefix="thehub-update-test-"))
HOME = TEMP / "home"
STUBS = TEMP / "stubs"
REMOTE = TEMP / "remote.git"
SEED = TEMP / "seed"
TABLET = TEMP / "tablet"
HOME.mkdir()
STUBS.mkdir()


def run(args, cwd, env, check=True):
    result = subprocess.run(args, cwd=cwd, env=env, text=True, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
    if check and result.returncode:
        raise RuntimeError(f"Command failed: {args}\n{result.stdout}")
    return result


def output(args, cwd, env):
    return run(args, cwd, env).stdout


def git(cwd, env, *args, check=True):
    return run(["git", *args], cwd, env, check)


def write(path, content):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(content, encoding="utf-8")


def live_value(db_path):
    connection = sqlite3.connect(db_path)
    try:
        return connection.execute("SELECT value FROM live_data LIMIT 1").fetchone()[0]
    finally:
        connection.close()


try:
    write(STUBS / "npm", f"#!{REAL_SH}\nprintf '\\n<!-- local-build -->\\n' >> dist/index.html\nprintf 'local-build\\n' > dist/assets/local-build.js\n")
    write(STUBS / "pkill", f"#!{REAL_SH}\nexit 0\n")
    write(STUBS / "bash", f"#!{REAL_SH}\nexit 0\n")
    for stub in STUBS.iterdir():
        stub.chmod(0o755)
    env = dict(os.environ)
    env.update({"HOME": str(HOME), "PATH": str(STUBS) + os.pathsep + env["PATH"], "LC_ALL": "C"})

    git(TEMP, env, "init", "--bare", str(REMOTE))
    SEED.mkdir()
    git(SEED, env, "init", "-b", BRANCH)
    git(SEED, env, "config", "user.name", "Update Test")
    git(SEED, env, "config", "user.email", "update@test.invalid")
    write(SEED / "update.sh", (ROOT / "update.sh").read_text(encoding="utf-8"))
    write(SEED / "install.sh", "exit 0\n")
    write(SEED / ".gitignore", "app/milestonehub.db\n")
    write(SEED / "app" / "dummy.py", 'VALUE = "old"\n')
    write(SEED / "app" / "server.log", "old server log\n")
    write(SEED / "app" / "mail_outbox.log", "old mail log\n")
    write(SEED / "ui" / "src" / "dummy.ts", 'export const value = "old";\n')
    write(SEED / "ui" / "dist" / "index.html", "<html>old</html>\n")
    write(SEED / "ui" / "dist" / "assets" / "old.js", "old\n")
    git(SEED, env, "add", "--", "update.sh", "install.sh", ".gitignore", "app/dummy.py", "app/server.log", "app/mail_outbox.log", "ui/src/dummy.ts", "ui/dist")
    git(SEED, env, "commit", "-m", "updater fixture")
    git(SEED, env, "remote", "add", "origin", str(REMOTE))
    git(SEED, env, "push", "-u", "origin", BRANCH)
    git(TEMP, env, "--git-dir", str(REMOTE), "symbolic-ref", "HEAD", f"refs/heads/{BRANCH}")
    git(TEMP, env, "clone", "--branch", BRANCH, str(REMOTE), str(TABLET))
    git(TABLET, env, "config", "user.name", "Update Test")
    git(TABLET, env, "config", "user.email", "update@test.invalid")
    (TABLET / "ui" / "node_modules").mkdir()

    write(SEED / "app" / "dummy.py", 'VALUE = "new"\n')
    write(SEED / "ui" / "dist" / "index.html", "<html>new remote</html>\n")
    (SEED / "ui" / "dist" / "assets" / "old.js").unlink()
    write(SEED / "ui" / "dist" / "assets" / "new.js", "new\n")
    write(SEED / ".gitignore", (ROOT / ".gitignore").read_text(encoding="utf-8"))
    git(SEED, env, "rm", "-q", "--cached", "--", "app/server.log", "app/mail_outbox.log")
    git(SEED, env, "add", "--", "app/dummy.py", "ui/dist", ".gitignore")
    git(SEED, env, "commit", "-m", "new tracked dist and runtime ignores")
    git(SEED, env, "push", "origin", BRANCH)
    remote_head = output(["git", "rev-parse", "HEAD"], SEED, env).strip()

    live_db = TABLET / "app" / "milestonehub.db"
    connection = sqlite3.connect(live_db)
    connection.execute("CREATE TABLE live_data (value TEXT)")
    connection.execute("INSERT INTO live_data VALUES ('keep-live')")
    connection.commit()
    connection.close()
    write(TABLET / "app" / "server.log", "local server runtime\n")
    write(TABLET / "app" / "mail_outbox.log", "local mail runtime\n")
    write(TABLET / "ui" / "dist" / "index.html", "<html>local-change</html>\n")
    (TABLET / "ui" / "dist" / "assets" / "old.js").unlink()
    write(TABLET / "ui" / "dist" / "assets" / "preexisting.js", "generated locally\n")
    write(TABLET / "notes.txt", "keep me\n")
    blocked = git(TABLET, env, "pull", "origin", BRANCH, check=False)
    assert blocked.returncode != 0, "Fixture did not reproduce the blocked pull"
    print("PASS fixture reproduces tracked ui/dist blocking pull")

    first = output([REAL_BASH, "update.sh"], TABLET, env)
    assert output(["git", "rev-parse", "HEAD"], TABLET, env).strip() == remote_head
    assert not output(["git", "stash", "list"], TABLET, env).strip()
    assert "local-change" not in (TABLET / "ui" / "dist" / "index.html").read_text(encoding="utf-8")
    assert not (TABLET / "ui" / "dist" / "assets" / "preexisting.js").exists()
    assert (TABLET / "ui" / "dist" / "assets" / "new.js").exists()
    assert (TABLET / "ui" / "dist" / "assets" / "local-build.js").exists()
    assert (TABLET / "ui" / "dist" / "index.html").read_text(encoding="utf-8").count("local-build") == 1
    assert output(["git", "status", "--porcelain", "--", "ui/dist"], TABLET, env).strip()
    print("PASS first update discards only generated dist, fast-forwards, and keeps the fresh build")

    assert (TABLET / "app" / "server.log").read_text(encoding="utf-8") == "local server runtime\n"
    assert (TABLET / "app" / "mail_outbox.log").read_text(encoding="utf-8") == "local mail runtime\n"
    assert not output(["git", "ls-files", "--", "app/server.log", "app/mail_outbox.log", "app/milestonehub.db"], TABLET, env).strip()
    assert not output(["git", "status", "--porcelain", "--", ".gitignore"], TABLET, env).strip()
    assert live_value(live_db) == "keep-live"
    backups = list((HOME / "storage" / "shared" / "Download" / "thehub").glob("milestonehub_backup_*.db"))
    assert backups and all(live_value(backup) == "keep-live" for backup in backups)
    print("PASS runtime logs are preserved and untracked; live DB and SQLite backup remain valid")

    with (TABLET / "ui" / "dist" / "index.html").open("a", encoding="utf-8") as handle:
        handle.write("<!-- second-local-change -->\n")
    write(TABLET / "ui" / "dist" / "assets" / "stale.js", "stale\n")
    second = output([REAL_BASH, "update.sh"], TABLET, env)
    assert output(["git", "rev-parse", "HEAD"], TABLET, env).strip() == remote_head
    assert not output(["git", "stash", "list"], TABLET, env).strip()
    second_html = (TABLET / "ui" / "dist" / "index.html").read_text(encoding="utf-8")
    assert "second-local-change" not in second_html and second_html.count("local-build") == 1
    assert not (TABLET / "ui" / "dist" / "assets" / "stale.js").exists()
    assert (TABLET / "ui" / "dist" / "assets" / "local-build.js").exists()
    assert live_value(live_db) == "keep-live"
    print("PASS second consecutive update succeeds with dirty post-build ui/dist")

    bashrc = (HOME / ".bashrc").read_text(encoding="utf-8")
    assert bashrc.count("# The Hub — run nightly tests") == 1 and "builtin test \"$@\"" in bashrc
    wrapper_probe = output([REAL_BASH, "-c", 'source "$HOME/.bashrc"\nbash() { printf "%s\\n" "$*"; }\ntest\ntest --backend-only\ntest TP-03\ntest -f "$1"\nprintf "builtin=%s\\n" "$?"\ntest -f "$2"\nprintf "missing=%s\\n" "$?"\n', "probe", str(TABLET / "notes.txt"), str(TABLET / "missing.txt")], TABLET, env)
    assert f"{HOME}/thehub/run_nightly_tests.sh\n" in wrapper_probe
    assert "run_nightly_tests.sh --backend-only" in wrapper_probe and "run_nightly_tests.sh TP-03" in wrapper_probe
    assert "builtin=0" in wrapper_probe and "missing=1" in wrapper_probe
    print("PASS guarded test wrapper routes nightly arguments and delegates ordinary builtin tests")

    write(TABLET / "app" / "dummy.py", "local uncommitted work\n")
    write(SEED / "app" / "dummy.py", "upstream conflicting work\n")
    git(SEED, env, "add", "--", "app/dummy.py")
    git(SEED, env, "commit", "-m", "conflicting upstream change")
    git(SEED, env, "push", "origin", BRANCH)
    aborted = run([REAL_BASH, "update.sh"], TABLET, env, check=False)
    assert aborted.returncode != 0, aborted.stdout
    assert (TABLET / "app" / "dummy.py").read_text(encoding="utf-8") == "local uncommitted work\n"
    assert live_value(live_db) == "keep-live"
    assert (TABLET / "app" / "server.log").read_text(encoding="utf-8") == "local server runtime\n"
    assert (TABLET / "app" / "mail_outbox.log").read_text(encoding="utf-8") == "local mail runtime\n"
    print("PASS aborted pull restores live runtime files and preserves unrelated local edits")

    assert (TABLET / "notes.txt").read_text(encoding="utf-8") == "keep me\n"
    assert (TABLET / "app" / "server.log").read_text(encoding="utf-8") == "local server runtime\n"
    assert (TABLET / "app" / "mail_outbox.log").read_text(encoding="utf-8") == "local mail runtime\n"
    script = (ROOT / "update.sh").read_text(encoding="utf-8")
    assert "git pull --ff-only origin \"$BRANCH\"" in script
    assert "rm -f app/milestonehub.db" not in script and "rclone" not in script.lower()
    print("PASS unrelated local work and live runtime data remain preserved")
    print("TOTAL 7  FAILS 0")
except Exception:
    print(f"FAILED FIXTURE RETAINED AT {TEMP}")
    raise
else:
    shutil.rmtree(TEMP)
