from pathlib import Path
import re
import sys

ROOT = Path(__file__).resolve().parents[1]
SRC = ROOT / "ui" / "src"
FILES = sorted(path for path in SRC.rglob("*") if path.suffix in (".ts", ".tsx"))
TEXTS = {path: path.read_text(encoding="utf-8") for path in FILES}
results = []


def record(name, failures):
    results.append((name, failures))
    if failures:
        print(f"FAIL {name}")
        for failure in failures[:30]:
            print(f"  {failure}")
        if len(failures) > 30:
            print(f"  ... {len(failures) - 30} more")
    else:
        print(f"PASS {name}")


native = []
for path, text in TEXTS.items():
    for match in re.finditer(r"\b(?:alert|confirm|prompt)\s*\(", text):
        native.append(f"{path.relative_to(ROOT)}:{text.count(chr(10), 0, match.start()) + 1}: {match.group(0)}")
record("0 native alert/confirm/prompt calls", native)

copilot = []
for path, text in TEXTS.items():
    for match in re.finditer(r"copilot", text, re.IGNORECASE):
        copilot.append(f"{path.relative_to(ROOT)}:{text.count(chr(10), 0, match.start()) + 1}")
record("0 Copilot labels or catalog entries", copilot)

standalone = []
for path, text in TEXTS.items():
    for match in re.finditer(r"<button\b[^>]*>(.*?)</button\s*>", text, re.DOTALL):
        label = re.sub(r"<[^>]+>", "", match.group(1)).strip()
        if label in ("Archive", "Copy PPT", "Copy for PPT"):
            standalone.append(f"{path.relative_to(ROOT)}:{text.count(chr(10), 0, match.start()) + 1}: {label}")
record("0 standalone Archive/Copy PPT/Copy for PPT buttons", standalone)

sidebar = TEXTS[SRC / "components" / "Sidebar.tsx"]
record("Sidebar has no vertical overflow classes", [cls for cls in ("overflow-y-auto", "overflow-y-scroll") if cls in sidebar])

dialog = TEXTS[SRC / "components" / "Dialog.tsx"]
record("Dialog uses createPortal", [] if re.search(r"\bcreatePortal\s*\(", dialog) else ["createPortal call not found"])

console = []
for path, text in TEXTS.items():
    for match in re.finditer(r"\bconsole\.(?:log|debug)\s*\(", text):
        console.append(f"{path.relative_to(ROOT)}:{text.count(chr(10), 0, match.start()) + 1}: {match.group(0)}")
record("0 leftover console.log/console.debug calls", console)

button_types = []
for path, text in TEXTS.items():
    for match in re.finditer(r"<button\b([^>]*)>", text, re.DOTALL):
        if not re.search(r"\btype\s*=", match.group(1)):
            button_types.append(f"{path.relative_to(ROOT)}:{text.count(chr(10), 0, match.start()) + 1}")
record("0 buttons without an explicit type", button_types)

failed = [name for name, failures in results if failures]
print(f"TOTAL {len(results)}  FAILS {len(failed)}")
sys.exit(1 if failed else 0)
