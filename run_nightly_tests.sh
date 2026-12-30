#!/usr/bin/env bash
set -u -o pipefail

ROOT=$(cd "$(dirname "$0")" && pwd)
cd "$ROOT" || exit 1

WORK=$(mktemp -d)
LOG="$WORK/nightly.log"
GUARD_RESULTS="$WORK/ui-guard.json"
trap 'rm -rf "$WORK"' EXIT

if ! PYTHONDONTWRITEBYTECODE=1 python3 scripts/check_ui_rules.py --json "$GUARD_RESULTS"; then
  echo "Static UI governance/typecheck/build failed; nightly suite was not started" >&2
  exit 1
fi

HUB_NIGHTLY_UI_GUARD_RESULTS="$GUARD_RESULTS" PYTHONDONTWRITEBYTECODE=1 python3 scripts/nightly_test_agent.py "$@" 2>&1 | tee "$LOG"
STATUS=${PIPESTATUS[0]}
SUMMARY=$(grep '^VERDICT ' "$LOG" | tail -n 1)
REPORT_LINE=$(grep '^REPORTS ' "$LOG" | tail -n 1)

if [ -z "$SUMMARY" ] || [ -z "$REPORT_LINE" ]; then
  echo "Nightly runner did not produce a verdict and report paths" >&2
  exit 1
fi

read -r _ MARKDOWN REPORT_JSON REPORT_CSV <<< "$REPORT_LINE"
REPORT_DIR=$(dirname "$MARKDOWN")
if [ -t 1 ]; then
  case "$SUMMARY" in
    *'VERDICT GO '*) COLOR=$'\033[32m' ;;
    *'VERDICT NO-GO '*) COLOR=$'\033[31m' ;;
    *) COLOR=$'\033[33m' ;;
  esac
  RESET=$'\033[0m'
else
  COLOR=''
  RESET=''
fi

printf '\n%s%s%s\n' "$COLOR" "$SUMMARY" "$RESET"
printf 'Saved reports in %s:\n' "$REPORT_DIR"
printf '  %s\n  %s\n  %s\n' "$MARKDOWN" "$REPORT_JSON" "$REPORT_CSV"
exit "$STATUS"
