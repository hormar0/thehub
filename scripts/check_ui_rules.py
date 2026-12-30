#!/usr/bin/env python3
import argparse
import json
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SRC = ROOT / "ui" / "src"
UI = ROOT / "ui"


def static_checks():
    files = sorted(path for path in SRC.rglob("*") if path.suffix in (".ts", ".tsx"))
    texts = {path: path.read_text(encoding="utf-8") for path in files}
    results = []

    def record(name, failures):
        results.append({"name": name, "status": "FAIL" if failures else "PASS", "detail": "; ".join(failures[:30]) if failures else "PASS"})
        if failures:
            print(f"FAIL {name}")
            for failure in failures[:30]:
                print(f"  {failure}")
            if len(failures) > 30:
                print(f"  ... {len(failures) - 30} more")
        else:
            print(f"PASS {name}")

    native = []
    for path, text in texts.items():
        for match in re.finditer(r"\b(?:alert|confirm|prompt)\s*\(", text):
            native.append(f"{path.relative_to(ROOT)}:{text.count(chr(10), 0, match.start()) + 1}: {match.group(0)}")
    record("0 native alert/confirm/prompt calls", native)

    retired_names = ("copilot", "status drafter", "executive briefing", "health predictor", "template guardian")
    retired = []
    for path, text in texts.items():
        for name in retired_names:
            for match in re.finditer(re.escape(name), text, re.IGNORECASE):
                retired.append(f"{path.relative_to(ROOT)}:{text.count(chr(10), 0, match.start()) + 1}: {name}")
    record("0 Copilot or retired agent names in UI/catalogs", retired)

    standalone = []
    for path, text in texts.items():
        for match in re.finditer(r"<button\b[^>]*>(.*?)</button\s*>", text, re.DOTALL):
            label = re.sub(r"<[^>]+>", "", match.group(1)).strip()
            if label in ("Archive", "Copy PPT", "Copy for PPT"):
                standalone.append(f"{path.relative_to(ROOT)}:{text.count(chr(10), 0, match.start()) + 1}: {label}")
    record("0 standalone Archive/Copy PPT/Copy for PPT buttons", standalone)

    sidebar = texts[SRC / "components" / "Sidebar.tsx"]
    record("Sidebar has no vertical overflow classes", [cls for cls in ("overflow-y-auto", "overflow-y-scroll") if cls in sidebar])

    dialog = texts[SRC / "components" / "Dialog.tsx"]
    record("Dialog uses createPortal", [] if re.search(r"\bcreatePortal\s*\(", dialog) else ["createPortal call not found"])

    account = texts[SRC / "components" / "AccountMenu.tsx"]
    account_markers = ("createPortal(", 'aria-label="Account menu"', 'aria-haspopup="menu"', "aria-expanded={open}", "window.innerWidth - 16", "document.addEventListener('keydown'")
    record("Account menu uses an accessible clamped portal", [marker for marker in account_markers if marker not in account])

    user_selects = sum(text.count("<UserSelect") for text in texts.values())
    record("UserSelect is used for user pickers", [] if user_selects > 0 and (SRC / "components" / "UserSelect.tsx").is_file() else ["No UserSelect picker usage found"])

    console = []
    for path, text in texts.items():
        for match in re.finditer(r"\bconsole\.(?:log|debug)\s*\(", text):
            console.append(f"{path.relative_to(ROOT)}:{text.count(chr(10), 0, match.start()) + 1}: {match.group(0)}")
    record("0 leftover console.log/console.debug calls", console)

    button_types = []
    for path, text in texts.items():
        for match in re.finditer(r"<button\b([^>]*)>", text, re.DOTALL):
            if not re.search(r"\btype\s*=", match.group(1)):
                button_types.append(f"{path.relative_to(ROOT)}:{text.count(chr(10), 0, match.start()) + 1}")
    record("0 buttons without an explicit type", button_types)
    return results


def build_checks():
    results = []
    commands = (
        ("UI-BUILD-01", "TypeScript typecheck", "typecheck"),
        ("UI-BUILD-02", "Vite production build with zero warnings", "build"),
    )
    for check_id, name, script in commands:
        command = ["npm", "run", script]
        print(f"RUN {' '.join(command)}", flush=True)
        try:
            completed = subprocess.run(command, cwd=UI, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, timeout=300, check=False)
            output = completed.stdout or ""
            returncode = completed.returncode
        except (OSError, subprocess.TimeoutExpired) as exc:
            output = f"{type(exc).__name__}: {exc}"
            returncode = 1
        print(output, end="" if output.endswith("\n") else "\n", flush=True)
        warning_lines = []
        if script == "build":
            warning_lines = [line for line in output.splitlines() if line.lstrip().startswith("(!)") or ("warning" in line.lower() and not re.search(r"\b0\s+warnings?\b", line, re.IGNORECASE))]
        failures = []
        if returncode != 0:
            failures.append(f"exit code {returncode}")
        if warning_lines:
            failures.extend(warning_lines[:20])
        status = "FAIL" if failures else "PASS"
        detail = "; ".join(failures) if failures else f"npm run {script} exited 0" + ("; 0 Vite warnings" if script == "build" else "; 0 TypeScript errors")
        results.append({"id": check_id, "name": name, "status": status, "detail": detail})
        print(f"{status} {name}")
    return results


def main(argv=None):
    parser = argparse.ArgumentParser(description="Run The Hub static UI governance and optional typecheck/build gates.")
    parser.add_argument("--static-only", action="store_true")
    parser.add_argument("--json", dest="json_path")
    args = parser.parse_args(argv)
    checks = static_checks()
    for index, check in enumerate(checks, 1):
        check["id"] = f"UI-STATIC-{index:02d}"
    if not args.static_only:
        checks.extend(build_checks())
    failed = [check for check in checks if check["status"] != "PASS"]
    print(f"TOTAL {len(checks)}  FAILS {len(failed)}")
    if args.json_path:
        destination = Path(args.json_path)
        destination.parent.mkdir(parents=True, exist_ok=True)
        destination.write_text(json.dumps({"ok": not failed, "checks": checks}, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
