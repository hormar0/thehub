import os
from pathlib import Path
import shutil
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
    write(SEED / "ui" / "src" / "dummy.ts", 'export const value = "old";\n')
    write(SEED / "ui" / "dist" / "index.html", "<html>old</html>\n")
    write(SEED / "ui" / "dist" / "assets" / "old.js", "old\n")
    git(SEED, env, "add", "--", "update.sh", "install.sh", ".gitignore", "app/dummy.py", "ui/src/dummy.ts", "ui/dist")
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
    git(SEED, env, "add", "-A", "--", "app/dummy.py", "ui/dist")
    git(SEED, env, "commit", "-m", "new tracked dist")
    git(SEED, env, "push", "origin", BRANCH)
    remote_head = output(["git", "rev-parse", "HEAD"], SEED, env).strip()

    write(TABLET / "ui" / "dist" / "index.html", "<html>local-change</html>\n")
    (TABLET / "ui" / "dist" / "assets" / "old.js").unlink()
    write(TABLET / "ui" / "dist" / "assets" / "preexisting.js", "preserve me\n")
    write(TABLET / "notes.txt", "keep me\n")
    blocked = git(TABLET, env, "pull", "origin", BRANCH, check=False)
    assert blocked.returncode != 0, "Fixture did not reproduce the blocked pull"
    print("PASS fixture reproduces tracked ui/dist blocking pull")

    first = output([REAL_BASH, "update.sh"], TABLET, env)
    assert "Preserved pre-existing ui/dist changes in stash:" in first, first
    assert output(["git", "rev-parse", "HEAD"], TABLET, env).strip() == remote_head
    stash_list = output(["git", "stash", "list"], TABLET, env)
    assert len(stash_list.splitlines()) == 1 and "pre-pull ui/dist" in stash_list, stash_list
    stash_diff = output(["git", "stash", "show", "--include-untracked", "-p", "stash@{0}"], TABLET, env)
    assert "local-change" in stash_diff and "preexisting.js" in stash_diff
    print("PASS patched upgrade preserves pre-existing tracked and untracked dist changes in one stash")

    assert not output(["git", "status", "--porcelain", "--", "ui/dist"], TABLET, env).strip()
    assert (TABLET / "ui" / "dist" / "index.html").read_text(encoding="utf-8") == "<html>new remote</html>\n"
    assert (TABLET / "ui" / "dist" / "assets" / "new.js").exists()
    assert not (TABLET / "ui" / "dist" / "assets" / "local-build.js").exists()
    print("PASS remote tracked dist installed and updater-generated build output cleaned")

    output([REAL_BASH, "update.sh"], TABLET, env)
    assert not output(["git", "status", "--porcelain", "--", "ui/dist"], TABLET, env).strip()
    assert len(output(["git", "stash", "list"], TABLET, env).splitlines()) == 1
    print("PASS second consecutive update leaves clean dist and creates no additional stash")

    assert (TABLET / "notes.txt").read_text(encoding="utf-8") == "keep me\n"
    print("PASS unrelated local work preserved")
    print("TOTAL 5  FAILS 0")
except Exception:
    print(f"FAILED FIXTURE RETAINED AT {TEMP}")
    raise
else:
    shutil.rmtree(TEMP)
