"""Milestone Hub control center - zero-dependency API + static server (Python stdlib)."""
import base64
import binascii
import hashlib
import hmac
import io
import ipaddress
import json
import math
import uuid
import os
import re
import shlex
import shutil
import signal
import socket
import sqlite3
import subprocess
import sys
import tempfile
import threading
import time
import traceback
import urllib.request
import urllib.error
import urllib.parse
import zipfile
from datetime import date, datetime, timedelta, timezone
from html.parser import HTMLParser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse, parse_qs
from xml.etree import ElementTree as ET

from schema import SCHEMA, seed, seed_columns, seed_menu_catalogs, migrate_menu_configs, reset_role_menu, seed_starter_entities, seed_workspace_plan, WORKSPACE_PLAN_DEFAULTS, MOKAFOR_ADMIN_MIGRATION, migrate_mokafor_admin, ADMIN_SIDEBAR_MIGRATION, migrate_admin_sidebar, INDUSTRIES_SEED_MIGRATION, INDUSTRIES_MENU_MIGRATION, migrate_industries, BATCH1_MIGRATION, SWEDISH_HOLIDAYS, migrate_batch1

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
PROJECT_ROOT = os.path.dirname(BASE_DIR)
STATIC_DIR = os.path.join(BASE_DIR, "static")
NIGHTLY_SCRIPT = os.path.join(PROJECT_ROOT, "scripts", "nightly_test_agent.py")
NIGHTLY_RUN_LOCK = threading.Lock()
MAX_BODY_BYTES = 12 * 1024 * 1024
LOGO_MAX_BYTES = 200 * 1024
APP_VERSION = "34.10.0"
WORKSPACE_PLAN_STATUSES = {"trial", "active", "past_due", "enterprise"}
USER_TYPE_LABELS = {
    "admin": "Administrator",
    "program_manager": "Program / Project Manager",
    "consultant": "Consultant / Delivery",
    "client_stakeholder": "Client / Stakeholder",
    "viewer": "Executive / Viewer",
}
PUBLIC_GET_PREFIXES = ("/api/share/",)
PUBLIC_GET_PATHS = {"/api/version"}
PUBLIC_POST_PATHS = {"/api/login", "/api/register", "/api/forgot", "/api/reset", "/api/reset/validate", "/api/errors/log"}
ADMIN_GET_PATHS = {"/api/errors", "/api/qa/nightly/latest"}
ADMIN_POST_PATHS = {
    "/api/users/add", "/api/mistral/save", "/api/mistral/test", "/api/errors/sync",
    "/api/taskapps/save", "/api/agents/update", "/api/agents/add", "/api/mail/test",
    "/api/menu-config", "/api/admin/role-menus", "/api/modules/toggle", "/api/agents/toggle",
    "/api/exports/backup-db", "/api/qa/nightly/run", "/api/app-store/status", "/api/app-store/reset-photo",
    "/api/workspace-plan",
}
SELF_SERVICE_POST_PATHS = {"/api/preferences", "/api/logout", "/api/export/save", "/api/exports/save-file", "/api/chat", "/api/app-store/purchase", "/api/me/password"}


def query_params(raw_path):
    return parse_qs(urlparse(raw_path).query, keep_blank_values=True, max_num_fields=50)


def query_value(params, key, default=""):
    return params.get(key, [default])[0]


def json_object(value, default):
    if isinstance(value, (dict, list)):
        return value
    try:
        parsed = json.loads(value or "")
        return parsed if isinstance(parsed, type(default)) else default
    except (TypeError, ValueError, json.JSONDecodeError):
        return default


def entry_date(entry):
    day = entry.get("day") or ""
    try:
        return date.fromisoformat(day)
    except (TypeError, ValueError):
        pass
    week = entry.get("week") or ""
    try:
        return date.fromisoformat(week[:10])
    except (TypeError, ValueError):
        pass
    match = re.match(r"^(\d{4})-W(\d{1,2})$", week)
    if match:
        try:
            return date.fromisocalendar(int(match.group(1)), int(match.group(2)), 1)
        except ValueError:
            return None
    return None


def entries_for_report(db, report):
    entries = rows(db.execute("SELECT * FROM time_entries WHERE time_report_id=?", (report["id"],)))
    legacy = rows(db.execute("SELECT * FROM time_entries WHERE time_report_id IS NULL AND owner=? AND project_id=?", (report["owner"], report.get("project_id") or "")))
    for entry in legacy:
        taken_on = entry_date(entry)
        if not taken_on:
            continue
        candidates = rows(db.execute("SELECT id FROM time_reports WHERE owner=? AND project_id=? AND period_start<=? AND period_end>=? ORDER BY period_start DESC, created_at DESC, id DESC LIMIT 1", (report["owner"], report.get("project_id") or "", taken_on.isoformat(), taken_on.isoformat())))
        if candidates and candidates[0]["id"] == report["id"]:
            entries.append(entry)
    return sorted(entries, key=lambda entry: (entry_date(entry) or date.min, entry["id"]))


def log_error(db, level, source, message, detail="", device=""):
    db.execute("INSERT INTO error_log (ts, level, source, message, detail, device) VALUES (?,?,?,?,?,?)",
               (date.today().isoformat(), level, source, str(message)[:500], str(detail)[:4000], str(device)[:200]))
    db.commit()


def get_db():
    import os as _os
    path = _os.environ.get("HUB_DB_PATH") or os.path.join(os.path.dirname(os.path.abspath(__file__)), "milestonehub.db")
    db = sqlite3.connect(path, check_same_thread=False)
    db.row_factory = sqlite3.Row
    db.execute("PRAGMA foreign_keys = ON")
    db.execute("PRAGMA journal_mode = WAL")
    db.execute("PRAGMA synchronous = NORMAL")
    db.execute("PRAGMA busy_timeout = 5000")
    return db


def _prepare_export_dir(path):
    absolute = os.path.abspath(os.path.expanduser(path))
    os.makedirs(absolute, exist_ok=True)
    with tempfile.NamedTemporaryFile(dir=absolute, prefix=".hub-write-", delete=True) as probe:
        probe.write(b"ok")
    return absolute


def get_export_dir():
    candidates = []
    configured = os.environ.get("HUB_EXPORT_DIR")
    if configured:
        candidates.append(configured)
    if os.path.isdir("/sdcard/Download"):
        candidates.append("/sdcard/Download/thehub")
    candidates.extend((os.path.join(BASE_DIR, "exports"), os.path.join(tempfile.gettempdir(), "thehub-exports")))
    for candidate in dict.fromkeys(candidates):
        try:
            return _prepare_export_dir(candidate)
        except OSError:
            continue
    raise RuntimeError("No writable export directory available")


def get_nightly_dir():
    configured = os.environ.get("HUB_NIGHTLY_DIR")
    candidates = []
    if configured:
        candidates.append(configured)
    candidates.extend((
        os.path.join(os.path.expanduser("~"), "storage", "shared", "Download", "thehub", "Nightly_Test_Runs"),
        "/sdcard/Download/thehub/Nightly_Test_Runs",
        os.path.join(PROJECT_ROOT, "exports", "Nightly_Test_Runs"),
        os.path.join(tempfile.gettempdir(), "thehub-nightly-reports"),
    ))
    for candidate in dict.fromkeys(candidates):
        try:
            return _prepare_export_dir(candidate)
        except OSError:
            continue
    raise RuntimeError("No writable nightly report directory available")


def nightly_report_snapshot():
    directory = get_nightly_dir()
    reports = []
    for filename in os.listdir(directory):
        if not re.match(r"^nightly_test_results_\d{8}\.json$", filename):
            continue
        file_path = os.path.join(directory, filename)
        if not os.path.isfile(file_path):
            continue
        try:
            with open(file_path, encoding="utf-8") as handle:
                payload = json.load(handle)
            if not isinstance(payload, dict):
                continue
            stat = os.stat(file_path)
            reports.append((stat.st_mtime, filename, file_path, payload))
        except (OSError, ValueError, json.JSONDecodeError):
            continue
    reports.sort(key=lambda item: (item[0], item[1]), reverse=True)
    recent = [{
        "filename": filename,
        "started_at": payload.get("started_at", ""),
        "verdict": payload.get("verdict", ""),
        "summary": payload.get("summary", {}),
        "ui_mode": payload.get("ui", {}).get("mode", "") if isinstance(payload.get("ui"), dict) else "",
    } for _, filename, _, payload in reports[:10]]
    latest = reports[0][3] if reports else None
    return {"latest": latest, "recent_runs": recent, "directory": directory}


def execute_nightly_suite():
    if not NIGHTLY_RUN_LOCK.acquire(blocking=False):
        return 409, {"error": "A nightly QA run is already in progress"}
    process = None
    temp_dir = None
    try:
        try:
            with socket.socket() as probe:
                probe.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
                probe.bind(("127.0.0.1", 8099))
        except OSError:
            return 409, {"error": "Port 8099 is already in use"}
        output_dir = get_nightly_dir()
        temp_dir = tempfile.mkdtemp(prefix="thehub-qa-run-")
        export_dir = os.path.join(temp_dir, "exports")
        os.makedirs(export_dir, exist_ok=True)
        env = dict(os.environ)
        env.pop("HUB_NIGHTLY_UI_GUARD_RESULTS", None)
        env.update({
            "PORT": "8099",
            "HUB_DB_PATH": os.path.join(temp_dir, "nightly.db"),
            "HUB_EXPORT_DIR": export_dir,
            "HUB_NIGHTLY_DIR": output_dir,
            "HUB_PUBLIC_BASE_URL": "http://127.0.0.1:8099",
            "PYTHONDONTWRITEBYTECODE": "1",
        })
        process = subprocess.Popen(
            [sys.executable, NIGHTLY_SCRIPT, "--port", "8099"],
            cwd=PROJECT_ROOT,
            env=env,
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            text=True,
            start_new_session=True,
        )
        try:
            output, _ = process.communicate(timeout=420)
        except subprocess.TimeoutExpired:
            os.killpg(process.pid, signal.SIGTERM)
            try:
                output, _ = process.communicate(timeout=10)
            except subprocess.TimeoutExpired:
                os.killpg(process.pid, signal.SIGKILL)
                output, _ = process.communicate()
            return 504, {"error": "Nightly QA exceeded 420 seconds and was terminated"}
        report_line = next((line for line in output.splitlines() if line.startswith("REPORTS ")), "")
        verdict_line = next((line for line in output.splitlines() if line.startswith("VERDICT ")), "")
        parts = shlex.split(report_line) if report_line else []
        if len(parts) != 4:
            status = 409 if "address already in use" in output.lower() else 500
            return status, {"error": "Nightly QA did not produce a readable report", "exit_code": process.returncode}
        report_paths = {"markdown": parts[1], "json": parts[2], "csv": parts[3]}
        if any(os.path.commonpath((output_dir, os.path.abspath(file_path))) != output_dir for file_path in report_paths.values()):
            return 500, {"error": "Nightly QA returned an invalid report path"}
        try:
            with open(report_paths["json"], encoding="utf-8") as handle:
                report = json.load(handle)
        except (OSError, ValueError, json.JSONDecodeError):
            return 500, {"error": "Nightly QA report could not be read", "exit_code": process.returncode}
        verdict = report.get("verdict") or (verdict_line.split()[1] if len(verdict_line.split()) > 1 else "CONDITIONAL")
        snapshot = nightly_report_snapshot()
        return 200, {
            "ok": True,
            "verdict": verdict,
            "summary": report.get("summary", {}),
            "results": report.get("results", []),
            "reports": report_paths,
            "latest": report,
            "recent_runs": snapshot["recent_runs"],
            "directory": output_dir,
        }
    except OSError as exc:
        return 500, {"error": f"Nightly QA could not start: {exc}"}
    finally:
        if process and process.poll() is None:
            try:
                os.killpg(process.pid, signal.SIGTERM)
                process.wait(timeout=10)
            except (OSError, subprocess.TimeoutExpired):
                try:
                    os.killpg(process.pid, signal.SIGKILL)
                except OSError:
                    pass
                process.wait(timeout=5)
        if temp_dir:
            shutil.rmtree(temp_dir, ignore_errors=True)
        NIGHTLY_RUN_LOCK.release()


def export_file_path(filename):
    if not isinstance(filename, str):
        raise ValueError("A valid export filename is required")
    normalized = filename.strip().replace("\\", "/")
    if not normalized or "\x00" in normalized or ".." in normalized.split("/"):
        raise ValueError("Invalid export filename")
    safe_name = re.sub(r"[^A-Za-z0-9._ -]", "_", normalized.rsplit("/", 1)[-1]).strip(" .")
    safe_name = safe_name[:180].rstrip(" .")
    if not safe_name:
        raise ValueError("Invalid export filename")
    directory = get_export_dir()
    file_path = os.path.abspath(os.path.join(directory, safe_name))
    if os.path.commonpath((directory, file_path)) != directory:
        raise ValueError("Invalid export filename")
    return file_path, safe_name


def write_export_file(filename, content):
    file_path, safe_name = export_file_path(filename)
    with open(file_path, "wb") as handle:
        handle.write(content)
    return file_path, safe_name


def send_mail(db, to, subject, body_text):
    """Send via configured SMTP (app_settings: smtp_host, smtp_port, smtp_user, smtp_password, smtp_from, smtp_tls). Fallback: mail_outbox.log"""
    cfg = {r["key"]: r["value"] for r in db.execute("SELECT key, value FROM app_settings")}
    host = cfg.get("smtp_host", "").strip()
    frm = cfg.get("smtp_from") or "thehub@localhost"
    if not host:
        path, _ = export_file_path("mail_outbox.log")
        with open(path, "a", encoding="utf-8") as f:
            f.write(f"To: {to}\nFrom: {frm}\nSubject: {subject}\n\n{body_text}\n---\n")
        return "outbox"
    import smtplib
    from email.message import EmailMessage
    msg = EmailMessage()
    msg["To"], msg["From"], msg["Subject"] = to, frm, subject
    msg.set_content(body_text)
    port = int(cfg.get("smtp_port") or 587)
    if cfg.get("smtp_tls", "1") == "1":
        srv = smtplib.SMTP(host, port, timeout=15)
        srv.starttls()
    else:
        srv = smtplib.SMTP_SSL(host, port, timeout=15)
    if cfg.get("smtp_user"):
        srv.login(cfg["smtp_user"], cfg.get("smtp_password", ""))
    srv.send_message(msg)
    srv.quit()
    return "smtp"


def log_history(db, report_id, action, field, old, new, by):
    db.execute("INSERT INTO time_report_history (report_id, old_status, new_status, changed_by, at, action, field) VALUES (?,?,?,?,?,?,?)",
               (report_id, old, new, by, datetime.now(timezone.utc).isoformat(), action, field))


import secrets as _sec


def hash_pw(pw):
    salt = _sec.token_hex(16)
    digest = hashlib.pbkdf2_hmac("sha256", pw.encode(), bytes.fromhex(salt), 210000).hex()
    return "pbkdf2$" + salt + "$" + digest


def verify_pw(pw, stored):
    if stored.startswith("pbkdf2$"):
        try:
            _, salt, expected = stored.split("$")
            for iterations in (210000, 60000):
                actual = hashlib.pbkdf2_hmac("sha256", pw.encode(), bytes.fromhex(salt), iterations).hex()
                if hmac.compare_digest(actual, expected):
                    return True
            return False
        except (ValueError, TypeError):
            return False
    return bool(stored) and hmac.compare_digest(stored, pw)

USER_TYPE_DEFAULTS = {
    "admin": {"can_time_report": 1, "can_approve_time": 1, "can_expenses": 1, "can_manage_contracts": 1, "can_manage_customers": 1, "can_edit_work": 1},
    "program_manager": {"can_time_report": 1, "can_approve_time": 1, "can_expenses": 1, "can_manage_contracts": 1, "can_manage_customers": 1, "can_edit_work": 1},
    "consultant": {"can_time_report": 1, "can_approve_time": 0, "can_expenses": 1, "can_manage_contracts": 0, "can_manage_customers": 0, "can_edit_work": 1},
    "client_stakeholder": {"can_time_report": 0, "can_approve_time": 1, "can_expenses": 0, "can_manage_contracts": 0, "can_manage_customers": 0, "can_edit_work": 0},
    "viewer": {"can_time_report": 0, "can_approve_time": 0, "can_expenses": 0, "can_manage_contracts": 0, "can_manage_customers": 0, "can_edit_work": 0},
}
PERM_KEYS = ("can_time_report", "can_approve_time", "can_expenses", "can_manage_contracts", "can_manage_customers", "can_edit_work")
CUSTOMER_MANAGEMENT_ERROR = "Customer management is not enabled for your user type. Ask an Admin to enable 'Manage Customers' in Settings → Users."


def _perm_value(user, key, default=None):
    try:
        if key in user.keys():
            return user[key]
    except (AttributeError, TypeError):
        pass
    if isinstance(user, dict):
        permissions = user.get("permissions")
        if isinstance(permissions, dict) and key in permissions:
            return permissions[key]
    return default


def _bool_value(value):
    if isinstance(value, str):
        return value.strip().lower() in ("1", "true", "yes", "on")
    return bool(value)


def _perm_input(body, key, default=0):
    return 1 if _bool_value(body.get(key, default)) else 0


def _perms(u):
    user_type = str(_perm_value(u, "user_type", "consultant") or "consultant").strip().lower()
    defaults = USER_TYPE_DEFAULTS.get(user_type, {})
    return {key: _bool_value(_perm_value(u, key, defaults.get(key, 0))) for key in PERM_KEYS}


def _is_admin(me):
    return any(str(_perm_value(me, key, "")).strip().lower() == "admin" for key in ("role", "user_type"))


def _require(me, key, msg="not permitted"):
    if _is_admin(me) or _bool_value(_perm_value(me, key)):
        return None
    return {"error": msg}


def _can_access_time(me):
    if me["role"] == "admin":
        return True
    if me["user_type"] in ("viewer", "client_stakeholder"):
        return False
    permissions = _perms(me)
    return permissions["can_time_report"] or permissions["can_approve_time"]


def _can_manage_programs(me):
    return _is_admin(me) or _perms(me)["can_manage_customers"]


def _can_manage_customer(me):
    return _is_admin(me) or _perms(me)["can_manage_customers"]


def _table_columns(db, table):
    if not db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?", (table,)).fetchone():
        return []
    return [row[1] for row in db.execute(f"PRAGMA table_info({table})")]


def _enabled_row_count(db, table):
    if "enabled" not in _table_columns(db, table):
        return 0
    return int(db.execute(f"SELECT COUNT(*) FROM {table} WHERE enabled=1").fetchone()[0])


def _workspace_plan(db):
    settings = {row["key"]: row["value"] for row in db.execute("SELECT key, value FROM app_settings WHERE key LIKE 'workspace_plan_%'")}
    value = lambda key: settings.get(key, WORKSPACE_PLAN_DEFAULTS[key])
    try:
        seat_limit = int(str(value("workspace_plan_seats")).strip())
    except (TypeError, ValueError):
        seat_limit = int(WORKSPACE_PLAN_DEFAULTS["workspace_plan_seats"])
    seat_limit = max(1, seat_limit)
    status = str(value("workspace_plan_status") or "active").strip().lower()
    if status not in WORKSPACE_PLAN_STATUSES:
        status = "active"
    user_columns = _table_columns(db, "users")
    seats_used = int(db.execute("SELECT COUNT(*) FROM users").fetchone()[0]) if user_columns else 0
    return {
        "name": str(value("workspace_plan_name") or WORKSPACE_PLAN_DEFAULTS["workspace_plan_name"]),
        "status": status,
        "billing_cycle": str(value("workspace_plan_cycle") or WORKSPACE_PLAN_DEFAULTS["workspace_plan_cycle"]),
        "seat_limit": seat_limit,
        "seats_used": seats_used,
        "renewal_date": str(value("workspace_plan_renewal") or ""),
        "notes": str(value("workspace_plan_notes") or ""),
        "modules_installed": _enabled_row_count(db, "app_modules"),
        "agents_installed": _enabled_row_count(db, "ai_agents"),
    }


def _hub_user_active_sql(db):
    columns = [row[1] for row in db.execute("PRAGMA table_info(users)")]
    if "active" in columns:
        return "COALESCE(u.active,1)"
    if "status" in columns:
        return "CASE WHEN lower(COALESCE(u.status,'active')) IN ('active','enabled') THEN 1 ELSE 0 END"
    return "1"


def _contact_row(db, customer_id, contact_id):
    row = db.execute(f"""SELECT cc.*, u.username AS hub_username, COALESCE(u.user_type,'') AS hub_user_type,
        {_hub_user_active_sql(db)} AS hub_user_active
        FROM customer_contacts cc LEFT JOIN users u ON u.username=cc.user_username
        WHERE cc.customer_id=? AND cc.id=?""", (customer_id, contact_id)).fetchone()
    if not row:
        return None
    contact = dict(row)
    linked = bool(contact.pop("hub_username", ""))
    contact["is_hub_user"] = linked
    contact["hub_user_type"] = contact.get("hub_user_type") or ""
    contact["hub_user_active"] = bool(contact.get("hub_user_active")) if linked else False
    contact["is_primary"] = bool(contact.get("is_primary"))
    return contact


def _contact_rows(db, customer_id):
    ids = [row[0] for row in db.execute("SELECT id FROM customer_contacts WHERE customer_id=? ORDER BY is_primary DESC, name, created_at", (customer_id,))]
    return [_contact_row(db, customer_id, contact_id) for contact_id in ids]


def _split_full_name(value):
    parts = str(value or "").strip().split()
    return (parts[0], " ".join(parts[1:])) if parts else ("", "")


def _user_identity(body, current=None):
    current = dict(current or {})
    if "first_name" in body or "last_name" in body:
        first_name = str(body.get("first_name", current.get("first_name", "")) or "").strip()
        last_name = str(body.get("last_name", current.get("last_name", "")) or "").strip()
    else:
        first_name, last_name = _split_full_name(body.get("name", current.get("name", "")))
    return first_name, last_name, f"{first_name} {last_name}".strip()


def _safe_hub_user(db, username):
    row = db.execute("SELECT * FROM users WHERE username=?", (username,)).fetchone()
    if not row:
        return None
    columns = [row[1] for row in db.execute("PRAGMA table_info(users)")]
    user = {key: row[key] for key in ("username", "name", "first_name", "last_name", "employer_company", "employer_entity_id", "email", "phone", "role", "user_type", "labels") if key in columns}
    for key in PERM_KEYS:
        if key in columns:
            user[key] = int(row[key] or 0)
    if "active" in columns:
        user["active"] = bool(row["active"])
    return user


def _create_contact_hub_user(db, contact, body):
    contact = dict(contact)
    username = str(body.get("username") or "").strip().lower()
    if not username or not re.fullmatch(r"[a-z0-9][a-z0-9_.-]{0,63}", username):
        raise ValueError("A valid, non-empty username is required")
    if db.execute("SELECT 1 FROM users WHERE username=?", (username,)).fetchone():
        raise ValueError("username taken")
    user_type = body.get("user_type") or "client_stakeholder"
    if user_type not in USER_TYPE_DEFAULTS:
        raise ValueError("invalid user_type")
    if user_type == "admin" and body.get("user_type") != "admin":
        raise ValueError("admin user_type must be explicitly selected")
    password = body.get("password") or _sec.token_urlsafe(12)
    if len(password) < 4:
        raise ValueError("password must contain at least 4 characters")
    defaults = USER_TYPE_DEFAULTS[user_type]
    first_name, last_name, full_name = _user_identity({"name": contact["name"]})
    db.execute("""INSERT INTO users (username, name, first_name, last_name, email, phone, project_id, skills, password, role, user_type, labels,
        can_time_report, can_approve_time, can_expenses, can_manage_contracts, can_manage_customers, can_edit_work)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""", (
        username, full_name, first_name, last_name, contact.get("email", ""), contact.get("phone", ""), "", "", hash_pw(password),
        "admin" if user_type == "admin" else "user", user_type, "",
        defaults["can_time_report"], defaults["can_approve_time"], defaults["can_expenses"],
        defaults["can_manage_contracts"], defaults["can_manage_customers"], defaults["can_edit_work"]))
    return _safe_hub_user(db, username), ("" if body.get("password") else password)


def _customer_detail(db, customer_id):
    customer = db.execute("""SELECT c.*,
        (SELECT COUNT(*) FROM contracts ct WHERE ct.customer_id=c.id) AS contract_count,
        (SELECT COUNT(*) FROM programs p WHERE p.customer_id=c.id) AS program_count,
        (SELECT COUNT(*) FROM customer_contacts cc WHERE cc.customer_id=c.id) AS contact_count
        FROM customers c WHERE c.id=?""", (customer_id,)).fetchone()
    if not customer:
        return None
    result = dict(customer)
    result["contacts"] = _contact_rows(db, customer_id)
    result["contracts"] = rows(db.execute("SELECT id, name, supplier_contract_id, status, currency, total_budget FROM contracts WHERE customer_id=? ORDER BY name", (customer_id,)))
    result["programs"] = rows(db.execute("SELECT id, name, code, status FROM programs WHERE customer_id=? ORDER BY name", (customer_id,)))
    entities = {}
    for row in rows(db.execute("SELECT id, name, code, status FROM entities WHERE customer_id=?", (customer_id,))):
        entities[row["id"]] = row
    for row in rows(db.execute("""SELECT DISTINCT e.id, e.name, e.code, e.status FROM entities e
        JOIN projects pr ON pr.entity_id=e.id JOIN programs p ON p.id=pr.program_id WHERE p.customer_id=?""", (customer_id,))):
        entities[row["id"]] = row
    for row in rows(db.execute("""SELECT DISTINCT e.id, e.name, e.code, e.status FROM entities e
        JOIN projects pr ON pr.entity_id=e.id JOIN program_projects pp ON pp.project_id=pr.id
        JOIN programs p ON p.id=pp.program_id WHERE p.customer_id=?""", (customer_id,))):
        entities[row["id"]] = row
    result["entities"] = sorted(entities.values(), key=lambda item: item["name"])
    result["time_reports"] = rows(db.execute("""SELECT DISTINCT r.id, r.owner, r.period, r.period_start, r.period_end, r.status, r.contract_id, r.program_id
        FROM time_reports r LEFT JOIN contracts c ON c.id=r.contract_id LEFT JOIN programs p ON p.id=r.program_id
        WHERE c.customer_id=? OR p.customer_id=? ORDER BY r.period_start DESC, r.id DESC LIMIT 50""", (customer_id, customer_id)))
    result["link_counts"] = {key: len(result[key]) for key in ("contracts", "programs", "entities", "time_reports")}
    return result


GENERIC_OWNERS = {"", "team", "tbc", "tbd", "unassigned", "workstream", "all", "n/a", "na"}

def _bdays(d1, d2):
    """Business days (Mon-Fri) overlapping [d1, d2] inclusive."""
    from datetime import date, timedelta
    a = date.fromisoformat(d1); b = date.fromisoformat(d2)
    if b < a: return 0
    n, d = 0, a
    while d <= b:
        if d.weekday() < 5: n += 1
        d += timedelta(days=1)
    return n

def _buckets(start, periods, bucket):
    from datetime import date, timedelta
    a = date.fromisoformat(start); out = []
    for i in range(periods):
        if bucket == "week":
            s0 = a + timedelta(weeks=i); s0 = s0 - timedelta(days=s0.weekday()); e0 = s0 + timedelta(days=6); key = s0.isoformat()
        else:
            y, m = a.year + (a.month + i - 1) // 12, (a.month + i - 1) % 12 + 1
            s0 = date(y, m, 1); e0 = date(y + (m == 12), (m % 12) + 1, 1) - timedelta(days=1); key = f"{y}-{m:02d}"
        out.append((key, s0.isoformat(), e0.isoformat()))
    return out

def _res_capacity(db, r, bstart, bend):
    cap = r["weekly_capacity_hours"] * (_bdays(bstart, bend) / 5.0)
    off = 0.0
    for t in db.execute("SELECT * FROM resource_time_off WHERE resource_id=? AND start_date<=? AND end_date>=?", (r["id"], bend, bstart)).fetchall():
        ov = _bdays(max(t["start_date"], bstart), min(t["end_date"], bend))
        off += min(t["hours_per_day"], r["weekly_capacity_hours"] / 5.0) * ov
    planned_h = planned_s = 0.0
    for a in db.execute("SELECT * FROM resource_allocations WHERE resource_id=? AND status='active' AND start_date<=? AND end_date>=?", (r["id"], bend, bstart)).fetchall():
        ov_bd = _bdays(max(a["start_date"], bstart), min(a["end_date"], bend))
        h = (a["hours_per_week"] if a["input_mode"] == "hours" and a["hours_per_week"] is not None else r["weekly_capacity_hours"] * (a["allocation_pct"] or 0) / 100.0) * (ov_bd / 5.0)
        if a["allocation_type"] == "hard": planned_h += h
        else: planned_s += h
    actual = db.execute("SELECT COALESCE(SUM(hours),0) h FROM time_entries WHERE (owner=? OR lower(owner)=lower(?)) AND day BETWEEN ? AND ?", (r["username"] or "", r["full_name"], bstart, bend)).fetchone()["h"]
    net = cap - off
    util = round((planned_h + planned_s) / net * 100) if net > 0 else None
    conflict = None
    if net <= 0 and (planned_h + planned_s) > 0: conflict = "time_off_overlap"
    return dict(capacity=round(cap, 2), time_off=round(off, 2), net=round(net, 2), hard=round(planned_h, 2), soft=round(planned_s, 2), planned=round(planned_h + planned_s, 2), actual=round(actual, 2), utilization_pct=util, conflict=conflict)

def init_db():
    db = get_db()
    db.executescript(SCHEMA)
    tcols = [r[1] for r in db.execute("PRAGMA table_info(time_entries)")]
    if "note" not in tcols:
        db.execute("ALTER TABLE time_entries ADD COLUMN note TEXT NOT NULL DEFAULT ''")
    ocols = [r[1] for r in db.execute("PRAGMA table_info(project_org)")] if db.execute("SELECT name FROM sqlite_master WHERE type='table' AND name='project_org'").fetchone() else []
    if ocols and "role" not in ocols:
        db.execute("ALTER TABLE project_org ADD COLUMN role TEXT NOT NULL DEFAULT 'stream'")
        db.execute("ALTER TABLE project_org ADD COLUMN x REAL NOT NULL DEFAULT 0")
        db.execute("ALTER TABLE project_org ADD COLUMN y REAL NOT NULL DEFAULT 0")
    pcols2 = [r[1] for r in db.execute("PRAGMA table_info(projects)")]
    for col in ["description", "quality", "cost", "time_kpi", "pm"]:
        if col not in pcols2:
            db.execute(f"ALTER TABLE projects ADD COLUMN {col} TEXT NOT NULL DEFAULT {'green' if col in ('quality','cost','time_kpi') else chr(39)+chr(39)}")
    pcols3 = [r[1] for r in db.execute("PRAGMA table_info(projects)")]
    if "trend" not in pcols3:
        db.execute("ALTER TABLE projects ADD COLUMN trend TEXT NOT NULL DEFAULT 'stable'")
    rcols = [r[1] for r in db.execute("PRAGMA table_info(time_reports)")]
    for col, ddl in [("attachment_name", "ALTER TABLE time_reports ADD COLUMN attachment_name TEXT"),
                     ("attachment_size", "ALTER TABLE time_reports ADD COLUMN attachment_size INTEGER"),
                     ("attachment_data", "ALTER TABLE time_reports ADD COLUMN attachment_data TEXT")]:
        if col not in rcols:
            db.execute(ddl)
    db.execute("CREATE TABLE IF NOT EXISTS time_reports (id TEXT PRIMARY KEY, owner TEXT NOT NULL, project_id TEXT NOT NULL DEFAULT '', period_start TEXT NOT NULL, period_end TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'draft', comment TEXT NOT NULL DEFAULT '')")
    if db.execute("SELECT name FROM sqlite_master WHERE type='table' AND name='error_log'").fetchone():
        ecols = [r[1] for r in db.execute("PRAGMA table_info(error_log)")]
        if "device" not in ecols:
            db.execute("ALTER TABLE error_log ADD COLUMN device TEXT NOT NULL DEFAULT ''")
    db.execute("CREATE TABLE IF NOT EXISTS programs (id TEXT PRIMARY KEY, name TEXT NOT NULL)")
    pcols4 = [r[1] for r in db.execute("PRAGMA table_info(projects)")]
    if "program_id" not in pcols4:
        db.execute("ALTER TABLE projects ADD COLUMN program_id TEXT NOT NULL DEFAULT 'PRG-01'")
    db.execute("INSERT OR IGNORE INTO programs (id, name, status) VALUES ('PRG-01', 'Core Transformation Program', 'active')")
    db.execute("CREATE TABLE IF NOT EXISTS app_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL DEFAULT '')")
    db.execute("CREATE TABLE IF NOT EXISTS week_status (owner TEXT NOT NULL, week TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'draft', PRIMARY KEY (owner, week))")
    # per-day time entries: add day column on existing DBs before seeding
    tcols = [r[1] for r in db.execute("PRAGMA table_info(time_entries)")]
    if tcols and "day" not in tcols:
        db.execute("ALTER TABLE time_entries ADD COLUMN day TEXT NOT NULL DEFAULT ''")
    existing_usernames = {r[0] for r in db.execute("SELECT username FROM users")}
    seed(db)
    db.execute("CREATE TABLE IF NOT EXISTS programs (id TEXT PRIMARY KEY, name TEXT NOT NULL)")
    pgcols = [r[1] for r in db.execute("PRAGMA table_info(programs)")]
    for c, ddl in [("code","ALTER TABLE programs ADD COLUMN code TEXT"),("description","ALTER TABLE programs ADD COLUMN description TEXT NOT NULL DEFAULT ''"),("owner","ALTER TABLE programs ADD COLUMN owner TEXT NOT NULL DEFAULT ''"),("status","ALTER TABLE programs ADD COLUMN status TEXT NOT NULL DEFAULT 'active'")]:
        if c not in pgcols: db.execute(ddl)
    pcols = [r[1] for r in db.execute("PRAGMA table_info(projects)")]
    if "program_id" not in pcols:
        db.execute("ALTER TABLE projects ADD COLUMN program_id TEXT NOT NULL DEFAULT 'PRG-01'")
    db.execute("INSERT OR IGNORE INTO programs (id, name, status) VALUES ('PRG-01', 'Core Transformation Program', 'active')")
    db.execute("CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, username TEXT NOT NULL, created TEXT NOT NULL)")
    db.execute("CREATE TABLE IF NOT EXISTS password_resets (token TEXT PRIMARY KEY, username TEXT NOT NULL, expires TEXT NOT NULL, used TEXT NOT NULL DEFAULT '0')")
    db.execute("CREATE TABLE IF NOT EXISTS time_report_history (id INTEGER PRIMARY KEY AUTOINCREMENT, report_id TEXT NOT NULL, old_status TEXT, new_status TEXT, changed_by TEXT, at TEXT NOT NULL)")
    hcols = [r[1] for r in db.execute("PRAGMA table_info(time_report_history)")]
    if "action" not in hcols:
        db.execute("ALTER TABLE time_report_history ADD COLUMN action TEXT NOT NULL DEFAULT 'Updated'")
    if "field" not in hcols:
        db.execute("ALTER TABLE time_report_history ADD COLUMN field TEXT NOT NULL DEFAULT ''")
    db.execute("CREATE TABLE IF NOT EXISTS time_reports (id TEXT PRIMARY KEY, owner TEXT NOT NULL, project_id TEXT NOT NULL DEFAULT '', period_start TEXT NOT NULL, period_end TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'draft', comment TEXT NOT NULL DEFAULT '')")
    ucols = [r[1] for r in db.execute("PRAGMA table_info(users)")]
    if "password" not in ucols:
        db.execute("ALTER TABLE users ADD COLUMN password TEXT NOT NULL DEFAULT ''")
    if "role" not in ucols:
        db.execute("ALTER TABLE users ADD COLUMN role TEXT NOT NULL DEFAULT 'user'")
    bootstrap_password = os.environ.get("HUB_BOOTSTRAP_PASSWORD", "hub123")
    if bootstrap_password:
        for row in db.execute("SELECT username FROM users").fetchall():
            if row["username"] not in existing_usernames:
                db.execute("UPDATE users SET password=? WHERE username=?", (hash_pw(bootstrap_password), row["username"]))
    for user in db.execute("SELECT username, password FROM users").fetchall():
        if user["password"] and not user["password"].startswith("pbkdf2$"):
            db.execute("UPDATE users SET password=? WHERE username=?", (hash_pw(user["password"]), user["username"]))
    db.execute("UPDATE users SET role='admin' WHERE username IN ('areinhart','admin')")


    db.execute("INSERT OR IGNORE INTO time_reports (id, owner, project_id, period_start, period_end, status) VALUES ('TR-SEED1','areinhart','PRJ-V1','2026-11-01','2026-11-30','approved')")
    db.execute("INSERT OR IGNORE INTO time_reports (id, owner, project_id, period_start, period_end, status) VALUES ('TR-SEED2','areinhart','PRJ-V1','2026-12-01','2026-12-31','draft')")

    seed_columns(db)
    # migrate program phases to the standard five on every start (existing DBs keep old rows otherwise)
    _ph_exist = db.execute("SELECT COUNT(*) c FROM program_phases").fetchone()["c"]
    if not _ph_exist:
        db.executemany("INSERT OR REPLACE INTO program_phases VALUES (?,?,?,?,?)", [
        ("PH-FORMULATE", "Program Formulation", "2025-10-01", "2026-01-31", 0),
        ("PH-ORGANIZE", "Organization", "2026-02-01", "2026-05-31", 1),
        ("PH-DEPLOY", "Deployment", "2026-06-01", "2026-12-31", 2),
        ("PH-APPRAISE", "Appraisal", "2027-01-01", "2027-03-31", 3),
        ("PH-DISSOLVE", "Dissolution", "2027-04-01", "2027-06-30", 4),
    ])
    # add charter_scope column on existing DBs
    pcols = [r[1] for r in db.execute("PRAGMA table_info(projects)")]
    if "charter_scope" not in pcols:
        db.execute("ALTER TABLE projects ADD COLUMN charter_scope TEXT NOT NULL DEFAULT ''")
    deliverable_col = next((r for r in db.execute("PRAGMA table_info(time_entries)") if r[1] == "deliverable_id"), None)
    if deliverable_col and deliverable_col[3]:
        db.execute("ALTER TABLE time_entries RENAME TO time_entries_legacy_notnull")
        db.execute("CREATE TABLE time_entries (id TEXT PRIMARY KEY, deliverable_id TEXT REFERENCES deliverables(id), owner TEXT NOT NULL, hours REAL NOT NULL, week TEXT NOT NULL, project_id TEXT NOT NULL DEFAULT '', day TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '')")
        db.execute("INSERT INTO time_entries (id, deliverable_id, owner, hours, week, project_id, day, note) SELECT id, deliverable_id, owner, hours, week, project_id, day, note FROM time_entries_legacy_notnull")
        db.execute("DROP TABLE time_entries_legacy_notnull")
    # migrate projects to the rollout/cell set on every start
    if not db.execute("SELECT COUNT(*) c FROM projects").fetchone()["c"]:
        db.executemany("INSERT OR REPLACE INTO projects (id, name, program_phase_id, sap_phase, start_date, end_date, status, light, project_type, charter_scope, description, quality, cost, time_kpi, pm, trend, program_id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)", [
        ('PRJ-R1', 'Factory China', 'PH-FORMULATE', 'Explore', '2026-02-01', '2026-08-31', 'active', 'green', 'rollout', '', '', 'green', 'green', 'green', '', 'stable', 'PRG-01'),
        ('PRJ-R2', 'Planning Gallin', 'PH-ORGANIZE', 'Realize', '2026-03-01', '2026-10-30', 'active', 'amber', 'rollout', '', '', 'green', 'green', 'green', '', 'stable', 'PRG-01'),
        ('PRJ-R3', 'Market Western Europe', 'PH-DEPLOY', 'Deploy', '2026-07-01', '2026-12-31', 'planned', 'green', 'rollout', '', '', 'green', 'green', 'green', '', 'stable', 'PRG-01'),
        ('PRJ-R4', 'Version 2 North America', 'PH-DEPLOY', 'Deploy', '2026-09-01', '2027-02-28', 'planned', 'amber', 'rollout', '', '', 'green', 'green', 'green', '', 'stable', 'PRG-01'),
        ('PRJ-C1', 'Data Migration', 'PH-ORGANIZE', 'Realize', '2026-02-15', '2026-06-30', 'active', 'green', 'cell', '', '', 'green', 'green', 'green', '', 'stable', 'PRG-01'),
        ('PRJ-C2', 'Testing', 'PH-DEPLOY', 'Realize', '2026-06-01', '2026-11-30', 'planned', 'amber', 'cell', '', '', 'green', 'green', 'green', '', 'stable', 'PRG-01'),
        ('PRJ-C3', 'Cut over', 'PH-DEPLOY', 'Deploy', '2026-11-01', '2027-01-31', 'planned', 'red', 'cell', '', '', 'green', 'green', 'green', '', 'stable', 'PRG-01'),
        ('PRJ-C4', 'Hypercare', 'PH-APPRAISE', 'Deploy', '2027-02-01', '2027-03-31', 'planned', 'green', 'cell', '', '', 'green', 'green', 'green', '', 'stable', 'PRG-01'),
        ('PRJ-C5', 'Authorization', 'PH-ORGANIZE', 'Explore', '2026-03-01', '2026-07-31', 'planned', 'green', 'cell', '', '', 'green', 'green', 'green', '', 'stable', 'PRG-01'),
        ('PRJ-C6', 'Training', 'PH-DEPLOY', 'Realize', '2026-08-01', '2026-12-15', 'planned', 'green', 'cell', '', '', 'green', 'green', 'green', '', 'stable', 'PRG-01'),
        ('PRJ-C7', 'Business Realizing', 'PH-DEPLOY', 'Realize', '2026-07-15', '2026-12-31', 'planned', 'amber', 'cell', '', '', 'green', 'green', 'green', '', 'stable', 'PRG-01'),
        ('PRJ-V1', 'Version 1', 'PH-FORMULATE', 'Explore', '2026-02-01', '2026-08-31', 'active', 'green', 'rollout', '', '', 'green', 'green', 'green', '', 'stable', 'PRG-01'),
        ('PRJ-V2', 'Version 2', 'PH-DEPLOY', 'Realize', '2026-06-01', '2026-12-31', 'planned', 'amber', 'rollout', '', '', 'green', 'green', 'green', '', 'stable', 'PRG-01'),
        ('PRJ-V3', 'Version 3', 'PH-APPRAISE', 'Deploy', '2027-01-01', '2027-04-30', 'planned', 'green', 'rollout', '', '', 'green', 'green', 'green', '', 'stable', 'PRG-01')
    ])
    old_ids = [r["id"] for r in db.execute("SELECT id FROM projects WHERE id LIKE 'PRJ-0%' OR id = 'PRJ-T1'")]
    if old_ids:
        q = ",".join("?" * len(old_ids))
        db.execute(f"UPDATE deliverables SET project_id='' WHERE project_id IN ({q})", old_ids)
        db.execute(f"UPDATE users SET project_id='' WHERE project_id IN ({q})", old_ids)
        db.execute(f"UPDATE time_entries SET project_id='' WHERE project_id IN ({q})", old_ids)
        db.execute(f"DELETE FROM wbs WHERE project_id IN ({q})", old_ids)
        db.execute(f"DELETE FROM projects WHERE id IN ({q})", old_ids)
    db.execute("CREATE TABLE IF NOT EXISTS project_sap_phases (project_id TEXT NOT NULL REFERENCES projects(id), phase TEXT NOT NULL, start_date TEXT NOT NULL DEFAULT '', end_date TEXT NOT NULL DEFAULT '', PRIMARY KEY (project_id, phase))")
    from datetime import timedelta as _td
    for p in db.execute("SELECT id, start_date, end_date FROM projects").fetchall():
        if not p["start_date"] or not p["end_date"]:
            continue
        s0 = date.fromisoformat(p["start_date"]); e0 = date.fromisoformat(p["end_date"])
        total = max(1, (e0 - s0).days)
        for i, ph in enumerate(["Discover", "Prepare", "Explore", "Realize", "Deploy", "Run", "Closed"]):
            a = s0 + _td(days=round(total * i / 7)); b = s0 + _td(days=round(total * (i + 1) / 7) - 1)
            db.execute("INSERT OR IGNORE INTO project_sap_phases VALUES (?,?,?,?)", (p["id"], ph, a.isoformat(), b.isoformat()))
    db.commit()

    for c, ddl in [("department","ALTER TABLE projects ADD COLUMN department TEXT NOT NULL DEFAULT ''"),("region","ALTER TABLE projects ADD COLUMN region TEXT NOT NULL DEFAULT ''"),("site_name","ALTER TABLE projects ADD COLUMN site_name TEXT NOT NULL DEFAULT ''"),("site_lat","ALTER TABLE projects ADD COLUMN site_lat REAL"),("site_lng","ALTER TABLE projects ADD COLUMN site_lng REAL"),("budget","ALTER TABLE projects ADD COLUMN budget REAL"),("planned_hours","ALTER TABLE projects ADD COLUMN planned_hours REAL"),("entity_id","ALTER TABLE projects ADD COLUMN entity_id TEXT REFERENCES entities(id) ON DELETE SET NULL")]:
        if c not in [r[1] for r in db.execute("PRAGMA table_info(projects)")]: db.execute(ddl)
    for c, ddl in [("completed_at","ALTER TABLE deliverables ADD COLUMN completed_at TEXT"),("status_updated_at","ALTER TABLE deliverables ADD COLUMN status_updated_at TEXT")]:
        if c not in [r[1] for r in db.execute("PRAGMA table_info(deliverables)")]: db.execute(ddl)
    for t, c, ddl in [("programs","color","ALTER TABLE programs ADD COLUMN color TEXT NOT NULL DEFAULT '#0a6ed1'"),("programs","sort_order","ALTER TABLE programs ADD COLUMN sort_order INTEGER NOT NULL DEFAULT 0"),("projects","kanban_order","ALTER TABLE projects ADD COLUMN kanban_order INTEGER NOT NULL DEFAULT 0"),("deliverables","kanban_order","ALTER TABLE deliverables ADD COLUMN kanban_order INTEGER NOT NULL DEFAULT 0"),("deliverables","status_change_reason","ALTER TABLE deliverables ADD COLUMN status_change_reason TEXT NOT NULL DEFAULT ''")]:
        if c not in [r[1] for r in db.execute(f"PRAGMA table_info({t})")]: db.execute(ddl)
    for k, v in [("kanban_wip_limit_default","6"),("kanban_autosave_mapping","1")]:
        db.execute("INSERT OR IGNORE INTO app_settings (key, value) VALUES (?,?)", (k, v))
    for t, c, ddl in [("users","labels","ALTER TABLE users ADD COLUMN labels TEXT NOT NULL DEFAULT ''"),("programs","customer","ALTER TABLE programs ADD COLUMN customer TEXT NOT NULL DEFAULT ''"),("programs","program_type","ALTER TABLE programs ADD COLUMN program_type TEXT NOT NULL DEFAULT 'transformation'"),("programs","customer_id","ALTER TABLE programs ADD COLUMN customer_id TEXT"),("contracts","customer_id","ALTER TABLE contracts ADD COLUMN customer_id TEXT")]:
        if c not in [r[1] for r in db.execute(f"PRAGMA table_info({t})")]: db.execute(ddl)
    for t, c, ddl in [("contracts","contract_role","ALTER TABLE contracts ADD COLUMN contract_role TEXT NOT NULL DEFAULT ''"),("contracts","billing_email","ALTER TABLE contracts ADD COLUMN billing_email TEXT NOT NULL DEFAULT ''"),("time_reports","invoiced_at","ALTER TABLE time_reports ADD COLUMN invoiced_at TEXT"),("time_reports","paid_at","ALTER TABLE time_reports ADD COLUMN paid_at TEXT"),("time_reports","invoice_basis_ref","ALTER TABLE time_reports ADD COLUMN invoice_basis_ref TEXT"),("time_reports","invoice_basis_sent_at","ALTER TABLE time_reports ADD COLUMN invoice_basis_sent_at TEXT"),("time_reports","invoice_basis_sent_to","ALTER TABLE time_reports ADD COLUMN invoice_basis_sent_to TEXT")]:
        if c not in [r[1] for r in db.execute(f"PRAGMA table_info({t})")]: db.execute(ddl)
    for c, ddl in [("weekly_hours","ALTER TABLE contracts ADD COLUMN weekly_hours REAL NOT NULL DEFAULT 40"),("budget_manual_override","ALTER TABLE contracts ADD COLUMN budget_manual_override INTEGER NOT NULL DEFAULT 0")]:
        if c not in [r[1] for r in db.execute("PRAGMA table_info(contracts)")]: db.execute(ddl)
    for c, ddl in [("user_type","ALTER TABLE users ADD COLUMN user_type TEXT NOT NULL DEFAULT 'consultant'"),("can_time_report","ALTER TABLE users ADD COLUMN can_time_report INTEGER NOT NULL DEFAULT 1"),("can_approve_time","ALTER TABLE users ADD COLUMN can_approve_time INTEGER NOT NULL DEFAULT 0"),("can_expenses","ALTER TABLE users ADD COLUMN can_expenses INTEGER NOT NULL DEFAULT 1"),("can_manage_contracts","ALTER TABLE users ADD COLUMN can_manage_contracts INTEGER NOT NULL DEFAULT 0"),("can_manage_customers","ALTER TABLE users ADD COLUMN can_manage_customers INTEGER NOT NULL DEFAULT 0"),("can_edit_work","ALTER TABLE users ADD COLUMN can_edit_work INTEGER NOT NULL DEFAULT 1")]:
        if c not in [r[1] for r in db.execute("PRAGMA table_info(users)")]: db.execute(ddl)
    db.execute("UPDATE users SET user_type='admin', can_time_report=1, can_approve_time=1, can_expenses=1, can_manage_contracts=1, can_manage_customers=1, can_edit_work=1 WHERE role='admin' AND username<>'mokafor'")
    db.execute("UPDATE users SET role='admin' WHERE user_type='admin' AND username<>'mokafor'")
    migrate_mokafor_admin(db)
    for c, ddl in [("legal_name","ALTER TABLE customers ADD COLUMN legal_name TEXT NOT NULL DEFAULT ''"),("country_code","ALTER TABLE customers ADD COLUMN country_code TEXT NOT NULL DEFAULT ''"),("city","ALTER TABLE customers ADD COLUMN city TEXT NOT NULL DEFAULT ''"),("postal_code","ALTER TABLE customers ADD COLUMN postal_code TEXT NOT NULL DEFAULT ''"),("address","ALTER TABLE customers ADD COLUMN address TEXT NOT NULL DEFAULT ''"),("org_number","ALTER TABLE customers ADD COLUMN org_number TEXT NOT NULL DEFAULT ''"),("lei","ALTER TABLE customers ADD COLUMN lei TEXT NOT NULL DEFAULT ''"),("website","ALTER TABLE customers ADD COLUMN website TEXT NOT NULL DEFAULT ''"),("logo_url","ALTER TABLE customers ADD COLUMN logo_url TEXT NOT NULL DEFAULT ''"),("logo_data","ALTER TABLE customers ADD COLUMN logo_data TEXT NOT NULL DEFAULT ''"),("logo_source","ALTER TABLE customers ADD COLUMN logo_source TEXT NOT NULL DEFAULT ''"),("summary","ALTER TABLE customers ADD COLUMN summary TEXT NOT NULL DEFAULT ''"),("enrichment_sources","ALTER TABLE customers ADD COLUMN enrichment_sources TEXT NOT NULL DEFAULT ''"),("enriched_at","ALTER TABLE customers ADD COLUMN enriched_at TEXT")]:
        if c not in [r[1] for r in db.execute("PRAGMA table_info(customers)")]: db.execute(ddl)
    db.execute("""CREATE TABLE IF NOT EXISTS customer_contacts (
        id TEXT PRIMARY KEY,
        customer_id TEXT NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
        user_username TEXT NOT NULL DEFAULT '',
        name TEXT NOT NULL,
        role_title TEXT NOT NULL DEFAULT '',
        department TEXT NOT NULL DEFAULT '',
        email TEXT NOT NULL DEFAULT '',
        phone TEXT NOT NULL DEFAULT '',
        is_primary INTEGER NOT NULL DEFAULT 0,
        notes TEXT NOT NULL DEFAULT '',
        created_at TEXT,
        updated_at TEXT
    )""")
    for c, ddl in [("id", "ALTER TABLE customer_contacts ADD COLUMN id TEXT NOT NULL DEFAULT ''"), ("customer_id", "ALTER TABLE customer_contacts ADD COLUMN customer_id TEXT NOT NULL DEFAULT ''"), ("user_username", "ALTER TABLE customer_contacts ADD COLUMN user_username TEXT NOT NULL DEFAULT ''"), ("name", "ALTER TABLE customer_contacts ADD COLUMN name TEXT NOT NULL DEFAULT ''"), ("role_title", "ALTER TABLE customer_contacts ADD COLUMN role_title TEXT NOT NULL DEFAULT ''"), ("department", "ALTER TABLE customer_contacts ADD COLUMN department TEXT NOT NULL DEFAULT ''"), ("email", "ALTER TABLE customer_contacts ADD COLUMN email TEXT NOT NULL DEFAULT ''"), ("phone", "ALTER TABLE customer_contacts ADD COLUMN phone TEXT NOT NULL DEFAULT ''"), ("is_primary", "ALTER TABLE customer_contacts ADD COLUMN is_primary INTEGER NOT NULL DEFAULT 0"), ("notes", "ALTER TABLE customer_contacts ADD COLUMN notes TEXT NOT NULL DEFAULT ''"), ("created_at", "ALTER TABLE customer_contacts ADD COLUMN created_at TEXT"), ("updated_at", "ALTER TABLE customer_contacts ADD COLUMN updated_at TEXT")]:
        if c not in [r[1] for r in db.execute("PRAGMA table_info(customer_contacts)")]:
            db.execute(ddl)
    db.execute("UPDATE customer_contacts SET id='CONT-'||lower(hex(randomblob(8))) WHERE id IS NULL OR id=''")
    db.execute("CREATE UNIQUE INDEX IF NOT EXISTS idx_customer_contacts_id ON customer_contacts(id)")
    db.execute("CREATE INDEX IF NOT EXISTS idx_customer_contacts_customer_id ON customer_contacts(customer_id)")
    for c, ddl in [("roadmap_track_id","ALTER TABLE projects ADD COLUMN roadmap_track_id TEXT NOT NULL DEFAULT ''"),("go_live_date","ALTER TABLE projects ADD COLUMN go_live_date TEXT NOT NULL DEFAULT ''"),("milestone_type","ALTER TABLE projects ADD COLUMN milestone_type TEXT NOT NULL DEFAULT 'go_live'"),("show_on_roadmap","ALTER TABLE projects ADD COLUMN show_on_roadmap INTEGER NOT NULL DEFAULT 1")]:
        if c not in [r[1] for r in db.execute("PRAGMA table_info(projects)")]: db.execute(ddl)
    store_columns_added = set()
    for t, c, ddl in [("app_modules","id","ALTER TABLE app_modules ADD COLUMN id TEXT"),("app_modules","tagline","ALTER TABLE app_modules ADD COLUMN tagline TEXT NOT NULL DEFAULT ''"),("app_modules","description","ALTER TABLE app_modules ADD COLUMN description TEXT NOT NULL DEFAULT ''"),("app_modules","category","ALTER TABLE app_modules ADD COLUMN category TEXT NOT NULL DEFAULT 'Hub Modules'"),("app_modules","icon_key","ALTER TABLE app_modules ADD COLUMN icon_key TEXT NOT NULL DEFAULT ''"),("app_modules","accent_from","ALTER TABLE app_modules ADD COLUMN accent_from TEXT NOT NULL DEFAULT '#2563EB'"),("app_modules","accent_to","ALTER TABLE app_modules ADD COLUMN accent_to TEXT NOT NULL DEFAULT '#1E40AF'"),("app_modules","featured","ALTER TABLE app_modules ADD COLUMN featured INTEGER NOT NULL DEFAULT 0"),("app_modules","availability","ALTER TABLE app_modules ADD COLUMN availability TEXT NOT NULL DEFAULT 'core'"),("app_modules","version","ALTER TABLE app_modules ADD COLUMN version TEXT NOT NULL DEFAULT '1.0.0'"),("app_modules","route_view","ALTER TABLE app_modules ADD COLUMN route_view TEXT NOT NULL DEFAULT ''"),("app_modules","highlights_json","ALTER TABLE app_modules ADD COLUMN highlights_json TEXT NOT NULL DEFAULT '[]'"),("app_modules","sort_order","ALTER TABLE app_modules ADD COLUMN sort_order INTEGER NOT NULL DEFAULT 0"),
        ("ai_agents","slug","ALTER TABLE ai_agents ADD COLUMN slug TEXT NOT NULL DEFAULT ''"),("ai_agents","layer","ALTER TABLE ai_agents ADD COLUMN layer TEXT NOT NULL DEFAULT ''"),("ai_agents","fabric_group","ALTER TABLE ai_agents ADD COLUMN fabric_group TEXT NOT NULL DEFAULT ''"),("ai_agents","phase","ALTER TABLE ai_agents ADD COLUMN phase TEXT NOT NULL DEFAULT ''"),("ai_agents","release_tag","ALTER TABLE ai_agents ADD COLUMN release_tag TEXT NOT NULL DEFAULT ''"),("ai_agents","is_anchor","ALTER TABLE ai_agents ADD COLUMN is_anchor INTEGER NOT NULL DEFAULT 0"),("ai_agents","tagline","ALTER TABLE ai_agents ADD COLUMN tagline TEXT NOT NULL DEFAULT ''"),("ai_agents","who_for","ALTER TABLE ai_agents ADD COLUMN who_for TEXT NOT NULL DEFAULT ''"),("ai_agents","what_you_ask","ALTER TABLE ai_agents ADD COLUMN what_you_ask TEXT NOT NULL DEFAULT ''"),("ai_agents","what_you_get","ALTER TABLE ai_agents ADD COLUMN what_you_get TEXT NOT NULL DEFAULT ''"),("ai_agents","boundary_not_do","ALTER TABLE ai_agents ADD COLUMN boundary_not_do TEXT NOT NULL DEFAULT ''"),("ai_agents","preconditions","ALTER TABLE ai_agents ADD COLUMN preconditions TEXT NOT NULL DEFAULT ''"),("ai_agents","what_changes","ALTER TABLE ai_agents ADD COLUMN what_changes TEXT NOT NULL DEFAULT ''"),("ai_agents","icon_key","ALTER TABLE ai_agents ADD COLUMN icon_key TEXT NOT NULL DEFAULT ''"),("ai_agents","accent_from","ALTER TABLE ai_agents ADD COLUMN accent_from TEXT NOT NULL DEFAULT '#2563EB'"),("ai_agents","accent_to","ALTER TABLE ai_agents ADD COLUMN accent_to TEXT NOT NULL DEFAULT '#1E40AF'"),
        ("ai_agents","description","ALTER TABLE ai_agents ADD COLUMN description TEXT NOT NULL DEFAULT ''"),
        ("app_modules","long_description","ALTER TABLE app_modules ADD COLUMN long_description TEXT NOT NULL DEFAULT ''"),("ai_agents","long_description","ALTER TABLE ai_agents ADD COLUMN long_description TEXT NOT NULL DEFAULT ''"),
        ("app_modules","cover_image_url","ALTER TABLE app_modules ADD COLUMN cover_image_url TEXT NOT NULL DEFAULT ''"),("ai_agents","cover_image_url","ALTER TABLE ai_agents ADD COLUMN cover_image_url TEXT NOT NULL DEFAULT ''"),
        ("app_modules","cover_credit_name","ALTER TABLE app_modules ADD COLUMN cover_credit_name TEXT NOT NULL DEFAULT ''"),("ai_agents","cover_credit_name","ALTER TABLE ai_agents ADD COLUMN cover_credit_name TEXT NOT NULL DEFAULT ''"),
        ("app_modules","cover_credit_url","ALTER TABLE app_modules ADD COLUMN cover_credit_url TEXT NOT NULL DEFAULT ''"),("ai_agents","cover_credit_url","ALTER TABLE ai_agents ADD COLUMN cover_credit_url TEXT NOT NULL DEFAULT ''"),
        ("app_modules","screenshots_json","ALTER TABLE app_modules ADD COLUMN screenshots_json TEXT NOT NULL DEFAULT '[]'"),("ai_agents","screenshots_json","ALTER TABLE ai_agents ADD COLUMN screenshots_json TEXT NOT NULL DEFAULT '[]'"),
        ("app_modules","publisher","ALTER TABLE app_modules ADD COLUMN publisher TEXT NOT NULL DEFAULT 'The Hub'"),("ai_agents","publisher","ALTER TABLE ai_agents ADD COLUMN publisher TEXT NOT NULL DEFAULT 'Implex AI Fabric'"),
        ("app_modules","price_cents","ALTER TABLE app_modules ADD COLUMN price_cents INTEGER NOT NULL DEFAULT 0"),("ai_agents","price_cents","ALTER TABLE ai_agents ADD COLUMN price_cents INTEGER NOT NULL DEFAULT 0"),
        ("app_modules","billing_cycle","ALTER TABLE app_modules ADD COLUMN billing_cycle TEXT NOT NULL DEFAULT 'included'"),("ai_agents","billing_cycle","ALTER TABLE ai_agents ADD COLUMN billing_cycle TEXT NOT NULL DEFAULT 'included'"),
        ("app_modules","owned","ALTER TABLE app_modules ADD COLUMN owned INTEGER NOT NULL DEFAULT 1"),("ai_agents","owned","ALTER TABLE ai_agents ADD COLUMN owned INTEGER NOT NULL DEFAULT 1"),
        ("app_modules","rating","ALTER TABLE app_modules ADD COLUMN rating REAL NOT NULL DEFAULT 4.8"),("ai_agents","rating","ALTER TABLE ai_agents ADD COLUMN rating REAL NOT NULL DEFAULT 4.8"),
        ("app_modules","rating_count","ALTER TABLE app_modules ADD COLUMN rating_count INTEGER NOT NULL DEFAULT 0"),("ai_agents","rating_count","ALTER TABLE ai_agents ADD COLUMN rating_count INTEGER NOT NULL DEFAULT 0"),
        ("app_modules","usage_label","ALTER TABLE app_modules ADD COLUMN usage_label TEXT NOT NULL DEFAULT ''"),("ai_agents","usage_label","ALTER TABLE ai_agents ADD COLUMN usage_label TEXT NOT NULL DEFAULT ''"),
        ("app_modules","app_size_label","ALTER TABLE app_modules ADD COLUMN app_size_label TEXT NOT NULL DEFAULT 'Web Module'"),("ai_agents","app_size_label","ALTER TABLE ai_agents ADD COLUMN app_size_label TEXT NOT NULL DEFAULT 'AI Agent'"),
        ("app_modules","whats_new","ALTER TABLE app_modules ADD COLUMN whats_new TEXT NOT NULL DEFAULT ''"),("ai_agents","whats_new","ALTER TABLE ai_agents ADD COLUMN whats_new TEXT NOT NULL DEFAULT ''")]:
        if c not in [r[1] for r in db.execute(f"PRAGMA table_info({t})")]:
            db.execute(ddl)
            store_columns_added.add((t, c))
    # retire legacy seeded agent names (remove unless user customized enabled)
    for old in ["Status Drafter","Executive Briefing","Health Predictor","Template Guardian","SAP Best Practices","Localization Advisor","Evidence Auditor","Decision Log Keeper","Knowledge Navigator","Fit-to-Standard Navigator","Solution Design Assistant","Program Plans Navigator"]:
        db.execute("DELETE FROM ai_agents WHERE name=?", (old,))
    # --- v10 rework: contracts / mappings / time report links (idempotent) ---
    def _cols(t): return [r[1] for r in db.execute(f"PRAGMA table_info({t})")]
    for c, ddl in [("code","ALTER TABLE programs ADD COLUMN code TEXT"),
                   ("description","ALTER TABLE programs ADD COLUMN description TEXT NOT NULL DEFAULT ''"),
                   ("owner","ALTER TABLE programs ADD COLUMN owner TEXT NOT NULL DEFAULT ''"),
                   ("status","ALTER TABLE programs ADD COLUMN status TEXT NOT NULL DEFAULT 'active'")]:
        if c not in _cols("programs"): db.execute(ddl)
    for c, ddl in [("period","ALTER TABLE time_reports ADD COLUMN period TEXT"),
                   ("contract_id","ALTER TABLE time_reports ADD COLUMN contract_id TEXT"),
                   ("program_id","ALTER TABLE time_reports ADD COLUMN program_id TEXT"),
                   ("worker_name","ALTER TABLE time_reports ADD COLUMN worker_name TEXT"),
                   ("version","ALTER TABLE time_reports ADD COLUMN version INTEGER NOT NULL DEFAULT 1"),
                   ("allocated_hours","ALTER TABLE time_reports ADD COLUMN allocated_hours REAL"),
                   ("snapshot_json","ALTER TABLE time_reports ADD COLUMN snapshot_json TEXT"),
                   ("legacy_raw_label","ALTER TABLE time_reports ADD COLUMN legacy_raw_label TEXT"),
                   ("needs_link","ALTER TABLE time_reports ADD COLUMN needs_link INTEGER NOT NULL DEFAULT 0"),
                   ("created_at","ALTER TABLE time_reports ADD COLUMN created_at TEXT"),
                   ("updated_at","ALTER TABLE time_reports ADD COLUMN updated_at TEXT")]:
        if c not in _cols("time_reports"): db.execute(ddl)
    for c, ddl in [("time_report_id","ALTER TABLE time_entries ADD COLUMN time_report_id TEXT"),
                   ("rate_type","ALTER TABLE time_entries ADD COLUMN rate_type TEXT NOT NULL DEFAULT 'standard'"),
                   ("task_label","ALTER TABLE time_entries ADD COLUMN task_label TEXT NOT NULL DEFAULT ''")]:
        if c not in _cols("time_entries"): db.execute(ddl)
    for c, ddl in [("event_type","ALTER TABLE time_report_history ADD COLUMN event_type TEXT"),
                   ("summary","ALTER TABLE time_report_history ADD COLUMN summary TEXT"),
                   ("meta_json","ALTER TABLE time_report_history ADD COLUMN meta_json TEXT")]:
        if c not in _cols("time_report_history"): db.execute(ddl)
    db.execute("UPDATE time_reports SET period = substr(period_start,1,7) WHERE period IS NULL")
    db.execute("UPDATE time_reports SET created_at = datetime('now') WHERE created_at IS NULL")
    # migrate legacy app_settings contract keys into CTR-DEFAULT
    cfg = {r["key"]: r["value"] for r in db.execute("SELECT key, value FROM app_settings")}
    if not db.execute("SELECT 1 FROM contracts").fetchone() and any(k in cfg for k in ("client_name","contract_name","total_budget","hourly_rate")):
        db.execute("INSERT OR IGNORE INTO contracts (id, name, supplier_contract_id, client_name, start_date, end_date, currency, total_budget, opening_remaining_budget, default_hourly_rate, default_task_label, default_period_hours, worker_name, client_contact_name, supplier_contact_name, time_reporter_name, notice_text, allow_pdf_attachment, status, is_default, created_at, updated_at) VALUES ('CTR-DEFAULT',?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,1,'active',1,datetime('now'),datetime('now'))",
            (cfg.get("contract_name","Default Contract"), cfg.get("supplier_contract_id",""), cfg.get("client_name",""), cfg.get("contract_start") or None, cfg.get("contract_end") or None, cfg.get("currency","SEK"), float(cfg.get("total_budget") or 0), float(cfg["opening_remaining_budget"]) if cfg.get("opening_remaining_budget") else None, float(cfg.get("hourly_rate") or 0), cfg.get("task_label",""), float(cfg.get("period_target_hours") or 0), cfg.get("contact_worker",""), cfg.get("contact_client",""), cfg.get("contact_supplier",""), cfg.get("contact_reporter",""), cfg.get("selfbilling_text","")))
    # backfill customers from contract client names + program customers
    for nm in [r[0] for r in db.execute("SELECT DISTINCT client_name FROM contracts WHERE client_name<>'' UNION SELECT DISTINCT customer FROM programs WHERE customer<>''")]:
        db.execute("INSERT OR IGNORE INTO customers (id, name, created_at, updated_at) VALUES (?,?,datetime('now'),datetime('now'))", ("CUST-" + hashlib.md5(nm.encode(), usedforsecurity=False).hexdigest()[:6].upper(), nm))
        db.execute("UPDATE contracts SET customer_id=(SELECT id FROM customers WHERE name=?) WHERE client_name=? AND customer_id IS NULL", (nm, nm))
        db.execute("UPDATE programs SET customer_id=(SELECT id FROM customers WHERE name=?) WHERE customer=? AND customer_id IS NULL", (nm, nm))
    # seed labels for program management users on first seed
    db.execute("UPDATE users SET labels='program management,psg' WHERE username IN ('areinhart','rcastellanos') AND (labels IS NULL OR labels='')")
    db.execute("INSERT OR IGNORE INTO app_modules (name, label, enabled) VALUES ('status_reports', 'Weekly Status Reports', 1)")
    seed_appstore(db, initialize_ownership=("app_modules", "owned") in store_columns_added)
    # default billing keys
    for k, v in [("billing_default_currency","SEK"),("billing_pdf_max_mb","5"),("allow_shared_projects","0")]:
        db.execute("INSERT OR IGNORE INTO app_settings (key, value) VALUES (?,?)", (k, v))
    # backfill program_projects from projects.program_id
    for p in db.execute("SELECT id, COALESCE(program_id,'PRG-01') pg FROM projects"):
        db.execute("INSERT OR IGNORE INTO program_projects (id, program_id, project_id, created_at) VALUES (?,?,?,datetime('now'))", ("PP-" + p["pg"] + "-" + p["id"], p["pg"], p["id"]))
    # link CTR-DEFAULT to all programs
    if db.execute("SELECT 1 FROM contracts WHERE id='CTR-DEFAULT'").fetchone():
        for pg in db.execute("SELECT id FROM programs"):
            db.execute("INSERT OR IGNORE INTO program_contracts (program_id, contract_id, is_primary) VALUES (?, 'CTR-DEFAULT', 1)", (pg["id"],))
    # legacy time_reports: resolve program/contract, flag needs_link
    for r in db.execute("SELECT * FROM time_reports").fetchall():
        pid = r["program_id"] if "program_id" in r.keys() else None
        cid = r["contract_id"] if "contract_id" in r.keys() else None
        if not pid:
            m = db.execute("SELECT program_id FROM program_projects WHERE project_id=?", (r["project_id"],)).fetchone() or db.execute("SELECT program_id FROM projects WHERE id=?", (r["project_id"],)).fetchone()
            if m: pid = m["program_id"]
            elif db.execute("SELECT 1 FROM programs WHERE id=? OR name=?", (r["project_id"], r["project_id"])).fetchone(): pid = r["project_id"]
        if pid and not cid:
            m = db.execute("SELECT contract_id FROM program_contracts WHERE program_id=? AND is_primary=1", (pid,)).fetchone() or db.execute("SELECT contract_id FROM program_contracts WHERE program_id=? LIMIT 1", (pid,)).fetchone()
            if m: cid = m["contract_id"]
        db.execute("UPDATE time_reports SET program_id=COALESCE(program_id,?), contract_id=COALESCE(contract_id,?), legacy_raw_label=COALESCE(legacy_raw_label,?), needs_link=? WHERE id=?",
                   (pid, cid, r["project_id"], 0 if (pid and cid) else 1, r["id"]))
    seed_menu_catalogs(db)
    seed_workspace_plan(db)
    migrate_menu_configs(db)
    migrate_admin_sidebar(db)
    migrate_industries(db)
    migrate_batch1(db)
    seed_starter_entities(db)
    db.commit()

def rows(cur):
    return [dict(r) for r in cur.fetchall()]


def gate_readiness(db, gate_id):
    dels = db.execute("SELECT * FROM deliverables WHERE gate_id = ?", (gate_id,)).fetchall()
    if not dels:
        return {"gate_id": gate_id, "total": 0, "verified": 0, "pct": 100, "items": []}
    items = []
    verified = 0
    for d in dels:
        evs = db.execute("SELECT status FROM evidence WHERE deliverable_id = ?", (d["id"],)).fetchall()
        if not evs:
            ev_status = "missing"
        elif any(e["status"] == "missing" for e in evs):
            ev_status = "missing"
        elif any(e["status"] == "partial" for e in evs):
            ev_status = "partial"
        else:
            ev_status = "present"
        state_ok = d["state"] == "verified"
        if state_ok:
            verified += 1
        items.append({"id": d["id"], "title": d["title"], "owner": d["owner"], "state": d["state"], "due": d["due_date"], "evidence": ev_status, "grade": d["grade"], "evidence_ref": d["evidence_ref"], "ready": state_ok and ev_status == "present"})
    pct = round(100 * sum(1 for i in items if i["ready"]) / len(items))
    return {"gate_id": gate_id, "total": len(items), "verified": verified, "pct": pct, "items": items}


BAND_SCORE = {"green": 100, "amber": 60, "red": 20}
BAND_ORDER = ["green", "amber", "red"]

def _eval_thresholds(measure_type, value, thresholds):
    if value in (None, ""):
        return "red"
    th = json.loads(thresholds) if isinstance(thresholds, str) else thresholds
    def num(v):
        try: return float(v)
        except Exception: return None
    v = num(value)
    bool_val = str(value).strip().lower() in ("true", "yes", "1")
    if measure_type == "boolean":
        return "green" if bool_val else "red"
    if v is None:
        return "red"
    for band in ("green", "amber", "red"):
        expr = th.get(band)
        if not expr:
            continue
        m = re.match(r"(==|>=|<=|>|<|=)\s*(.+)", expr.strip())
        if not m:
            continue
        op, rhs = m.group(1), m.group(2)
        r = num(rhs)
        if r is None:
            continue
        ok = {"==": v == r, "=": v == r, ">=": v >= r, "<=": v <= r, ">": v > r, "<": v < r}[op]
        if ok:
            return band
    return "red"


def mrf_compute(db, gate_id, stale_days=7):
    dims = rows(db.execute("SELECT * FROM mrf_dimensions ORDER BY position"))
    crits = rows(db.execute("SELECT * FROM mrf_criteria ORDER BY id"))
    ev = {r["criterion_id"]: dict(r) for r in db.execute("SELECT * FROM mrf_evidence WHERE gate_id=?", (gate_id,))}
    today = date.today()
    dim_out = []
    for d in dims:
        crit_out = []
        for c in [x for x in crits if x["dimension_id"] == d["id"]]:
            e = ev.get(c["id"], {})
            value, as_at, source = e.get("value", ""), e.get("as_at", ""), e.get("source", "")
            band = _eval_thresholds(c["measure_type"], value, c["thresholds"]) if value else "red"
            if not source:
                band = "red"
            stale = False
            if as_at:
                try:
                    stale = (today - date.fromisoformat(as_at)).days > stale_days
                except ValueError:
                    stale = True
            if stale and band in BAND_ORDER:
                band = BAND_ORDER[min(BAND_ORDER.index(band) + 1, 2)]
            crit_out.append({"id": c["id"], "statement": c["statement"], "measure_type": c["measure_type"],
                             "target": c["target"], "value": value, "as_at": as_at, "source": source or c["source"],
                             "band": band, "score": BAND_SCORE[band], "stale": stale, "override": e.get("override", "")})
        dim_score = round(sum(c["score"] for c in crit_out) / len(crit_out)) if crit_out else 20
        dim_band = "green" if dim_score >= 85 else "amber" if dim_score >= 55 else "red"
        dim_out.append({"id": d["id"], "name": d["name"], "weight": d["weight"], "score": dim_score,
                        "band": dim_band, "criteria": crit_out})
    score = round(sum(d["score"] * d["weight"] for d in dim_out) / 100) if dim_out else 0
    band = "green" if score >= 85 else "amber" if score >= 55 else "red"
    all_green = all(d["band"] == "green" for d in dim_out)
    no_red = all(d["band"] != "red" for d in dim_out)
    high_open = sum(1 for d in dim_out for c in d["criteria"] if c["id"].startswith("D8") and c["band"] == "red")
    acceptance = next((c for d in dim_out if d["id"] == "D6" for c in d["criteria"]), None)
    accepted = bool(acceptance and acceptance["band"] == "green")
    if score >= 85 and all_green and high_open == 0 and accepted:
        outcome = "READY"
    elif score >= 75 and no_red:
        outcome = "CONDITIONAL"
    else:
        outcome = "NOT READY"
    stale_count = sum(1 for d in dim_out for c in d["criteria"] if c["stale"] or (not c["value"]))
    oldest = min((c["as_at"] for d in dim_out for c in d["criteria"] if c["as_at"]), default="")
    return {"gate_id": gate_id, "score": score, "band": band, "outcome": outcome,
            "dimensions": dim_out, "stale_count": stale_count, "oldest_as_at": oldest,
            "computed_at": today.isoformat()}





import urllib.request as _urlreq
UA = {"User-Agent": f"TheHub/{APP_VERSION} (MilestoneHub; contact@thehub.local)"}
def _fetch_json(url, timeout=6):
    try:
        req = _urlreq.Request(url, headers=UA)
        with _urlreq.urlopen(req, timeout=timeout) as r:
            return json.loads(r.read().decode()[:500000])
    except Exception:
        return None

def _validate_public_logo_url(url):
    if not isinstance(url, str) or not url.strip():
        raise ValueError("A public image URL is required")
    parsed = urlparse(url.strip())
    if parsed.scheme.lower() not in ("http", "https") or not parsed.hostname:
        raise ValueError("Only public HTTP(S) image URLs are allowed")
    host = parsed.hostname
    port = parsed.port or (443 if parsed.scheme.lower() == "https" else 80)
    addresses = socket.getaddrinfo(host, port, type=socket.SOCK_STREAM)
    if not addresses:
        raise ValueError("Hostname did not resolve")
    for address in addresses:
        ip = ipaddress.ip_address(address[4][0])
        if ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_multicast or ip.is_reserved or ip.is_unspecified:
            raise ValueError("Private or non-public network addresses are not allowed")
    return url.strip()


class _SafeLogoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        target = urllib.parse.urljoin(req.full_url, newurl)
        _validate_public_logo_url(target)
        return super().redirect_request(req, fp, code, msg, headers, target)


def _fetch_public_logo_bytes(url, timeout, max_bytes, allow_partial=False):
    _validate_public_logo_url(url)
    request = urllib.request.Request(url, headers={**UA, "Accept": "image/avif,image/webp,image/png,image/svg+xml,image/*,text/html;q=0.8,*/*;q=0.5"})
    opener = urllib.request.build_opener(_SafeLogoRedirect)
    with opener.open(request, timeout=timeout) as response:
        final_url = response.geturl()
        _validate_public_logo_url(final_url)
        try:
            content_length = int(response.headers.get("Content-Length", "0") or "0")
        except (TypeError, ValueError):
            content_length = 0
        if content_length > max_bytes and not allow_partial:
            raise ValueError("Image exceeds the size limit")
        payload = response.read(max_bytes + 1)
        if len(payload) > max_bytes and not allow_partial:
            raise ValueError("Image exceeds the size limit")
        return payload[:max_bytes], response.headers.get("Content-Type", ""), final_url


def _logo_mime(payload, content_type=""):
    if not payload or len(payload) > LOGO_MAX_BYTES:
        return ""
    declared = (content_type or "").split(";", 1)[0].strip().lower()
    declared = {"image/jpg": "image/jpeg", "image/icon": "image/x-icon", "image/vnd.microsoft.icon": "image/x-icon"}.get(declared, declared)
    allowed = {"image/png", "image/jpeg", "image/webp", "image/x-icon", "image/svg+xml"}
    detected = ""
    if payload.startswith(b"\x89PNG\r\n\x1a\n"):
        detected = "image/png"
    elif payload.startswith(b"\xff\xd8\xff"):
        detected = "image/jpeg"
    elif len(payload) >= 12 and payload.startswith(b"RIFF") and payload[8:12] == b"WEBP":
        detected = "image/webp"
    elif payload.startswith(b"\x00\x00\x01\x00"):
        detected = "image/x-icon"
    else:
        text = payload.lstrip(b"\xef\xbb\xbf \t\r\n").decode("utf-8", "ignore")
        if re.search(r"<svg\b", text[:8192], re.IGNORECASE):
            detected = "image/svg+xml"
    if detected and declared in allowed and detected != declared:
        return ""
    mime = detected or (declared if declared in allowed else "")
    if not mime:
        return ""
    if mime == "image/svg+xml":
        text = payload.decode("utf-8", "ignore")
        lowered = text.lower()
        if "<script" in lowered or "foreignobject" in lowered or "javascript:" in lowered:
            return ""
        if re.search(r"<[^>]*\s+on[a-z0-9_-]+\s*=", text, re.IGNORECASE | re.DOTALL):
            return ""
    return mime


def _logo_data_uri(payload, content_type=""):
    mime = _logo_mime(payload, content_type)
    if not mime:
        return ""
    return f"data:{mime};base64,{base64.b64encode(payload).decode('ascii')}"


def validate_logo_data_uri(value):
    if not isinstance(value, str) or len(value) > LOGO_MAX_BYTES * 2:
        return ""
    match = re.fullmatch(r"data:([^;,]+);base64,([A-Za-z0-9+/]*={0,2})", value.strip(), re.DOTALL)
    if not match:
        return ""
    try:
        payload = base64.b64decode(match.group(2), validate=True)
    except (binascii.Error, ValueError):
        return ""
    return _logo_data_uri(payload, match.group(1))


def _logo_source_for_url(url):
    host = (urlparse(url).hostname or "").lower()
    if host in ("commons.wikimedia.org", "www.wikidata.org", "wikidata.org"):
        return "wikidata"
    if "wikipedia.org" in host:
        return "wikipedia"
    if host in ("www.google.com", "google.com", "icons.duckduckgo.com"):
        return "favicon"
    return "website"


def download_safe_logo_data_uri(url, source=""):
    try:
        payload, content_type, _final_url = _fetch_public_logo_bytes(url, 5, LOGO_MAX_BYTES)
        data_uri = _logo_data_uri(payload, content_type)
        return (data_uri, (source or _logo_source_for_url(url)) if data_uri else "")
    except Exception:
        return "", ""


class _LogoHTMLParser(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.candidates = []

    def handle_starttag(self, tag, attrs):
        values = {key.lower(): value or "" for key, value in attrs}
        if tag.lower() == "link":
            rel = values.get("rel", "").lower()
            href = values.get("href", "").strip()
            kinds = rel.split()
            kind = "apple" if any(item.startswith("apple-touch-icon") for item in kinds) else "icon" if "icon" in kinds else ""
            if href and kind:
                self.candidates.append({"url": href, "kind": kind, "sizes": values.get("sizes", "")})
        elif tag.lower() == "meta" and values.get("property", "").lower() == "og:image" and values.get("content", "").strip():
            self.candidates.append({"url": values["content"].strip(), "kind": "og", "sizes": ""})


def _website_logo_candidates(payload, base_url):
    parser = _LogoHTMLParser()
    parser.feed(payload.decode("utf-8", "ignore"))
    rank = {"apple": 0, "icon": 1, "og": 2}
    indexed = []
    for index, candidate in enumerate(parser.candidates):
        url = urllib.parse.urljoin(base_url, candidate["url"])
        sizes = [int(value) for value in re.findall(r"(\d+)x\d+", candidate["sizes"])]
        extension = urlparse(url).path.rsplit(".", 1)[-1].lower()
        format_rank = 0 if extension in ("png", "svg") else 1
        indexed.append((rank[candidate["kind"]], format_rank, -max(sizes or [0]), index, url))
    return [item[-1] for item in sorted(indexed)]


def _wikidata_logo_filename(wikidata_entity):
    entity = wikidata_entity
    if isinstance(entity, str) and entity:
        data = _fetch_json(f"https://www.wikidata.org/w/api.php?action=wbgetentities&ids={urllib.parse.quote(entity)}&props=claims&format=json")
        entity = (data or {}).get("entities", {}).get(entity, {})
    if not isinstance(entity, dict):
        return ""
    if "entities" in entity and isinstance(entity["entities"], dict):
        entity = next(iter(entity["entities"].values()), {})
    for claim in entity.get("claims", {}).get("P154", []):
        try:
            value = claim["mainsnak"]["datavalue"]["value"]
            if isinstance(value, str) and value.strip():
                return value.strip()
        except (KeyError, TypeError):
            continue
    return ""


def _logo_site_from_email(email):
    value = str(email or "").strip()
    if not re.fullmatch(r"[^\s@]+@([^\s@]+)", value):
        return ""
    domain = value.rsplit("@", 1)[-1].strip().strip(".").lower()
    labels = domain.split(".")
    if not 3 <= len(domain) <= 253 or len(labels) < 2 or not re.fullmatch(r"[a-z]{2,63}", labels[-1]):
        return ""
    if any(not re.fullmatch(r"[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?", label) for label in labels):
        return ""
    return "https://" + domain


def _fetch_company_logo(name, website, wikidata_entity, wiki_summary, primary_email=""):
    filename = _wikidata_logo_filename(wikidata_entity)
    if filename:
        url = f"https://commons.wikimedia.org/wiki/Special:FilePath/{urllib.parse.quote(filename, safe='')}?width=256"
        data_uri, source = download_safe_logo_data_uri(url, "wikidata")
        if data_uri:
            return data_uri, source
    site = (website or "").strip() or _logo_site_from_email(primary_email)
    if site and not urlparse(site).scheme:
        site = "https://" + site
    if site:
        try:
            payload, _content_type, final_url = _fetch_public_logo_bytes(site, 4, 128 * 1024, allow_partial=True)
            for candidate in _website_logo_candidates(payload, final_url or site):
                data_uri, source = download_safe_logo_data_uri(candidate, "website")
                if data_uri:
                    return data_uri, source
        except Exception:
            pass
    host = (urlparse(site).hostname or "") if site else ""
    if host:
        try:
            _validate_public_logo_url(site)
        except Exception:
            host = ""
    if host:
        encoded_host = urllib.parse.quote(host, safe="")
        for url in (f"https://www.google.com/s2/favicons?domain={encoded_host}&sz=128", f"https://icons.duckduckgo.com/ip3/{encoded_host}.ico"):
            data_uri, source = download_safe_logo_data_uri(url, "favicon")
            if data_uri:
                return data_uri, source
    if isinstance(wiki_summary, dict):
        thumbnail = wiki_summary.get("thumbnail", {})
        url = thumbnail.get("source", "") if isinstance(thumbnail, dict) else ""
        if url:
            data_uri, source = download_safe_logo_data_uri(url, "wikipedia")
            if data_uri:
                return data_uri, source
    return "", ""


def fetch_company_logo(name, website, wikidata_entity, wiki_summary, primary_email=""):
    try:
        return _fetch_company_logo(name, website, wikidata_entity, wiki_summary, primary_email)
    except Exception:
        return "", ""


def _enrich_dict(value):
    return value if isinstance(value, dict) else {}


def _enrich_text(value, default=""):
    if value is None:
        value = default
    if isinstance(value, str):
        return value
    if isinstance(value, (int, float, bool)):
        return str(value)
    return default if isinstance(default, str) else ""


def _enrich_claim_text(value):
    if isinstance(value, dict):
        return _enrich_text(value.get("id") or value.get("value") or value.get("name"))
    return _enrich_text(value)


def _enrich_lines(value):
    values = value if isinstance(value, list) else [value]
    return ", ".join(part for part in (_enrich_text(item) for item in values) if part)


def _enrich_warning(out, source, exc=None):
    message = source if exc is None else f"{source} failed ({type(exc).__name__})"
    existing = _enrich_text(out.get("warning"))
    if message not in existing.split(" | "):
        out["warning"] = " | ".join(part for part in (existing, message) if part)


def _canonical_active_industry(value):
    candidate = _enrich_text(value)
    if not candidate:
        return ""
    db = None
    try:
        db = get_db()
        match = db.execute("SELECT name FROM industries WHERE active=1 AND name=? COLLATE NOCASE", (candidate,)).fetchone()
        return match["name"] if match else candidate
    except Exception:
        return candidate
    finally:
        if db is not None:
            db.close()


def enrich_customer_from_web(name, country="", country_code="", website="", primary_email=""):
    name = _enrich_text(name)
    country = _enrich_text(country)
    cc = _enrich_text(country_code).upper()
    enc = urllib.parse.quote(name)
    out = {"found": False, "enriched": {}, "candidates": [], "sources": [], "warning": ""}
    wikidata_entity = None
    wiki_summary = None
    wiki_site = ""
    try:
        for q in (f"filter[entity.legalName]={enc}", f"filter[fulltext]={enc}"):
            url = f"https://api.gleif.org/api/v1/lei-records?{q}&page[size]=5"
            if cc:
                url += f"&filter[entity.legalAddress.country]={cc}"
            data = _fetch_json(url)
            if data is None:
                _enrich_warning(out, "GLEIF unavailable")
                continue
            if not isinstance(data, dict):
                _enrich_warning(out, "GLEIF malformed response")
                continue
            records = data.get("data")
            if not isinstance(records, list):
                if "data" in data:
                    _enrich_warning(out, "GLEIF malformed response")
                continue
            for rec in records[:5]:
                if not isinstance(rec, dict):
                    continue
                attributes = _enrich_dict(rec.get("attributes"))
                ent = _enrich_dict(attributes.get("entity"))
                if not ent:
                    continue
                la = _enrich_dict(ent.get("legalAddress"))
                hq = _enrich_dict(ent.get("headquartersAddress"))
                raw_legal = ent.get("legalName")
                if isinstance(raw_legal, dict):
                    legal_name = _enrich_text(raw_legal.get("name") or raw_legal.get("value"), name)
                else:
                    legal_name = _enrich_text(raw_legal or name)
                raw_reg = ent.get("registeredAs")
                if isinstance(raw_reg, dict):
                    org_num = _enrich_text(raw_reg.get("id") or raw_reg.get("value"))
                else:
                    org_num = _enrich_text(raw_reg)
                cand = {
                    "legal_name": legal_name,
                    "lei": _enrich_text(attributes.get("lei")),
                    "org_number": org_num,
                    "address": _enrich_lines(la.get("addressLines")) or _enrich_lines(hq.get("addressLines")),
                    "city": _enrich_text(la.get("city")) or _enrich_text(hq.get("city")),
                    "postal_code": _enrich_text(la.get("postalCode")) or _enrich_text(hq.get("postalCode")),
                    "country_code": _enrich_text(la.get("country")) or _enrich_text(hq.get("country")) or cc,
                    "status": _enrich_text(attributes.get("status")),
                }
                out["candidates"].append(cand)
            if out["candidates"]:
                out["enriched"] = out["candidates"][0]
                out["found"] = True
                out["sources"].append("GLEIF")
            if records:
                break
    except Exception as exc:
        _enrich_warning(out, "GLEIF", exc)
    try:
        wd = _fetch_json(f"https://www.wikidata.org/w/api.php?action=wbsearchentities&search={enc}&language=en&format=json&limit=5")
        if wd is None:
            _enrich_warning(out, "Wikidata unavailable")
        elif not isinstance(wd, dict):
            _enrich_warning(out, "Wikidata malformed response")
        else:
            search = wd.get("search")
            search = search if isinstance(search, list) else []
            qid = ""
            fallback_qid = ""
            for result in search:
                if not isinstance(result, dict):
                    continue
                result_id = _enrich_text(result.get("id"))
                if not result_id:
                    continue
                fallback_qid = fallback_qid or result_id
                description = _enrich_text(result.get("description")).lower()
                if any(word in description for word in ("company", "corporation", "enterprise", "manufacturer", "retailer", "bank", country.lower() if country else "zzzz")):
                    qid = result_id
                    break
            qid = qid or fallback_qid
            if qid:
                ent = _fetch_json(f"https://www.wikidata.org/w/api.php?action=wbgetentities&ids={qid}&props=claims%7Cdescriptions%7Csitelinks&format=json&languages=en")
                if ent is None:
                    _enrich_warning(out, "Wikidata entity unavailable")
                    entities = {}
                elif not isinstance(ent, dict):
                    _enrich_warning(out, "Wikidata malformed entity response")
                    entities = {}
                else:
                    entities = _enrich_dict(ent.get("entities"))
                entity = _enrich_dict(entities.get(qid))
                if qid and not entity and ent is not None:
                    _enrich_warning(out, "Wikidata malformed entity response")
                if entity:
                    wikidata_entity = entity
                    claims = _enrich_dict(entity.get("claims"))

                    def pval(pid):
                        try:
                            claim_list = claims.get(pid)
                            if not isinstance(claim_list, list) or not claim_list or not isinstance(claim_list[0], dict):
                                return ""
                            mainsnak = _enrich_dict(claim_list[0].get("mainsnak"))
                            datavalue = _enrich_dict(mainsnak.get("datavalue"))
                            return _enrich_claim_text(datavalue.get("value"))
                        except Exception:
                            return ""

                    def label(q):
                        q = _enrich_text(q)
                        if not q:
                            return ""
                        try:
                            data = _fetch_json(f"https://www.wikidata.org/w/api.php?action=wbgetentities&ids={q}&props=labels&languages=en&format=json")
                            if data is None:
                                _enrich_warning(out, "Wikidata label unavailable")
                                return ""
                            entities = _enrich_dict(_enrich_dict(data).get("entities"))
                            labels = _enrich_dict(_enrich_dict(entities.get(q)).get("labels"))
                            english = _enrich_dict(labels.get("en"))
                            return _enrich_text(english.get("value"))
                        except Exception as exc:
                            _enrich_warning(out, "Wikidata label", exc)
                            return ""

                    e2 = out["enriched"]
                    e2["website"] = _enrich_text(e2.get("website")) or pval("P856")
                    wikidata_industry = label(pval("P452"))
                    e2["industry"] = _enrich_text(e2.get("industry")) or _canonical_active_industry(wikidata_industry)
                    e2["city"] = _enrich_text(e2.get("city")) or label(pval("P159"))
                    descriptions = _enrich_dict(entity.get("descriptions"))
                    english = _enrich_dict(descriptions.get("en"))
                    e2["summary"] = _enrich_text(e2.get("summary")) or _enrich_text(english.get("value"))
                    sitelinks = _enrich_dict(entity.get("sitelinks"))
                    enwiki = _enrich_dict(sitelinks.get("enwiki"))
                    wiki_site = _enrich_text(enwiki.get("title"))
                    if e2.get("website") or e2.get("industry") or e2.get("city") or e2.get("summary"):
                        out["sources"].append("Wikidata")
                    if any(_enrich_text(value) for value in e2.values()):
                        out["found"] = True
    except Exception as exc:
        _enrich_warning(out, "Wikidata", exc)
    try:
        if wiki_site:
            summ = _fetch_json(f"https://en.wikipedia.org/api/rest_v1/page/summary/{urllib.parse.quote(wiki_site)}", timeout=5)
            if summ is None:
                _enrich_warning(out, "Wikipedia unavailable")
            elif not isinstance(summ, dict):
                _enrich_warning(out, "Wikipedia malformed response")
            else:
                extract = _enrich_text(summ.get("extract"))
                thumbnail = _enrich_dict(summ.get("thumbnail"))
                thumbnail_source = _enrich_text(thumbnail.get("source"))
                wiki_summary = {"thumbnail": {"source": thumbnail_source}}
                e2 = out["enriched"]
                e2["summary"] = _enrich_text(e2.get("summary")) or extract[:400]
                if extract or thumbnail_source:
                    out["sources"].append("Wikipedia")
                    out["found"] = True
                else:
                    _enrich_warning(out, "Wikipedia malformed response")
    except Exception as exc:
        _enrich_warning(out, "Wikipedia", exc)
    e2 = out["enriched"] if isinstance(out["enriched"], dict) else {}
    e2["website"] = _enrich_text(e2.get("website")) or _enrich_text(website)
    primary_email = _enrich_text(primary_email) or _enrich_text(e2.get("primary_contact_email"))
    out["enriched"] = e2
    try:
        logo_data, logo_source = fetch_company_logo(name, _enrich_text(e2.get("website")), wikidata_entity, wiki_summary, primary_email)
        if logo_data:
            e2["logo_data"] = _enrich_text(logo_data)
            e2["logo_source"] = _enrich_text(logo_source)
            out["logo_data"] = e2["logo_data"]
            out["logo_source"] = e2["logo_source"]
            out["found"] = True
    except Exception as exc:
        _enrich_warning(out, "Logo lookup", exc)
    for key, value in list(e2.items()):
        e2[key] = _enrich_text(value)
    out["candidates"] = [{key: _enrich_text(value) for key, value in candidate.items()} for candidate in out["candidates"] if isinstance(candidate, dict)]
    out["sources"] = list(dict.fromkeys(source for source in (_enrich_text(item) for item in out["sources"]) if source))
    if any(e2.values()):
        out["found"] = True
    if e2 and not e2.get("code"):
        base = re.sub(r"[^A-Za-z0-9]", "", name.upper())[:5] or "CUST"
        e2["code"] = f"{base}-{cc or 'XX'}"
    if not out["found"]:
        _enrich_warning(out, "No public record found — you can save manually.")
    return out


TRACK_SEEDS = [("Template", "#0B2249", "template_complete", 0), ("Deployment", "#E85D3F", "go_live", 1), ("Markets", "#1D63ED", "go_live", 2), ("Distribution", "#3B82C4", "go_live", 3), ("Manufacturing", "#4A5568", "go_live", 4)]
RELEASE_SEEDS = [("L01_2026", "2026-06-30"), ("L01_2027", "2027-03-31"), ("L02_2027", "2027-10-31"), ("L01_2028", "2028-06-30"), ("L01_2029", "2029-04-30")]


def _module_seed(mid, label, description, long_description, icon_key, accent_from, accent_to, route_view, sort_order, **kwargs):
    return {
        "id": mid, "label": label, "tagline": kwargs.get("tagline", description),
        "description": description, "long_description": long_description,
        "category": kwargs.get("category", "Hub Modules"), "icon_key": icon_key,
        "accent_from": accent_from, "accent_to": accent_to,
        "featured": kwargs.get("featured", 0), "availability": kwargs.get("availability", "core"),
        "enabled": kwargs.get("enabled", 1), "version": kwargs.get("version", "1.0.0"),
        "route_view": route_view,
        "highlights": kwargs.get("highlights", [label + " workspace", "Live Hub data", "Role-based access"]),
        "sort_order": sort_order, "price_cents": kwargs.get("price_cents", 0),
        "billing_cycle": kwargs.get("billing_cycle", "included"), "owned": kwargs.get("owned", 1),
        "rating": kwargs.get("rating", 4.8), "rating_count": kwargs.get("rating_count", 24 + sort_order * 7),
        "usage_label": kwargs.get("usage_label", "Core · Hub teams"),
        "app_size_label": kwargs.get("app_size_label", "Hub App"),
        "whats_new": kwargs.get("whats_new", "Live Hub data, Liquid Glass refinements, and clearer admin controls."),
    }


MODULES_SEED = [
    _module_seed("status_reports", "Weekly Status Reports", "Executive weekly reporting with live RAG, deliverables, and RAID context.", "Build a concise executive report from the current program registers, review live deliverables and RAID items, then save a frozen weekly snapshot for audit.", "module_status_reports", "#38BDF8", "#2563EB", "status_reports", 0, featured=1, version="1.4.0", highlights=["One-page executive status", "Live Hub RAG", "Frozen weekly snapshots"], usage_label="Core · 12 teams", whats_new="Faster report creation with automatic prior-week copy and live RAG."),
    _module_seed("roadmap", "Program Roadmap Studio", "Multi-year visual roadmaps with waves, milestones, and dependencies.", "Plan transformation waves and standalone projects on a graphical multi-year canvas with entity scope, orthogonal dependency arrows, milestones, and go-lives.", "module_roadmap", "#1E3A8A", "#4F46E5", "roadmap", 1, version="1.3.0", highlights=["Multi-year swimlanes", "Wave consolidation", "Dependency arrows"], usage_label="Core · 8 teams"),
    _module_seed("time_reporting", "Time Reporting & Gantt", "Monthly Gantt periods, weekly logging, and Invoice Basis packs.", "Create reporting periods, log standard and overtime hours, follow the five-stage approval lifecycle, and send a grounded Invoice Basis pack without losing submitted snapshots.", "module_time_reporting", "#14B8A6", "#0F766E", "time", 2, version="1.5.0", highlights=["Monthly Gantt", "Invoice Basis send", "Five-stage lifecycle"], usage_label="Core · 26 teams"),
    _module_seed("resources", "Resource Capacity", "Skills, allocation heatmaps, capacity, and time off in one view.", "Balance demand against real capacity with skills directory data, allocation heatmaps, absence planning, actuals, and conflict indicators.", "module_resources", "#6366F1", "#4338CA", "resources", 3, highlights=["Skills matrix", "Capacity heatmap", "Time off"], usage_label="Core · 9 teams"),
    _module_seed("gates_readiness", "Milestone Gates & Readiness", "Evidence-based quality gates with transparent MRF scoring.", "Prepare gate reviews from live deliverables and evidence, expose unverified completion, and calculate consistent Milestone Readiness Framework scores.", "module_gates_readiness", "#0EA5E9", "#0369A1", "gates", 4, highlights=["Gate readiness", "Evidence checks", "MRF scoring"], usage_label="Core · 6 teams"),
    _module_seed("raid_decisions", "RAID & Decisions Ledger", "Program risks, issues, assumptions, and dependencies with clear ownership.", "Keep program threats and dependencies visible with severity, movement, ownership, and mitigation status grounded in the live RAID register.", "module_raid_decisions", "#F59E0B", "#D97706", "raid", 5, highlights=["RAID ledger", "Severity and movement", "Ownership"], usage_label="Core · 15 teams"),
    _module_seed("expenses", "Expenses Tracker", "Project expense capture with categories and invoice-ready detail.", "Record project expenses with dates, categories, amounts, and descriptions so delivery teams can review spending and support invoice appendices.", "module_expenses", "#10B981", "#047857", "expenses", 6, highlights=["Expense capture", "Invoice appendix", "Project categories"], usage_label="Core · 7 teams"),
    _module_seed("sap_sync", "SAP PS / S/4HANA Sync", "Optional WBS crosswalk, CATS staging, and actuals synchronization pack.", "A separately licensed integration pack for organizations preparing SAP PS structures, CATS time staging, and actuals reconciliation. Purchase enables the pack; connection setup remains an administrative integration task.", "module_sap_sync", "#475569", "#1E293B", "", 7, category="Integrations", availability="available", enabled=0, version="0.9.0", price_cents=2900, billing_cycle="monthly", owned=0, app_size_label="Cloud", usage_label="Add-on · Integration", highlights=["WBS crosswalk", "CATS staging", "Actuals sync"]),
    _module_seed("invoicing", "Invoicing & Billing", "Optional T&M and milestone invoicing automation pack.", "A premium billing pack for time-and-material and milestone invoice preparation. The preview package can be purchased for early access, but it does not advertise a live Hub destination until its workspace is available.", "module_invoicing", "#E09F87", "#B76E79", "", 8, category="Integrations", availability="preview", enabled=0, version="0.5.0", price_cents=4900, billing_cycle="one_time", owned=0, app_size_label="Cloud", usage_label="Add-on · Preview", highlights=["T&M invoicing", "Milestone billing", "PDF packs"]),
    _module_seed("decisions", "Decisions", "A focused decision register with owners, due dates, and outcomes.", "Document what must be decided, who owns the outcome, when it is needed, and the final decision with a complete audit trail.", "module_decisions", "#8B5CF6", "#6D28D9", "ledger", 9, highlights=["Decision ownership", "Needed-by dates", "Outcome history"], usage_label="Core · 11 teams"),
    _module_seed("risks", "Risks", "A dedicated risk register for severity, mitigation, and movement.", "Capture and prioritize program risks with clear severity, mitigation state, ownership, and trend movement.", "module_risks", "#F43F5E", "#BE123C", "raid", 10, highlights=["Risk severity", "Mitigation status", "Trend movement"], usage_label="Core · 15 teams"),
    _module_seed("gantt", "Gantt Chart", "A visual time-reporting Gantt for periods and logged hours.", "Open the time reporting workspace directly on its color-coded horizontal Gantt bars and current-month-first period history.", "module_gantt", "#06B6D4", "#0E7490", "time", 11, highlights=["Horizontal Gantt bars", "Current month first", "Live logged hours"], usage_label="Core · 26 teams"),
    _module_seed("kanban", "Kanban", "Program delivery flow across configurable Kanban columns.", "Move deliverables through the program workflow with WIP limits, ownership, status reasons, and live project context.", "module_kanban", "#3B82F6", "#1D4ED8", "program", 12, highlights=["Configurable columns", "WIP limits", "Delivery flow"], usage_label="Core · 18 teams"),
    _module_seed("timereport", "Time Reporting", "Direct access to personal periods, approvals, and time entries.", "Open the live time reporting workspace to create periods, enter hours, track approvals, and review current-month-first history.", "module_timereport", "#2DD4BF", "#0F766E", "time", 13, highlights=["Personal periods", "Approval tracking", "Time entries"], usage_label="Core · 26 teams"),
    _module_seed("agents", "AI Agents", "The complete Implex AI Fabric catalog with trust boundaries and live runners.", "Browse every canonical Implex agent, inspect its purpose and explicit boundaries, and run enabled agents against live Hub context or the offline engine.", "module_agents", "#A855F7", "#7C3AED", "app_store", 14, highlights=["38 canonical agents", "Trust boundaries", "Live Run Agent console"], usage_label="AI Fabric · 38 agents", app_size_label="AI Catalog"),
    _module_seed("allocation", "Resource Allocation Grid", "A direct route into allocation, capacity, and conflict analysis.", "Open the resource workspace to inspect allocations, capacity trends, time off, and resourcing conflicts.", "module_allocation", "#818CF8", "#4F46E5", "resources", 15, highlights=["Allocation grid", "Capacity trends", "Conflict indicators"], usage_label="Core · 9 teams"),
    _module_seed("bookkeeping", "Bookkeeping Integration", "Optional bookkeeping export and reconciliation pack.", "A separately licensed bookkeeping pack for structured export and reconciliation workflows. It has no live Hub route until an institution-specific connection is configured.", "module_bookkeeping", "#F59E0B", "#B45309", "", 16, category="Integrations", availability="available", enabled=0, price_cents=1900, billing_cycle="monthly", owned=0, app_size_label="Cloud", usage_label="Add-on · Finance", highlights=["Structured exports", "Reconciliation", "Audit references"]),
    _module_seed("consolidation", "Consolidation", "Optional cross-program consolidation and reporting pack.", "A premium consolidation pack for combining approved program measures into executive reporting packs. Purchase records access but does not fabricate an unavailable workspace route.", "module_consolidation", "#64748B", "#334155", "", 17, category="Integrations", availability="available", enabled=0, price_cents=3900, billing_cycle="monthly", owned=0, app_size_label="Cloud", usage_label="Add-on · Executive", highlights=["Cross-program totals", "Executive packs", "Approved measures"]),
    _module_seed("projaccounting", "Project Accounting", "Optional project accounting and cost reconciliation pack.", "An optional project accounting pack for cost reconciliation and finance reporting. Get includes the pack immediately; its detail page explains access clearly while no live route is advertised.", "module_projaccounting", "#84CC16", "#4D7C0F", "", 18, category="Integrations", availability="available", enabled=0, price_cents=0, billing_cycle="included", owned=0, app_size_label="Cloud", usage_label="Add-on · Finance", highlights=["Cost reconciliation", "Finance reporting", "Project actuals"]),
    _module_seed("hub_files", "Hub Files", "A safe catalog of Hub-generated exports, reports, and backups.", "Review filenames, sizes, and modified timestamps for files written to the configured Hub export directory. The view lists metadata only and never exposes file contents or credentials.", "module_hub_files", "#0EA5E9", "#1D4ED8", "files", 19, version="1.0.0", highlights=["Export catalog", "Size and timestamps", "Metadata-only safety"], usage_label="Core · Local storage", app_size_label="Hub App"),
]
AGENTS_SEED = [
    ("Program Pulse", "program_intelligence", "Program Intelligence", "Phase 1", "R1", 1, "Live program-health heartbeat from registers, RAID & plan.", "Program board & PMO", "Current health, trends and risks?", "One-screen health summary with live RAG drivers.", "Never decides or publishes unconfirmed status.", "Registers, RAID and plan current", "Dashboard health strip", "pulse", "#2563EB", "#1E40AF", 1),
    ("Decision Extractor", "program_intelligence", "Program Intelligence", "Phase 1", "R2", 0, "Drafts Decision Register entries from forums.", "Decision secretary", "Any decisions in recent meetings?", "Draft register entries for review.", "Never logs unconfirmed decisions.", "Meeting transcripts available", "Decision register drafts", "pencil", "#2563EB", "#1E40AF", 1),
    ("Meeting Minutes Agent", "program_intelligence", "Program Intelligence", "Phase 1", "R2", 0, "Uniform program minutes with decisions, actions & risks.", "Meeting chairs", "Draft minutes for this meeting", "Structured minutes doc.", "Chair edits before register feed.", "Transcript or notes", "Minutes doc", "file-text", "#2563EB", "#1E40AF", 1),
    ("RAID Extractor", "program_intelligence", "Program Intelligence", "Phase 1", "R2", 0, "Sweeps meetings/channels for unlogged RAID items.", "PMO", "Find unlogged RAID items", "Draft RAID entries.", "Owner must accept every entry.", "Meeting/channel logs", "RAID drafts", "alert", "#2563EB", "#1E40AF", 1),
    ("Hypercare Ticket Intelligence", "program_intelligence", "Program Intelligence", "Phase 2", "R6", 0, "Clusters hypercare tickets, spots trend defects & drafts KB articles.", "Hypercare leads", "What are ticket trends?", "Clusters + KB drafts.", "Never closes tickets.", "Ticket system feed", "Trend report + KB drafts", "lifebuoy", "#2563EB", "#1E40AF", 0),
    ("Document Finder", "knowledge", "Knowledge Management", "Phase 1", "R1", 1, "Plain-language search across deliverable libraries with owner & status.", "Anyone in program", "Where is X?", "Ranked docs with owner & status.", "Respects permissions.", "Doc library indexed", "Search results", "search", "#0EA5E9", "#0369A1", 1),
    ("Playbook Q&A", "knowledge", "Knowledge Management", "Phase 1", "R1", 0, "Source-cited answers from Implex playbooks.", "Delivery teams", "How do we do X per playbook?", "Cited answers.", "Never invents processes when silent.", "Playbooks published", "Cited answers", "book", "#0EA5E9", "#0369A1", 1),
    ("Metadata Structurer", "knowledge", "Knowledge Management", "Phase 1", "R1", 0, "Applies tags, folders, naming & version metadata.", "Doc owners", "Normalize metadata for these files", "Tagged/renamed set.", "Never overwrites owner-set values.", "Naming standard", "Metadata applied", "tags", "#0EA5E9", "#0369A1", 1),
    ("Onboarding Navigator", "knowledge", "Knowledge Management", "Phase 1", "R1", 0, "Self-serve role, workstream & week-one orientation.", "New joiners", "What should I do in week one?", "Personal onboarding path.", "Never replaces human welcome.", "Role & workstream set", "Onboarding checklist", "compass", "#0EA5E9", "#0369A1", 1),
    ("Kit Feedback Loop", "knowledge", "Knowledge Management", "Phase 2", "R6", 0, "Mines wave tickets & defects into kit-change drafts.", "Template PM", "What should change in the kit?", "Change drafts.", "Template PM & Design Authority decide.", "Wave tickets available", "Kit change drafts", "refresh", "#0EA5E9", "#0369A1", 0),
    ("Delivery Navigator", "delivery", "Delivery Acceleration", "Phase 1", "R3", 1, "Structured design/build drafts in program templates.", "Solution architects", "Draft design for feature X", "Template-structured draft.", "Solution Architect approves.", "Requirements logged", "Design draft", "drafting", "#6366F1", "#4338CA", 1),
    ("Defect Triage", "delivery", "Delivery Acceleration", "Phase 1", "R3", 0, "Pre-validates, prioritizes & routes SIT/UAT/hypercare defects.", "Test leads", "Triage these defects", "Validated, prioritized queue.", "Never closes or overrules priority.", "Defect list", "Triage queue", "bug", "#6366F1", "#4338CA", 1),
    ("Test Case Generator", "delivery", "Delivery Acceleration", "Phase 2", "R4", 0, "Drafts unit/SIT/UAT scripts tagged to requirements.", "QA engineers", "Draft tests for requirement R", "Tagged test scripts.", "Never approves scope/coverage.", "Requirements available", "Test drafts", "check-square", "#6366F1", "#4338CA", 0),
    ("Data Quality Sentinel", "delivery", "Delivery Acceleration", "Phase 2", "R4", 0, "Profiles source data against cleansing rules before mock loads.", "Data migration leads", "Is this source data clean enough?", "Profile report + rule hits.", "Never edits source data.", "Cleansing rules defined", "DQ report", "shield", "#6366F1", "#4338CA", 0),
    ("Cutover Command Center", "delivery", "Delivery Acceleration", "Phase 2", "R6", 0, "Live cutover board of tasks, blockers & timings.", "Cutover managers", "Cutover status right now", "Live board.", "Never makes go/no-go calls.", "Cutover plan loaded", "Cutover board", "rocket", "#6366F1", "#4338CA", 0),
    ("Change Navigator", "change", "Change & Adoption", "Phase 2", "R5", 1, "Grounded OCM, comms & training drafts.", "Change leads", "Draft OCM plan for wave 2", "OCM draft.", "Change Lead approves/sends.", "Impact model available", "OCM draft", "users", "#A855F7", "#7C3AED", 0),
    ("Change Impact Modeler", "change", "Change & Adoption", "Phase 2", "R5", 0, "Predicts impact per role, site & wave.", "Change analysts", "Impact of this change?", "Impact matrix.", "Never self-validates or sets strategy.", "Org & wave data", "Impact matrix", "bar-chart", "#A855F7", "#7C3AED", 0),
    ("Training Personalization", "change", "Change & Adoption", "Phase 2", "R5", 0, "Per-person training paths from role & LMS.", "L&D", "Training path for this person", "Personal path.", "Never marks trained.", "LMS + role data", "Training path", "graduation-cap", "#A855F7", "#7C3AED", 0),
    ("Adoption Sentiment Analyzer", "change", "Change & Adoption", "Phase 2", "R5", 0, "Surfaces process adoption friction from surveys & tickets.", "PMO", "Where is adoption friction?", "Friction report (anonymized).", "Never identifies individuals.", "Survey/ticket data", "Sentiment report", "smile", "#A855F7", "#7C3AED", 0),
    ("Communications Drafter", "change", "Change & Adoption", "Phase 2", "R5", 0, "Drafts stakeholder-segment rollout comms.", "Comms team", "Draft rollout comms for segment X", "Comms draft.", "Never sends messages.", "Segments defined", "Comms draft", "mail", "#A855F7", "#7C3AED", 0),
    ("Courseware Localization", "change", "Change & Adoption", "Phase 2", "R5", 0, "Country courseware variants inside boundary.", "Local L&D", "Localize course for country X", "Country variant.", "Never alters global core.", "Global core course", "Localized course", "globe", "#A855F7", "#7C3AED", 0),
    ("Programme One Template", "template", "Template Governance", "Phase 1", "R3", 1, "Answers decided capabilities, processes, requirements & reuse.", "All delivery", "Is X in the template?", "Decided answer with source.", "Never decides new scope.", "Template current", "Template answers", "award", "#0F766E", "#115E59", 1),
    ("SAP Best Practice Solution", "template", "Template Governance", "Phase 1", "R3", 0, "Triage business demands with ranked SAP options & business case.", "Solution architects", "Best SAP option for demand X?", "Ranked options.", "Writes NOT EVIDENCED if unproven.", "Demand documented", "Options ranking", "layers", "#0F766E", "#115E59", 1),
    ("Localization Requirements", "template", "Template Governance", "Phase 2", "R6", 0, "Country statutory/tax/regulatory lookup.", "Local PMs", "Statutory requirements for country X", "Lookup summary.", "Never gives legal advice.", "Country selected", "Regulatory summary", "scale", "#0F766E", "#115E59", 0),
    ("Template Governance Enforcement", "template", "Template Governance", "Phase 2", "R6", 0, "Naming, metadata, traceability & drift alerts.", "Design Authority", "Any template drift?", "Drift alerts.", "Design Authority rules.", "Template baseline set", "Drift report", "sliders", "#0F766E", "#115E59", 0),
]


AGENTS_SEED += [
    ("Structural Rating Engine", "structural_rating", "Milestone Hub", "Component", "MH", 1, "Objective milestone readiness from deliverables, tests & dependencies.", "Gate chairs & PMO", "How ready is this gate?", "Readiness % with drivers.", "Advisory rating only; Gate Chair decides.", "Deliverables & RAID current", "Readiness score", "gauge", "#0284C7", "#1D4ED8", 1),
    ("Gate Pack Assembler", "gate_pack", "Milestone Hub", "Component", "MH", 0, "Compiles PSG gate packs with source citations.", "Gate chairs", "Build the gate pack", "Cited pack draft.", "Never approves the pack.", "Registers current", "Gate pack draft", "folder", "#0284C7", "#1D4ED8", 1),
    ("Criteria & Evidence Checker", "criteria_checker", "Milestone Hub", "Component", "MH", 0, "Flags unevidenced completions as Unverified.", "Quality leads", "Any unevidenced greens?", "Unverified list.", "Makes missing evidence visible only.", "Deliverables marked done", "Unverified flags", "check-circle", "#0284C7", "#1D4ED8", 1),
    ("Slippage Trend Analyst", "slippage", "Milestone Hub", "Component", "MH", 0, "Flags 7+ day forecast slippage early.", "PMO", "Where are we slipping?", "Slippage list.", "Never assigns blame or overwrites forecasts.", "Snapshots history", "Slippage report", "trending-down", "#0284C7", "#1D4ED8", 1),
    ("Register Hygiene Auditor", "hygiene", "Milestone Hub", "Component", "MH", 0, "Flags missing criteria/owners/forecasts & stale updates.", "PMO", "Audit the registers", "Hygiene findings.", "Never edits registers directly.", "Registers current", "Audit report", "search-check", "#0284C7", "#1D4ED8", 1),
    ("Process Insight Analyst", "process_insights", "Explore Compression", "Component", "XC", 0, "Ranks Signavio processes by variants, volume & cost.", "Process owners", "Which processes first?", "Ranked process list.", "Global Process Owner confirms priority.", "Signavio export", "Priority list", "bar-chart", "#D97706", "#B45309", 0),
    ("Best-Practice Blueprint Agent", "bp_blueprint", "Explore Compression", "Component", "XC", 0, "Pre-blueprints SAP BP scope, deltas & dispositions.", "Solution architects", "Blueprint BP scope for this demand", "Blueprint draft.", "Never marks adopted without GPO sign-off.", "Demand + BP catalog", "Blueprint draft", "layout", "#D97706", "#B45309", 0),
    ("Cloud ALM Bridge", "cloud_alm", "Explore Compression", "Component", "XC", 0, "Syncs requirements & traceability with SAP Cloud ALM.", "Solution architects", "Sync confirmed reqs to Cloud ALM", "Sync summary.", "Never writes without SA approval.", "SA-approved items", "Sync log", "cloud", "#D97706", "#B45309", 0),
    ("Workshop Scribe", "workshop_scribe", "Wave Accelerator", "Component", "WA", 0, "Captures wave gap dispositions live.", "Workshop chairs", "Record dispositions for this workshop", "Disposition log.", "Chair confirms every disposition.", "Workshop running", "Disposition log", "pencil", "#0D9488", "#0F766E", 0),
    ("Migration Analyst & Load Watch", "migration_analyst", "Wave Accelerator", "Component", "WA", 0, "Drafts country delta mappings & clusters mock-load errors.", "Migration leads", "Map K-003 deltas for country X", "Delta mapping draft.", "Never accepts mappings or edits data.", "K-003 present", "Delta drafts", "database", "#0D9488", "#0F766E", 0),
    ("Role Mapping Agent", "role_mapping", "Wave Accelerator", "Component", "WA", 0, "Derives country role mappings from K-002.", "Security & rollout", "Role mapping for country X", "Mapping draft.", "Never approves or provisions access.", "K-002 workbook", "Mapping draft", "users", "#0D9488", "#0F766E", 0),
    ("SoD Sentinel", "sod_sentinel", "Wave Accelerator", "Component", "WA", 0, "Flags SoD conflicts before provisioning.", "Security Lead", "Any SoD conflicts in this set?", "Conflict list.", "Security Lead dispositions conflicts.", "Role set defined", "SoD report", "shield-alert", "#0D9488", "#0F766E", 0),
    ("Kit Version Guardian", "kit_guardian", "Wave Accelerator", "Component", "WA", 0, "Checks K-series kit version compliance & re-authoring.", "Rollout Lead", "Is this wave kit compliant?", "Compliance report.", "Rollout Lead rules on exceptions.", "Kit baseline", "Compliance report", "package", "#0D9488", "#0F766E", 0),
]


STORE_PHOTO_POOL = [
    "/images/app-store/office-conference.jpg",
    "/images/app-store/office-corridor.jpg",
    "/images/app-store/office-lounge.jpg",
    "/images/app-store/office-collaboration.jpg",
    "/images/app-store/office-architecture.jpg",
    "/images/app-store/office-campus.jpg",
]


STORE_LIVE_VIEWS = {"home", "program", "projects", "work", "gates", "ledger", "raid", "time", "resources", "status_reports", "project_dashboard", "roadmap", "app_store", "expenses", "readiness", "settings", "files"}


UNSPLASH = {
    "nordic": ["photo-1506905925346-21bda4d32df4", "photo-1470770841072-f978cf4d019e", "photo-1441974231531-c6227db76b6e", "photo-1472214103451-9374bd1c798e", "photo-1501785888041-af3ef285b470", "photo-1476514525535-07fb3b4ae5f1"],
    "coastal": ["photo-1507525428034-b723cf961d3e", "photo-1519046904884-53103b34b206", "photo-1505142468610-359e7d316be0", "photo-1502680390469-be75c86b636f"],
    "mountains": ["photo-1464822759023-fed622ff2c3b", "photo-1454496522488-7a8e488e8606", "photo-1486870591958-9b9d0d1dda99", "photo-1458668383970-8ddd3927deed"],
    "architecture": ["photo-1487958449943-2429e8be8625", "photo-1449157291145-7efd050a4d0e", "photo-1486718448742-163732cd1544", "photo-1493397212122-2b85dda8106b"],
    "minimal": ["photo-1494438639946-1ebd1d20bf85", "photo-1493723843671-1d655e66ac1c", "photo-1518005020951-eccb494ad742", "photo-1524758631624-e2822e304c36"],
}
UNSPLASH_PHOTOGRAPHERS = {"photo-1506905925346-21bda4d32df4": "Zetong Li", "photo-1470770841072-f978cf4d019e": "eberhard grossgasteiger", "photo-1441974231531-c6227db76b6e": "Casey Horner", "photo-1507525428034-b723cf961d3e": "Sean O.", "photo-1464822759023-fed622ff2c3b": "Rohit Tandon", "photo-1487958449943-2429e8be8625": "Joel Filipe", "photo-1494438639946-1ebd1d20bf85": "Annie Spratt"}

def _daily_unsplash(cfg, category):
    import datetime as _dt
    photos = UNSPLASH.get(category, UNSPLASH["nordic"])
    today = _dt.date.today()
    idx = (today.toordinal() + (cfg.get("unsplash_pinned_index") or 0)) % len(photos)
    pid = photos[idx]
    return {"url": f"https://images.unsplash.com/{pid}?auto=format&fit=crop&w=1920&q=85", "photographer": UNSPLASH_PHOTOGRAPHERS.get(pid, "Unsplash"), "category": category, "date_key": today.isoformat(), "id": pid}

DEFAULT_DASHBOARD_CFG = {"show_welcome_hero": True, "welcome_message": "", "unsplash_enabled": True, "unsplash_daily_rotate": True, "unsplash_category": "nordic", "unsplash_pinned_index": 0, "unsplash_custom_url": "", "widgets": [
    {"id": "hub_chat", "visible": True}, {"id": "kpis", "visible": True}, {"id": "program_phases", "visible": True}, {"id": "burndown", "visible": True}, {"id": "projects_overview", "visible": True}, {"id": "project_status", "visible": True}, {"id": "risk_summary", "visible": True}, {"id": "by_workstream", "visible": True}]}


def merged_dashboard_config(value):
    supplied = json_object(value, {})
    merged = {**DEFAULT_DASHBOARD_CFG, **supplied}
    defaults = {w["id"]: w for w in DEFAULT_DASHBOARD_CFG["widgets"]}
    requested = supplied.get("widgets") if isinstance(supplied.get("widgets"), list) else []
    widgets = []
    seen = set()
    for item in requested:
        if not isinstance(item, dict) or item.get("id") not in defaults or item["id"] in seen:
            continue
        widget_id = item["id"]
        widgets.append({**defaults[widget_id], **item})
        seen.add(widget_id)
    widgets.extend(w for w in DEFAULT_DASHBOARD_CFG["widgets"] if w["id"] not in seen)
    merged["widgets"] = widgets
    return merged


def _industry_items(db, include_inactive=False):
    where = "" if include_inactive else "WHERE i.active=1"
    return rows(db.execute(f"""SELECT i.id, i.name, i.sort_order, i.active, COUNT(c.id) AS usage_count
        FROM industries i
        LEFT JOIN customers c ON c.industry COLLATE NOCASE = i.name COLLATE NOCASE
        {where}
        GROUP BY i.id, i.name, i.sort_order, i.active
        ORDER BY i.sort_order ASC, i.name ASC"""))


def _role_user_types(db):
    return [row[0] for row in db.execute("SELECT user_type FROM role_menu_configs ORDER BY rowid")]


def _unique_menu_items(items):
    unique = []
    seen = set()
    for item in items:
        item_id = item.get("id") if isinstance(item, dict) else None
        if not item_id or item_id in seen:
            continue
        seen.add(item_id)
        unique.append(item)
    return unique


def _role_menus(db, user_type):
    role = db.execute("SELECT * FROM role_menu_configs WHERE user_type=?", (user_type,)).fetchone()
    if not role:
        raise ValueError("invalid user_type")
    stored = {
        "sidebar": {item["id"]: item for item in _unique_menu_items(json_object(role["sidebar_items_json"], []))},
        "settings": {item["id"]: item for item in _unique_menu_items(json_object(role["settings_submenus_json"], []))},
    }

    def merged(table, kind):
        catalog = _unique_menu_items(rows(db.execute(f"SELECT * FROM {table} ORDER BY position, id")))
        combined = []
        for meta in catalog:
            state = stored[kind].get(meta["id"], {})
            item = dict(meta)
            item["visible"] = bool(state.get("visible", False))
            item["position"] = state.get("position", meta["position"])
            if kind == "sidebar":
                item["pinned"] = bool(state.get("pinned", meta["default_pinned"]))
            else:
                item["group"] = meta["group_name"]
                item["sub"] = meta["subtitle"]
            combined.append((int(item["position"]), meta["position"], item))
        return [item for _, _, item in sorted(combined, key=lambda value: (value[0], value[1]))]

    return merged("nav_catalog", "sidebar"), merged("settings_catalog", "settings")


def _normalize_role_items(db, raw_items, kind):
    table = "nav_catalog" if kind == "sidebar" else "settings_catalog"
    catalog = _unique_menu_items(rows(db.execute(f"SELECT * FROM {table} ORDER BY position, id")))
    catalog_by_id = {item["id"]: item for item in catalog}
    stored = {}
    ordered_ids = []
    for item in raw_items:
        if not isinstance(item, dict):
            continue
        item_id = item.get("id")
        if item_id in catalog_by_id and item_id not in stored:
            stored[item_id] = item
            ordered_ids.append(item_id)
    ordered_ids.extend(item["id"] for item in catalog if item["id"] not in stored)
    normalized = []
    for position, item_id in enumerate(ordered_ids):
        previous = stored.get(item_id)
        item = {"id": item_id, "visible": bool(previous.get("visible", True)) if previous else False, "position": position}
        if kind == "sidebar":
            item["pinned"] = bool(previous.get("pinned", False)) if previous else False
        normalized.append(item)
    if kind == "sidebar":
        home = next((item for item in normalized if item["id"] == "home"), None)
        if home and not home["visible"]:
            home["visible"] = True
            home["pinned"] = True
            normalized.remove(home)
            normalized.insert(0, home)
            for position, item in enumerate(normalized):
                item["position"] = position
    return normalized

def _store_gradient(index):
    return "#60A5FA", "#1E40AF"


def _store_cover(index, title, description):
    pool_size = len(STORE_PHOTO_POOL)
    photo_url = STORE_PHOTO_POOL[index % pool_size]
    slide_indexes = (index % pool_size, (index + 1) % pool_size, (index + 2) % pool_size)
    slide_titles = (title + " overview", "Grounded workflow", "Trust & control")
    screenshots = []
    for slide_index, slide_title in zip(slide_indexes, slide_titles):
        screenshots.append({
            "title": slide_title,
            "image_url": STORE_PHOTO_POOL[slide_index],
            "caption": description,
        })
    return {
        "cover_image_url": photo_url,
        "cover_credit_name": "Unsplash",
        "cover_credit_url": "https://unsplash.com/license",
        "screenshots_json": json.dumps(screenshots),
    }


def _agent_slug(name):
    return re.sub(r"[^a-z0-9]+", "_", name.lower()).strip("_")


def _agent_store_metadata(index, agent):
    name, slug, group, phase, rel, anchor, tagline, who, ask, get, boundary, pre, changes, icon, af, at, en = agent
    agent_slug = _agent_slug(name)
    accent_from, accent_to = _store_gradient(index + len(MODULES_SEED))
    metadata = {
        "name": name, "slug": agent_slug, "layer": "Implex AI Fabric", "fabric_group": group,
        "phase": phase, "release_tag": rel, "is_anchor": anchor, "tagline": tagline,
        "description": tagline,
        "long_description": f"{tagline} Built for {who}. Ask: {ask} You receive: {get} {boundary}",
        "who_for": who, "what_you_ask": ask, "what_you_get": get,
        "boundary_not_do": boundary, "preconditions": pre, "what_changes": changes,
        "icon_key": "agent_" + agent_slug, "accent_from": accent_from, "accent_to": accent_to,
        "enabled": en, "role": "Implex AI Fabric", "owner": "Implex",
        "publisher": "Implex AI Fabric", "price_cents": 0, "billing_cycle": "included", "owned": 1,
        "rating": round(4.6 + (index % 4) * 0.1, 1), "rating_count": 30 + index * 3,
        "usage_label": f"{group} · {8 + index % 9} teams", "app_size_label": "AI Agent",
        "whats_new": f"{rel} trust boundaries and live Hub grounding refreshed.",
    }
    metadata.update(_store_cover(index + len(MODULES_SEED), name, tagline))
    return metadata


def _write_store_metadata(db, table, key, metadata, columns, initialize_ownership):
    row = db.execute(f"SELECT enabled, owned FROM {table} WHERE {key}=?", (metadata[key],)).fetchone()
    values = dict(metadata)
    values["enabled"] = row["enabled"] if row else metadata["enabled"]
    values["owned"] = metadata["owned"] if initialize_ownership or not row else row["owned"]
    if row:
        update_columns = [column for column in columns if column != key]
        db.execute(f"UPDATE {table} SET {', '.join(column + '=?' for column in update_columns)} WHERE {key}=?",
                   [values.get(column, "") for column in update_columns] + [metadata[key]])
    else:
        db.execute(f"INSERT INTO {table} ({', '.join(columns)}) VALUES ({', '.join('?' for _ in columns)})",
                   [values.get(column, "") for column in columns])


def seed_appstore(db, initialize_ownership=False):
    module_columns = ["name", "id", "label", "tagline", "description", "long_description", "category", "icon_key", "accent_from", "accent_to", "featured", "availability", "enabled", "version", "route_view", "highlights_json", "sort_order", "cover_image_url", "cover_credit_name", "cover_credit_url", "screenshots_json", "publisher", "price_cents", "billing_cycle", "owned", "rating", "rating_count", "usage_label", "app_size_label", "whats_new"]
    for index, module in enumerate(MODULES_SEED):
        metadata = dict(module)
        metadata["accent_from"], metadata["accent_to"] = _store_gradient(index)
        metadata["name"] = module["id"]
        metadata["highlights_json"] = json.dumps(module["highlights"])
        metadata["publisher"] = "The Hub"
        metadata.update(_store_cover(index, module["label"], module["description"]))
        _write_store_metadata(db, "app_modules", "name", metadata, module_columns, initialize_ownership)
    agent_columns = ["name", "slug", "layer", "fabric_group", "phase", "release_tag", "is_anchor", "tagline", "description", "long_description", "who_for", "what_you_ask", "what_you_get", "boundary_not_do", "preconditions", "what_changes", "icon_key", "accent_from", "accent_to", "enabled", "role", "owner", "cover_image_url", "cover_credit_name", "cover_credit_url", "screenshots_json", "publisher", "price_cents", "billing_cycle", "owned", "rating", "rating_count", "usage_label", "app_size_label", "whats_new"]
    for index, agent in enumerate(AGENTS_SEED):
        metadata = _agent_store_metadata(index, agent)
        _write_store_metadata(db, "ai_agents", "name", metadata, agent_columns, initialize_ownership)
    db.commit()


def _store_item(row, kind):
    row = dict(row)
    item = dict(row)
    item["kind"] = kind
    item["id"] = row["name"] if kind == "module" else (row["slug"] or row["name"])
    item["label"] = row["label"] if kind == "module" else row["name"]
    item["description"] = row.get("description") or row.get("tagline") or ""
    item["long_description"] = row.get("long_description") or item["description"]
    item["screenshots"] = json_object(row.get("screenshots_json"), [])
    item["owned"] = int(row.get("owned", 1))
    item["enabled"] = int(row.get("enabled", 0))
    item["price_cents"] = int(row.get("price_cents", 0))
    if kind == "module":
        item["highlights"] = json_object(row.get("highlights_json"), [])
        item["route_view"] = row.get("route_view") or ""
        item["openable"] = item["route_view"] in STORE_LIVE_VIEWS
        item["version"] = row.get("version") or "1.0.0"
    else:
        item["highlights"] = [row.get("what_you_get", ""), row.get("what_changes", ""), "Preconditions: " + row.get("preconditions", "")]
        item["route_view"] = ""
        item["openable"] = bool(item["enabled"] and item["owned"])
        item["version"] = row.get("release_tag") or "1.0"
    return item


def _find_store_item(db, kind, item_id):
    if kind == "module":
        row = db.execute("SELECT * FROM app_modules WHERE name=? OR id=?", (item_id, item_id)).fetchone()
    elif kind == "agent":
        row = db.execute("SELECT * FROM ai_agents WHERE name=? OR slug=?", (item_id, item_id)).fetchone()
    else:
        raise ValueError("kind must be module or agent")
    return _store_item(row, kind) if row else None


def _sync_module_menu_state(db, module_name, route_view, enabled):
    catalog = {row["id"]: row["requires_module"] for row in db.execute("SELECT id, requires_module FROM nav_catalog")}
    for role in db.execute("SELECT user_type, sidebar_items_json FROM role_menu_configs").fetchall():
        items = json_object(role["sidebar_items_json"], [])
        changed = False
        for item in items:
            if not isinstance(item, dict) or item.get("id") == "app_store":
                continue
            if item.get("id") == route_view or catalog.get(item.get("id")) == module_name:
                item["visible"] = bool(enabled)
                if not enabled:
                    item["pinned"] = False
                changed = True
        if changed:
            db.execute("UPDATE role_menu_configs SET sidebar_items_json=?, updated_at=datetime('now') WHERE user_type=?", (json.dumps(items), role["user_type"]))


def _store_seed_cover(kind, item_id):
    if kind == "module":
        for index, module in enumerate(MODULES_SEED):
            if item_id in (module["id"], module["label"]):
                return _store_cover(index, module["label"], module["description"])
    elif kind == "agent":
        for index, agent in enumerate(AGENTS_SEED):
            if item_id in (agent[0], _agent_slug(agent[0])):
                return _store_cover(index + len(MODULES_SEED), agent[0], agent[6])
    return None

def prepopulate_program_roadmap(db, program_id, mode="from_existing"):
    for name, color, mt, pos in TRACK_SEEDS:
        db.execute("INSERT OR IGNORE INTO roadmap_tracks (id, program_id, name, color, default_milestone_type, position) VALUES (?,?,?,?,?,?)", ("TRK-" + program_id + "-" + name.upper(), program_id, name, color, mt, pos))
    for code, dt in RELEASE_SEEDS:
        db.execute("INSERT OR IGNORE INTO roadmap_releases (id, program_id, code, release_date, label) VALUES (?,?,?,?,?)", ("REL-" + program_id + "-" + code, program_id, code, dt, code))
    tracks = {r["name"]: r["id"] for r in db.execute("SELECT * FROM roadmap_tracks WHERE program_id=?", (program_id,))}
    rels = {r["code"]: r["id"] for r in db.execute("SELECT * FROM roadmap_releases WHERE program_id=?", (program_id,))}
    def track_of(name, ptype):
        n = (name + " " + (ptype or "")).lower()
        if any(k in n for k in ("template", "version")): return tracks.get("Template")
        if any(k in n for k in ("cutover", "pilot", "deploy")): return tracks.get("Deployment")
        if any(k in n for k in ("market", "region", "country", "rollout", "europe", "america")): return tracks.get("Markets")
        if any(k in n for k in ("dist", "logis", "migrat", "train", "test")): return tracks.get("Distribution")
        if any(k in n for k in ("factory", "plant", "mfg", "gallin", "china", "manufact")): return tracks.get("Manufacturing")
        return tracks.get("Deployment")
    projs = rows(db.execute("SELECT * FROM projects WHERE program_id=?", (program_id,)))
    for p in projs:
        t = track_of(p["name"], p.get("project_type"))
        if t and not p.get("roadmap_track_id"):
            db.execute("UPDATE projects SET roadmap_track_id=? WHERE id=?", (t, p["id"]))
    db.commit()
    return {"tracks": len(tracks), "releases": len(rels), "projects": len(projs)}


def _sync_project_entity_scope(db, project_id, entity_id):
    db.execute("DELETE FROM project_entities WHERE project_id=?", (project_id,))
    if entity_id:
        db.execute("INSERT INTO project_entities (project_id, entity_id, is_primary, created_at) VALUES (?,?,1,datetime('now'))", (project_id, entity_id))


def _roadmap_scope_map(db):
    scopes = {}
    for row in db.execute("SELECT pe.project_id, e.id, e.name, pe.is_primary FROM project_entities pe JOIN entities e ON e.id=pe.entity_id ORDER BY pe.project_id, pe.is_primary DESC, e.name"):
        scopes.setdefault(row["project_id"], []).append({"id": row["id"], "name": row["name"], "is_primary": row["is_primary"]})
    return scopes


def _attach_roadmap_entity_scope(project, entity_names, scope_map):
    scopes = [dict(scope) for scope in scope_map.get(project.get("id"), [])]
    entity_id = project.get("entity_id")
    if entity_id and not any(scope["id"] == entity_id for scope in scopes):
        scopes.insert(0, {"id": entity_id, "name": entity_names.get(entity_id, ""), "is_primary": 1})
    project["entity_scopes"] = scopes
    project["entity_name"] = entity_names.get(entity_id, "")


def _roadmap_row_height(row):
    kind = row.get("item_type") or row.get("kind")
    if kind == "wave":
        return 54 + 30 * max(1, len(row.get("projects") or [])) + 16 * min(3, len(row.get("callout_items") or []))
    if kind in ("milestone", "go_live"):
        return 52
    return 44


def _pack_roadmap_layout(db, tracks, items, bars):
    item_ids = {item["id"] for item in items}
    entries = [(item, True) for item in items] + [(bar, False) for bar in bars if bar["id"] not in item_ids]
    by_track = {}
    for entry, is_item in entries:
        by_track.setdefault(entry.get("track_id", ""), []).append((entry, is_item))
    track_layout = {}
    next_top = 36
    for track in tracks:
        lanes = []
        ordered = sorted(by_track.get(track["id"], []), key=lambda pair: (pair[0].get("start_date") or "0000-01-01", pair[0].get("end_date") or pair[0].get("start_date") or "0000-01-01", pair[0]["id"]))
        for entry, is_item in ordered:
            start = entry.get("start_date") or "0000-01-01"
            end = entry.get("end_date") or start
            height = _roadmap_row_height(entry)
            lane_index = next((index for index, lane in enumerate(lanes) if not lane["end"] or start > lane["end"]), None)
            if lane_index is None:
                lane_index = len(lanes)
                lanes.append({"end": "", "height": 0, "entries": []})
            lane = lanes[lane_index]
            lane["end"] = max(lane["end"], end)
            lane["height"] = max(lane["height"], height)
            lane["entries"].append((entry, is_item))
            entry["lane_row"] = lane_index
            entry["row_height"] = height
            if is_item:
                db.execute("UPDATE roadmap_items SET lane_row=? WHERE id=?", (lane_index, entry["id"]))
        cursor = 12
        for lane in lanes:
            for entry, _ in lane["entries"]:
                entry["row_top"] = cursor
            cursor += lane["height"] + 12
        track_height = max(84, cursor + 4)
        track_layout[track["id"]] = {"top": next_top, "height": track_height, "lane_count": len(lanes)}
        next_top += track_height
    db.commit()
    return track_layout, next_top + 28


def _compute_project_hub_rag(db, project_id):
    p = db.execute("SELECT * FROM projects WHERE id=?", (project_id,)).fetchone()
    if not p: return {"rag": "green", "reason": "", "deliverables": [], "raid": []}
    p = dict(p)
    today = date.today().isoformat()
    dels = rows(db.execute("SELECT * FROM deliverables WHERE project_id=? ORDER BY due_date", (project_id,)))
    raid = rows(db.execute("SELECT * FROM raid WHERE status NOT IN ('closed','mitigated','resolved') AND (title LIKE ? OR description LIKE ?)", (f"%{project_id}%", f"%{project_id}%")))
    done_states = ("completed", "accepted", "approved", "verified")
    overdue = [d for d in dels if d["state"] not in done_states and d.get("due_date") and d["due_date"] < today]
    blocked = [d for d in dels if d["state"] == "blocked"]
    unver = [d for d in dels if d["state"] in done_states and not (d.get("evidence_ref") or "")]
    crit = [r for r in raid if r["severity"] in ("very_high", "critical")]
    high = [r for r in raid if r["severity"] == "high"]
    rag, reason = "green", "On track"
    if crit or blocked or len(overdue) >= 2 or p.get("light") == "red":
        rag = "red"; reason = f"{len(crit)} critical risk(s) · {len(blocked)} blocked · {len(overdue)} overdue"
    elif high or len(overdue) == 1 or unver or p.get("light") == "amber":
        rag = "amber"; reason = f"{len(high)} high risk(s) · {len(overdue)} overdue · {len(unver)} unverified"
    dl = [{"id": d["id"], "title": d["title"], "status": d["state"], "due_date": d.get("due_date"), "has_evidence": bool(d.get("evidence_ref")), "rag": "red" if d in overdue or d["state"] == "blocked" else ("green" if d["state"] in done_states else "amber")} for d in dels]
    rl = [{"id": r["id"], "type": r["type"], "title": r["title"], "severity": r["severity"], "status": r["status"], "owner": r.get("owner")} for r in raid]
    return {"rag": rag, "reason": reason, "deliverables": dl, "raid": rl}

def build_program_dashboard(db, rawpath):
    from datetime import date as _date, timedelta as _td
    params = query_params(rawpath)
    def qp(k, d=None): return query_value(params, k, d)
    today = _date.today()
    year = today.year
    d_from = qp("date_from") or f"{year}-01-01"
    d_to = qp("date_to") or f"{year}-12-31"
    tables = {r[0] for r in db.execute("SELECT name FROM sqlite_master WHERE type='table'")}
    program_id = qp("program_id") or ""
    region = qp("region") or ""
    lead = qp("lead") or ""
    phase_id = qp("phase_id") or ""
    dept = qp("department") or ""
    strict = qp("strict_governance", "0") == "1"
    pcols = [r[1] for r in db.execute("PRAGMA table_info(projects)")]
    # projects scoped
    sql = "SELECT p.* FROM projects p"
    args = []
    if "program_projects" in tables and program_id:
        sql += " JOIN program_projects pp ON pp.project_id = p.id AND pp.program_id=?"
        args.append(program_id)
    sql += " WHERE 1=1"
    if region: sql += " AND p.region=?"; args.append(region)
    if lead: sql += " AND p.pm=?"; args.append(lead)
    if dept: sql += " AND p.department=?"; args.append(dept)
    if phase_id: sql += " AND p.program_phase_id=?"; args.append(phase_id)
    projs = rows(db.execute(sql + " ORDER BY p.start_date", args))
    pids = [p["id"] for p in projs]
    # deliverables for these projects
    dels = rows(db.execute("SELECT * FROM deliverables WHERE project_id IN (%s) ORDER BY due_date" % ",".join("?" * len(pids)), pids)) if pids else []
    dcols = [r[1] for r in db.execute("PRAGMA table_info(deliverables)")]
    def dget(d, k): return d.get(k) if k in dcols else None
    total_d = len(dels)
    completed = sum(1 for d in dels if d["state"] in ("completed", "accepted", "approved", "verified"))
    delayed = sum(1 for d in dels if d["state"] not in ("completed", "accepted", "approved", "verified") and d.get("due_date") and d["due_date"] < today.isoformat())
    # risks
    raid = rows(db.execute("SELECT * FROM raid WHERE type='risk'"))
    open_risks = [r for r in raid if r["status"] not in ("closed", "mitigated", "resolved")]
    crit = sum(1 for r in open_risks if r["severity"] in ("very_high", "critical"))
    # phases
    phases = rows(db.execute("SELECT * FROM program_phases ORDER BY position"))
    if not phases:
        phases = [{"id": sp, "name": sp, "position": i} for i, sp in enumerate(sorted({p.get("sap_phase") or "Discover" for p in projs}))]
    gates = rows(db.execute("SELECT * FROM gates ORDER BY scheduled_date"))
    # burndown with snapshots
    snaps = rows(db.execute("SELECT * FROM deliverable_snapshots WHERE program_id IS NULL OR program_id=? ORDER BY snapshot_date", (program_id or "",)))
    db.execute("INSERT OR IGNORE INTO deliverable_snapshots (id, snapshot_date, program_id, total_count, completed_count, remaining_count, unverified_count) VALUES (?,?,?,?,?,?,?)",
               ("SNAP-" + (program_id or "ALL") + "-" + today.isoformat(), today.isoformat(), program_id or None, total_d, completed, total_d - completed, 0))
    db.commit()
    snap_map = {s["snapshot_date"]: s["remaining_count"] for s in snaps}
    snap_map[today.isoformat()] = total_d - completed
    # weekly buckets
    def week_start(d): return d - _td(days=d.weekday())
    a = _date.fromisoformat(d_from); b = _date.fromisoformat(d_to)
    series = []
    cur = week_start(a)
    total_span = max((b - a).days, 1)
    while cur <= b:
        key = cur.isoformat()
        ideal = total_d * max(0, 1 - (cur - a).days / total_span)
        act = snap_map.get(key)
        series.append({"date": key, "label": key[5:], "ideal_remaining": round(ideal, 1), "actual_remaining": act, "is_projected": act is None})
        cur += _td(weeks=1)
    elapsed_w = max((today - a).days / 7, 0)
    velocity = round(completed / elapsed_w, 1) if elapsed_w >= 1 else None
    # status distribution & rag
    def rag_of(p):
        if p.get("status") == "completed": return "completed"
        if p.get("light") == "red": return "delayed"
        if p.get("end_date") and p["end_date"] < today.isoformat() and p.get("status") != "completed": return "delayed"
        return "on_track"
    dist = {"on_track": 0, "at_risk": 0, "delayed": 0, "completed": 0}
    proj_rows = []
    for p in projs:
        rag = rag_of(p)
        if p.get("light") == "amber" and rag == "on_track": rag = "at_risk"
        dist[rag] += 1
        project_deliverables = [d for d in dels if d["project_id"] == p["id"]]
        project_completed = sum(1 for d in project_deliverables if d["state"] in ("completed", "accepted", "approved", "verified"))
        progress_pct = round(project_completed / len(project_deliverables) * 100) if project_deliverables else 0
        proj_rows.append({"id": p["id"], "name": p["name"], "phase_name": p.get("sap_phase"), "lead": p.get("pm"), "department": p.get("department") if "department" in pcols else "", "region": p.get("region") if "region" in pcols else "", "progress_pct": progress_pct, "status": rag})
    # sites
    sites = []
    for p in projs:
        if ("site_lat" in pcols and p.get("site_lat") is not None) or ("site_name" in pcols and p.get("site_name")):
            sites.append({"site_name": p.get("site_name") or p["name"], "region": p.get("region") if "region" in pcols else "", "lat": p.get("site_lat"), "lng": p.get("site_lng"), "status": rag_of(p), "project_ids": [p["id"]]})
    # workstream
    ws = {}
    for p in projs:
        k = (p.get("department") if "department" in pcols else "") or p.get("project_type") or "Unassigned"
        ws.setdefault(k, {"name": k, "deliverable_count": 0, "completed_count": 0})
    for d in dels:
        k = next((p.get("department") or p.get("project_type") or "Unassigned" for p in projs if p["id"] == d["project_id"]), "Unassigned")
        if k in ws:
            ws[k]["deliverable_count"] += 1
            if d["state"] in ("completed", "accepted", "approved", "verified"): ws[k]["completed_count"] += 1
    cfg = {r["key"]: r["value"] for r in db.execute("SELECT key, value FROM app_settings")}
    progs = rows(db.execute("SELECT id, name FROM programs"))
    return {
        "meta": {"as_of": today.isoformat(), "date_from": d_from, "date_to": d_to, "currency": cfg.get("billing_default_currency", "SEK"),
                  "program_name": next((p["name"] for p in progs if p["id"] == program_id), "All Programs") if program_id else "All Programs",
                  "calculated_status": "DELAYED" if dist["delayed"] else ("AT RISK" if dist["at_risk"] or crit else "ON TRACK"),
                  "filter_options": {"programs": [{"id": p["id"], "name": p["name"]} for p in progs],
                                      "regions": sorted({p.get("region") for p in projs if "region" in pcols and p.get("region")}),
                                      "leads": sorted({p.get("pm") for p in projs if p.get("pm")}),
                                      "phases": [{"id": ph["id"], "name": ph["name"]} for ph in phases],
                                      "departments": sorted({p.get("department") for p in projs if "department" in pcols and p.get("department")})},
                  "has_geo_data": any(s["lat"] is not None for s in sites)},
        "kpis": {"total_programs": len(progs), "active_projects": sum(1 for p in projs if p.get("status") != "completed"),
                  "completed_deliverables": completed, "total_deliverables": total_d, "delayed_items": delayed,
                  "deliverables_progress_pct": round(completed / total_d * 100) if total_d else 0,
                  "open_risks": len(open_risks), "critical_risks": crit},
        "roadmap": {"phases": phases, "gates": [{"id": g["id"], "name": g["name"], "date": g["scheduled_date"], "status": g["status"]} for g in gates], "sites": sites, "connections": []},
        "burndown": {"series": series, "gates": [{"label": g["name"], "date": g["scheduled_date"]} for g in gates], "summary": {"total": total_d, "completed": completed, "remaining": total_d - completed, "velocity_per_week": velocity, "on_track_status": "DELAYED" if dist["delayed"] else ("AT RISK" if dist["at_risk"] or crit else "ON TRACK"), "unverified_completed": 0}},
        "projects_overview": proj_rows,
        "status_distribution": {"total": len(proj_rows), "counts": dist},
        "risk_summary": {"total": len(open_risks), "counts": {"critical": sum(1 for r in open_risks if r["severity"] in ("very_high","critical")), "high": sum(1 for r in open_risks if r["severity"] == "high"), "medium": sum(1 for r in open_risks if r["severity"] == "medium"), "low": sum(1 for r in open_risks if r["severity"] == "low")}},
        "by_workstream": list(ws.values()),
    }

def build_dashboard(db):
    today = date.today().isoformat()
    next_gate = db.execute("SELECT * FROM gates WHERE status IN ('upcoming','in_progress') ORDER BY scheduled_date LIMIT 1").fetchone()
    readiness = gate_readiness(db, next_gate["id"]) if next_gate else None
    open_conditions = db.execute("SELECT COUNT(*) c FROM conditions WHERE status = 'open'").fetchone()["c"]
    overdue_conditions = db.execute("SELECT COUNT(*) c FROM conditions WHERE status='open' AND due_date < ?", (today,)).fetchone()["c"]
    open_decisions = db.execute("SELECT COUNT(*) c FROM decisions WHERE status IN ('open','escalated')").fetchone()["c"]
    blocked = db.execute("SELECT COUNT(*) c FROM deliverables WHERE state = 'blocked'").fetchone()["c"]
    vh = db.execute("SELECT * FROM raid WHERE severity='very_high' AND status != 'closed' ORDER BY raised_date").fetchall()
    attention = []
    for r in vh:
        attention.append(f"{r['type'].title()}: {r['title']} (owner: {r['owner']})")
    for c in db.execute("SELECT * FROM conditions WHERE status='open' AND due_date < ?", (today,)).fetchall():
        attention.append(f"Overdue gate condition {c['id']}: {c['text']} (owner: {c['owner']})")
    for d in db.execute("SELECT * FROM decisions WHERE status='escalated'").fetchall():
        attention.append(f"Escalated decision {d['id']}: {d['title']} (owner: {d['owner']})")
    for d in db.execute("SELECT * FROM deliverables WHERE state='blocked'").fetchall():
        attention.append(f"Blocked deliverable {d['id']}: {d['title']} (owner: {d['owner']})")
    projects = rows(db.execute("SELECT p.*, (SELECT COUNT(*) FROM deliverables d WHERE d.project_id = p.id) AS deliverable_count FROM projects p ORDER BY p.start_date"))
    pl = db.execute("SELECT light FROM program_settings WHERE id=1").fetchone()
    mrf_next = mrf_compute(db, next_gate["id"]) if next_gate else None
    return {
        "today": today,
        "program_light": pl["light"] if pl else "green",
        "mrf": mrf_next,
        "projects": projects,
        "next_gate": dict(next_gate) if next_gate else None,
        "next_gate_readiness": readiness,
        "counts": {"open_conditions": open_conditions, "overdue_conditions": overdue_conditions, "open_decisions": open_decisions, "blocked_deliverables": blocked},
        "attention": attention[:6],
    }


def build_briefing(db):
    dash = build_dashboard(db)
    g = dash["next_gate"]
    conditions = rows(db.execute("SELECT * FROM conditions WHERE status='open' ORDER BY due_date"))
    decisions = rows(db.execute("SELECT * FROM decisions WHERE status IN ('open','escalated') ORDER BY needed_by"))
    raid_movement = rows(db.execute("SELECT * FROM raid WHERE movement IN ('new','up') ORDER BY raised_date DESC"))
    forecast = []
    if g:
        r = dash["next_gate_readiness"]
        if r["pct"] < 50:
            forecast.append(f"{g['id']} ({g['name']}) at {r['pct']}% evidence readiness - high risk of hold unless gaps close")
        elif r["pct"] < 85:
            forecast.append(f"{g['id']} ({g['name']}) at {r['pct']}% evidence readiness - on track with conditions")
        else:
            forecast.append(f"{g['id']} ({g['name']}) at {r['pct']}% evidence readiness - gate-ready")
        if dash["mrf"]:
            forecast.append(f"MRF computed readiness {dash['mrf']['score']}/100 ({dash['mrf']['band']}) -> recommended outcome {dash['mrf']['outcome']}")
    return {"generated": dash["today"], "next_gate": g, "readiness": dash["next_gate_readiness"], "attention": dash["attention"],
            "open_conditions": conditions, "open_decisions": decisions, "raid_movement": raid_movement, "forecast": forecast}


NS = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"


def _col_to_idx(ref):
    m = re.match(r"([A-Z]+)", ref)
    n = 0
    for ch in m.group(1):
        n = n * 26 + ord(ch) - 64
    return n - 1


def parse_xlsx(data: bytes):
    z = zipfile.ZipFile(io.BytesIO(data))
    shared = []
    if "xl/sharedStrings.xml" in z.namelist():
        root = ET.fromstring(z.read("xl/sharedStrings.xml"))
        for si in root.findall(f"{NS}si"):
            shared.append("".join(t.text or "" for t in si.iter(f"{NS}t")))
    wb = ET.fromstring(z.read("xl/workbook.xml"))
    rels = ET.fromstring(z.read("xl/_rels/workbook.xml.rels"))
    relmap = {r.get("Id"): r.get("Target") for r in rels}
    sheets = {}
    for sh in wb.iter(f"{NS}sheet"):
        rid = sh.get("{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id")
        target = relmap[rid]
        path = "xl/" + target.lstrip("/") if not target.startswith("xl/") else target
        root = ET.fromstring(z.read(path))
        rows_out = []
        for row in root.iter(f"{NS}row"):
            cells = {}
            for c in row.findall(f"{NS}c"):
                idx = _col_to_idx(c.get("r", "A1"))
                v = c.find(f"{NS}v")
                if c.get("t") == "inlineStr":
                    val = "".join(t.text or "" for t in c.iter(f"{NS}t"))
                elif v is None:
                    val = ""
                elif c.get("t") == "s":
                    val = shared[int(v.text)]
                else:
                    val = v.text
                cells[idx] = val
            if cells:
                rows_out.append([cells.get(i, "") for i in range(max(cells) + 1)])
            else:
                rows_out.append([])
        sheets[sh.get("name")] = rows_out
    return sheets


def _norm(s):
    return re.sub(r"[^a-z0-9]+", "_", str(s).strip().lower()).strip("_")


def import_rows(db, kind: str, rows_in):
    header = [_norm(h) for h in rows_in[0]]
    col = {name: i for i, name in enumerate(header)}

    def get(r, *names):
        for n in names:
            if n in col and col[n] < len(r):
                return str(r[col[n]]).strip()
        return ""

    imported = skipped = 0
    if kind == "deliverables":
        for r in rows_in[1:]:
            title = get(r, "title", "deliverable")
            if not title:
                skipped += 1
                continue
            did = get(r, "id") or f"DEL-IMP-{imported + skipped + 1:03d}"
            existing = db.execute("SELECT id FROM deliverables WHERE id=?", (did,)).fetchone()
            ws = get(r, "workstream_id", "workstream") or "WS-CORE"
            if not db.execute("SELECT id FROM workstreams WHERE id=?", (ws,)).fetchone():
                db.execute("INSERT OR IGNORE INTO workstreams VALUES (?,?,?)", (ws, ws.title(), "unassigned"))
            gate = get(r, "gate_id", "gate") or "E-030"
            if not db.execute("SELECT id FROM gates WHERE id=?", (gate,)).fetchone():
                gate = db.execute("SELECT id FROM gates ORDER BY scheduled_date LIMIT 1").fetchone()["id"]
            state = get(r, "state", "status") or "not_started"
            if state not in ("not_started", "in_progress", "in_review", "blocked", "verified") and \
               not db.execute("SELECT id FROM kanban_columns WHERE id=?", (state,)).fetchone():
                state = "not_started"
            due = get(r, "due_date", "due") or date.today().isoformat()
            deps = get(r, "dependency_ids", "depends_on")
            grade = get(r, "grade")
            resp = get(r, "responsible_user")
            proj = get(r, "project_id", "project")
            if existing:
                db.execute("UPDATE deliverables SET title=?, description=?, workstream_id=?, owner=?, gate_id=?, state=?, due_date=?, evidence_ref=?, dependency_ids=?, grade=?, responsible_user=?, project_id=? WHERE id=?",
                           (title, get(r, "description"), ws, get(r, "owner") or "unassigned", gate, state, due, get(r, "evidence_ref", "evidence"), deps or "[]", grade, resp, proj, did))
            else:
                db.execute("INSERT INTO deliverables VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                           (did, title, get(r, "description"), ws, get(r, "owner") or "unassigned", gate, state, due, None, None, get(r, "evidence_ref", "evidence"), deps or "[]", grade, resp, proj, "medium", "", 0, "task"))
            imported += 1
    elif kind == "decisions":
        for r in rows_in[1:]:
            title = get(r, "title", "decision")
            if not title:
                skipped += 1
                continue
            did = get(r, "id") or f"DEC-IMP-{imported + skipped + 1:03d}"
            existing = db.execute("SELECT id FROM decisions WHERE id=?", (did,)).fetchone()
            status = get(r, "status") or "open"
            if status not in ("open", "decided", "escalated"):
                status = "open"
            if existing:
                db.execute("UPDATE decisions SET title=?, description=?, owner=?, needed_by=?, status=?, blocks=? WHERE id=?",
                           (title, get(r, "description"), get(r, "owner") or "unassigned", get(r, "needed_by", "needed") or date.today().isoformat(), status, get(r, "blocks"), did))
            else:
                db.execute("INSERT INTO decisions VALUES (?,?,?,?,?,?,?,?,?,?)",
                           (did, title, get(r, "description"), get(r, "owner") or "unassigned", get(r, "raised_date") or date.today().isoformat(), get(r, "needed_by", "needed") or date.today().isoformat(), status, get(r, "blocks"), None, None))
            imported += 1
    db.commit()
    return {"imported": imported, "skipped": skipped}


def _http_json(method, url, token, payload):
    req = urllib.request.Request(url, method=method,
        data=json.dumps(payload).encode() if payload is not None else None,
        headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=20) as r:
        body = r.read().decode()
        return json.loads(body) if body else {}



def resolve_chat_program(db, requested_program_id=""):
    requested = str(requested_program_id or "").strip()
    if requested:
        program = db.execute("SELECT id,name,code,status FROM programs WHERE id=? AND status='active'", (requested,)).fetchone()
    else:
        program = db.execute("SELECT id,name,code,status FROM programs WHERE status='active' ORDER BY CASE id WHEN 'PRG-01' THEN 0 ELSE 1 END,name LIMIT 1").fetchone()
    if not program:
        raise ValueError("Active program not found")
    return program


def build_chat_context(db, me, program_id="", today=None):
    today_date = date.fromisoformat(today) if today else date.today()
    today = today_date.isoformat()
    program_id = str(program_id or "").strip()
    program = db.execute("SELECT id,name,code,status FROM programs WHERE id=?", (program_id,)).fetchone() if program_id else None
    username = (me["username"] or "").lower()
    display_name = (me["name"] or "").lower()
    owner_names = {username, display_name}

    project_sql = "SELECT p.id, p.name, p.project_type, p.sap_phase, p.start_date, p.end_date, p.status, p.light, p.pm, p.program_id FROM projects p"
    project_args = []
    if program_id:
        project_sql += " WHERE p.program_id=? OR EXISTS (SELECT 1 FROM program_projects pp WHERE pp.project_id=p.id AND pp.program_id=?)"
        project_args = [program_id, program_id]
    projects = rows(db.execute(project_sql + " ORDER BY p.start_date, p.id", project_args))
    project_ids = [p["id"] for p in projects]
    active_projects = [p for p in projects if p["status"] == "active"]

    deliverable_fields = "id, title, state, due_date, gate_id, project_id, priority, evidence_ref, owner, responsible_user, dtype"
    if program_id:
        deliverables = rows(db.execute(
            f"SELECT {deliverable_fields} FROM deliverables WHERE project_id IN (%s) ORDER BY due_date, id" % ",".join("?" * len(project_ids)),
            project_ids)) if project_ids else []
    else:
        deliverables = rows(db.execute(f"SELECT {deliverable_fields} FROM deliverables ORDER BY due_date, id"))
    my_deliverables = [d for d in deliverables if (d.get("responsible_user") or "").lower() == username or (d.get("owner") or "").lower() in owner_names]
    assigned_deliverables = [d for d in deliverables if (d.get("responsible_user") or "").lower() == username or (d.get("owner") or "").lower() == display_name]

    done_states = {"completed", "accepted", "approved", "verified"}
    by_state = {}
    by_priority = {}
    for deliverable in deliverables:
        state = deliverable["state"] or "unknown"
        priority = deliverable.get("priority") or "unspecified"
        by_state[state] = by_state.get(state, 0) + 1
        by_priority[priority] = by_priority.get(priority, 0) + 1
    completed = sum(1 for d in deliverables if d["state"] in done_states)
    overdue = sum(1 for d in deliverables if d["state"] not in done_states and d.get("due_date") and d["due_date"] < today)
    blocked = sum(1 for d in deliverables if d["state"] == "blocked")
    deliverables_summary = {
        "total": len(deliverables), "completed": completed, "open": len(deliverables) - completed,
        "overdue": overdue, "blocked": blocked, "by_state": by_state, "by_priority": by_priority,
    }

    gate_rows = rows(db.execute("SELECT * FROM gates ORDER BY scheduled_date, id"))
    roadmap_sql = "SELECT id, program_id, item_type, title, project_id, gate_id, start_date, end_date FROM roadmap_items"
    roadmap_args = []
    if program_id:
        roadmap_sql += " WHERE program_id=? AND item_type IN ('milestone','go_live')"
        roadmap_args.append(program_id)
    else:
        roadmap_sql += " WHERE item_type IN ('milestone','go_live')"
    roadmap_rows = rows(db.execute(roadmap_sql + " ORDER BY start_date, id", roadmap_args))
    if program_id:
        gate_ids = {d["gate_id"] for d in deliverables if d.get("gate_id")}
        gate_ids.update(r["gate_id"] for r in roadmap_rows if r.get("gate_id"))
        gate_rows = [g for g in gate_rows if g["id"] in gate_ids]

    upcoming_gate_rows = [g for g in gate_rows if g["scheduled_date"] >= today and g["status"] in ("upcoming", "in_progress")]
    upcoming_roadmap_rows = [item for item in roadmap_rows if (item.get("start_date") or "") >= today]
    upcoming_deliverable_milestones = [d for d in deliverables if d.get("dtype") == "milestone" and (d.get("due_date") or "") >= today]

    mrf_scores = {}
    for gate in gate_rows:
        readiness = mrf_compute(db, gate["id"])
        mrf_scores[gate["id"]] = {"score": readiness["score"], "band": readiness["band"], "outcome": readiness["outcome"]}

    upcoming = []
    for gate in gate_rows:
        if gate["scheduled_date"] < today and gate["status"] not in ("upcoming", "in_progress"):
            continue
        score = mrf_scores.get(gate["id"], {})
        upcoming.append({
            "id": gate["id"], "title": gate["name"], "date": gate["scheduled_date"],
            "status": gate["status"], "source": "gate", "mrf_score": score.get("score"),
            "mrf_band": score.get("band"), "mrf_outcome": score.get("outcome"),
        })
    for item in roadmap_rows:
        start_date = item.get("start_date") or ""
        end_date = item.get("end_date") or start_date
        if start_date < today and end_date < today:
            continue
        score = mrf_scores.get(item.get("gate_id") or "", {})
        upcoming.append({
            "id": item["id"], "title": item["title"], "date": start_date or end_date,
            "status": "upcoming" if start_date >= today else "in_progress", "source": "roadmap",
            "item_type": item["item_type"], "project_id": item.get("project_id"), "gate_id": item.get("gate_id"),
            "mrf_score": score.get("score"), "mrf_band": score.get("band"), "mrf_outcome": score.get("outcome"),
        })

    scope_dates = {g["scheduled_date"] for g in gate_rows}
    scope_dates.update(d for item in roadmap_rows for d in (item.get("start_date"), item.get("end_date")) if d)
    milestone_rows = rows(db.execute("SELECT id, label, sort_key, title, details FROM milestones ORDER BY sort_key, id"))
    for milestone in milestone_rows:
        milestone_date = milestone.get("sort_key") or ""
        if milestone_date < today or (program_id and milestone_date not in scope_dates):
            continue
        upcoming.append({
            "id": milestone["id"], "title": milestone["title"], "date": milestone_date,
            "status": "upcoming", "source": "milestone", "label": milestone.get("label"),
            "mrf_score": None, "mrf_band": None, "mrf_outcome": None,
        })

    source_order = {"gate": 0, "roadmap": 1, "milestone": 2}
    upcoming.sort(key=lambda item: (item["date"] or "9999-12-31", source_order.get(item["source"], 9), item["id"]))
    for item in upcoming:
        try:
            item["days_remaining"] = (date.fromisoformat(item["date"]) - today_date).days
        except (TypeError, ValueError):
            item["days_remaining"] = None
    next_milestone = dict(upcoming[0]) if upcoming else None
    next_gate_item = next((item for item in upcoming if item["source"] == "gate"), None)
    next_gate = ({"id": next_gate_item["id"], "name": next_gate_item["title"], "scheduled_date": next_gate_item["date"], "status": next_gate_item["status"]} if next_gate_item else None)

    scope_tokens = [token.lower() for token in project_ids + [d["id"] for d in deliverables] if token]

    def in_program_scope(record, fields):
        if not program_id:
            return True
        text = " ".join(str(record.get(field) or "") for field in fields).lower()
        return any(token in text for token in scope_tokens)

    raid_rows = rows(db.execute("SELECT * FROM raid ORDER BY raised_date DESC, id"))
    scoped_raid = [r for r in raid_rows if in_program_scope(r, ("title", "description"))]
    open_raid = [{
        "id": r["id"], "type": r["type"], "title": r["title"], "severity": r["severity"],
        "status": r["status"], "owner": r["owner"], "raised_date": r["raised_date"],
    } for r in scoped_raid if r["status"] not in ("closed", "mitigated", "resolved")]
    my_risks = [{
        "id": r["id"], "type": r["type"], "title": r["title"], "severity": r["severity"],
        "status": r["status"], "owner": r["owner"], "raised_date": r["raised_date"],
    } for r in scoped_raid if (r.get("owner") or "").lower() in owner_names]

    decision_rows = rows(db.execute("SELECT * FROM decisions WHERE status IN ('open','escalated') ORDER BY needed_by, id"))
    open_decisions = [{
        "id": d["id"], "title": d["title"], "status": d["status"], "owner": d["owner"],
        "needed_by": d["needed_by"], "blocks": d.get("blocks"),
    } for d in decision_rows if in_program_scope(d, ("title", "description", "blocks"))]

    condition_rows = rows(db.execute("SELECT gate_id FROM conditions WHERE status='open'"))
    open_conditions = sum(1 for c in condition_rows if not program_id or c["gate_id"] in {g["id"] for g in gate_rows})
    program_light = db.execute("SELECT light FROM program_settings WHERE id=1").fetchone()
    attention = [f"{r['id']} ({r['severity']}): {r['title']} — {r['owner']}" for r in open_raid if r["severity"] in ("critical", "very_high", "high")]
    attention.extend(f"{d['id']} blocked: {d['title']}" for d in deliverables if d["state"] == "blocked")
    attention.extend(f"{d['id']} escalated: {d['title']}" for d in open_decisions if d["status"] == "escalated")

    return {
        "user": {"username": me["username"], "name": me["name"], "role": me["role"], "user_type": me["user_type"] if "user_type" in me.keys() else ""},
        "program": dict(program) if program else None,
        "program_id": program_id or None,
        "today": today,
        "next_milestone": next_milestone,
        "upcoming_milestones": upcoming,
        "upcoming_gates": [{"id": g["id"], "name": g["name"], "scheduled_date": g["scheduled_date"], "status": g["status"]} for g in upcoming_gate_rows],
        "upcoming_roadmap_milestones": upcoming_roadmap_rows,
        "upcoming_deliverable_milestones": upcoming_deliverable_milestones,
        "my_deliverables": my_deliverables,
        "assigned_deliverables": assigned_deliverables,
        "deliverables_summary": deliverables_summary,
        "my_risks": my_risks,
        "open_raid": open_raid,
        "open_decisions": open_decisions,
        "active_projects": active_projects,
        "projects": projects,
        "program_phases": rows(db.execute("SELECT id, name, start_date, end_date, position FROM program_phases ORDER BY position")),
        "program_light": program_light["light"] if program_light else "green",
        "counts": {"open_conditions": open_conditions, "open_decisions": len(open_decisions), "blocked_deliverables": blocked},
        "attention": attention[:6],
        "next_gate": next_gate,
        "gates": [{"id": g["id"], "name": g["name"], "scheduled_date": g["scheduled_date"], "status": g["status"], "mrf_score": mrf_scores.get(g["id"], {}).get("score")} for g in gate_rows],
        "mrf_scores": mrf_scores,
    }


def format_chat_system_prompt(context):
    bounded = dict(context)
    limits = {
        "upcoming_milestones": 12, "upcoming_gates": 12, "upcoming_roadmap_milestones": 12,
        "upcoming_deliverable_milestones": 12, "my_deliverables": 30, "assigned_deliverables": 30,
        "open_raid": 20, "open_decisions": 20, "active_projects": 30, "projects": 30,
        "gates": 12, "program_phases": 20,
    }
    for key, limit in limits.items():
        if isinstance(bounded.get(key), list):
            bounded[key] = bounded[key][:limit]
    if isinstance(bounded.get("mrf_scores"), dict):
        bounded["mrf_scores"] = dict(list(bounded["mrf_scores"].items())[:12])
    instructions = (
        "You are Mistral AI answering as Ask The Hub for an authenticated program user. "
        "Use only the supplied live SQLite context; never invent facts or IDs and say when data is unavailable. "
        "Ground answers in real DEL-*, M-*, RAID-*, DEC-*, PRJ-* and roadmap IDs, using clean Markdown. "
        "For assigned work use assigned_deliverables, matching responsible_user to the signed-in username or owner to the signed-in display name. "
        "For current project status use active_projects and their light/RAG values. "
        "For upcoming milestones use upcoming_gates, upcoming_roadmap_milestones, and upcoming_deliverable_milestones, whose dates are today or later and sorted earliest first; do not present overdue items as upcoming. "
        "Use open_raid and open_decisions for unresolved registers. Never request or reveal API keys, passwords, session tokens, or reset tokens. "
        "LIVE DATABASE CONTEXT:\n"
    )
    return instructions + json.dumps(bounded, ensure_ascii=False, separators=(",", ":"))


def _mistral_chat(api_key, base_url, model, system, user, history=None):
    messages = [{"role": "system", "content": system}]
    for item in (history or [])[-6:]:
        if not isinstance(item, dict) or item.get("role") not in ("user", "assistant"):
            continue
        content = item.get("content")
        if isinstance(content, str) and content.strip():
            messages.append({"role": item["role"], "content": content.strip()[:4000]})
    messages.append({"role": "user", "content": user})
    payload = {"model": model, "messages": messages}
    req = urllib.request.Request(base_url.rstrip("/") + "/chat/completions",
        data=json.dumps(payload).encode(), method="POST",
        headers={"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=60) as r:
        res = json.loads(r.read().decode())
    return res["choices"][0]["message"]["content"]


def calculate_contract_budget(start_date, end_date, hourly_rate, weekly_hours=40, db=None, country_code="", monthly_overrides=None):
    try:
        start = date.fromisoformat(str(start_date))
        end = date.fromisoformat(str(end_date))
        rate = float(hourly_rate)
        hours_per_week = float(weekly_hours)
    except (TypeError, ValueError) as exc:
        raise ValueError("Valid ISO dates, hourly rate, and weekly hours are required") from exc
    if end < start:
        raise ValueError("End date must be on or after start date")
    if not math.isfinite(rate) or rate < 0:
        raise ValueError("Hourly rate must be a finite non-negative number")
    if not math.isfinite(hours_per_week) or hours_per_week <= 0:
        raise ValueError("Weekly hours must be greater than zero")
    if isinstance(monthly_overrides, str):
        try:
            monthly_overrides = json.loads(monthly_overrides or "{}")
        except (TypeError, ValueError, json.JSONDecodeError) as exc:
            raise ValueError("monthly_hours_json must be a valid JSON object") from exc
    if monthly_overrides in (None, ""):
        monthly_overrides = {}
    if not isinstance(monthly_overrides, dict):
        raise ValueError("monthly_hours_json must be a JSON object keyed by YYYY-MM")
    overrides = {}
    for month, raw_value in monthly_overrides.items():
        if not re.fullmatch(r"\d{4}-\d{2}", str(month)):
            raise ValueError("Monthly override keys must use YYYY-MM")
        value = raw_value.get("hours", raw_value.get("override_hours")) if isinstance(raw_value, dict) else raw_value
        if value in (None, ""):
            continue
        try:
            hours = float(value)
        except (TypeError, ValueError) as exc:
            raise ValueError(f"Monthly hours for {month} must be a number") from exc
        if not math.isfinite(hours) or hours < 0:
            raise ValueError(f"Monthly hours for {month} must be finite and non-negative")
        overrides[str(month)] = hours
    country = str(country_code or "").strip().upper()
    holidays = {}
    if db is not None and country:
        for row in db.execute("""SELECT holiday_date, name, day_type, is_de_facto FROM public_holidays
            WHERE UPPER(country_code)=? AND active=1 AND holiday_date BETWEEN ? AND ?
            ORDER BY holiday_date, name""", (country, start.isoformat(), end.isoformat())):
            holidays.setdefault(row["holiday_date"], []).append(dict(row))
    months = []
    cursor = date(start.year, start.month, 1)
    while cursor <= end:
        if cursor.month == 12:
            next_month = date(cursor.year + 1, 1, 1)
        else:
            next_month = date(cursor.year, cursor.month + 1, 1)
        month_end = next_month - timedelta(days=1)
        period_start = max(start, cursor)
        period_end = min(end, month_end)
        month_key = cursor.isoformat()[:7]
        weekdays = 0
        holiday_days = 0.0
        holiday_rows = []
        day = period_start
        while day <= period_end:
            if day.weekday() < 5:
                weekdays += 1
                day_holidays = holidays.get(day.isoformat(), [])
                if day_holidays:
                    deduction = sum(0.5 if item["day_type"] == "half" else 1.0 for item in day_holidays)
                    holiday_days += min(1.0, deduction)
                    holiday_rows.extend({**item, "holiday_date": day.isoformat()} for item in day_holidays)
            day += timedelta(days=1)
        workdays = max(0.0, weekdays - holiday_days)
        default_hours = workdays * hours_per_week / 5.0
        override_hours = overrides.get(month_key)
        hours = default_hours if override_hours is None else override_hours
        months.append({
            "month": month_key,
            "period_start": period_start.isoformat(),
            "period_end": period_end.isoformat(),
            "weekdays": weekdays,
            "holiday_count": len(holiday_rows),
            "holiday_days": holiday_days,
            "holidays": holiday_rows,
            "workdays": workdays,
            "default_hours": default_hours,
            "override_hours": override_hours,
            "hours": hours,
        })
        cursor = next_month
    inclusive_days = (end - start).days + 1
    working_hours = sum(item["hours"] for item in months)
    return {
        "start_date": start.isoformat(),
        "end_date": end.isoformat(),
        "country_code": country,
        "inclusive_days": inclusive_days,
        "weeks": inclusive_days / 7,
        "weekly_hours": hours_per_week,
        "working_hours": working_hours,
        "hourly_rate": rate,
        "calculated_budget": round(rate * working_hours, 2),
        "months": months,
        "monthly_overrides": overrides,
    }


def _contract_period_hours(db, contract, period_start):
    if not contract:
        return None
    try:
        calculation = calculate_contract_budget(contract.get("start_date"), contract.get("end_date"), contract.get("default_hourly_rate", 0), contract.get("weekly_hours", 40), db, contract.get("contract_country", ""), contract.get("monthly_hours_json", {}))
    except (TypeError, ValueError):
        return None
    month = next((item for item in calculation["months"] if item["month"] == str(period_start or "")[:7]), None)
    return month["hours"] if month else None


def _gdrive_upload(token, filename, text):
    meta = json.dumps({"name": filename, "mimeType": "text/plain"}).encode()
    boundary = "----thehubboundary"
    body = (f"--{boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n{meta.decode()}\r\n"
            f"--{boundary}\r\nContent-Type: text/plain\r\n\r\n{text}\r\n--{boundary}--").encode()
    req = urllib.request.Request("https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart",
        data=body, method="POST",
        headers={"Authorization": f"Bearer {token}", "Content-Type": f"multipart/related; boundary={boundary}"})
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.loads(r.read().decode()).get("id")


def _todoist_create(token, project_id, title, notes, due_date):
    payload = {"content": title, "description": notes}
    if due_date:
        payload["due_date"] = due_date
    if project_id:
        payload["project_id"] = project_id
    res = _http_json("POST", "https://api.todoist.com/api/v1/tasks", token, payload)
    return {"id": res.get("id"), "url": res.get("url")}


def _google_tasks_create(token, list_id, title, notes, due_date):
    tasklist = list_id or "default"
    payload = {"title": title, "notes": notes}
    if due_date:
        payload["due"] = f"{due_date}T00:00:00.000Z"
    res = _http_json("POST", f"https://tasks.googleapis.com/tasks/v1/lists/{tasklist}/tasks", token, payload)
    return {"id": res.get("id"), "selfLink": res.get("selfLink")}


def _ms_todo_create(token, list_id, title, notes, due_date):
    if not list_id:
        list_id = "default"
    payload = {"title": title, "body": {"content": notes, "contentType": "text"}}
    if due_date:
        payload["dueDateTime"] = {"dateTime": f"{due_date}T00:00:00.0", "timeZone": "UTC"}
    res = _http_json("POST", f"https://graph.microsoft.com/v1.0/me/todo/lists/{list_id}/tasks", token, payload)
    return {"id": res.get("id"), "webUrl": res.get("webUrl")}


REPORT_PAGE = r"""<!DOCTYPE html>
<html><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Gate report — The Hub</title>
<style>
  body { font-family: -apple-system, "Segoe UI", Roboto, sans-serif; color: #f2f5fa; margin: 0; min-height: 100vh;
    background: radial-gradient(900px 600px at 20% 0%, rgba(110,140,255,.3), transparent 60%), radial-gradient(800px 600px at 90% 100%, rgba(160,90,255,.25), transparent 60%), #0a0e1a; padding: 32px; }
  .doc { max-width: 860px; margin: 0 auto; background: rgba(255,255,255,.06); border: 1px solid rgba(255,255,255,.14); border-radius: 18px; padding: 32px; box-shadow: 0 20px 60px rgba(0,0,0,.45); backdrop-filter: blur(20px); }
  h1 { font-size: 24px; margin: 0 0 4px; }
  h2 { font-size: 16px; margin: 24px 0 8px; color: #8ab8ff; }
  .muted { color: rgba(235,242,255,.6); font-size: 13px; }
  table { width: 100%; border-collapse: collapse; font-size: 13.5px; margin-top: 8px; }
  th { text-align: left; color: rgba(235,242,255,.6); font-size: 11.5px; text-transform: uppercase; padding: 6px 8px; border-bottom: 1px solid rgba(255,255,255,.15); }
  td { padding: 8px; border-bottom: 1px solid rgba(255,255,255,.08); vertical-align: top; }
  .pill { display:inline-block; padding: 2px 9px; border-radius: 999px; font-size: 11.5px; font-weight: 600; border: 1px solid; }
  .grade { font-weight: 700; }
  .gA { color:#5ee38a; } .gB { color:#ffcf6e; } .gC { color:#ff9d5c; } .gD { color:#ff7d78; }
  .bar { height: 8px; background: rgba(255,255,255,.1); border-radius: 99px; overflow: hidden; }
  .bar > div { height: 100%; background: linear-gradient(90deg,#6ea8ff,#cfa9ff); }
  @media print { body { background: #fff; color: #111; } .doc { box-shadow: none; border-color: #ccc; background: #fff; } }
</style></head>
<body>
<div class="doc" id="d">Loading…</div>
<script>
const gid = location.pathname.split('/').pop();
const GRADE_CLS = { A: 'gA', B: 'gB', C: 'gC', D: 'gD', F: 'gD' };
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const clean = value => JSON.parse(JSON.stringify(value), (key, item) => typeof item === 'string' ? esc(item) : item);
const safeImage = value => /^(https:\/\/|data:image\/(png|jpe?g|webp|gif);base64,)/i.test(value || '') ? esc(value) : '';
fetch('/api/gates/' + gid + '/report').then(r => r.json()).then(raw => {
  const g = clean(raw);
  if (raw.error) { document.getElementById('d').textContent = raw.error; return; }
  const ev = s => s === 'present' ? '<span class="pill" style="color:#5ee38a;border-color:#5ee38a55">present</span>'
    : s === 'partial' ? '<span class="pill" style="color:#ffcf6e;border-color:#ffcf6e55">partial</span>'
    : '<span class="pill" style="color:#ff7d78;border-color:#ff7d7855">missing</span>';
  const st = s => '<span class="pill" style="color:#cfa9ff;border-color:#cfa9ff55">' + s + '</span>';
  const rc = g.report_config || {};
  const front = (rc.logo || rc.front_title || rc.front_description) ? `
    <div style="text-align:center;padding:40px 0;border-bottom:1px solid rgba(255,255,255,.12);margin-bottom:24px;page-break-after:always">
      ${rc.logo ? `<img src="${safeImage(rc.logo)}" alt="logo" style="max-height:90px;max-width:260px;margin-bottom:20px">` : ''}
      <h1 style="font-size:30px">${rc.front_title || (g.id + ' — ' + g.name)}</h1>
      <p class="muted" style="max-width:560px;margin:12px auto 0;font-size:14px;line-height:1.6">${(rc.front_description || '').replace(/\\n/g,'<br>')}</p>
      <p class="muted" style="margin-top:18px">The Hub · Gate report · generated ${new Date().toISOString().slice(0,10)}</p>
    </div>` : '';
  document.getElementById('d').innerHTML = front + `
    <div class="muted">The Hub · Gate report · generated ${new Date().toISOString().slice(0,10)}</div>
    <h1>${g.id} — ${g.name}</h1>
    <div class="muted">${g.phase} phase · scheduled ${g.scheduled_date} · Gate Chair: ${g.chair} · status: <b>${g.status}</b>${g.outcome ? ' · ' + g.outcome : ''}</div>
    <h2>Entry / exit criteria</h2>
    <p><b>Entry:</b> ${g.entry_criteria}</p>
    <p><b>Exit:</b> ${g.exit_criteria}</p>
    <h2>Evidence readiness: ${g.readiness.pct}%</h2>
    <div class="bar"><div style="width:${g.readiness.pct}%"></div></div>
    <h2>Deliverables in the evidence contract</h2>
    <table><tr><th>ID</th><th>Deliverable</th><th>Owner</th><th>State</th><th>Evidence</th><th>Evidence link</th><th>Grade</th></tr>
    ${g.readiness.items.map(i => `<tr><td>${i.id}</td><td>${i.title}</td><td>${i.owner}</td><td>${st(i.state)}</td><td>${ev(i.evidence)}</td>
      <td class="muted">${i.evidence_ref || '—'}</td>
      <td class="grade ${GRADE_CLS[i.grade] || ''}">${i.grade || '—'}</td></tr>`).join('')}
    </table>
    <h2>Conditions from this gate</h2>
    <table><tr><th>ID</th><th>Condition</th><th>Owner</th><th>Due</th><th>Status</th></tr>
    ${g.conditions.map(c => `<tr><td>${c.id}</td><td>${c.text}</td><td>${c.owner}</td><td>${c.due_date}</td><td>${c.status}</td></tr>`).join('') || '<tr><td colspan="5" class="muted">None</td></tr>'}
    </table>
    <p class="muted" style="margin-top:24px">Print this page (Ctrl+P) for the gate record.</p>`;
});
</script>
</body></html>"""


SHARE_PAGE = r"""<!DOCTYPE html>
<html><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Shared deliverable — The Hub</title>
<style>
  body { font-family: -apple-system, "Segoe UI", Roboto, sans-serif; color: #f2f5fa; margin: 0; min-height: 100vh; display: flex; align-items: center; justify-content: center;
    background: radial-gradient(900px 600px at 20% 0%, rgba(110,140,255,.3), transparent 60%), radial-gradient(800px 600px at 90% 100%, rgba(160,90,255,.25), transparent 60%), #0a0e1a; }
  .card { background: rgba(255,255,255,.08); border: 1px solid rgba(255,255,255,.16); border-radius: 18px; padding: 28px; max-width: 520px; width: 92vw; box-shadow: 0 20px 60px rgba(0,0,0,.45), inset 0 1px 0 rgba(255,255,255,.2); backdrop-filter: blur(24px); }
  h1 { font-size: 20px; margin: 0 0 6px; }
  .muted { color: rgba(235,242,255,.6); font-size: 13px; }
  .pill { display:inline-block; padding: 3px 10px; border-radius: 999px; font-size: 12px; font-weight: 600; border: 1px solid; }
</style></head>
<body>
<div class="card" id="c">Loading…</div>
<script>
const token = location.pathname.split('/').pop();
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const clean = value => JSON.parse(JSON.stringify(value), (key, item) => typeof item === 'string' ? esc(item) : item);
fetch('/api/share/' + token).then(r => r.json()).then(raw => {
  const res = clean(raw);
  if (raw.error) { document.getElementById('c').textContent = raw.error; return; }
  const d = res.deliverable;
  document.getElementById('c').innerHTML = `
    <div class="muted" style="margin-bottom:8px">Shared from The Hub · ${res.created} · viewed ${res.views}×</div>
    <h1>${d.id} — ${d.title}</h1>
    <p style="margin:10px 0">${d.description || ''}</p>
    <p class="muted">Owner: ${d.owner} · Gate: ${d.gate_id} · Due: ${d.due_date} · Evidence: ${d.evidence_ref || 'none cited'}</p>
    <p style="margin-top:14px"><span class="pill" style="background:rgba(94,227,138,.14);color:#5ee38a;border-color:rgba(94,227,138,.35)">${d.state}</span></p>`;
});
</script>
</body></html>"""


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def _send_reset_page(self):
        html = """<!doctype html><html><head><meta charset="utf-8"><title>The Hub — reset password</title>
<style>body{font-family:Arial,sans-serif;background:#ebebeb;display:flex;align-items:center;justify-content:center;height:100vh;margin:0}
.c{background:rgba(255,255,255,.8);backdrop-filter:blur(16px);border-radius:12px;padding:24px;width:320px;box-shadow:0 2px 10px rgba(0,0,0,.08)}
input{width:100%;padding:8px;margin:6px 0;border:1px solid #bfbfbf;border-radius:6px;box-sizing:border-box}
button{width:100%;padding:9px;background:#0a6ed1;color:#fff;border:0;border-radius:6px;font-weight:bold;cursor:pointer;margin-top:6px}
.e{color:#bb1b1b;font-size:12px}.ok{color:#107e3e;font-size:12px}</style></head>
<body><div class="c"><h3 style="margin:0 0 8px;color:#0a6ed1">The Hub — set a new password</h3>
<div id="m"></div><input id="p" type="password" placeholder="New password (min 4 chars)"><button onclick="go()">Set password</button></div>
<script>
const t = new URLSearchParams(location.search).get('token');
async function go(){const m=document.getElementById('m');m.className='';
 const r=await fetch('/api/reset',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({token:t,password:document.getElementById('p').value})});
 const j=await r.json();
 if(r.ok){m.className='ok';m.textContent=j.message+' — go to / to sign in.';}
 else{m.className='e';m.textContent=j.error;}}
</script></body></html>"""
        self._send(200, html, content_type="text/html")

    def _report_detail(self, db, rid, me):
        r0 = db.execute("SELECT owner FROM time_reports WHERE id=?", (rid,)).fetchone()
        if r0 and r0["owner"] != me["username"] and me["role"] != "admin":
            raise PermissionError("forbidden")
        r = db.execute("SELECT r.*, COALESCE(p.name, pg.name, r.legacy_raw_label, r.project_id) AS legacy_name FROM time_reports r LEFT JOIN projects p ON p.id=r.project_id LEFT JOIN programs pg ON pg.id=r.project_id WHERE r.id=?", (rid,)).fetchone()
        if not r: return {"error": "not found"}
        r = dict(r)
        c = db.execute("SELECT * FROM contracts WHERE id=?", (r.get("contract_id") or "",)).fetchone()
        pg = db.execute("SELECT * FROM programs WHERE id=?", (r.get("program_id") or "",)).fetchone()
        contract = dict(c) if c else None
        if r["status"] != "draft" and r.get("snapshot_json"):
            import json as _json
            try: contract = {**(contract or {}), **_json.loads(r["snapshot_json"])}
            except Exception: pass
        mapped = rows(db.execute("SELECT p.* FROM program_projects pp JOIN projects p ON p.id=pp.project_id WHERE pp.program_id=?", (r.get("program_id") or "",)))
        entries = entries_for_report(db, r)
        rate = (contract or {}).get("default_hourly_rate", 0) or 0
        def entry_rate(e):
            rt = e.get("rate_type") or "standard"
            if rt == "overtime" and (contract or {}).get("overtime_rate"): return contract["overtime_rate"]
            if rt == "standby" and (contract or {}).get("standby_rate"): return contract["standby_rate"]
            if rt == "travel" and (contract or {}).get("travel_rate"): return contract["travel_rate"]
            return rate
        reported_hours = sum(e["hours"] for e in entries)
        reported_amount = round(sum(e["hours"] * entry_rate(e) for e in entries), 2)
        allocated = r.get("allocated_hours") if r.get("allocated_hours") is not None else _contract_period_hours(db, contract, r.get("period_start"))
        if allocated is None:
            allocated = (contract or {}).get("default_period_hours", 0) or 0
        remaining_hours = allocated - reported_hours
        total_budget = (contract or {}).get("total_budget", 0) or 0
        opening = (contract or {}).get("opening_remaining_budget")
        prior = db.execute("SELECT COALESCE(SUM(te.hours),0) h FROM time_reports r2 JOIN time_entries te ON te.time_report_id=r2.id WHERE r2.contract_id=? AND r2.status IN ('submitted','approved','invoiced','paid') AND r2.id<>?", (r.get("contract_id"), rid)).fetchone()["h"]
        starting_remaining_budget = (opening if opening is not None else total_budget) - prior * rate
        remaining_amount = round(starting_remaining_budget - reported_amount, 2)
        history = rows(db.execute("SELECT * FROM time_report_history WHERE report_id=? ORDER BY at DESC", (rid,)))
        return {"report": r, "contract": contract, "program": dict(pg) if pg else None, "mapped_projects": mapped,
                "entries": entries, "history": history,
                "budget": {"reported_hours": reported_hours, "reported_amount": reported_amount, "allocated_hours": allocated,
                            "remaining_hours": remaining_hours, "starting_remaining_budget": round(starting_remaining_budget,2),
                            "remaining_amount": remaining_amount,
                            "budget_shortfall_warning": remaining_hours > 0 and remaining_hours * rate > remaining_amount}}

    def _user(self):
        tok = self.headers.get("X-Auth-Token", "")
        if not tok: return None
        d = get_db()
        try:
            return d.execute("SELECT u.* FROM sessions s JOIN users u ON u.username=s.username WHERE s.token=?", (tok,)).fetchone()
        finally:
            d.close()

    def _send(self, code, body, content_type="application/json"):
        if isinstance(body, bytes):
            data = body
        elif isinstance(body, str):
            data = body.encode()
        else:
            data = json.dumps(body).encode()
        self.send_response(code)
        self.send_header("Content-Type", content_type)
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "same-origin")
        if content_type == "text/html":
            self.send_header("Cache-Control", "no-store, no-cache, must-revalidate")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def _json_body(self):
        length = int(self.headers.get("Content-Length", 0))
        if length < 0 or length > MAX_BODY_BYTES:
            raise ValueError("Request body is too large")
        if not length:
            return {}
        body = json.loads(self.rfile.read(length).decode())
        if not isinstance(body, dict):
            raise ValueError("JSON body must be an object")
        return body

    def do_GET(self):
        path = urlparse(self.path).path
        db = get_db()
        try:
            public = path in PUBLIC_GET_PATHS or path.startswith(PUBLIC_GET_PREFIXES)
            me = self._user() if path.startswith("/api/") and not public else None
            if path.startswith("/api/") and not public and not me:
                return self._send(401, {"error": "Not logged in"})
            if path.startswith("/api/timereport") and not _can_access_time(me):
                return self._send(403, {"error": "Time reporting is not enabled for your user type"})
            if path in ADMIN_GET_PATHS and me["role"] != "admin":
                return self._send(403, {"error": "admin only"})
            return self._do_get(path, db)
        except PermissionError:
            return self._send(403, {"error": "forbidden"})
        except (ValueError, TypeError, json.JSONDecodeError) as e:
            return self._send(400, {"error": str(e)})
        except sqlite3.IntegrityError as e:
            return self._send(409, {"error": str(e)})
        except Exception as e:
            log_error(db, "ERROR", "GET " + path, e, traceback.format_exc())
            return self._send(500, {"error": "Internal server error"})
        finally:
            db.close()

    def _do_get(self, path, db):
        if path.startswith("/api/projects/") and path.endswith("/dashboard"):
            me = self._user()
            if not me: return self._send(401, {"error": "Not logged in"})
            pid = path.split("/api/projects/")[-1].split("/")[0]
            p = db.execute("SELECT p.*, ph.name AS phase_name FROM projects p LEFT JOIN program_phases ph ON ph.id=p.program_phase_id WHERE p.id=?", (pid,)).fetchone()
            if not p: return self._send(404, {"error": "project not found"})
            p = dict(p)
            prog = db.execute("SELECT * FROM programs WHERE id=?", (p.get("program_id") or "",)).fetchone()
            prog = dict(prog) if prog else None
            cust = None
            if prog and prog.get("customer_id"): cust = db.execute("SELECT * FROM customers WHERE id=?", (prog["customer_id"],)).fetchone()
            if not cust and prog and prog.get("customer"): cust = db.execute("SELECT * FROM customers WHERE name=?", (prog["customer"],)).fetchone()
            rag = _compute_project_hub_rag(db, pid)
            dels = rows(db.execute("SELECT * FROM deliverables WHERE project_id=? ORDER BY due_date", (pid,)))
            done = ("completed", "accepted", "approved", "verified")
            today = date.today().isoformat()
            comp = sum(1 for d in dels if d["state"] in done)
            delayed = sum(1 for d in dels if d["state"] not in done and d.get("due_date") and d["due_date"] < today)
            raid = rows(db.execute("SELECT * FROM raid WHERE status NOT IN ('closed','mitigated','resolved') AND (title LIKE ? OR description LIKE ?)", (f"%{pid}%", f"%{pid}%")))
            crit = sum(1 for r in raid if r["severity"] in ("very_high", "critical"))
            gates = rows(db.execute("SELECT DISTINCT g.* FROM gates g JOIN deliverables d ON d.gate_id=g.id WHERE d.project_id=?", (pid,)))
            sap = rows(db.execute("SELECT * FROM project_sap_phases WHERE project_id=? ORDER BY start_date", (pid,))) if any(r[0] == "project_sap_phases" for r in db.execute("SELECT name FROM sqlite_master WHERE type='table'")) else []
            wbs = rows(db.execute("SELECT * FROM wbs WHERE project_id=? ORDER BY code", (pid,))) if any(r[0] == "wbs" for r in db.execute("SELECT name FROM sqlite_master WHERE type='table'")) else []
            wsr = rows(db.execute("SELECT * FROM weekly_status_reports WHERE project_id=? ORDER BY iso_year DESC, iso_week DESC LIMIT 4", (pid,))) if any(r[0] == "weekly_status_reports" for r in db.execute("SELECT name FROM sqlite_master WHERE type='table'")) else []
            actual = db.execute("SELECT COALESCE(SUM(hours),0) h FROM time_entries WHERE project_id=?", (pid,)).fetchone()["h"]
            hbm = []
            for r in db.execute("SELECT substr(day,1,7) m, SUM(hours) h FROM time_entries WHERE project_id=? AND day!='' GROUP BY m ORDER BY m", (pid,)):
                hbm.append({"label": r["m"], "hours": r["h"]})
            return self._send(200, {"project": p, "program": dict(prog) if prog else None, "customer": dict(cust) if cust else None,
                "calculated_rag": rag["rag"], "hub_rag_reason": rag["reason"],
                "kpis": {"total_deliverables": len(dels), "completed_deliverables": comp, "progress_pct": round(comp / len(dels) * 100) if dels else 0, "delayed_deliverables": delayed,
                          "open_risks": len(raid), "critical_risks": crit, "gates_touched": len(gates),
                          "planned_hours": p.get("planned_hours") or 0, "actual_hours": actual, "hours_variance": round(actual - (p.get("planned_hours") or 0), 1)},
                "sap_phases": sap, "deliverables": dels, "gates": gates, "raid": raid, "wbs": wbs,
                "recent_status_reports": wsr, "hours_by_month": hbm})
        if path == "/api/roadmap":
            me = self._user()
            if not me: return self._send(401, {"error": "Not logged in"})
            pq = query_params(self.path)
            g = lambda k, d=None: pq.get(k, [d])[0]
            program_id = g("program_id") or (db.execute("SELECT id FROM programs WHERE status='active' ORDER BY sort_order LIMIT 1").fetchone() or {"id": "PRG-01"})["id"]
            view_mode = g("view_mode", "consolidated")
            if not db.execute("SELECT 1 FROM roadmap_tracks WHERE program_id=?", (program_id,)).fetchone():
                prepopulate_program_roadmap(db, program_id)
            tracks = rows(db.execute("SELECT * FROM roadmap_tracks WHERE program_id=? ORDER BY position", (program_id,)))
            releases = rows(db.execute("SELECT * FROM roadmap_releases WHERE program_id=? ORDER BY release_date", (program_id,)))
            waves = rows(db.execute("SELECT * FROM roadmap_waves WHERE program_id=?", (program_id,)))
            pids = [r[0] for r in db.execute("SELECT project_id FROM program_projects WHERE program_id=?", (program_id,))] or [r[0] for r in db.execute("SELECT id FROM projects WHERE program_id=?", (program_id,))]
            projs = rows(db.execute("SELECT * FROM projects WHERE id IN (%s)" % ",".join("?"*len(pids)), pids)) if pids else []
            entity_names = {r["id"]: r["name"] for r in db.execute("SELECT id, name FROM entities")}
            scope_map = _roadmap_scope_map(db)
            for project in projs:
                _attach_roadmap_entity_scope(project, entity_names, scope_map)
            wmap = {}
            for w in rows(db.execute("SELECT * FROM roadmap_wave_projects WHERE program_id=?", (program_id,))):
                wmap.setdefault(w["wave_id"], []).append(w["project_id"])
            pmap = {p["id"]: p for p in projs}
            bars = []
            for w in waves:
                members = [pmap[i] for i in wmap.get(w["id"], []) if i in pmap]
                if not members: continue
                starts = [p["start_date"] for p in members if p.get("start_date")]
                ends = [p.get("go_live_date") or p.get("end_date") or "" for p in members]
                sd = w["start_date_override"] if w["date_mode"] == "manual" and w.get("start_date_override") else (min(starts) if starts else "")
                ed = w["go_live_date_override"] if w["date_mode"] == "manual" and w.get("go_live_date_override") else (max(ends) if ends else "")
                rags = [_compute_project_hub_rag(db, p["id"])["rag"] for p in members]
                rag = "red" if "red" in rags else ("amber" if "amber" in rags else "green")
                prog = 0
                for p in members:
                    dd = rows(db.execute("SELECT COUNT(*) c, SUM(CASE WHEN state IN ('completed','accepted','approved','verified') THEN 1 ELSE 0 END) d FROM deliverables WHERE project_id=?", (p["id"],)))
                    prog += round((dd[0]["d"] or 0) / dd[0]["c"] * 100) if dd[0]["c"] else 0
                prog = round(prog / len(members)) if members else 0
                bars.append({"id": w["id"], "kind": "wave", "track_id": w["track_id"], "release_id": w.get("release_id"), "title": w["name"], "milestone_type": w["milestone_type"], "show_project_callout": w["show_project_callout"], "date_mode": w["date_mode"], "start_date": sd, "end_date": ed, "calculated_rag": rag, "progress_pct": prog, "callout_items": [p["name"] for p in members], "projects": [{"id": p["id"], "name": p["name"], "start_date": p["start_date"], "end_date": p.get("go_live_date") or p.get("end_date"), "pm": p.get("pm"), "sap_phase": p.get("sap_phase"), "entity_id": p.get("entity_id"), "entity_name": p.get("entity_name", ""), "entity_scopes": p.get("entity_scopes", [])} for p in members]})
            in_waves = {i for v in wmap.values() for i in v}
            for p in projs:
                if view_mode != "projects" and p["id"] in in_waves: continue
                if not p.get("show_on_roadmap", 1): continue
                rag = _compute_project_hub_rag(db, p["id"])["rag"]
                dd = db.execute("SELECT COUNT(*) c, SUM(CASE WHEN state IN ('completed','accepted','approved','verified') THEN 1 ELSE 0 END) d FROM deliverables WHERE project_id=?", (p["id"],)).fetchone()
                bars.append({"id": p["id"], "kind": "project", "project_id": p["id"], "track_id": p.get("roadmap_track_id", ""), "release_id": None, "title": p["name"], "milestone_type": p.get("milestone_type", "go_live"), "show_project_callout": 0, "date_mode": "auto", "start_date": p.get("start_date", ""), "end_date": p.get("go_live_date") or p.get("end_date", ""), "calculated_rag": rag, "progress_pct": round((dd["d"] or 0) / dd["c"] * 100) if dd["c"] else 0, "callout_items": [], "projects": []})
            unassigned = [p["id"] for p in projs if not p.get("roadmap_track_id") and p["id"] not in in_waves]
            st = db.execute("SELECT * FROM roadmap_settings WHERE program_id=?", (program_id,)).fetchone()
            settings = dict(st) if st else {"program_id": program_id, "start_year": date.today().year, "length_years": 5, "snap_unit": "month"}
            settings["end_year"] = settings["start_year"] + settings["length_years"] - 1
            items = rows(db.execute("SELECT * FROM roadmap_items WHERE program_id=? ORDER BY start_date", (program_id,)))
            for it in items:
                it["projects"] = rows(db.execute("SELECT p.id, p.name, p.status, p.light, p.sap_phase, p.entity_id, e.name AS entity_name FROM roadmap_wave_projects wp JOIN projects p ON p.id=wp.project_id LEFT JOIN entities e ON e.id=p.entity_id WHERE wp.wave_id=? ORDER BY wp.sort_order", (it["id"],))) if it["item_type"] == "wave" else []
                if it["item_type"] == "project" and it.get("project_id"):
                    pr = db.execute("SELECT p.id, p.name, p.status, p.light, p.sap_phase, p.entity_id, e.name AS entity_name FROM projects p LEFT JOIN entities e ON e.id=p.entity_id WHERE p.id=?", (it["project_id"],)).fetchone()
                    it["project"] = dict(pr) if pr else None
            deps = rows(db.execute("SELECT * FROM roadmap_dependencies WHERE program_id=?", (program_id,)))
            imap = {i["id"]: i for i in items}
            for d in deps:
                src, tgt = imap.get(d["source_item_id"]), imap.get(d["target_item_id"])
                d["is_violation"] = bool(src and tgt and d["dependency_type"] == "FS" and tgt["start_date"] < src["end_date"])
            placed = {i.get("project_id") for i in items if i["item_type"] == "project"}
            if not items and projs:
                first_year = int(settings["start_year"])
                second_year = min(first_year + 1, int(settings["end_year"]))
                t0 = db.execute("SELECT id FROM roadmap_tracks WHERE program_id=? AND name='Deployment'", (program_id,)).fetchone()
                t0 = t0["id"] if t0 else (tracks[1]["id"] if len(tracks) > 1 else "")
                w1 = "RMI-" + uuid.uuid4().hex[:6].upper(); w2 = "RMI-" + uuid.uuid4().hex[:6].upper()
                db.execute("INSERT INTO roadmap_items (id, program_id, track_id, item_type, title, start_date, end_date, created_at, updated_at) VALUES (?,?,?,?,?,?,?,datetime('now'),datetime('now'))", (w1, program_id, t0, "wave", "Wave 1 · Rollout", f"{first_year}-01-01", f"{first_year}-12-31"))
                db.execute("INSERT INTO roadmap_items (id, program_id, track_id, item_type, title, start_date, end_date, created_at, updated_at) VALUES (?,?,?,?,?,?,?,datetime('now'),datetime('now'))", (w2, program_id, t0, "wave", "Wave 2 · Rollout", f"{second_year}-01-01", f"{second_year}-12-31"))
                db.execute("INSERT OR IGNORE INTO roadmap_waves (id, program_id, track_id, name, date_mode, milestone_type, created_at, updated_at) VALUES (?,?,?,'Wave 1 · Rollout','auto','go_live',datetime('now'),datetime('now'))", (w1, program_id, t0))
                db.execute("INSERT OR IGNORE INTO roadmap_waves (id, program_id, track_id, name, date_mode, milestone_type, created_at, updated_at) VALUES (?,?,?,'Wave 2 · Rollout','auto','go_live',datetime('now'),datetime('now'))", (w2, program_id, t0))
                rollout = [p["id"] for p in projs if any(k in (p["name"] + p.get("project_type", "")).lower() for k in ("market", "cutover", "rollout", "deploy", "wave"))]
                for i, pid in enumerate(rollout[:4]):
                    db.execute("INSERT OR IGNORE INTO roadmap_wave_projects (wave_id, program_id, project_id, sort_order) VALUES (?,?,?,?)", (w1 if i < 2 else w2, program_id, pid, i))
                solo = next((p["id"] for p in projs if p["id"] not in rollout), None)
                if solo:
                    pr = next(p for p in projs if p["id"] == solo)
                    db.execute("INSERT INTO roadmap_items (id, program_id, track_id, item_type, title, project_id, start_date, end_date, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,datetime('now'),datetime('now'))", ("RMI-" + uuid.uuid4().hex[:6].upper(), program_id, t0, "project", pr["name"], solo, pr["start_date"] or f"{first_year}-01-01", pr.get("go_live_date") or pr.get("end_date") or f"{first_year}-12-31"))
                m1 = "RMI-" + uuid.uuid4().hex[:6].upper(); g1 = "RMI-" + uuid.uuid4().hex[:6].upper(); g2 = "RMI-" + uuid.uuid4().hex[:6].upper()
                db.execute("INSERT INTO roadmap_items (id, program_id, track_id, item_type, title, start_date, end_date, created_at, updated_at) VALUES (?,?,?,?,?,?,?,datetime('now'),datetime('now'))", (m1, program_id, t0, "milestone", "Template Release 1", f"{first_year}-06-30", f"{first_year}-06-30"))
                db.execute("INSERT INTO roadmap_items (id, program_id, track_id, item_type, title, start_date, end_date, created_at, updated_at) VALUES (?,?,?,?,?,?,?,datetime('now'),datetime('now'))", (g1, program_id, t0, "go_live", "Wave 1 Go-Live", f"{first_year}-12-31", f"{first_year}-12-31"))
                db.execute("INSERT INTO roadmap_items (id, program_id, track_id, item_type, title, start_date, end_date, created_at, updated_at) VALUES (?,?,?,?,?,?,?,datetime('now'),datetime('now'))", (g2, program_id, t0, "go_live", "Wave 2 Go-Live", f"{second_year}-12-31", f"{second_year}-12-31"))
                for a, b in ((w1, g1), (g1, w2), (w2, g2)):
                    db.execute("INSERT OR IGNORE INTO roadmap_dependencies (id, program_id, source_item_id, target_item_id, dependency_type, created_at) VALUES (?,?,?,?,?,datetime('now'))", ("RDEP-" + uuid.uuid4().hex[:6].upper(), program_id, a, b, "FS"))
                db.commit()
                items = rows(db.execute("SELECT * FROM roadmap_items WHERE program_id=? ORDER BY start_date", (program_id,)))
                for it in items:
                    it["projects"] = rows(db.execute("SELECT p.id, p.name, p.status, p.light, p.sap_phase, p.entity_id, e.name AS entity_name FROM roadmap_wave_projects wp JOIN projects p ON p.id=wp.project_id LEFT JOIN entities e ON e.id=p.entity_id WHERE wp.wave_id=? ORDER BY wp.sort_order", (it["id"],))) if it["item_type"] == "wave" else []
                deps = rows(db.execute("SELECT * FROM roadmap_dependencies WHERE program_id=?", (program_id,)))
                imap = {i["id"]: i for i in items}
                for d in deps:
                    src, tgt = imap.get(d["source_item_id"]), imap.get(d["target_item_id"])
                    d["is_violation"] = bool(src and tgt and d["dependency_type"] == "FS" and tgt["start_date"] < src["end_date"])
                placed = {i.get("project_id") for i in items if i["item_type"] == "project"}
            unplaced = [p["id"] for p in projs if p["id"] not in in_waves and p["id"] not in placed]
            for item in items:
                if item["item_type"] == "project" and item.get("project_id") and not item.get("project"):
                    project = db.execute("SELECT p.id, p.name, p.status, p.light, p.sap_phase, p.entity_id, e.name AS entity_name FROM projects p LEFT JOIN entities e ON e.id=p.entity_id WHERE p.id=?", (item["project_id"],)).fetchone()
                    item["project"] = dict(project) if project else None
                for project in item.get("projects") or []:
                    _attach_roadmap_entity_scope(project, entity_names, scope_map)
                if item.get("project"):
                    _attach_roadmap_entity_scope(item["project"], entity_names, scope_map)
            track_layout, layout_height = _pack_roadmap_layout(db, tracks, items, bars)
            return self._send(200, {
                "program_id": program_id, "settings": settings, "tracks": tracks, "releases": releases,
                "bars": bars, "items": items, "dependencies": deps, "track_layout": track_layout, "layout_height": layout_height,
                "unassigned_projects": unassigned, "unplaced_projects": unplaced,
                "all_program_projects": [{"id": p["id"], "name": p["name"], "start_date": p.get("start_date") or "", "end_date": p.get("go_live_date") or p.get("end_date") or "", "entity_id": p.get("entity_id"), "entity_name": p.get("entity_name", ""), "entity_scopes": p.get("entity_scopes", [])} for p in projs],
                "today": date.today().isoformat(), "programs": [{"id": p["id"], "name": p["name"]} for p in rows(db.execute("SELECT id, name FROM programs WHERE status='active'"))], "view_mode": view_mode,
            })
        if path == "/api/admin/role-menus":
            me = self._user()
            if not me: return self._send(401, {"error": "Not logged in"})
            if me["role"] != "admin": return self._send(403, {"error": "admin only"})
            ut = query_params(self.path).get("user_type", ["admin"])[0]
            sb, sub = _role_menus(db, ut)
            return self._send(200, {"user_type": ut, "sidebar_items": sb, "settings_submenus": sub, "user_types": _role_user_types(db)})
        if path == "/api/preferences":
            me = self._user()
            if not me: return self._send(401, {"error": "Not logged in"})
            r = db.execute("SELECT * FROM user_preferences WHERE username=?", (me["username"],)).fetchone()
            if r:
                out = dict(r)
                out["dashboard_config"] = json_object(r["dashboard_config_json"], {})
            else:
                out = {"username": me["username"], "theme_mode": "light", "background_preset": "icy_blue", "glass_intensity": "balanced", "accent_color": "#2563EB", "dashboard_config": {}}
            out["dashboard_config"] = merged_dashboard_config(out.get("dashboard_config"))
            dc = out["dashboard_config"]
            out["unsplash_photo"] = _daily_unsplash(dc, dc.get("unsplash_category", "nordic")) if dc.get("unsplash_enabled", True) and not dc.get("unsplash_custom_url") else ({"url": dc["unsplash_custom_url"], "photographer": "Custom", "category": "custom", "date_key": date.today().isoformat(), "id": "custom"} if dc.get("unsplash_custom_url") else None)
            return self._send(200, out)
        if path == "/api/menu-config":
            me = self._user()
            if not me: return self._send(401, {"error": "Not logged in"})
            is_admin = me["role"] == "admin"
            ut = me["user_type"] if "user_type" in me.keys() else ("admin" if is_admin else "consultant")
            sb_items, submenus = _role_menus(db, ut)
            module_rows = rows(db.execute("SELECT name, id, route_view, enabled FROM app_modules"))
            module_state = {r["name"]: bool(r["enabled"]) for r in module_rows}
            module_state.update({r["id"]: bool(r["enabled"]) for r in module_rows if r.get("id")})
            module_state.update({r["route_view"]: bool(r["enabled"]) for r in module_rows if r["route_view"]})
            permissions = _perms(me)

            def enabled(item):
                required = item.get("requires_module", "")
                return not required or module_state.get(required, False)

            def allowed(item):
                if not item.get("visible", False) or not enabled(item):
                    return False
                if item.get("admin_only") and not is_admin:
                    return False
                required = item.get("requires_perm", "")
                if required and not permissions.get(required, False):
                    return required == "can_time_report" and permissions.get("can_approve_time", False)
                return True

            for item in sb_items + submenus:
                item["module_enabled"] = enabled(item)
            eff = [item for item in sb_items if item["id"] != "settings" and allowed(item)]
            visible_submenus = [item for item in submenus if allowed(item)]
            return self._send(200, {"items": eff, "sidebar_items": eff, "settings_submenus": visible_submenus, "all_items": sb_items if is_admin else [], "is_admin": is_admin, "user_type": ut})
        if path == "/api/status-reports":
            me = self._user()
            if not me: return self._send(401, {"error": "Not logged in"})
            pq = query_params(self.path)
            g = lambda k, d=None: pq.get(k, [d])[0]
            sql = "SELECT * FROM weekly_status_reports WHERE 1=1"; args = []
            if g("program_id"): sql += " AND program_id=?"; args.append(g("program_id"))
            if g("project_id"): sql += " AND project_id=?"; args.append(g("project_id"))
            if g("status"): sql += " AND status=?"; args.append(g("status"))
            if g("q"): sql += " AND (id LIKE ? OR summary LIKE ?)"; args += [f"%{g('q')}%"] * 2
            if g("week"):
                y, w = g("week").split("-W"); sql += " AND iso_year=? AND iso_week=?"; args += [int(y), int(w)]
            sql += " ORDER BY iso_year DESC, iso_week DESC, project_id ASC"
            reps = rows(db.execute(sql, args))
            out = []
            for r in reps:
                r = dict(r)
                if r["status"] == "draft":
                    rag = _compute_project_hub_rag(db, r["project_id"])
                    db.execute("UPDATE weekly_status_reports SET hub_rag=?, hub_rag_reason=?, updated_at=datetime('now') WHERE id=?", (rag["rag"], rag["reason"], r["id"]))
                    r["hub_rag"], r["hub_rag_reason"] = rag["rag"], rag["reason"]
                    r["deliverables"] = rag["deliverables"]; r["raid"] = rag["raid"]
                else:
                    r["deliverables"] = json_object(r["deliverables_snapshot_json"], [])
                    r["raid"] = json_object(r["raid_snapshot_json"], [])
                r["project_name"] = (db.execute("SELECT name FROM projects WHERE id=?", (r["project_id"],)).fetchone() or {"name": r["project_id"]})["name"]
                r["program_name"] = (db.execute("SELECT name FROM programs WHERE id=?", (r["program_id"],)).fetchone() or {"name": ""})["name"] if r["program_id"] else ""
                out.append(r)
            db.commit()
            today = date.today(); iso = today.isocalendar()
            all_weeks = sorted({(r["iso_year"], r["iso_week"]) for r in rows(db.execute("SELECT DISTINCT iso_year, iso_week FROM weekly_status_reports"))}, reverse=True)
            kpis = {"current_week_label": f"W{iso[1]:02d} · {iso[0]}", "total_projects": db.execute("SELECT COUNT(*) c FROM projects").fetchone()["c"],
                    "saved_this_week": sum(1 for r in out if r["iso_year"] == iso[0] and r["iso_week"] == iso[1] and r["status"] == "saved"),
                    "pending_drafts": sum(1 for r in out if r["status"] == "draft"),
                    "rag_counts": {"green": sum(1 for r in out if r["hub_rag"] == "green"), "amber": sum(1 for r in out if r["hub_rag"] == "amber"), "red": sum(1 for r in out if r["hub_rag"] == "red")},
                    "available_weeks": [f"{y}-W{w:02d}" for y, w in all_weeks]}
            return self._send(200, {"reports": out, "kpis": kpis})
        if path.startswith("/api/status-reports/") and path.count("/") == 3:
            me = self._user()
            if not me: return self._send(401, {"error": "Not logged in"})
            rid = path.split("/api/status-reports/")[-1]
            r = db.execute("SELECT * FROM weekly_status_reports WHERE id=?", (rid,)).fetchone()
            if not r: return self._send(404, {"error": "not found"})
            r = dict(r)
            if r["status"] == "draft":
                rag = _compute_project_hub_rag(db, r["project_id"])
                r["deliverables"] = rag["deliverables"]; r["raid"] = rag["raid"]; r["hub_rag"] = rag["rag"]; r["hub_rag_reason"] = rag["reason"]
            else:
                r["deliverables"] = json_object(r["deliverables_snapshot_json"], []); r["raid"] = json_object(r["raid_snapshot_json"], [])
            previous = (date.fromisocalendar(r["iso_year"], r["iso_week"], 1) - timedelta(days=7)).isocalendar()
            prev = db.execute("SELECT id FROM weekly_status_reports WHERE project_id=? AND iso_year=? AND iso_week=?", (r["project_id"], previous[0], previous[1])).fetchone()
            r["previous_week_report_id"] = prev["id"] if prev else None
            return self._send(200, r)
        if path == "/api/kanban/setup":
            me = self._user()
            if not me: return self._send(401, {"error": "Not logged in"})
            tables = {r[0] for r in db.execute("SELECT name FROM sqlite_master WHERE type='table'")}
            customers = rows(db.execute("SELECT c.*, (SELECT COUNT(*) FROM contracts ct WHERE ct.customer_id=c.id) AS contract_count, (SELECT COUNT(*) FROM programs p WHERE p.customer_id=c.id) AS program_count FROM customers c ORDER BY c.name")) if "customers" in tables else []
            progs = rows(db.execute("SELECT * FROM programs ORDER BY sort_order, name"))
            projects = rows(db.execute("SELECT p.*, (SELECT COUNT(*) FROM deliverables d WHERE d.project_id=p.id) AS deliverable_count, (SELECT COUNT(*) FROM deliverables d WHERE d.project_id=p.id AND d.state IN ('completed','accepted','approved','verified')) AS completed_deliverable_count FROM projects p ORDER BY p.kanban_order, p.name"))
            mapped = {r["project_id"]: r["program_id"] for r in db.execute("SELECT project_id, program_id FROM program_projects")} if "program_projects" in tables else {p["id"]: p["program_id"] for p in projects}
            contracts = rows(db.execute("SELECT c.*, (SELECT GROUP_CONCAT(program_id) FROM program_contracts pc WHERE pc.contract_id=c.id) AS program_ids FROM contracts c ORDER BY c.is_default DESC, c.name")) if "contracts" in tables else []
            pc = {}
            if "program_contracts" in tables:
                for r in db.execute("SELECT * FROM program_contracts"):
                    pc.setdefault(r["program_id"], []).append({"contract_id": r["contract_id"], "is_primary": r["is_primary"]})
            out_p = []
            for p in progs:
                p["contract_ids"] = [c["contract_id"] for c in pc.get(p["id"], [])]
                p["primary_contract_id"] = next((c["contract_id"] for c in pc.get(p["id"], []) if c["is_primary"]), None)
                p["project_ids"] = [pid for pid, pg in mapped.items() if pg == p["id"]]
                p["deliverable_count"] = db.execute("SELECT COUNT(*) c FROM deliverables d JOIN projects pr ON pr.id=d.project_id WHERE pr.program_id=?", (p["id"],)).fetchone()["c"]
                p["completed_deliverable_count"] = db.execute("SELECT COUNT(*) c FROM deliverables d JOIN projects pr ON pr.id=d.project_id WHERE pr.program_id=? AND d.state IN ('completed','accepted','approved','verified')", (p["id"],)).fetchone()["c"]
                p["active_period_count"] = db.execute("SELECT COUNT(*) c FROM time_reports WHERE program_id=? AND status IN ('submitted','approved','invoiced','paid')", (p["id"],)).fetchone()["c"]
                p["draft_period_count"] = db.execute("SELECT COUNT(*) c FROM time_reports WHERE program_id=? AND status='draft'", (p["id"],)).fetchone()["c"]
                p["progress_pct"] = round(p["completed_deliverable_count"] / p["deliverable_count"] * 100) if p["deliverable_count"] else 0
                p["calculated_rag"] = "on_track"
                out_p.append(p)
            for pr in projects:
                pr["program_id"] = mapped.get(pr["id"], pr["program_id"])
                pr["progress_pct"] = round(pr["completed_deliverable_count"] / pr["deliverable_count"] * 100) if pr["deliverable_count"] else 0
                pr["calculated_rag"] = "delayed" if pr.get("end_date") and pr["end_date"] < date.today().isoformat() and pr.get("status") != "completed" else ("completed" if pr.get("status") == "completed" else ("at_risk" if pr.get("light") == "amber" else "on_track"))
            for c in contracts:
                c["program_ids"] = (c["program_ids"] or "").split(",") if c["program_ids"] else []
            shared = db.execute("SELECT value FROM app_settings WHERE key='allow_shared_projects'").fetchone()["value"] == "1"
            wip = int(db.execute("SELECT value FROM app_settings WHERE key='kanban_wip_limit_default'").fetchone()["value"] or 6)
            auto = db.execute("SELECT value FROM app_settings WHERE key='kanban_autosave_mapping'").fetchone()["value"] == "1"
            pids_mapped = set(mapped)
            linked_c = {c["contract_id"] for v in pc.values() for c in v}
            return self._send(200, {"customers": customers, "programs": out_p, "projects": projects, "unassigned_project_ids": [p["id"] for p in projects if p["id"] not in pids_mapped],
                "contracts": contracts, "unlinked_contract_ids": [c["id"] for c in contracts if c["id"] not in linked_c], "contracts_enabled": "contracts" in tables,
                "allow_shared_projects": shared, "wip_limit_default": wip, "autosave_mapping": auto,
                "setup_steps": {"has_customers": len(customers) > 0, "has_contracts": len(contracts) > 0, "has_programs": len(progs) > 0, "has_mapped_projects": len(pids_mapped) > 0, "has_periods": db.execute("SELECT COUNT(*) c FROM time_reports").fetchone()["c"] > 0}})
        if path == "/api/kanban/program-flow":
            me = self._user()
            if not me: return self._send(401, {"error": "Not logged in"})
            params = query_params(self.path)
            def qp(k, d=None): return query_value(params, k, d)
            mode = qp("mode", "phases")
            program_id = qp("program_id") or ""
            dept = qp("department") or ""
            owner = qp("owner") or ""
            ragf = qp("rag") or ""
            qv = qp("q") or ""
            strict = qp("strict_governance", "0") == "1"
            tables = {r[0] for r in db.execute("SELECT name FROM sqlite_master WHERE type='table'")}
            phases = rows(db.execute("SELECT * FROM program_phases ORDER BY position"))
            if not phases:
                phases = [{"id": sp, "name": sp, "position": i} for i, sp in enumerate(sorted({p.get("sap_phase") or "Discover" for p in rows(db.execute("SELECT sap_phase FROM projects"))}))]
            gates = rows(db.execute("SELECT * FROM gates ORDER BY scheduled_date"))
            wip = db.execute("SELECT value FROM app_settings WHERE key='kanban_wip_limit_default'").fetchone()["value"]
            dcols = [r[1] for r in db.execute("PRAGMA table_info(deliverables)")]
            STATUSES = ["not_started", "in_progress", "in_review", "blocked", "completed", "accepted", "approved", "verified"]
            present = {r[0] for r in db.execute("SELECT DISTINCT state FROM deliverables")}
            deliverable_columns = [st for st in STATUSES if st in present] or STATUSES
            dsql = "SELECT * FROM deliverables WHERE 1=1"; dargs = []
            if program_id:
                pids = [r[0] for r in db.execute("SELECT project_id FROM program_projects WHERE program_id=?", (program_id,))] if "program_projects" in tables else [r[0] for r in db.execute("SELECT id FROM projects WHERE program_id=?", (program_id,))]
                dsql += " AND project_id IN (%s)" % ",".join("?" * len(pids)); dargs += pids
            if dept: dsql += " AND project_id IN (SELECT id FROM projects WHERE department=?)"; dargs.append(dept)
            if owner: dsql += " AND owner=?"; dargs.append(owner)
            if qv: dsql += " AND (id LIKE ? OR title LIKE ?)"; dargs += [f"%{qv}%"] * 2
            dels = rows(db.execute(dsql + " ORDER BY kanban_order, due_date", dargs))
            cards = []
            for d in dels:
                is_generic = (d.get("owner") or "").lower() in ("", "team", "tbc", "tbd", "unassigned", "workstream")
                rag = "delayed" if d.get("due_date") and d["due_date"] < date.today().isoformat() and d["state"] not in ("completed", "accepted", "approved", "verified") else ("completed" if d["state"] in ("completed", "accepted", "approved", "verified") else "on_track")
                if strict and d["state"] in ("completed", "accepted", "approved", "verified") and not d.get("evidence_ref"): rag = "at_risk"
                cards.append({"id": d["id"], "title": d["title"], "column_id": d["state"], "sort_order": d.get("kanban_order", 0), "project_id": d.get("project_id"), "owner": d.get("owner"), "is_generic_owner": is_generic, "target_date": d.get("due_date"), "evidence_link": d.get("evidence_ref"), "is_unverified": strict and d["state"] in ("completed", "accepted", "approved", "verified") and not d.get("evidence_ref"), "calculated_rag": rag, "open_risk_count": db.execute("SELECT COUNT(*) c FROM raid WHERE status!='closed'").fetchone()["c"]})
            if ragf: cards = [c for c in cards if c["calculated_rag"] == ragf]
            projs = rows(db.execute("SELECT id, name, sap_phase, program_phase_id, pm, department, light, status, end_date, kanban_order FROM projects ORDER BY kanban_order, name"))
            ph_by_id = {ph["id"]: ph["id"] for ph in phases}
            ph_by_name = {str(ph.get("name") or ""): ph["id"] for ph in phases}
            pcards = [{"id": p["id"], "title": p["name"], "column_id": ph_by_id.get(p.get("program_phase_id")) or ph_by_name.get(p.get("sap_phase")) or (phases[0]["id"] if phases else "Discover"), "sap_phase": p.get("sap_phase"), "sort_order": p.get("kanban_order", 0), "owner": p.get("pm"), "calculated_rag": "delayed" if p.get("status") not in ("completed",) and p.get("end_date") and p["end_date"] < date.today().isoformat() else ("completed" if p.get("status") == "completed" else ("at_risk" if p.get("light") == "amber" else "on_track"))} for p in projs]
            return self._send(200, {"phases": phases, "gates": gates, "deliverable_columns": deliverable_columns, "cards": cards if mode == "deliverables" else pcards,
                "wip_limit": int(wip), "filter_options": {"programs": [{"id": p["id"], "name": p["name"]} for p in rows(db.execute("SELECT id, name FROM programs"))], "departments": sorted({p.get("department") for p in projs if p.get("department")}), "owners": sorted({p.get("pm") for p in projs if p.get("pm")})}})
        if path == "/api/program-dashboard":
            me = self._user()
            if not me: return self._send(401, {"error": "Not logged in"})
            return self._send(200, build_program_dashboard(db, self.path))
        if path == "/api/dashboard":
            return self._send(200, build_dashboard(db))
        if path == "/api/briefing":
            return self._send(200, build_briefing(db))
        if path == "/api/gates":
            gates = rows(db.execute("SELECT * FROM gates"))
            for g in gates:
                g["readiness"] = gate_readiness(db, g["id"])
            return self._send(200, gates)
        if path.startswith("/api/gates/") and path.endswith("/report"):
            gid = path.split("/")[3]
            g = db.execute("SELECT * FROM gates WHERE id=?", (gid,)).fetchone()
            if not g:
                return self._send(404, {"error": "gate not found"})
            out = dict(g)
            out["readiness"] = gate_readiness(db, gid)
            out["conditions"] = rows(db.execute("SELECT * FROM conditions WHERE gate_id=? ORDER BY due_date", (gid,)))
            rep = db.execute("SELECT * FROM gate_reports WHERE gate_id=?", (gid,)).fetchone()
            out["report_config"] = dict(rep) if rep else {"gate_id": gid, "logo": "", "logo_name": "", "front_title": "", "front_description": ""}
            out["mrf"] = mrf_compute(db, gid)
            return self._send(200, out)
        if path.startswith("/api/gates/"):
            gid = path.split("/")[-1]
            g = db.execute("SELECT * FROM gates WHERE id=?", (gid,)).fetchone()
            if not g:
                return self._send(404, {"error": "gate not found"})
            out = dict(g)
            out["readiness"] = gate_readiness(db, gid)
            out["conditions"] = rows(db.execute("SELECT * FROM conditions WHERE gate_id=?", (gid,)))
            return self._send(200, out)
        if path == "/api/deliverables":
            return self._send(200, rows(db.execute("SELECT * FROM deliverables ORDER BY due_date")))
        if path == "/api/conditions":
            return self._send(200, rows(db.execute("SELECT * FROM conditions ORDER BY due_date")))
        if path == "/api/decisions":
            return self._send(200, rows(db.execute("SELECT * FROM decisions ORDER BY needed_by")))
        if path == "/api/ledger":
            return self._send(200, rows(db.execute("SELECT * FROM decisions ORDER BY raised_date DESC")))
        if path == "/api/raid":
            return self._send(200, rows(db.execute("SELECT * FROM raid ORDER BY raised_date DESC")))
        if path == "/api/workstreams":
            return self._send(200, rows(db.execute("SELECT * FROM workstreams")))
        if path == "/api/evidence":
            return self._send(200, rows(db.execute("SELECT * FROM evidence")))
        if path == "/api/kanban/columns":
            return self._send(200, rows(db.execute("SELECT * FROM kanban_columns ORDER BY position")))
        if path == "/api/qa/nightly/latest":
            return self._send(200, nightly_report_snapshot())
        if path == "/api/app-store":
            me = self._user()
            if not me: return self._send(401, {"error": "Not logged in"})
            mods = [_store_item(row, "module") for row in db.execute("SELECT * FROM app_modules ORDER BY sort_order, label")]
            agents = [_store_item(row, "agent") for row in db.execute("SELECT * FROM ai_agents ORDER BY fabric_group, position, name")]
            return self._send(200, {"modules": mods, "agents": agents, "counts": {"modules_installed": sum(1 for m in mods if m["enabled"]), "modules_total": len(mods), "agents_installed": sum(1 for a in agents if a["enabled"]), "agents_total": len(agents), "total_installed": sum(1 for m in mods if m["enabled"]) + sum(1 for a in agents if a["enabled"])}, "mistral_configured": bool(db.execute("SELECT value FROM app_settings WHERE key='mistral_api_key' AND value<>''").fetchone()), "is_admin": me["role"] == "admin"})
        if path == "/api/app-store/detail":
            params = query_params(self.path)
            kind = query_value(params, "kind")
            item_id = query_value(params, "id")
            if not item_id:
                raise ValueError("id is required")
            item = _find_store_item(db, kind, item_id)
            if not item:
                return self._send(404, {"error": "app not found"})
            return self._send(200, {"ok": True, **item})
        if path == "/api/files":
            directory = get_export_dir()
            files = []
            with os.scandir(directory) as entries:
                for entry in entries:
                    if not entry.is_file(follow_symlinks=False):
                        continue
                    stat = entry.stat(follow_symlinks=False)
                    files.append({"filename": entry.name, "size": stat.st_size, "modified_at": datetime.fromtimestamp(stat.st_mtime, timezone.utc).isoformat()})
            files.sort(key=lambda item: (item["modified_at"], item["filename"]), reverse=True)
            return self._send(200, {"files": files[:200]})
        if path == "/api/modules":
            return self._send(200, rows(db.execute("SELECT * FROM app_modules ORDER BY label")))
        if path == "/api/workspace-plan":
            return self._send(200, _workspace_plan(db))
        if path == "/api/me":
            u = self._user()
            if not u: return self._send(401, {"error": "Not logged in"})
            user_type = str(_perm_value(u, "user_type", "") or ("admin" if _is_admin(u) else "consultant")).strip().lower()
            return self._send(200, {
                "username": u["username"],
                "name": u["name"],
                "first_name": str(_perm_value(u, "first_name", "") or ""),
                "last_name": str(_perm_value(u, "last_name", "") or ""),
                "employer_company": str(_perm_value(u, "employer_company", "") or ""),
                "employer_entity_id": str(_perm_value(u, "employer_entity_id", "") or ""),
                "role": u["role"],
                "user_type": user_type,
                "user_type_label": USER_TYPE_LABELS.get(user_type, "Team Member"),
                "email": str(_perm_value(u, "email", "") or ""),
                "labels": str(_perm_value(u, "labels", "") or ""),
                "permissions": _perms(u),
                "plan": _workspace_plan(db),
                "version": APP_VERSION,
            })
        if path == "/api/industries":
            me = self._user()
            if not me: return self._send(401, {"error": "Not logged in"})
            include_inactive = _bool_value(query_value(query_params(self.path), "include_inactive"))
            return self._send(200, {"items": _industry_items(db, include_inactive)})
        if path == "/api/holiday-calendars":
            me = self._user()
            if not me: return self._send(401, {"error": "Not logged in"})
            params = query_params(self.path)
            country = query_value(params, "country_code").strip().upper()
            include_inactive = _bool_value(query_value(params, "include_inactive"))
            sql = "SELECT * FROM holiday_calendars"
            args = []
            clauses = []
            if country:
                clauses.append("UPPER(country_code)=?")
                args.append(country)
            if not include_inactive:
                clauses.append("active=1")
            if clauses:
                sql += " WHERE " + " AND ".join(clauses)
            items = []
            for calendar in rows(db.execute(sql + " ORDER BY country_code", args)):
                holiday_sql = "SELECT id, country_code, holiday_date, name, day_type, is_de_facto, active FROM public_holidays WHERE UPPER(country_code)=?"
                holiday_args = [calendar["country_code"].upper()]
                if not include_inactive:
                    holiday_sql += " AND active=1"
                calendar["holidays"] = rows(db.execute(holiday_sql + " ORDER BY holiday_date, name", holiday_args))
                items.append(calendar)
            return self._send(200, {"items": items})
        link_options_match = re.fullmatch(r"/api/customers/([^/]+)/link-options", path)
        if link_options_match:
            me = self._user()
            if not me: return self._send(401, {"error": "Not logged in"})
            customer_id = link_options_match.group(1)
            if not db.execute("SELECT 1 FROM customers WHERE id=?", (customer_id,)).fetchone():
                return self._send(404, {"error": "customer not found"})
            return self._send(200, {
                "contracts": rows(db.execute("SELECT id, name, supplier_contract_id, status FROM contracts WHERE customer_id IS NULL OR TRIM(customer_id)='' ORDER BY name LIMIT 100")),
                "programs": rows(db.execute("SELECT id, name, code, status FROM programs WHERE customer_id IS NULL OR TRIM(customer_id)='' ORDER BY name LIMIT 100")),
                "entities": rows(db.execute("SELECT id, name, code, status FROM entities WHERE customer_id IS NULL OR TRIM(customer_id)='' ORDER BY name LIMIT 100")),
                "time_reports": rows(db.execute("""SELECT id, owner, period, period_start, period_end, status, contract_id, program_id FROM time_reports
                    WHERE needs_link=1 OR contract_id IS NULL OR TRIM(contract_id)='' OR program_id IS NULL OR TRIM(program_id)=''
                    ORDER BY period_start DESC, id DESC LIMIT 100""")),
                "linked_programs": rows(db.execute("SELECT id, name, code FROM programs WHERE customer_id=? ORDER BY name", (customer_id,))),
                "linked_contracts": rows(db.execute("SELECT id, name, supplier_contract_id FROM contracts WHERE customer_id=? ORDER BY name", (customer_id,))),
            })
        customer_match = re.fullmatch(r"/api/customers/([^/]+)", path)
        if customer_match:
            me = self._user()
            if not me: return self._send(401, {"error": "Not logged in"})
            detail = _customer_detail(db, customer_match.group(1))
            if not detail:
                return self._send(404, {"error": "customer not found"})
            return self._send(200, detail)
        if path == "/api/customers":
            me = self._user()
            if not me: return self._send(401, {"error": "Not logged in"})
            st = ""
            if "status=" in self.path: st = query_params(self.path).get("status", [""])[0]
            q = "SELECT c.*, (SELECT COUNT(*) FROM contracts ct WHERE ct.customer_id=c.id) AS contract_count, (SELECT COUNT(*) FROM programs p WHERE p.customer_id=c.id) AS program_count, (SELECT COUNT(*) FROM projects pr JOIN program_projects pp ON pp.project_id=pr.id JOIN programs p2 ON p2.id=pp.program_id WHERE p2.customer_id=c.id) AS project_count, (SELECT COUNT(*) FROM customer_contacts cc WHERE cc.customer_id=c.id) AS contact_count FROM customers c"
            args = ()
            if st in ("active","archived"): q += " WHERE c.status=?"; args = (st,)
            return self._send(200, rows(db.execute(q + " ORDER BY c.name", args)))
        if path == "/api/entities":
            me = self._user()
            if not me: return self._send(401, {"error": "Not logged in"})
            status = query_value(query_params(self.path), "status")
            sql = "SELECT e.*, (SELECT COUNT(*) FROM projects p WHERE p.entity_id=e.id) AS project_count, (SELECT COUNT(*) FROM entities child WHERE child.parent_id=e.id) AS child_count FROM entities e"
            args = ()
            if status in ("active", "archived"):
                sql += " WHERE e.status=?"
                args = (status,)
            return self._send(200, rows(db.execute(sql + " ORDER BY e.name", args)))
        if path == "/api/contracts":
            me = self._user()
            if not me: return self._send(401, {"error": "Not logged in"})
            st = ""
            st = query_value(query_params(self.path), "status")
            q = "SELECT c.*, (SELECT GROUP_CONCAT(program_id) FROM program_contracts pc WHERE pc.contract_id=c.id) AS program_ids, COALESCE((SELECT SUM(te.hours * COALESCE(c.default_hourly_rate,0)) FROM time_reports r JOIN time_entries te ON te.time_report_id=r.id WHERE r.contract_id=c.id AND r.status IN ('submitted','approved','invoiced','paid')),0) AS prior_submitted_amount FROM contracts c"
            args = ()
            if st in ("active","archived"): q += " WHERE c.status=?"; args = (st,)
            q += " ORDER BY c.is_default DESC, c.name"
            return self._send(200, rows(db.execute(q, args)))
        if path.startswith("/api/timereport/") and path.endswith("/detail"):
            me = self._user()
            if not me: return self._send(401, {"error": "Not logged in"})
            rid = path.split("/api/timereport/")[-1].split("/")[0]
            detail = self._report_detail(db, rid, me)
            if "error" in detail:
                return self._send(404, detail)
            return self._send(200, detail)
        if path == "/api/timereports/overview-gantt":
            me = self._user()
            if not me: return self._send(401, {"error": "Not logged in"})
            pq = query_params(self.path)
            g = lambda k, d=None: pq.get(k, [d])[0]
            year_f = g("year", "all")
            program_id, contract_id, status_f, qv = g("program_id"), g("contract_id"), g("status"), g("q")
            sql = "SELECT r.*, pg.name AS program_name, c.name AS contract_name, c.supplier_contract_id, c.client_name AS customer_name, c.contract_role, c.currency, c.default_hourly_rate, c.overtime_rate, c.standby_rate, c.travel_rate, c.total_budget, c.billing_email FROM time_reports r LEFT JOIN programs pg ON pg.id=r.program_id LEFT JOIN contracts c ON c.id=r.contract_id WHERE (r.owner=? OR ?='admin')"
            args = [me["username"], me["role"]]
            if year_f and year_f != "all": sql += " AND substr(r.period_start,1,4)=?"; args.append(year_f)
            if program_id: sql += " AND r.program_id=?"; args.append(program_id)
            if contract_id: sql += " AND r.contract_id=?"; args.append(contract_id)
            if status_f: sql += " AND r.status=?"; args.append(status_f)
            if qv: sql += " AND (r.id LIKE ? OR pg.name LIKE ? OR c.name LIKE ?)"; args += [f"%{qv}%"]*3
            reps = rows(db.execute(sql, args))
            available_years = sorted({r[0] for r in db.execute("SELECT DISTINCT substr(period_start,1,4) FROM time_reports WHERE (owner=? OR ?='admin')", (me["username"], me["role"])) if r[0]} | {str(date.today().year)}, reverse=True)
            # sort: current month first, then strictly descending past, then future
            cur_ym = date.today().strftime("%Y-%m")
            def pk(r): return r.get("period") or (r["period_start"] or "")[:7]
            reps = (sorted([r for r in reps if pk(r) == cur_ym], key=lambda r: (r.get("version", 1), r.get("created_at") or ""), reverse=True)
                    + sorted([r for r in reps if pk(r) < cur_ym], key=lambda r: (pk(r), r.get("version", 1), r.get("created_at") or ""), reverse=True)
                    + sorted([r for r in reps if pk(r) > cur_ym], key=lambda r: (pk(r), r.get("version", 1))))
            import datetime as _dt
            periods = []
            status_totals = {k: {"hours": 0.0, "amount": 0.0, "count": 0} for k in ("draft", "submitted", "approved", "invoiced", "paid")}
            for r in reps:
                period = r.get("period") or r["period_start"][:7]
                rate = r["default_hourly_rate"] or 0
                cur = r["currency"] or "SEK"
                entries = entries_for_report(db, r)
                def erate(e):
                    rt = e.get("rate_type") or "standard"
                    if rt == "overtime" and r.get("overtime_rate"):
                        return r["overtime_rate"]
                    if rt == "standby" and r.get("standby_rate"):
                        return r["standby_rate"]
                    if rt == "travel" and r.get("travel_rate"):
                        return r["travel_rate"]
                    return rate
                hours = sum(e["hours"] for e in entries)
                amt = round(sum(e["hours"] * erate(e) for e in entries), 2)
                st = r["status"]
                status_totals.setdefault(st, {"hours": 0.0, "amount": 0.0, "count": 0})
                status_totals[st]["hours"] += hours; status_totals[st]["amount"] += amt; status_totals[st]["count"] += 1
                # ISO weeks of this month (Thursday rule), deduped
                y, m = int(period[:4]), int(period[5:7])
                first = _dt.date(y, m, 1); last = _dt.date(y + (m == 12), (m % 12) + 1, 1) - _dt.timedelta(days=1)
                weeks = []; seen = set()
                w = first - _dt.timedelta(days=first.weekday())
                slot = 1
                while w <= last:
                    thu = w + _dt.timedelta(days=3)
                    if thu.year == y and thu.month == m and w.isocalendar()[1] not in seen:
                        seen.add(w.isocalendar()[1])
                        we = w + _dt.timedelta(days=6)
                        def in_week(e):
                            taken_on = entry_date(e)
                            return taken_on is not None and w <= taken_on <= we
                        lh = sum(e["hours"] for e in entries if in_week(e))
                        target = 40
                        weeks.append({"slot": slot, "iso_week": f"W{w.isocalendar()[1]:02d}", "week_start": w.isoformat(), "week_end": we.isoformat(), "target_hours": target, "logged_hours": round(lh, 2), "expected_amount": round(sum(e["hours"] * erate(e) for e in entries if in_week(e)), 2), "fill_pct": min(100, round(lh / max(target, 1) * 100)), "status": {"draft": "entered"}.get(st, st), "entry_count": sum(1 for e in entries if in_week(e))})
                        slot += 1
                    w += _dt.timedelta(weeks=1)
                ib_state = "none"
                if st in ("invoiced", "paid") or r.get("invoice_basis_sent_at"): ib_state = "sent"
                elif st == "approved": ib_state = "ready"
                elif st in ("draft", "submitted"): ib_state = "preview"
                py, pm = int(period[:4]), int(period[5:7])
                periods.append({"period": period, "label": f"{_dt.date(py, pm, 1).strftime('%b')} {py}", "report_id": r["id"], "version": r.get("version", 1), "program_id": r.get("program_id"), "program_name": r.get("program_name"), "contract_id": r.get("contract_id"), "contract_name": r.get("contract_name"), "supplier_contract_id": r.get("supplier_contract_id"), "customer_name": r.get("customer_name"), "contract_role": r.get("contract_role"), "currency": cur, "hourly_rate": rate, "status": {"draft": "entered"}.get(st, st), "logged_hours": round(hours, 2), "allocated_hours": r.get("allocated_hours"), "expected_amount": amt, "invoice_basis_state": ib_state, "invoice_basis_sent_at": r.get("invoice_basis_sent_at"), "invoice_basis_ref": r.get("invoice_basis_ref"), "weeks": weeks, "is_current": period == cur_ym})
            # contract KPIs across referenced contracts
            cids = sorted({r["contract_id"] for r in reps if r.get("contract_id")})
            cs = rows(db.execute("SELECT * FROM contracts WHERE id IN (%s)" % ",".join("?"*len(cids)), cids)) if cids else rows(db.execute("SELECT * FROM contracts WHERE status='active' ORDER BY is_default DESC LIMIT 1"))
            ac = dict(cs[0]) if contract_id and len(cs) == 1 else (dict(cs[0]) if len(cs) == 1 else None)
            rate0 = (ac or {}).get("default_hourly_rate") or 0
            cur0 = (ac or {}).get("currency") or "SEK"
            total_budget = sum(c["total_budget"] or 0 for c in cs) or None
            contract_hours = round(total_budget / rate0, 1) if (total_budget and rate0 > 0) else sum(c.get("default_period_hours") or 0 for c in cs)
            exp_h = sum(p["logged_hours"] for p in periods); exp_a = sum(p["expected_amount"] for p in periods)
            cur_period = next((p for p in periods if p["is_current"]), periods[0] if periods else None)
            kpis = {"contract_amount": total_budget, "contract_hours": contract_hours, "expected_total_amount": round(exp_a, 2), "expected_total_hours": round(exp_h, 2),
                    "remaining_amount": round((total_budget or 0) - exp_a, 2) if total_budget else None, "remaining_hours": round(contract_hours - exp_h, 1),
                    "consumed_pct": min(100, round(exp_a / total_budget * 100)) if total_budget else 0, "over_budget": bool(total_budget and exp_a > total_budget),
                    "current_month_label": cur_period["label"].split()[0] if cur_period else date.today().strftime("%b"), "current_month_amount": cur_period["expected_amount"] if cur_period else 0, "current_month_hours": cur_period["logged_hours"] if cur_period else 0}
            return self._send(200, {"year": year_f, "available_years": available_years, "active_contract": ({"id": ac["id"], "name": ac["name"], "supplier_contract_id": ac["supplier_contract_id"], "customer_name": ac.get("client_name"), "contract_role": ac.get("contract_role"), "currency": cur0, "default_hourly_rate": rate0, "total_budget": ac["total_budget"], "billing_email": ac.get("billing_email")} if ac else {"mode": "all"}), "kpis": kpis, "status_totals": status_totals, "periods": periods, "months": periods, "totals": {"total_hours": round(exp_h, 2), "total_expected_amount": round(exp_a, 2), "remaining_amount": kpis["remaining_amount"], "remaining_hours": kpis["remaining_hours"], "period_count": len(periods), "week_count": sum(len(p["weeks"]) for p in periods)}})
        if path == "/api/timereports/invoice-basis":
            me = self._user()
            if not me: return self._send(401, {"error": "Not logged in"})
            pq = query_params(self.path)
            rid = pq.get("report_id", [""])[0]
            d = self._report_detail(db, rid, me)
            if "error" in d: return self._send(404, d)
            r, c, b = d["report"], d["contract"] or {}, d["budget"]
            entries = d["entries"]
            import datetime as _dt
            weekly = {}
            proj = {}
            daily = []
            for e in entries:
                taken_on = entry_date(e)
                wk = taken_on.isocalendar() if taken_on else None
                k = f"W{wk[1]:02d}" if wk else "Undated"
                weekly.setdefault(k, {"iso_week": k, "standard_hours": 0, "overtime_hours": 0, "standby_hours": 0, "travel_hours": 0, "total_hours": 0, "amount": 0.0})
                rt = e.get("rate_type") or "standard"
                weekly[k][("standard_hours" if rt == "standard" else rt + "_hours")] = weekly[k].get(("standard_hours" if rt == "standard" else rt + "_hours"), 0) + e["hours"]
                rate = c.get("default_hourly_rate", 0) or 0
                if rt == "overtime" and c.get("overtime_rate"): rate = c["overtime_rate"]
                elif rt == "standby" and c.get("standby_rate"): rate = c["standby_rate"]
                elif rt == "travel" and c.get("travel_rate"): rate = c["travel_rate"]
                weekly[k]["total_hours"] += e["hours"]; weekly[k]["amount"] = round(weekly[k]["amount"] + e["hours"] * rate, 2)
                pj = e.get("project_id") or "—"
                proj.setdefault(pj, {"project_id": pj, "hours": 0, "amount": 0.0})
                proj[pj]["hours"] += e["hours"]; proj[pj]["amount"] = round(proj[pj]["amount"] + e["hours"] * rate, 2)
                daily.append({"entry_id": e["id"], "date": taken_on.isoformat() if taken_on else "", "iso_week": k, "project_id": pj, "rate_type": rt, "task_label": e.get("task_label", ""), "hours": e["hours"], "rate": rate, "amount": round(e["hours"] * rate, 2), "note": e.get("note", "")})
            for k in weekly: weekly[k]["amount"] = round(weekly[k]["amount"], 2)
            hist = d["history"]
            recipients = [x for x in [c.get("billing_email"), c.get("supplier_contact_email"), c.get("client_contact_email")] if x]
            sent_hist = rows(db.execute("SELECT * FROM invoice_basis_log WHERE report_id=? ORDER BY sent_at DESC", (rid,)))
            return self._send(200, {"invoice_basis_ref": f"IB-{rid}", "generated_at": datetime.now(timezone.utc).isoformat(), "period": r.get("period"), "period_start": r["period_start"], "period_end": r["period_end"], "status": r["status"], "version": r.get("version", 1),
                "customer": {"name": c.get("client_name", ""), "contact_name": c.get("client_contact_name", ""), "contact_email": c.get("client_contact_email", "")},
                "contract": {"id": c.get("id"), "name": c.get("name"), "supplier_contract_id": c.get("supplier_contract_id"), "contract_role": c.get("contract_role") or c.get("default_task_label", ""), "currency": c.get("currency", "SEK"), "default_hourly_rate": c.get("default_hourly_rate", 0), "overtime_rate": c.get("overtime_rate"), "standby_rate": c.get("standby_rate"), "travel_rate": c.get("travel_rate"), "total_budget": c.get("total_budget", 0), "remaining_amount": b["remaining_amount"], "remaining_hours": b["remaining_hours"], "notice_text": c.get("notice_text", "")},
                "program": d["program"], "worker": {"username": r["owner"], "name": r.get("worker_name") or r["owner"]},
                "weekly_breakdown": sorted(weekly.values(), key=lambda x: x["iso_week"]), "project_breakdown": list(proj.values()), "daily_entries": daily,
                "totals": {"total_hours": b["reported_hours"], "total_amount": b["reported_amount"], "prior_billed_amount": round((c.get("total_budget") or 0) - b["starting_remaining_budget"], 2), "remaining_budget_after": b["remaining_amount"], "remaining_hours_after": b["remaining_hours"]},
                "attachment": {"name": r.get("attachment_name"), "size": r.get("attachment_size")} if r.get("attachment_name") else None,
                "approval_trail": [{"at": h.get("at"), "action": h.get("action") or h.get("event_type"), "by": h.get("changed_by")} for h in hist],
                "suggested_recipients": recipients, "sent_history": sent_hist})
        if path == "/api/timereports":
            me = self._user()
            if not me: return self._send(401, {"error": "Not logged in"})
            q = "SELECT r.id, r.period, r.period_start, r.period_end, r.status, r.owner, r.worker_name, r.version, r.program_id, r.contract_id, r.needs_link, r.legacy_raw_label, r.attachment_name, COALESCE(pg.name, r.legacy_raw_label) AS program_name, COALESCE(c.name, r.legacy_raw_label) AS contract_name, c.supplier_contract_id, c.client_name, c.supplier_entity, c.currency, c.default_hourly_rate AS hourly_rate, c.overtime_rate, c.standby_rate, c.travel_rate FROM time_reports r LEFT JOIN programs pg ON pg.id=r.program_id LEFT JOIN contracts c ON c.id=r.contract_id"
            args = []
            flt = []
            if me["role"] != "admin":
                flt.append("r.owner=?"); args.append(me["username"])
            params = query_params(self.path)
            for key in ("q","program_id","contract_id","period","status","supplier_entity","client_name","worker"):
                if key in params:
                    v = query_value(params, key)
                    if key == "q": flt.append("(r.id LIKE ? OR pg.name LIKE ? OR c.name LIKE ? OR r.period LIKE ?)"); args += [f"%{v}%"]*4
                    elif key == "worker": flt.append("(r.worker_name LIKE ? OR r.owner LIKE ?)"); args += [f"%{v}%"]*2
                    elif key == "client_name": flt.append("c.client_name LIKE ?"); args.append(f"%{v}%")
                    elif key == "supplier_entity": flt.append("c.supplier_entity=?"); args.append(v)
                    else: flt.append(f"r.{key}=?"); args.append(v)
            if query_value(params, "unlinked_only") == "1":
                flt.append("r.needs_link=1")
            if flt: q += " WHERE " + " AND ".join(flt)
            q += " ORDER BY r.period_start DESC"
            out = []
            for r in rows(db.execute(q, args)):
                entries = entries_for_report(db, r)
                def list_rate(entry):
                    rate_type = entry.get("rate_type") or "standard"
                    if rate_type == "overtime" and r.get("overtime_rate"): return r["overtime_rate"]
                    if rate_type == "standby" and r.get("standby_rate"): return r["standby_rate"]
                    if rate_type == "travel" and r.get("travel_rate"): return r["travel_rate"]
                    return r["hourly_rate"] or 0
                r["reported_hours"] = round(sum(entry["hours"] for entry in entries), 2)
                r["reported_amount"] = round(sum(entry["hours"] * list_rate(entry) for entry in entries), 2)
                out.append(r)
            current_month = date.today().strftime("%Y-%m")
            period_key = lambda report: report.get("period") or (report.get("period_start") or "")[:7]
            out = (sorted((report for report in out if period_key(report) == current_month), key=lambda report: (report.get("version", 1), report["id"]), reverse=True)
                   + sorted((report for report in out if period_key(report) < current_month), key=lambda report: (period_key(report), report.get("version", 1), report["id"]), reverse=True)
                   + sorted((report for report in out if period_key(report) > current_month), key=lambda report: (period_key(report), report.get("version", 1), report["id"])))
            return self._send(200, out)
        if path == "/api/timereports/invoice":
            me = self._user()
            if not me: return self._send(401, {"error": "Not logged in"})
            rid = query_value(query_params(self.path), "report_id")
            d = self._report_detail(db, rid, me)
            if "error" in d: return self._send(404, d)
            r, c, b = d["report"], d["contract"] or {}, d["budget"]
            return self._send(200, {
                "invoice_no": f"INV-{r['id']}", "report_id": r["id"], "status": r["status"], "version": r.get("version", 1),
                "period": r.get("period"), "period_start": r["period_start"], "period_end": r["period_end"],
                "client": c.get("client_name", ""), "contract_name": c.get("name", ""), "supplier_contract_id": c.get("supplier_contract_id", ""),
                "worker": r.get("worker_name") or r["owner"], "currency": c.get("currency", "SEK"), "rate": c.get("default_hourly_rate", 0),
                "hours": b["reported_hours"], "amount": b["reported_amount"], "target_hours": b["allocated_hours"],
                "remaining_hours": b["remaining_hours"], "remaining_amount": b["remaining_amount"],
                "program_name": (d["program"] or {}).get("name", ""),
                "lines": [{"date": e["day"], "project": e["project_id"], "hours": e["hours"], "note": e["note"]} for e in d["entries"]],
            })
        if path == "/api/timereports/history":
            me = self._user()
            if not me: return self._send(401, {"error": "Not logged in"})
            rid = query_value(query_params(self.path), "report_id")
            report = db.execute("SELECT owner FROM time_reports WHERE id=?", (rid,)).fetchone()
            if not report:
                return self._send(404, {"error": "not found"})
            if report["owner"] != me["username"] and me["role"] != "admin":
                return self._send(403, {"error": "forbidden"})
            return self._send(200, rows(db.execute("SELECT * FROM time_report_history WHERE report_id=? ORDER BY at DESC", (rid,))))
        if path == "/api/timereport":
            me = self._user()
            if not me: return self._send(401, {"error": "Not logged in"})
            q = "SELECT t.*, d.title AS deliverable_title, d.gate_id FROM time_entries t LEFT JOIN deliverables d ON d.id = t.deliverable_id"
            args = ()
            if me["role"] != "admin":
                q += " WHERE t.owner=?"; args = (me["username"],)
            q += " ORDER BY t.week, t.day, t.owner"
            entries = rows(db.execute(q, args))
            wstat = rows(db.execute("SELECT * FROM week_status"))
            by_owner = {}
            for e in entries:
                by_owner.setdefault(e["owner"], {"hours": 0, "items": 0})
                by_owner[e["owner"]]["hours"] += e["hours"]
                by_owner[e["owner"]]["items"] += 1
            by_project = {}
            for e in entries:
                pid = e.get("project_id") or "(unassigned)"
                by_project.setdefault(pid, {"hours": 0, "items": 0})
                by_project[pid]["hours"] += e["hours"]
                by_project[pid]["items"] += 1
            ps = db.execute("SELECT report_on FROM program_settings WHERE id=1").fetchone()
            return self._send(200, {"entries": entries, "by_owner": by_owner, "by_project": by_project, "report_on": ps["report_on"] if ps else "deliverables", "week_status": wstat})
        if path == "/api/calendar":
            dels = rows(db.execute("SELECT id, title, due_date, state, priority, gate_id, dtype, project_id FROM deliverables WHERE due_date != ''"))
            gates = rows(db.execute("SELECT id, name, scheduled_date, status FROM gates"))
            wbs = rows(db.execute("SELECT id, name, start_date, end_date, project_id FROM wbs WHERE start_date != ''"))
            return self._send(200, {"deliverables": dels, "gates": [{**g, "due_date": g["scheduled_date"]} for g in gates], "wbs": wbs})
        if path == "/api/gantt":
            dels = rows(db.execute("SELECT id, title, owner, gate_id, state, due_date, dependency_ids, priority, tags, planned_hours, project_id, dtype FROM deliverables ORDER BY due_date"))
            gates = rows(db.execute("SELECT id, name, scheduled_date, status FROM gates ORDER BY scheduled_date"))
            return self._send(200, {"deliverables": dels, "gates": gates})
        if path == "/api/version":
            import subprocess
            try:
                v = subprocess.run(["git", "describe", "--tags", "--always"], cwd=os.path.dirname(os.path.abspath(__file__)) + "/..", capture_output=True, text=True).stdout.strip()
            except Exception:
                v = "dev"
            return self._send(200, {"version": v})
        if path == "/api/resources/overview":
            me = self._user()
            if not me: return self._send(401, {"error": "Not logged in"})
            params = query_params(self.path)
            def qp(k, d=None):
                return query_value(params, k, d)
            import datetime as _dt
            d_to = qp("date_to") or (_dt.date.today() + _dt.timedelta(weeks=12)).isoformat()
            d_from = qp("date_from") or (_dt.date.today() - _dt.timedelta(weeks=4)).isoformat()
            bucket = qp("bucket", "week")
            periods = 16 if bucket == "week" else 6
            res = rows(db.execute("SELECT * FROM resources WHERE status='active'"))
            buckets = _buckets(d_from, periods, bucket)
            trend = []
            for key, bs, be in buckets:
                tot = toff = hard = soft = act = 0.0
                for r in res:
                    c = _res_capacity(db, r, bs, be)
                    tot += c["capacity"]; toff += c["time_off"]; hard += c["hard"]; soft += c["soft"]; act += c["actual"]
                trend.append({"bucket_key": key, "label": key, "total_capacity": round(tot,1), "time_off_hours": round(toff,1), "net_capacity": round(tot-toff,1), "hard_planned": round(hard,1), "soft_planned": round(soft,1), "actual_hours": round(act,1)})
            utils = [c for r in res for c in [_res_capacity(db, r, d_from, d_to)] if c["utilization_pct"] is not None]
            kpis = {
                "total_active": len(res),
                "internal_count": sum(1 for r in res if r["resource_type"] == "internal"),
                "external_count": sum(1 for r in res if r["resource_type"] != "internal"),
                "avg_utilization_pct": round(sum(c["utilization_pct"] for c in utils) / len(utils)) if utils else 0,
                "over_allocated_count": sum(1 for c in utils if c["utilization_pct"] > 100),
                "bench_count": sum(1 for c in utils if c["utilization_pct"] <= 80),
                "bench_hours": round(sum(c["net"] - c["planned"] for c in utils if c["utilization_pct"] <= 80), 1),
                "generic_owner_items": db.execute("SELECT COUNT(*) c FROM deliverables WHERE lower(coalesce(owner,'')) IN ('','team','tbc','tbd','unassigned','workstream','all','n/a')").fetchone()["c"] + db.execute("SELECT COUNT(*) c FROM projects WHERE lower(coalesce(pm,'')) IN ('','team','tbc','tbd','unassigned','workstream','all','n/a')").fetchone()["c"],
            }
            dist = {t: sum(1 for r in res if r["resource_type"] == t) for t in ("internal","system_integrator","vendor","contractor")}
            conflicts = []
            for r in res:
                peak = None
                for key, bs, be in buckets:
                    c = _res_capacity(db, r, bs, be)
                    if c["utilization_pct"] is not None and c["utilization_pct"] > 100 and (peak is None or c["utilization_pct"] > peak[0]):
                        peak = (c["utilization_pct"], key)
                if peak: conflicts.append({"resource_id": r["id"], "name": r["full_name"], "peak_pct": peak[0], "peak_bucket": peak[1]})
            generic = [{"entity_type": "deliverable", "id": d["id"], "title": d["title"], "current_owner": d["owner"], "status": d["state"]} for d in rows(db.execute("SELECT * FROM deliverables WHERE lower(coalesce(owner,'')) IN ('','team','tbc','tbd','unassigned','workstream','all','n/a')"))]
            generic += [{"entity_type": "project", "id": p["id"], "title": p["name"], "current_owner": p["pm"], "status": p["status"]} for p in rows(db.execute("SELECT * FROM projects WHERE lower(coalesce(pm,'')) IN ('','team','tbc','tbd','unassigned','workstream','all','n/a')"))]
            return self._send(200, {"kpis": kpis, "capacity_trend": trend, "type_distribution": dist, "conflicts": conflicts, "generic_owners": generic})
        if path == "/api/resources/capacity":
            me = self._user()
            if not me: return self._send(401, {"error": "Not logged in"})
            params = query_params(self.path)
            def qp2(k, d=None): return query_value(params, k, d)
            import datetime as _dt
            bucket = qp2("bucket", "week")
            periods = int(qp2("periods", 12 if bucket == "week" else 6))
            start = qp2("start") or _dt.date.today().isoformat()
            res = rows(db.execute("SELECT * FROM resources WHERE status='active' ORDER BY full_name"))
            buckets = _buckets(start, periods, bucket)
            rowsout = []
            for r in res:
                cells = []
                for key, bs, be in buckets:
                    c = _res_capacity(db, r, bs, be)
                    cells.append({"bucket": key, **c})
                rowsout.append({"resource_id": r["id"], "name": r["full_name"], "cells": cells,
                                "allocations": rows(db.execute("SELECT * FROM resource_allocations WHERE resource_id=? AND status='active'", (r["id"],))),
                                "time_off": rows(db.execute("SELECT * FROM resource_time_off WHERE resource_id=?", (r["id"],)))})
            return self._send(200, {"buckets": [{"key": k, "start": bs, "end": be} for k, bs, be in buckets], "rows": rowsout})
        if path == "/api/resources/suggestions":
            me = self._user()
            if not me: return self._send(401, {"error": "Not logged in"})
            params = query_params(self.path)
            def qp3(k, d=None): return query_value(params, k, d)
            import datetime as _dt
            d_from = qp3("start_date") or _dt.date.today().isoformat()
            d_to = qp3("end_date") or ( _dt.date.today() + _dt.timedelta(weeks=4)).isoformat()
            hpw = float(qp3("hours_per_week", 40))
            skills = [x.strip().lower() for x in (qp3("skill") or "").split(",") if x.strip()]
            out = []
            for r in rows(db.execute("SELECT * FROM resources WHERE status='active'")):
                c = _res_capacity(db, r, d_from, d_to)
                free = max(0.0, c["net"] - c["planned"])
                sk = rows(db.execute("SELECT skill_name, proficiency FROM resource_skills WHERE resource_id=?", (r["id"],)))
                match = sum(2 * s["proficiency"] for s in sk if s["skill_name"].lower() in skills) if skills else 0
                score = match * 10 + (100 if free >= hpw else 0) + (20 if (r["department"] or "") == (qp3("department") or r["department"]) else 0)
                if free >= hpw * 0.5 or match > 0:
                    out.append({"resource_id": r["id"], "name": r["full_name"], "free_hours": round(free,1), "skills": [s["skill_name"] for s in sk], "score": score,
                                "reasons": ([f"Expert match" if match else ""] + ([f"{round(free,0)}h/wk free"] if free >= hpw else []) + [f"{r['region']}" if r["region"] else ""])})
            out.sort(key=lambda x: -x["score"])
            return self._send(200, out[:5])
        if path == "/api/resources/actuals":
            me = self._user()
            if not me: return self._send(401, {"error": "Not logged in"})
            params = query_params(self.path)
            def qp4(k, d=None): return query_value(params, k, d)
            import datetime as _dt
            today = _dt.date.today()
            d_from = qp4("date_from") or f"{today.year}-{today.month:02d}-01"
            d_to = qp4("date_to") or today.isoformat()
            out = []
            for r in rows(db.execute("SELECT * FROM resources WHERE status='active' ORDER BY full_name")):
                c = _res_capacity(db, r, d_from, d_to)
                actual = c["actual"]
                planned = c["planned"]
                var = round(actual - planned, 2)
                flag = "on_plan" if abs(var) <= max(4, planned * 0.1) and planned > 0 else ("unlogged" if actual == 0 and planned > 0 else ("unplanned_burn" if actual > 0 and planned == 0 else "over_plan"))
                out.append({"resource_id": r["id"], "name": r["full_name"], "net_capacity": c["net"], "planned": planned, "actual": actual, "variance": var, "attainment": round(actual / planned * 100) if planned else None, "status_flag": flag, "rate": r["hourly_bill_rate"], "currency": r["currency"]})
            return self._send(200, out)
        if path.startswith("/api/resources/") and path.count("/") == 3:
            me = self._user()
            if not me: return self._send(401, {"error": "Not logged in"})
            rid = path.split("/api/resources/")[-1]
            r = db.execute("SELECT * FROM resources WHERE id=?", (rid,)).fetchone()
            if not r: return self._send(404, {"error": "not found"})
            r = dict(r)
            r["skills"] = rows(db.execute("SELECT * FROM resource_skills WHERE resource_id=?", (rid,)))
            r["allocations"] = rows(db.execute("SELECT a.*, p.name AS program_name, pr.name AS project_name FROM resource_allocations a LEFT JOIN programs p ON p.id=a.program_id LEFT JOIN projects pr ON pr.id=a.project_id WHERE a.resource_id=?", (rid,)))
            r["time_off"] = rows(db.execute("SELECT * FROM resource_time_off WHERE resource_id=?", (rid,)))
            r["owned_deliverables"] = rows(db.execute("SELECT * FROM deliverables WHERE owner=? OR lower(owner)=lower(?)", (r["username"] or "", r["full_name"])))
            return self._send(200, r)
        if path == "/api/resources":
            me = self._user()
            if not me: return self._send(401, {"error": "Not logged in"})
            params = query_params(self.path)
            def qp5(k, d=None): return query_value(params, k, d)
            import datetime as _dt
            d_to = qp5("date_to") or (_dt.date.today() + _dt.timedelta(weeks=12)).isoformat()
            d_from = qp5("date_from") or (_dt.date.today() - _dt.timedelta(weeks=4)).isoformat()
            sql = "SELECT * FROM resources WHERE 1=1"; args = []
            for k in ("resource_type","department","region","status"):
                v = qp5(k)
                if v: sql += f" AND {k}=?"; args.append(v)
            qv = qp5("q")
            if qv: sql += " AND (full_name LIKE ? OR role_title LIKE ? OR vendor_org LIKE ?)"; args += [f"%{qv}%"]*3
            sk = qp5("skill")
            if sk: sql += " AND id IN (SELECT resource_id FROM resource_skills WHERE lower(skill_name)=lower(?))"; args.append(sk)
            sql += " ORDER BY full_name"
            out = []
            for r in rows(db.execute(sql, args)):
                r["skills"] = rows(db.execute("SELECT skill_name, proficiency FROM resource_skills WHERE resource_id=?", (r["id"],)))
                c = _res_capacity(db, r, d_from, d_to)
                r["active_allocation_pct"] = c["utilization_pct"]
                r["planned_hours"] = c["planned"]; r["available_hours"] = round(max(0, c["net"] - c["planned"]), 1); r["actual_hours"] = c["actual"]
                r["over_allocated"] = bool(c["utilization_pct"] and c["utilization_pct"] > 100)
                r["owned_deliverables_count"] = db.execute("SELECT COUNT(*) c FROM deliverables WHERE owner=? OR lower(owner)=lower(?)", (r["username"] or "", r["full_name"])).fetchone()["c"]
                out.append(r)
            fo = {"departments": [x[0] for x in db.execute("SELECT DISTINCT department FROM resources WHERE department<>''")],
                  "regions": [x[0] for x in db.execute("SELECT DISTINCT region FROM resources WHERE region<>''")],
                  "skills": [x[0] for x in db.execute("SELECT DISTINCT skill_name FROM resource_skills")],
                  "vendor_orgs": [x[0] for x in db.execute("SELECT DISTINCT vendor_org FROM resources WHERE vendor_org<>''")]}
            return self._send(200, {"resources": out, "filter_options": fo})
        if path == "/api/programs":
            out = []
            for p in rows(db.execute("SELECT * FROM programs ORDER BY name")):
                pcs = rows(db.execute("SELECT contract_id, is_primary FROM program_contracts WHERE program_id=?", (p["id"],)))
                pps = [r["project_id"] for r in db.execute("SELECT project_id FROM program_projects WHERE program_id=?", (p["id"],))]
                p["contract_ids"] = [c["contract_id"] for c in pcs]
                p["primary_contract_id"] = next((c["contract_id"] for c in pcs if c["is_primary"]), None)
                p["project_ids"] = pps
                p["project_count"] = len(pps)
                p["active_period_count"] = db.execute("SELECT COUNT(*) c FROM time_reports WHERE program_id=? AND status IN ('submitted','approved')", (p["id"],)).fetchone()["c"]
                p["draft_period_count"] = db.execute("SELECT COUNT(*) c FROM time_reports WHERE program_id=? AND status='draft'", (p["id"],)).fetchone()["c"]
                out.append(p)
            return self._send(200, out)
        if path == "/api/settings":
            settings = []
            for row in db.execute("SELECT key, value FROM app_settings ORDER BY key"):
                secret = any(token in row["key"].lower() for token in ("password", "token", "api_key", "secret"))
                settings.append({"key": row["key"], "value": "••••••••" if secret and row["value"] else row["value"]})
            if not any(row["key"] == "smtp_password" for row in settings):
                settings.append({"key": "smtp_password", "value": ""})
                settings.sort(key=lambda row: row["key"])
            return self._send(200, {"program_settings": settings})
        if path == "/api/program":
            phases = rows(db.execute("SELECT * FROM program_phases ORDER BY position"))
            projects = rows(db.execute("SELECT p.*, ph.name AS phase_name FROM projects p LEFT JOIN program_phases ph ON ph.id = p.program_phase_id ORDER BY p.start_date"))
            repo = db.execute("SELECT * FROM doc_repo WHERE id=1").fetchone()
            ps = db.execute("SELECT light FROM program_settings WHERE id=1").fetchone()
            rps = db.execute("SELECT report_on FROM program_settings WHERE id=1").fetchone()
            return self._send(200, {"phases": phases, "projects": projects, "doc_repo": dict(repo) if repo else None, "program_light": ps["light"] if ps else "green", "report_on": rps["report_on"] if rps else "deliverables"})
        if path == "/api/users":
            return self._send(200, rows(db.execute("SELECT u.username, u.name, u.first_name, u.last_name, u.employer_company, u.employer_entity_id, u.email, u.phone, u.project_id, u.skills, u.role, u.labels, u.user_type, u.can_time_report, u.can_approve_time, u.can_expenses, u.can_manage_contracts, u.can_manage_customers, u.can_edit_work, p.name AS project_name FROM users u LEFT JOIN projects p ON p.id = u.project_id ORDER BY u.username")))
        if path == "/api/readiness":
            out = {}
            for g in db.execute("SELECT id FROM gates"):
                out[g["id"]] = mrf_compute(db, g["id"])
            return self._send(200, out)
        if path.startswith("/api/readiness/"):
            gid = path.split("/")[-1]
            if not db.execute("SELECT id FROM gates WHERE id=?", (gid,)).fetchone():
                return self._send(404, {"error": "gate not found"})
            return self._send(200, mrf_compute(db, gid))
        if path == "/api/chat":
            cfg = db.execute("SELECT api_key,model,enabled FROM mistral_config WHERE id=1").fetchone()
            configured = bool((cfg and cfg["enabled"] == 1 and (cfg["api_key"] or "").strip()) or (os.environ.get("MISTRAL_API_KEY") or "").strip())
            return self._send(200, {"configured": configured, "model": (cfg["model"] if cfg else "") or "mistral-large-latest"})
        if path == "/api/mistral":
            me = self._user()
            if not me:
                return self._send(401, {"error": "Not logged in"})
            cfg = db.execute("SELECT * FROM mistral_config WHERE id=1").fetchone()
            out = dict(cfg) if cfg else {}
            out["api_key"] = ("•••" + out["api_key"][-4:]) if out.get("api_key") else ""
            out["configured"] = bool((cfg and cfg["enabled"] == 1 and cfg["api_key"]) or os.environ.get("MISTRAL_API_KEY"))
            return self._send(200, out)
        if path == "/api/allocation":
            users = rows(db.execute("SELECT u.username, u.name, u.first_name, u.last_name, u.employer_company, u.employer_entity_id, u.email, u.phone, u.project_id, u.skills, u.role, u.labels, u.user_type, u.can_time_report, u.can_approve_time, u.can_expenses, u.can_manage_contracts, u.can_manage_customers, u.can_edit_work, p.name AS project_name FROM users u LEFT JOIN projects p ON p.id = u.project_id ORDER BY u.username"))
            hours = {}
            for e in db.execute("SELECT owner, project_id, SUM(hours) h FROM time_entries GROUP BY owner, project_id"):
                hours[(e["owner"], e["project_id"])] = e["h"]
            projects = rows(db.execute("SELECT * FROM projects ORDER BY id"))
            return self._send(200, {"users": users, "projects": projects, "hours": {f"{k[0]}|{k[1]}": v for k, v in hours.items()}})
        if path == "/api/org":
            return self._send(200, rows(db.execute("SELECT * FROM project_org")))
        if path == "/api/sapphases":
            return self._send(200, rows(db.execute("SELECT * FROM project_sap_phases ORDER BY project_id, start_date")))
        if path == "/api/expenses":
            me = self._user()
            if not _perms(me)["can_expenses"] and me["role"] != "admin":
                return self._send(403, {"error": "Expenses are not enabled for your user type"})
            if me["role"] == "admin":
                return self._send(200, rows(db.execute("SELECT * FROM expenses ORDER BY date DESC")))
            return self._send(200, rows(db.execute("SELECT * FROM expenses WHERE owner=? ORDER BY date DESC", (me["username"],))))
        if path == "/api/wbs":
            return self._send(200, rows(db.execute("SELECT * FROM wbs ORDER BY project_id, code")))
        if path == "/api/reportmode":
            ps = db.execute("SELECT report_on FROM program_settings WHERE id=1").fetchone()
            return self._send(200, {"report_on": ps["report_on"] if ps else "deliverables"})
        if path == "/api/errors/log":
            return self._send(405, {"error": "method not allowed"})
        if path == "/api/errors":
            return self._send(200, rows(db.execute("SELECT * FROM error_log ORDER BY id DESC LIMIT 200")))
        if path == "/api/agents/export":
            agents = rows(db.execute("SELECT * FROM ai_agents WHERE enabled=1 ORDER BY position"))
            payload = {"source": "The Hub ai_agents registry", "exported": date.today().isoformat(),
                       "agents": [{"name": a["name"], "role": a["role"], "owner": a["owner"],
                                   "system_prompt": f"You are '{a['name']}' in The Hub. Role: {a['role']}. Owner: {a['owner']}. Grounding — only use: {a['grounding']}. Accuracy gate >= {a['accuracy_gate']}%. If evidence is insufficient, say so instead of inventing.",
                                   "accuracy_gate": a["accuracy_gate"]} for a in agents]}
            return self._send(200, payload, "application/json")
        if path == "/api/agents":
            return self._send(200, rows(db.execute("SELECT * FROM ai_agents ORDER BY position")))
        if path == "/api/taskapps":
            return self._send(200, rows(db.execute("SELECT provider, enabled, list_id FROM task_integrations")))
        if path.startswith("/api/share/"):
            token = path.split("/")[-1]
            sh = db.execute("SELECT * FROM shares WHERE token=?", (token,)).fetchone()
            if not sh:
                return self._send(404, {"error": "share link not found"})
            d = db.execute("SELECT * FROM deliverables WHERE id=?", (sh["deliverable_id"],)).fetchone()
            db.execute("UPDATE shares SET views = views + 1 WHERE token=?", (token,))
            db.commit()
            return self._send(200, {"deliverable": dict(d), "views": sh["views"] + 1, "created": sh["created"]})
        if path.startswith("/api/"):
            return self._send(404, {"error": "not found"})
        self._serve_static(path)

    def do_POST(self):
        path = urlparse(self.path).path
        db = get_db()
        try:
            body = self._json_body()
            public = path in PUBLIC_POST_PATHS
            me = self._user() if path.startswith("/api/") and not public else None
            if path.startswith("/api/") and not public and not me:
                return self._send(401, {"error": "Not logged in"})
            if path.startswith("/api/timereport") and not _can_access_time(me):
                return self._send(403, {"error": "Time reporting is not enabled for your user type"})
            if path in ADMIN_POST_PATHS and me["role"] != "admin":
                return self._send(403, {"error": "admin only"})
            if me and path not in SELF_SERVICE_POST_PATHS and path not in ADMIN_POST_PATHS:
                permissions = _perms(me)
                if path.startswith("/api/timereport") or path.startswith("/api/customers") or path in ("/api/settings/set", "/api/users/update"):
                    pass
                elif path.startswith("/api/expenses") and not permissions["can_expenses"] and me["role"] != "admin":
                    return self._send(403, {"error": "Expenses are not enabled for your user type"})
                elif not path.startswith("/api/timereports") and not permissions["can_edit_work"] and me["role"] != "admin":
                    return self._send(403, {"error": "Read-only user type cannot modify records"})
            return self._do_post(path, body, db)
        except PermissionError:
            return self._send(403, {"error": "forbidden"})
        except (ValueError, TypeError, json.JSONDecodeError) as e:
            return self._send(400, {"error": str(e)})
        except sqlite3.IntegrityError as e:
            return self._send(409, {"error": str(e)})
        except Exception as e:
            log_error(db, "ERROR", "POST " + path, e, traceback.format_exc())
            return self._send(500, {"error": "Internal server error"})
        finally:
            db.close()

    def _do_post(self, path, body, db):
        if path == "/api/industries":
            me = self._user()
            if not me: return self._send(401, {"error": "Not logged in"})
            if not _is_admin(me): return self._send(403, {"error": "admin only"})
            raw_name = body.get("name")
            name = raw_name.strip() if isinstance(raw_name, str) else ""
            if not name: return self._send(400, {"error": "name must not be empty"})
            industry_id = str(body.get("id") or "").strip()
            existing = db.execute("SELECT * FROM industries WHERE id=?", (industry_id,)).fetchone() if industry_id else None
            if industry_id and not existing: return self._send(404, {"error": "industry not found"})
            if db.execute("SELECT 1 FROM industries WHERE name=? COLLATE NOCASE AND id<>?", (name, industry_id)).fetchone():
                return self._send(409, {"error": "industry name already exists"})
            industry_id = industry_id or ("IND-" + uuid.uuid4().hex[:10].upper())
            raw_sort_order = body.get("sort_order")
            if raw_sort_order is None:
                sort_order = existing["sort_order"] if existing else db.execute("SELECT COALESCE(MAX(sort_order), -1) + 1 FROM industries").fetchone()[0]
            else:
                if isinstance(raw_sort_order, bool) or (isinstance(raw_sort_order, float) and not raw_sort_order.is_integer()) or (isinstance(raw_sort_order, str) and not re.fullmatch(r"[-+]?\d+", raw_sort_order.strip())):
                    return self._send(400, {"error": "sort_order must be an integer"})
                try:
                    sort_order = int(raw_sort_order)
                except (TypeError, ValueError):
                    return self._send(400, {"error": "sort_order must be an integer"})
            raw_active = body.get("active", existing["active"] if existing else 1)
            normalized_active = raw_active.strip().lower() if isinstance(raw_active, str) else raw_active
            if normalized_active not in (0, 1, True, False, "0", "1", "true", "false"):
                return self._send(400, {"error": "active must be 0 or 1"})
            active = 1 if _bool_value(raw_active) else 0
            if existing:
                old_name = existing["name"]
                db.execute("UPDATE industries SET name=?, sort_order=?, active=?, updated_at=datetime('now') WHERE id=?", (name, sort_order, active, industry_id))
                if old_name != name and _bool_value(body.get("sync_customers", True)):
                    db.execute("UPDATE customers SET industry=?, updated_at=datetime('now') WHERE industry COLLATE NOCASE=?", (name, old_name))
            else:
                db.execute("INSERT INTO industries (id, name, sort_order, active, created_at, updated_at) VALUES (?,?,?,?,datetime('now'),datetime('now'))", (industry_id, name, sort_order, active))
            db.commit()
            item = next(item for item in _industry_items(db, True) if item["id"] == industry_id)
            return self._send(200, {"ok": True, "item": item})
        industry_status_match = re.fullmatch(r"/api/industries/([^/]+)/status", path)
        if industry_status_match:
            me = self._user()
            if not me: return self._send(401, {"error": "Not logged in"})
            if not _is_admin(me): return self._send(403, {"error": "admin only"})
            raw_active = body.get("active")
            normalized_active = raw_active.strip().lower() if isinstance(raw_active, str) else raw_active
            if normalized_active not in (0, 1, True, False, "0", "1", "true", "false"):
                return self._send(400, {"error": "active must be 0 or 1"})
            active = 1 if _bool_value(raw_active) else 0
            industry_id = industry_status_match.group(1)
            if not db.execute("SELECT 1 FROM industries WHERE id=?", (industry_id,)).fetchone():
                return self._send(404, {"error": "industry not found"})
            db.execute("UPDATE industries SET active=?, updated_at=datetime('now') WHERE id=?", (active, industry_id))
            db.commit()
            item = next(item for item in _industry_items(db, True) if item["id"] == industry_id)
            return self._send(200, {"ok": True, "item": item})
        if path == "/api/industries/delete":
            me = self._user()
            if not me: return self._send(401, {"error": "Not logged in"})
            if not _is_admin(me): return self._send(403, {"error": "admin only"})
            industry_id = str(body.get("id") or "").strip()
            existing = db.execute("SELECT * FROM industries WHERE id=?", (industry_id,)).fetchone()
            if not existing: return self._send(404, {"error": "industry not found"})
            usage_count = db.execute("SELECT COUNT(*) FROM customers WHERE industry COLLATE NOCASE=?", (existing["name"],)).fetchone()[0]
            if usage_count:
                return self._send(409, {"error": "industry is linked to customers; archive it instead", "usage_count": usage_count})
            db.execute("DELETE FROM industries WHERE id=?", (industry_id,))
            db.commit()
            return self._send(200, {"ok": True, "id": industry_id})
        if path == "/api/workspace-plan":
            current = _workspace_plan(db)
            value = lambda key, current_value: str(body.get(key) if body.get(key) is not None else current_value).strip()
            name = value("name", current["name"])
            status = value("status", current["status"]).lower()
            billing_cycle = value("billing_cycle", current["billing_cycle"])
            renewal_date = value("renewal_date", current["renewal_date"])
            notes = value("notes", current["notes"])
            if not name:
                raise ValueError("name must not be empty")
            if status not in WORKSPACE_PLAN_STATUSES:
                raise ValueError("status must be one of trial, active, past_due, enterprise")
            if not billing_cycle:
                raise ValueError("billing_cycle must not be empty")
            try:
                seat_limit = int(str(body.get("seat_limit") if body.get("seat_limit") is not None else current["seat_limit"]).strip())
            except (TypeError, ValueError):
                raise ValueError("seat_limit must be an integer of at least 1")
            if seat_limit < 1:
                raise ValueError("seat_limit must be an integer of at least 1")
            if renewal_date:
                if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", renewal_date):
                    raise ValueError("renewal_date must use YYYY-MM-DD")
                try:
                    date.fromisoformat(renewal_date)
                except ValueError:
                    raise ValueError("renewal_date must be a valid YYYY-MM-DD date")
            updates = {
                "workspace_plan_name": name,
                "workspace_plan_status": status,
                "workspace_plan_cycle": billing_cycle,
                "workspace_plan_seats": str(seat_limit),
                "workspace_plan_renewal": renewal_date,
                "workspace_plan_notes": notes,
            }
            db.executemany(
                "INSERT INTO app_settings (key, value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
                list(updates.items()),
            )
            db.commit()
            return self._send(200, {"ok": True, "plan": _workspace_plan(db)})
        if path == "/api/me/password":
            me = self._user()
            current_password = body.get("current_password")
            new_password = body.get("new_password")
            if not isinstance(current_password, str) or not isinstance(new_password, str):
                raise ValueError("current_password and new_password are required")
            if len(new_password) < 6:
                raise ValueError("new_password must contain at least 6 characters")
            row = db.execute("SELECT password FROM users WHERE username=?", (me["username"],)).fetchone()
            stored = row["password"] if row and "password" in row.keys() else ""
            if not verify_pw(current_password, stored):
                return self._send(403, {"error": "Current password is incorrect"})
            db.execute("UPDATE users SET password=? WHERE username=?", (hash_pw(new_password), me["username"]))
            db.commit()
            return self._send(200, {"ok": True})
        if path == "/api/app-store/status":
            me = self._user()
            kind = body.get("kind")
            item_id = body.get("id")
            raw_enabled = body.get("enabled")
            if not item_id or (not isinstance(raw_enabled, bool) and raw_enabled not in (0, 1)):
                raise ValueError("id and boolean enabled are required")
            if kind == "module" and item_id == "app_store":
                return self._send(400, {"error": "App Store cannot be disabled"})
            item = _find_store_item(db, kind, item_id)
            if not item:
                return self._send(404, {"error": "app not found"})
            enabled = bool(raw_enabled)
            if enabled and not item["owned"]:
                return self._send(409, {"error": "purchase required before enabling"})
            if kind == "module":
                db.execute("UPDATE app_modules SET enabled=? WHERE name=?", (int(enabled), item["id"]))
                _sync_module_menu_state(db, item["id"], item["route_view"], enabled)
            else:
                db.execute("UPDATE ai_agents SET enabled=? WHERE name=?", (int(enabled), item["label"]))
            db.commit()
            updated = _find_store_item(db, kind, item_id)
            return self._send(200, {"ok": True, "name": item["label"], "enabled": enabled, "item": updated})
        if path == "/api/app-store/purchase":
            me = self._user()
            kind = body.get("kind")
            item_id = body.get("id")
            if not item_id:
                raise ValueError("id is required")
            item = _find_store_item(db, kind, item_id)
            if not item:
                return self._send(404, {"error": "app not found"})
            if me["role"] != "admin":
                existing = db.execute("SELECT id FROM app_purchases WHERE kind=? AND item_id=? AND buyer=? AND status='requested'", (kind, item["id"], me["username"])).fetchone()
                if not existing:
                    db.execute("INSERT INTO app_purchases (id, kind, item_id, buyer, price_cents, billing_cycle, status, created_at) VALUES (?,?,?,?,?,?, 'requested', datetime('now'))",
                               ("PUR-" + uuid.uuid4().hex[:12].upper(), kind, item["id"], me["username"], item["price_cents"], item["billing_cycle"]))
                    db.commit()
                return self._send(200, {"ok": True, "requested": True})
            if kind == "module":
                db.execute("UPDATE app_modules SET owned=1, enabled=1 WHERE name=?", (item["id"],))
                _sync_module_menu_state(db, item["id"], item["route_view"], True)
            else:
                db.execute("UPDATE ai_agents SET owned=1, enabled=1 WHERE name=?", (item["label"],))
            db.execute("INSERT INTO app_purchases (id, kind, item_id, buyer, price_cents, billing_cycle, status, created_at) VALUES (?,?,?,?,?,?,?,datetime('now'))",
                       ("PUR-" + uuid.uuid4().hex[:12].upper(), kind, item["id"], me["username"], item["price_cents"], item["billing_cycle"], "purchased" if item["price_cents"] else "completed"))
            db.commit()
            return self._send(200, {"ok": True, "requested": False, "item": _find_store_item(db, kind, item_id)})
        if path == "/api/app-store/reset-photo":
            kind = body.get("kind")
            item_id = body.get("id")
            item = _find_store_item(db, kind, item_id) if item_id else None
            if not item:
                return self._send(404, {"error": "app not found"})
            cover = _store_seed_cover(kind, item_id)
            if not cover:
                return self._send(404, {"error": "seed photo not found"})
            table, key, key_value = ("app_modules", "name", item["id"]) if kind == "module" else ("ai_agents", "name", item["label"])
            db.execute(f"UPDATE {table} SET cover_image_url=?, cover_credit_name=?, cover_credit_url=?, screenshots_json=? WHERE {key}=?",
                       (cover["cover_image_url"], cover["cover_credit_name"], cover["cover_credit_url"], cover["screenshots_json"], key_value))
            db.commit()
            return self._send(200, {"ok": True, "item": _find_store_item(db, kind, item_id)})
        if path == "/api/qa/nightly/run":
            status, payload = execute_nightly_suite()
            return self._send(status, payload)
        if path in ("/api/export/save", "/api/exports/save-file"):
            if "content_base64" in body:
                encoded = body.get("content_base64")
                if not isinstance(encoded, str) or not encoded:
                    raise ValueError("content_base64 must be a non-empty string")
                try:
                    content = base64.b64decode(encoded, validate=True)
                except (binascii.Error, ValueError) as exc:
                    raise ValueError("Invalid content_base64") from exc
            elif "text" in body:
                text = body.get("text")
                if not isinstance(text, str):
                    raise ValueError("text must be a string")
                content = text.encode("utf-8")
            else:
                raise ValueError("content_base64 or text is required")
            file_path, safe_name = write_export_file(body.get("filename"), content)
            return self._send(200, {"ok": True, "path": file_path, "filename": safe_name})
        if path == "/api/exports/backup-db":
            filename = f"milestonehub_backup_{datetime.now().strftime('%Y%m%d_%H%M%S')}.db"
            file_path, safe_name = export_file_path(filename)
            target = sqlite3.connect(file_path)
            try:
                db.backup(target)
            finally:
                target.close()
            return self._send(200, {"ok": True, "path": file_path, "filename": safe_name})
        if path == "/api/gates/decision":
            gid = body.get("gate_id")
            outcome = body.get("outcome")
            valid = {"passed", "passed_with_conditions", "failed", "held"}
            if outcome not in valid:
                return self._send(400, {"error": "outcome must be one of passed, passed_with_conditions, failed, held"})
            today = date.today().isoformat()
            db.execute("UPDATE gates SET status=?, outcome=?, decided_date=? WHERE id=?", (outcome, body.get("note", outcome.replace("_", " ")), today, gid))
            if outcome == "passed_with_conditions":
                for c in body.get("conditions", []):
                    cid = f"COND-{db.execute('SELECT COUNT(*) c FROM conditions').fetchone()['c'] + 1:02d}"
                    db.execute("INSERT INTO conditions VALUES (?,?,?,?,?,?,?,?)", (cid, gid, c["text"], c["owner"], c["due_date"], "open", today, None))
            db.commit()
            return self._send(200, {"ok": True, "gate_id": gid, "outcome": outcome})
        if path == "/api/conditions/update":
            db.execute("UPDATE conditions SET status=? WHERE id=?", (body.get("status", "open"), body.get("id")))
            db.commit()
            return self._send(200, {"ok": True})
        if path == "/api/decisions/update":
            db.execute("UPDATE decisions SET status=?, decision=?, decided_date=? WHERE id=?", (body.get("status", "open"), body.get("decision"), date.today().isoformat(), body.get("id")))
            db.commit()
            return self._send(200, {"ok": True})
        if path == "/api/deliverables/assign":
            db.execute("UPDATE deliverables SET responsible_user=?, project_id=? WHERE id=?",
                       (body.get("responsible_user", ""), body.get("project_id", ""), body.get("id")))
            db.commit()
            return self._send(200, {"ok": True})
        if path == "/api/deliverables/grade":
            db.execute("UPDATE deliverables SET grade=? WHERE id=?", (body.get("grade", ""), body.get("id")))
            db.commit()
            return self._send(200, {"ok": True})
        if path == "/api/gates/report/save":
            gid = body.get("gate_id")
            g = db.execute("SELECT id FROM gates WHERE id=?", (gid,)).fetchone()
            if not g:
                return self._send(404, {"error": "gate not found"})
            logo = body.get("logo", "")
            if logo and not logo.startswith("data:image/"):
                return self._send(400, {"error": "logo must be a data:image/* URL"})
            if len(logo) > 400000:
                return self._send(400, {"error": "logo too large (max ~300KB)"})
            db.execute("INSERT INTO gate_reports (gate_id, logo, logo_name, front_title, front_description) VALUES (?,?,?,?,?) ON CONFLICT(gate_id) DO UPDATE SET logo=excluded.logo, logo_name=excluded.logo_name, front_title=excluded.front_title, front_description=excluded.front_description",
                       (gid, logo, body.get("logo_name", ""), body.get("front_title", ""), body.get("front_description", "")))
            db.commit()
            return self._send(200, {"ok": True})
        if path == "/api/sapphases/update":
            db.execute("INSERT INTO project_sap_phases (project_id, phase, start_date, end_date) VALUES (?,?,?,?) ON CONFLICT(project_id, phase) DO UPDATE SET start_date=excluded.start_date, end_date=excluded.end_date",
                       (body.get("project_id"), body.get("phase"), body.get("start_date"), body.get("end_date")))
            db.commit()
            return self._send(200, {"ok": True})
        if path == "/api/org/move":
            db.execute("INSERT INTO project_org (project_id, username, stream, role, x, y) VALUES (?,?,?,?,?,?) ON CONFLICT(project_id, username) DO UPDATE SET stream=excluded.stream, role=excluded.role, x=excluded.x, y=excluded.y",
                       (body.get("project_id"), body.get("username"), body.get("stream", ""), body.get("role", "stream"), float(body.get("x", 0)), float(body.get("y", 0))))
            db.commit()
            return self._send(200, {"ok": True})
        if path == "/api/org/pos":
            db.execute("INSERT INTO project_org (project_id, username, stream, role, x, y) VALUES (?,?,?,?,?,?) ON CONFLICT(project_id, username) DO UPDATE SET x=excluded.x, y=excluded.y",
                       (body.get("project_id"), body.get("username"), body.get("stream", ""), body.get("role", "stream"), float(body.get("x", 0)), float(body.get("y", 0))))
            db.commit()
            return self._send(200, {"ok": True})
        if path == "/api/org/remove":
            db.execute("DELETE FROM project_org WHERE project_id=? AND username=?", (body.get("project_id"), body.get("username")))
            db.commit()
            return self._send(200, {"ok": True})
        if path == "/api/settings/set":
            me = self._user()
            key = str(body.get("key") or "")
            if not re.match(r"^[a-z][a-z0-9_]{0,79}$", key):
                return self._send(400, {"error": "invalid setting key"})
            sensitive = any(token in key for token in ("password", "token", "api_key", "secret")) or key.startswith("smtp_")
            billing = key.startswith("billing_") or key == "allow_shared_projects"
            allowed = me["role"] == "admin" or (billing and _perms(me)["can_manage_contracts"])
            if not allowed or (sensitive and me["role"] != "admin"):
                return self._send(403, {"error": "admin only"})
            value = body.get("value", "")
            if not isinstance(value, (str, int, float, bool)):
                return self._send(400, {"error": "setting value must be scalar"})
            if sensitive and str(value) in ("••••••••", "•••"):
                return self._send(400, {"error": "masked secret placeholder cannot be saved"})
            db.execute("INSERT INTO app_settings (key, value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", (key, str(value)))
            db.commit()
            return self._send(200, {"ok": True})
        if path == "/api/expenses/add":
            me = self._user()
            owner = body.get("owner") or me["username"]
            if owner != me["username"] and me["role"] != "admin":
                return self._send(403, {"error": "forbidden"})
            amount = float(body.get("amount", 0))
            if amount < 0:
                return self._send(400, {"error": "amount cannot be negative"})
            day = date.fromisoformat(body.get("date"))
            eid = "EXP-" + uuid.uuid4().hex[:6].upper()
            db.execute("INSERT INTO expenses VALUES (?,?,?,?,?,?,?,?)",
                       (eid, owner, day.isoformat(), body.get("project_id", ""), body.get("category", "other"), amount, body.get("currency", "EUR"), body.get("description", "")))
            db.commit()
            return self._send(200, {"ok": True, "id": eid})
        if path == "/api/expenses/delete":
            me = self._user()
            expense = db.execute("SELECT owner FROM expenses WHERE id=?", (body.get("id"),)).fetchone()
            if not expense:
                return self._send(404, {"error": "expense not found"})
            if expense["owner"] != me["username"] and me["role"] != "admin":
                return self._send(403, {"error": "forbidden"})
            db.execute("DELETE FROM expenses WHERE id=?", (body.get("id"),))
            db.commit()
            return self._send(200, {"ok": True})
        if path == "/api/programs/add":
            me = self._user()
            if not _can_manage_programs(me):
                return self._send(403, {"error": "Program management not enabled for your user type"})
            name = (body.get("name") or "").strip()
            if not name:
                return self._send(400, {"error": "name required"})
            pid = body.get("id") or "PRG-" + uuid.uuid4().hex[:6].upper()
            if db.execute("SELECT 1 FROM programs WHERE id=?", (pid,)).fetchone():
                return self._send(409, {"error": "program already exists"})
            cols = [c for c in ("name","code","description","owner","status","customer","customer_id","program_type","color","sort_order") if c in [r[1] for r in db.execute("PRAGMA table_info(programs)")]]
            vals = [body.get(c, "active" if c == "status" else "") for c in cols]
            db.execute(f"INSERT INTO programs (id, {', '.join(cols)}) VALUES (?, {', '.join('?' * len(cols))})", [pid] + vals)
            db.commit()
            return self._send(200, {"ok": True, "id": pid})
        if path == "/api/programs/update":
            me = self._user()
            if not _can_manage_programs(me):
                return self._send(403, {"error": "Program management not enabled for your user type"})
            pid = body.get("id")
            if not db.execute("SELECT 1 FROM programs WHERE id=?", (pid,)).fetchone():
                return self._send(404, {"error": "program not found"})
            if body.get("name") is not None and not str(body["name"]).strip():
                return self._send(400, {"error": "name required"})
            cols = [c for c in ("name","code","description","owner","status","customer","customer_id","program_type","color","sort_order") if c in [r[1] for r in db.execute("PRAGMA table_info(programs)")] and body.get(c) is not None]
            if cols:
                db.execute(f"UPDATE programs SET {', '.join(c+'=?' for c in cols)} WHERE id=?", [body.get(c) for c in cols] + [pid])
            db.commit()
            return self._send(200, {"ok": True})
        if path == "/api/programs/delete":
            me = self._user()
            if not _can_manage_programs(me):
                return self._send(403, {"error": "Program management not enabled for your user type"})
            db.execute("UPDATE projects SET program_id='PRG-01' WHERE program_id=?", (body.get("id"),))
            db.execute("DELETE FROM programs WHERE id=? AND id<>'PRG-01'", (body.get("id"),))
            db.commit(); return self._send(200, {"ok": True})
        if path == "/api/programs/assign":
            me = self._user()
            if not _can_manage_programs(me):
                return self._send(403, {"error": "Program management not enabled for your user type"})
            db.execute("UPDATE projects SET program_id=? WHERE id=?", (body.get("program_id"), body.get("project_id")))
            db.commit(); return self._send(200, {"ok": True})
        if path == "/api/timereport/set-cell":
            me = self._user()
            if not _perms(me)["can_time_report"] and me["role"] != "admin":
                return self._send(403, {"error": "Time reporting is not enabled for your user type"})
            report = db.execute("SELECT * FROM time_reports WHERE id=?", (body.get("time_report_id"),)).fetchone()
            if not report:
                return self._send(404, {"error": "time report not found"})
            owner = report["owner"]
            if body.get("owner") and body.get("owner") != owner:
                return self._send(400, {"error": "owner must match the time report owner"})
            if owner != me["username"] and me["role"] != "admin":
                return self._send(403, {"error": "forbidden"})
            if report["status"] != "draft":
                return self._send(409, {"error": "time report is locked"})
            project_id = body.get("project_id") or ""
            if project_id and not db.execute("SELECT 1 FROM projects WHERE id=?", (project_id,)).fetchone():
                return self._send(400, {"error": "unknown project_id"})
            try:
                day = date.fromisoformat(body.get("day"))
                hours = float(body.get("hours", 0))
            except (TypeError, ValueError):
                return self._send(400, {"error": "valid day and hours required"})
            if not report["period_start"] <= day.isoformat() <= report["period_end"]:
                return self._send(400, {"error": "day is outside the time report period"})
            if not 0 <= hours <= 24:
                return self._send(400, {"error": "hours must be between 0 and 24"})
            previous = db.execute("SELECT rate_type, task_label FROM time_entries WHERE time_report_id=? AND project_id=? AND day=? ORDER BY id LIMIT 1", (report["id"], project_id, day.isoformat())).fetchone()
            rate_type = body.get("rate_type") or (previous["rate_type"] if previous else "standard")
            if rate_type not in ("standard", "overtime", "standby", "travel"):
                return self._send(400, {"error": "invalid rate_type"})
            db.execute("DELETE FROM time_entries WHERE time_report_id=? AND project_id=? AND day=?", (report["id"], project_id, day.isoformat()))
            entry_id = None
            if hours > 0:
                entry_id = "TE-" + uuid.uuid4().hex[:8].upper()
                week = (day - timedelta(days=day.weekday())).isoformat()
                db.execute("INSERT INTO time_entries (id, deliverable_id, owner, hours, week, project_id, day, note, time_report_id, rate_type, task_label) VALUES (?,?,?,?,?,?,?,?,?,?,?)", (entry_id, None, owner, hours, week, project_id, day.isoformat(), body.get("note", ""), report["id"], rate_type, body.get("task_label", previous["task_label"] if previous else "")))
            log_history(db, report["id"], "Hours updated", f"{project_id or '?'} · {day.isoformat()}", "previous cell", f"{hours} h", owner)
            db.commit()
            return self._send(200, {"ok": True, "id": entry_id, "hours": hours})
        if path == "/api/timereport/delete":
            me = self._user()
            row = db.execute("SELECT owner, project_id, day, week, hours, time_report_id FROM time_entries WHERE id=?", (body.get("id"),)).fetchone()
            if not row:
                return self._send(404, {"error": "time entry not found"})
            if row["owner"] != me["username"] and me["role"] != "admin":
                return self._send(403, {"error": "forbidden"})
            rep = None
            if row["time_report_id"]:
                rep = db.execute("SELECT id, status FROM time_reports WHERE id=?", (row["time_report_id"],)).fetchone()
            else:
                rep = db.execute("SELECT id, status FROM time_reports WHERE owner=? AND period_start<=? AND period_end>=? ORDER BY period_start DESC LIMIT 1", (row["owner"], row["day"] or row["week"], row["day"] or row["week"])).fetchone()
            if rep and rep["status"] != "draft" and me["role"] != "admin":
                return self._send(409, {"error": "time report is locked"})
            if rep:
                log_history(db, rep["id"], "Hours updated", f"{row['project_id']} · {row['day'] or row['week']}", f"{row['hours']} h", "0 h", row["owner"])
                left = db.execute("SELECT COUNT(*) c FROM time_entries WHERE time_report_id=? AND project_id=? AND id<>?", (rep["id"], row["project_id"], body.get("id"))).fetchone()["c"]
                if left == 0:
                    log_history(db, rep["id"], "Project removed", "Project row", row["project_id"], "— none —", row["owner"])
            db.execute("DELETE FROM time_entries WHERE id=?", (body.get("id"),))
            db.commit()
            return self._send(200, {"ok": True})
        if path == "/api/timereport/weekstatus":
            me = self._user()
            owner = body.get("owner") or me["username"]
            if owner != me["username"] and me["role"] != "admin":
                return self._send(403, {"error": "forbidden"})
            status = body.get("status", "draft")
            if status not in ("draft", "submitted", "approved"):
                return self._send(400, {"error": "invalid status"})
            if status == "approved" and not _perms(me)["can_approve_time"] and me["role"] != "admin":
                return self._send(403, {"error": "Time approval is not enabled for your user type"})
            db.execute("INSERT INTO week_status (owner, week, status) VALUES (?,?,?) ON CONFLICT(owner, week) DO UPDATE SET status=excluded.status",
                       (owner, body.get("week"), status))
            db.commit()
            return self._send(200, {"ok": True})
        if path == "/api/wbs/add":
            wid = f"WBS-{db.execute('SELECT COUNT(*) c FROM wbs').fetchone()['c'] + 1:03d}"
            db.execute("INSERT INTO wbs VALUES (?,?,?,?,?,?,?)", (wid, body.get("project_id"), body.get("parent_id", ""), body.get("code", ""), body.get("name"), body.get("start_date", ""), body.get("end_date", "")))
            db.commit()
            return self._send(200, {"ok": True, "id": wid})
        if path == "/api/wbs/update":
            db.execute("UPDATE wbs SET project_id=?, parent_id=?, code=?, name=?, start_date=?, end_date=? WHERE id=?",
                       (body.get("project_id"), body.get("parent_id", ""), body.get("code", ""), body.get("name"), body.get("start_date", ""), body.get("end_date", ""), body.get("id")))
            db.commit()
            return self._send(200, {"ok": True})
        if path == "/api/reportmode":
            mode = body.get("report_on", "deliverables")
            if mode not in ("deliverables", "projects"):
                return self._send(400, {"error": "report_on must be deliverables or projects"})
            db.execute("INSERT INTO program_settings (id, light, report_on) VALUES (1, 'green', ?) ON CONFLICT(id) DO UPDATE SET report_on=excluded.report_on", (mode,))
            db.commit()
            return self._send(200, {"ok": True, "report_on": mode})
        if path == "/api/mistral/save":
            me = self._user()
            if not me:
                return self._send(401, {"error": "Not logged in"})
            if me["role"] != "admin":
                return self._send(403, {"error": "admin only"})
            current = db.execute("SELECT api_key FROM mistral_config WHERE id=1").fetchone()
            api_key = body.get("api_key", "")
            if not isinstance(api_key, str):
                return self._send(400, {"error": "api_key must be a string"})
            api_key = api_key.strip()
            if (not api_key or api_key.startswith("•••")) and current:
                api_key = current["api_key"]
            model = body.get("model", "mistral-large-latest")
            if model not in ("mistral-large-latest", "mistral-medium-latest", "mistral-small-latest"):
                return self._send(400, {"error": "invalid Mistral model"})
            base_url = body.get("base_url", "https://api.mistral.ai/v1")
            if not isinstance(base_url, str) or not base_url.strip().startswith("https://"):
                return self._send(400, {"error": "base_url must use https"})
            db.execute("INSERT INTO mistral_config (id, api_key, model, base_url, enabled) VALUES (1,?,?,?,?) ON CONFLICT(id) DO UPDATE SET api_key=excluded.api_key, model=excluded.model, base_url=excluded.base_url, enabled=excluded.enabled",
                       (api_key, model, base_url.strip().rstrip("/"), 1 if body.get("enabled") else 0))
            db.commit()
            return self._send(200, {"ok": True})
        if path == "/api/mistral/test":
            me = self._user()
            if not me:
                return self._send(401, {"error": "Not logged in"})
            if me["role"] != "admin":
                return self._send(403, {"error": "admin only"})
            cfg = db.execute("SELECT * FROM mistral_config WHERE id=1").fetchone()
            if not cfg or not cfg["api_key"]:
                return self._send(400, {"error": "Mistral API key is not configured"})
            try:
                reply = _mistral_chat(cfg["api_key"], cfg["base_url"], cfg["model"], "You are a connectivity test. Reply exactly: OK", "ping")
            except urllib.error.HTTPError as e:
                return self._send(502, {"error": f"Mistral API returned HTTP {e.code}"})
            except Exception as e:
                log_error(db, "ERROR", "mistral/test", e, traceback.format_exc())
                return self._send(502, {"error": "Mistral connectivity test failed"})
            return self._send(200, {"ok": True, "model": cfg["model"], "reply": reply[:300]})
        if path == "/api/agents/run":
            name = body.get("name")
            prompt = body.get("prompt", "Summarize the current program status from the Hub.")
            agent = db.execute("SELECT * FROM ai_agents WHERE name=?", (name,)).fetchone()
            if not agent:
                return self._send(404, {"error": "unknown agent"})
            if not agent["enabled"]:
                return self._send(400, {"error": "agent is disabled in settings"})
            cfg = db.execute("SELECT * FROM mistral_config WHERE id=1").fetchone()
            dash = build_dashboard(db)
            ctx = json.dumps({"dashboard": {k: dash[k] for k in ("today", "program_light", "counts", "attention") if k in dash}, "projects": len(dash.get("projects", []))}, ensure_ascii=False)
            boundary = agent["boundary_not_do"] if "boundary_not_do" in agent.keys() else ""
            pre = agent["preconditions"] if "preconditions" in agent.keys() else ""
            system = (f"You are the '{agent['name']}' agent (Implex AI Fabric). Boundary (never do): {boundary}. Preconditions: {pre}. If evidence is insufficient, say so. Hub context: {ctx}")
            if not cfg or not cfg["api_key"]:
                n = agent["name"]
                if n == "Register Hygiene Auditor":
                    bad = rows(db.execute("SELECT id, title, owner, due_date, evidence_ref FROM deliverables WHERE owner IN ('','team','tbc','unassigned') OR due_date='' OR (state IN ('completed','accepted','approved','verified') AND (evidence_ref IS NULL OR evidence_ref='')) LIMIT 20"))
                    live = f"[hub-live-engine] Register Hygiene Auditor: {len(bad)} finding(s): " + "; ".join(f"{b['id']} ({b['title']})" for b in bad[:8])
                elif n == "Criteria & Evidence Checker":
                    unv = rows(db.execute("SELECT id, title FROM deliverables WHERE state IN ('completed','accepted','approved','verified') AND (evidence_ref IS NULL OR evidence_ref='')"))
                    live = f"[hub-live-engine] Criteria & Evidence Checker: {len(unv)} Unverified completions: " + ", ".join(u["id"] for u in unv[:10])
                elif n == "Slippage Trend Analyst":
                    today_s = date.today().isoformat()
                    slipped = rows(db.execute("SELECT id, title, due_date FROM deliverables WHERE state NOT IN ('completed','accepted','approved','verified') AND due_date < ?", (today_s,)))
                    crit = rows(db.execute("SELECT id, title FROM raid WHERE status NOT IN ('closed','mitigated','resolved') AND severity IN ('very_high','critical')"))
                    live = f"[hub-live-engine] Slippage Trend Analyst: {len(slipped)} overdue (" + ", ".join(s['id'] for s in slipped[:8]) + f"), {len(crit)} critical open risks."
                elif n in ("Structural Rating Engine", "Gate Pack Assembler"):
                    g = db.execute("SELECT * FROM gates WHERE status IN ('upcoming','in_progress') ORDER BY scheduled_date LIMIT 1").fetchone()
                    rd = mrf_compute(db, g["id"]) if g else None
                    open_dec = db.execute("SELECT COUNT(*) c FROM decisions WHERE status IN ('open','escalated')").fetchone()["c"]
                    open_raid = db.execute("SELECT COUNT(*) c FROM raid WHERE status NOT IN ('closed','mitigated','resolved')").fetchone()["c"]
                    live = f"[hub-live-engine] {n}: gate {g['id'] if g else 'none'} readiness {rd['score'] if rd else 'n/a'}% ({rd['band'] if rd else ''}); open decisions {open_dec}, open RAID {open_raid}."
                elif n == "Program Pulse":
                    ragmap = {"green": "ON TRACK", "amber": "AT RISK", "red": "DELAYED"}
                    live = f"[hub-live-engine] Program Pulse: program {dash.get('program_light','?')} -> {ragmap.get(dash.get('program_light','green'),'ON TRACK')}; {len(dash.get('projects', []))} projects; blockers: " + "; ".join(dash.get("attention", [])[:3])
                else:
                    live = f"[hub-live-engine] {n} on live Hub data: {dash.get('counts', {})}. Boundary: {boundary or 'none'}. (Connect Mistral for full LLM answers.)"
                return self._send(200, {"ok": True, "agent": name, "engine": "hub-live-engine", "reply": live})
            try:
                reply = _mistral_chat(cfg["api_key"], cfg["base_url"], cfg["model"], system, prompt)
            except Exception as e:
                log_error(db, "ERROR", "agents/run", e, traceback.format_exc())
                return self._send(502, {"error": str(e)})
            return self._send(200, {"ok": True, "agent": name, "model": cfg["model"], "reply": reply})
        if path == "/api/chat":
            me = self._user()
            if not me:
                return self._send(401, {"error": "Not logged in"})
            raw_message = body.get("message") or ""
            if not isinstance(raw_message, str):
                return self._send(400, {"error": "message must be a string"})
            msg = raw_message.strip()
            if not msg:
                return self._send(400, {"error": "empty message"})
            if len(msg) > 12000:
                return self._send(400, {"error": "message is too long"})
            raw_history = body.get("history", [])
            if not isinstance(raw_history, list):
                return self._send(400, {"error": "history must be a list"})
            history = []
            for item in raw_history[-6:]:
                if not isinstance(item, dict) or item.get("role") not in ("user", "assistant"):
                    continue
                content = item.get("content")
                if isinstance(content, str) and content.strip():
                    history.append({"role": item["role"], "content": content.strip()[:4000]})
            try:
                program = resolve_chat_program(db, body.get("program_id"))
            except ValueError as exc:
                return self._send(400, {"error": str(exc)})
            ctx = build_chat_context(db, me, program["id"])
            cfg = db.execute("SELECT * FROM mistral_config WHERE id=1").fetchone()
            env_api_key = (os.environ.get("MISTRAL_API_KEY") or "").strip()
            if cfg and cfg["enabled"] == 1 and (cfg["api_key"] or "").strip():
                api_key = cfg["api_key"].strip()
            elif env_api_key:
                api_key = env_api_key
            else:
                return self._send(400, {"error": "Mistral AI is not configured"})
            model = (cfg["model"] if cfg and cfg["model"] else "") or "mistral-large-latest"
            system = format_chat_system_prompt(ctx)
            try:
                reply = _mistral_chat(api_key, "https://api.mistral.ai/v1", model, system, msg[:4000], history)
                if not isinstance(reply, str) or not reply.strip():
                    raise ValueError("Mistral returned an empty response")
            except Exception as exc:
                log_error(db, "ERROR", "chat", exc, traceback.format_exc())
                return self._send(502, {"error": "Mistral AI request failed"})
            return self._send(200, {"ok": True, "reply": reply.strip(), "via": model, "engine": "mistral", "model": model, "program_id": program["id"]})
        if path == "/api/gates/delete":
            gid = body.get("id")
            g = db.execute("SELECT id FROM gates WHERE id=?", (gid,)).fetchone()
            if not g:
                return self._send(404, {"error": "gate not found"})
            db.execute("DELETE FROM conditions WHERE gate_id=?", (gid,))
            db.execute("DELETE FROM mrf_evidence WHERE gate_id=?", (gid,))
            db.execute("DELETE FROM gate_reports WHERE gate_id=?", (gid,))
            dels = rows(db.execute("SELECT id FROM deliverables WHERE gate_id=?", (gid,)))
            for d in dels:
                db.execute("DELETE FROM evidence WHERE deliverable_id=?", (d["id"],))
                db.execute("DELETE FROM shares WHERE deliverable_id=?", (d["id"],))
                db.execute("DELETE FROM time_entries WHERE deliverable_id=?", (d["id"],))
            db.execute("DELETE FROM deliverables WHERE gate_id=?", (gid,))
            db.execute("DELETE FROM gates WHERE id=?", (gid,))
            db.commit()
            return self._send(200, {"ok": True, "id": gid, "deliverables_deleted": len(dels)})
        if path == "/api/deliverables/delete":
            did = body.get("id")
            d = db.execute("SELECT id FROM deliverables WHERE id=?", (did,)).fetchone()
            if not d:
                return self._send(404, {"error": "deliverable not found"})
            db.execute("DELETE FROM evidence WHERE deliverable_id=?", (did,))
            db.execute("DELETE FROM shares WHERE deliverable_id=?", (did,))
            db.execute("DELETE FROM time_entries WHERE deliverable_id=?", (did,))
            db.execute("DELETE FROM deliverables WHERE id=?", (did,))
            db.commit()
            return self._send(200, {"ok": True, "id": did})
        if path == "/api/errors/log":
            log_error(db, body.get("level", "ERROR"), body.get("source", "client"), body.get("message", ""), body.get("detail", ""), body.get("device") or (self.headers.get("User-Agent") or "")[:200])
            return self._send(200, {"ok": True})
        if path == "/api/errors/sync":
            token = body.get("token", "")
            if not token:
                return self._send(400, {"error": "google drive token required (settings)"})
            pend = rows(db.execute("SELECT * FROM error_log WHERE synced=0 ORDER BY id"))
            if not pend:
                return self._send(200, {"ok": True, "synced": 0, "note": "nothing pending"})
            text = "\n".join(f"[{r['ts']}] {r['level']} {r['source']}: {r['message']} | {r['detail'][:200]}" for r in pend)
            fname = f"thehub-error-log-{date.today().isoformat()}.txt"
            local_path, local_name = write_export_file(fname, text.encode("utf-8"))
            res = _gdrive_upload(token, fname, text)
            db.execute("UPDATE error_log SET synced=1 WHERE synced=0")
            db.commit()
            return self._send(200, {"ok": True, "synced": len(pend), "file": res, "local_path": local_path, "local_file": local_name})
        if path == "/api/readiness/evidence":
            db.execute("INSERT INTO mrf_evidence (gate_id, criterion_id, value, as_at, source, override) VALUES (?,?,?,?,?,?) ON CONFLICT(gate_id, criterion_id) DO UPDATE SET value=excluded.value, as_at=excluded.as_at, source=excluded.source, override=excluded.override",
                       (body.get("gate_id"), body.get("criterion_id"), str(body.get("value", "")), body.get("as_at", date.today().isoformat()), body.get("source", ""), body.get("override", "")))
            db.commit()
            return self._send(200, {"ok": True})
        if path == "/api/light/project":
            db.execute("UPDATE projects SET light=? WHERE id=?", (body.get("light", "green"), body.get("id")))
            db.commit()
            return self._send(200, {"ok": True})
        if path == "/api/light/program":
            db.execute("INSERT INTO program_settings (id, light) VALUES (1, ?) ON CONFLICT(id) DO UPDATE SET light=excluded.light", (body.get("light", "green"),))
            db.commit()
            return self._send(200, {"ok": True})
        if path == "/api/users/add":
            un = (body.get("username") or "").strip().lower()
            first_name, last_name, name = _user_identity(body)
            email = (body.get("email") or "").strip()
            employer_company = str(body.get("employer_company") or "").strip()
            employer_entity_id = str(body.get("employer_entity_id") or "").strip() or None
            invite = body.get("invite") is True
            pw = _sec.token_urlsafe(32) if invite else (body.get("password") or "")
            ut = body.get("user_type", "consultant")
            split_name_required = ("first_name" in body or "last_name" in body) and (not first_name or not last_name)
            if not re.match(r"^[a-z0-9][a-z0-9_.-]{2,63}$", un) or not name or split_name_required or (not invite and len(pw) < 4):
                message = "Valid username, first name, and last name required" if invite else "Valid username, first name, last name, and password (min 4 chars) required"
                return self._send(400, {"error": message})
            if ut not in USER_TYPE_DEFAULTS:
                return self._send(400, {"error": "invalid user_type"})
            if employer_entity_id and not db.execute("SELECT 1 FROM entities WHERE id=?", (employer_entity_id,)).fetchone():
                return self._send(400, {"error": "employer_entity_id not found"})
            if db.execute("SELECT username FROM users WHERE username=?", (un,)).fetchone():
                return self._send(400, {"error": "username taken"})
            d = USER_TYPE_DEFAULTS[ut]
            db.execute("INSERT INTO users (username, name, first_name, last_name, employer_company, employer_entity_id, email, phone, project_id, skills, password, role, user_type, labels, can_time_report, can_approve_time, can_expenses, can_manage_contracts, can_manage_customers, can_edit_work) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                       (un, name, first_name, last_name, employer_company, employer_entity_id, email, body.get("phone", ""), body.get("project_id", ""), body.get("skills", ""), hash_pw(pw), "admin" if ut == "admin" else "user", ut, body.get("labels", ""), _perm_input(body, "can_time_report", d["can_time_report"]), _perm_input(body, "can_approve_time", d["can_approve_time"]), _perm_input(body, "can_expenses", d["can_expenses"]), _perm_input(body, "can_manage_contracts", d["can_manage_contracts"]), _perm_input(body, "can_manage_customers", d["can_manage_customers"]), _perm_input(body, "can_edit_work", d["can_edit_work"])))
            db.commit()
            result = {"ok": True, "username": un, "name": name, "first_name": first_name, "last_name": last_name, "employer_company": employer_company, "employer_entity_id": employer_entity_id}
            if invite:
                result.update({"invite": True, "reset_email_sent": False})
                if email:
                    token = _sec.token_hex(32)
                    expires = (datetime.now(timezone.utc) + timedelta(hours=1)).isoformat()
                    db.execute("INSERT INTO password_resets VALUES (?,?,?,?)", (token, un, expires, "0"))
                    db.commit()
                    base_url = os.environ.get("HUB_PUBLIC_BASE_URL", "http://127.0.0.1:8080").rstrip("/")
                    if not base_url.startswith(("https://", "http://")):
                        raise ValueError("HUB_PUBLIC_BASE_URL must use http or https")
                    link = f"{base_url}/reset?token={token}"
                    mail_body = (f"Hello {name},\n\nYour The Hub account is ready. Set your password:\n{link}\n\n"
                                 "The link is valid for 1 hour. If you did not expect this account, ignore this email.\n\n— The Hub")
                    try:
                        via = send_mail(db, email, "The Hub — set your password", mail_body)
                    except Exception as exc:
                        log_error(db, "ERROR", "mail", "invite", exc, traceback.format_exc())
                        result["reset_email_error"] = "Account created, but the reset email could not be sent"
                    else:
                        result["reset_email_sent"] = True
                        result["reset_delivery"] = via
            return self._send(200, result)
        if path == "/api/users/update":
            me0 = self._user()
            if not me0: return self._send(401, {"error": "Not logged in"})
            un = body.get("username")
            privileged = body.get("role") or body.get("user_type") or any(k in body for k in PERM_KEYS)
            if privileged and me0["role"] != "admin":
                return self._send(403, {"error": "only admin can change roles/types/permissions"})
            if un != me0["username"] and me0["role"] != "admin":
                return self._send(403, {"error": "you can only update your own profile"})
            if body.get("role") and body.get("role") not in ("admin", "user"):
                return self._send(400, {"error": "invalid role"})
            if body.get("user_type") and body["user_type"] not in USER_TYPE_DEFAULTS:
                return self._send(400, {"error": "invalid user_type"})
            target = db.execute("SELECT * FROM users WHERE username=?", (un,)).fetchone()
            if not target:
                return self._send(404, {"error": "user not found"})
            if un == me0["username"] and target["role"] == "admin" and ((body.get("role") and body["role"] != "admin") or (body.get("user_type") and body["user_type"] != "admin")):
                return self._send(400, {"error": "you cannot remove your own admin access"})
            updates = {}
            for column in ("email", "phone", "project_id", "skills", "role", "labels", "user_type", "can_time_report", "can_approve_time", "can_expenses", "can_manage_contracts", "can_manage_customers", "can_edit_work"):
                if column in body and body.get(column) is not None:
                    updates[column] = _perm_input(body, column) if column in PERM_KEYS else body.get(column)
            if any(key in body for key in ("name", "first_name", "last_name")):
                first_name, last_name, full_name = _user_identity(body, target)
                if ("first_name" in body or "last_name" in body) and (not first_name or not last_name):
                    return self._send(400, {"error": "first_name and last_name are required"})
                updates.update({"first_name": first_name, "last_name": last_name, "name": full_name})
            if "employer_company" in body:
                updates["employer_company"] = str(body.get("employer_company") or "").strip()
            if "employer_entity_id" in body:
                updates["employer_entity_id"] = str(body.get("employer_entity_id") or "").strip() or None
            if updates.get("employer_entity_id") and not db.execute("SELECT 1 FROM entities WHERE id=?", (updates["employer_entity_id"],)).fetchone():
                return self._send(400, {"error": "employer_entity_id not found"})
            if updates:
                columns = list(updates)
                db.execute(f"UPDATE users SET {', '.join(column + '=?' for column in columns)} WHERE username=?", [updates[column] for column in columns] + [un])
            db.commit()
            return self._send(200, {"ok": True, "user": _safe_hub_user(db, un)})
        if path == "/api/kanban/columns/add":
            label = (body.get("label") or "").strip()
            if not label:
                return self._send(400, {"error": "label required"})
            cid = "col-" + label.lower().replace(" ", "_")[:24] + "-" + str(db.execute("SELECT COUNT(*) c FROM kanban_columns").fetchone()["c"])
            pos = db.execute("SELECT COALESCE(MAX(position), -1) + 1 m FROM kanban_columns").fetchone()["m"]
            db.execute("INSERT INTO kanban_columns VALUES (?,?,?,0)", (cid, label, pos))
            db.commit()
            return self._send(200, {"ok": True, "id": cid, "label": label, "position": pos})
        if path == "/api/kanban/columns/delete":
            cid = body.get("id")
            col = db.execute("SELECT * FROM kanban_columns WHERE id=?", (cid,)).fetchone()
            if not col or col["is_default"]:
                return self._send(400, {"error": "cannot delete a default column"})
            fallback = "not_started"
            db.execute("UPDATE deliverables SET state=? WHERE state=?", (fallback, cid))
            db.execute("DELETE FROM kanban_columns WHERE id=?", (cid,))
            db.commit()
            return self._send(200, {"ok": True, "moved_to": fallback})
        if path == "/api/import":
            kind = body.get("kind")
            if kind not in ("deliverables", "decisions"):
                return self._send(400, {"error": "kind must be deliverables or decisions"})
            b64 = (body.get("file") or "").split(",")[-1]
            try:
                sheets = parse_xlsx(base64.b64decode(b64))
            except Exception as e:
                return self._send(400, {"error": f"could not parse xlsx: {e}"})
            sheet_name = body.get("sheet") or list(sheets.keys())[0]
            if sheet_name not in sheets:
                return self._send(400, {"error": f"sheet '{sheet_name}' not found; sheets: {list(sheets.keys())}"})
            result = import_rows(db, kind, sheets[sheet_name])
            result["sheet"] = sheet_name
            return self._send(200, result)
        if path == "/api/agents/toggle":
            me = self._user()
            if not me: return self._send(401, {"error": "Not logged in"})
            if me["role"] != "admin": return self._send(403, {"error": "admin only"})
            a = db.execute("SELECT * FROM ai_agents WHERE name=? OR slug=?", (body.get("name") or body.get("slug"), body.get("slug") or body.get("name"))).fetchone()
            if not a: return self._send(404, {"error": "agent not found"})
            db.execute("UPDATE ai_agents SET enabled=? WHERE name=?", (1 if body.get("enabled") else 0, a["name"]))
            db.commit(); return self._send(200, {"ok": True, "name": a["name"], "enabled": bool(body.get("enabled"))})
        if path == "/api/modules/toggle":
            me = self._user()
            if not me: return self._send(401, {"error": "Not logged in"})
            if me["role"] != "admin": return self._send(403, {"error": "admin only"})
            m = db.execute("SELECT * FROM app_modules WHERE name=? OR id=?", (body.get("id"), body.get("id"))).fetchone()
            if not m: return self._send(404, {"error": "module not found"})
            if (m["availability"] if "availability" in m.keys() else "core") == "preview" and body.get("enabled"): return self._send(400, {"error": "preview modules cannot be enabled yet"})
            db.execute("UPDATE app_modules SET enabled=? WHERE name=?", (1 if body.get("enabled") else 0, m["name"]))
            db.commit()
            return self._send(200, {"ok": True, "name": m["name"], "enabled": bool(body.get("enabled"))})
        if path == "/api/login":
            u = db.execute("SELECT * FROM users WHERE username=?", (body.get("username"),)).fetchone()
            if not u or not verify_pw(body.get("password") or "", u["password"] if "password" in u.keys() else ""):
                return self._send(401, {"error": "Invalid username or password"})
            if not (u["password"] if "password" in u.keys() else "").startswith("pbkdf2$"):
                db.execute("UPDATE users SET password=? WHERE username=?", (hash_pw(body.get("password")), u["username"])); db.commit()
            tok = _sec.token_hex(24)
            db.execute("INSERT INTO sessions (token, username, created) VALUES (?,?,datetime('now'))", (tok, u["username"]))
            db.commit()
            return self._send(200, {"token": tok, "username": u["username"], "role": u["role"], "name": u["name"]})
        if path == "/api/register":
            un = (body.get("username") or "").strip().lower()
            pw = body.get("password") or ""
            first_name, last_name, name = _user_identity({"name": body.get("name") or un})
            if not re.match(r"^[a-z0-9][a-z0-9_.-]{2,63}$", un) or len(pw) < 4 or not name:
                return self._send(400, {"error": "Valid username, name, and password (min 4 chars) required"})
            if db.execute("SELECT 1 FROM users WHERE username=?", (un,)).fetchone():
                return self._send(409, {"error": "Username already taken"})
            db.execute("INSERT INTO users (username, name, first_name, last_name, email, phone, project_id, skills, password, role) VALUES (?,?,?,?,?,?,?,?,?,?)",
                       (un, name, first_name, last_name, body.get("email", ""), "", "", "", hash_pw(pw), "user"))
            db.commit()
            tok = uuid.uuid4().hex
            db.execute("INSERT INTO sessions VALUES (?,?,?)", (tok, un, datetime.now(timezone.utc).isoformat()))
            db.commit()
            return self._send(200, {"token": tok, "username": un, "name": name, "role": "user"})
        if path == "/api/forgot":
            un = (body.get("username") or "").strip().lower()
            u = db.execute("SELECT username, email, name FROM users WHERE username=?", (un,)).fetchone()
            if u:
                tok = _sec.token_hex(32)
                exp = (datetime.now(timezone.utc) + timedelta(hours=1)).isoformat()
                db.execute("INSERT INTO password_resets VALUES (?,?,?,?)", (tok, un, exp, "0"))
                db.commit()
                base_url = os.environ.get("HUB_PUBLIC_BASE_URL", "http://127.0.0.1:8080").rstrip("/")
                if not base_url.startswith(("https://", "http://")):
                    raise ValueError("HUB_PUBLIC_BASE_URL must use http or https")
                link = f"{base_url}/reset?token={tok}"
                to = u["email"] or f"{un}@example.com"
                body_txt = (f"Hello {u['name'] or un},\n\nReset your The Hub password:\n{link}\n\n"
                            "The link is valid for 1 hour. If you did not request this, ignore this email.\n\n— The Hub")
                via = send_mail(db, to, "The Hub — password reset", body_txt)
                log_error(db, "INFO", "mail", "password reset", f"mail accepted for {to} via {via}")
            return self._send(200, {"ok": True, "message": "If the account exists, a reset link has been sent"})
        if path == "/api/reset/validate":
            tok = body.get("token", "")
            r = db.execute("SELECT username, expires, used FROM password_resets WHERE token=?", (tok,)).fetchone()
            if not r or r["used"] == "1" or r["expires"] < datetime.now(timezone.utc).isoformat():
                return self._send(400, {"error": "Invalid or expired link"})
            return self._send(200, {"ok": True, "username": r["username"]})
        if path == "/api/reset":
            tok = body.get("token", "")
            pw = body.get("password") or ""
            if len(pw) < 4:
                return self._send(400, {"error": "Password must be at least 4 characters"})
            r = db.execute("SELECT username, expires, used FROM password_resets WHERE token=?", (tok,)).fetchone()
            if not r or r["used"] == "1" or r["expires"] < datetime.now(timezone.utc).isoformat():
                return self._send(400, {"error": "Invalid or expired link"})
            claimed = db.execute("UPDATE password_resets SET used='1' WHERE token=? AND used='0'", (tok,))
            if claimed.rowcount != 1:
                db.rollback()
                return self._send(400, {"error": "Invalid or expired link"})
            db.execute("UPDATE users SET password=? WHERE username=?", (hash_pw(pw), r["username"]))
            db.execute("DELETE FROM sessions WHERE username=?", (r["username"],))
            db.commit()
            return self._send(200, {"ok": True, "message": "Password updated. You can sign in now."})
        if path == "/api/mail/test":
            me = self._user()
            if not me: return self._send(401, {"error": "Not logged in"})
            to = body.get("to") or "test@localhost"
            via = send_mail(db, to, "The Hub — SMTP test", "SMTP works. — The Hub")
            return self._send(200, {"ok": True, "via": via})
        if path == "/api/logout":
            db.execute("DELETE FROM sessions WHERE token=?", (self.headers.get("X-Auth-Token",""),))
            db.commit(); return self._send(200, {"ok": True})
        if path == "/api/holiday-calendars":
            me = self._user()
            if not me: return self._send(401, {"error": "Not logged in"})
            if me["role"] != "admin": return self._send(403, {"error": "admin only"})
            country = str(body.get("country_code") or "").strip().upper()
            name = str(body.get("name") or "").strip()
            if not re.fullmatch(r"[A-Z]{2}", country) or not name:
                return self._send(400, {"error": "A two-letter country_code and name are required"})
            calendar_id = str(body.get("id") or ("HC-" + country)).strip()
            active = 1 if body.get("active", True) else 0
            if db.execute("SELECT 1 FROM holiday_calendars WHERE id=?", (calendar_id,)).fetchone():
                db.execute("UPDATE holiday_calendars SET country_code=?, name=?, active=?, updated_at=datetime('now') WHERE id=?", (country, name, active, calendar_id))
            else:
                db.execute("INSERT INTO holiday_calendars (id, country_code, name, active, created_at, updated_at) VALUES (?,?,?,?,datetime('now'),datetime('now'))", (calendar_id, country, name, active))
            db.commit()
            return self._send(200, {"ok": True, "id": calendar_id})
        if path == "/api/holidays":
            me = self._user()
            if not me: return self._send(401, {"error": "Not logged in"})
            if me["role"] != "admin": return self._send(403, {"error": "admin only"})
            country = str(body.get("country_code") or "").strip().upper()
            holiday_date = str(body.get("holiday_date") or "").strip()
            name = str(body.get("name") or "").strip()
            day_type = str(body.get("day_type") or "full")
            try:
                date.fromisoformat(holiday_date)
            except ValueError:
                return self._send(400, {"error": "holiday_date must be a valid ISO date"})
            if not re.fullmatch(r"[A-Z]{2}", country) or not name or day_type not in ("full", "half"):
                return self._send(400, {"error": "country_code, name, and day_type full/half are required"})
            if not db.execute("SELECT 1 FROM holiday_calendars WHERE UPPER(country_code)=?", (country,)).fetchone():
                return self._send(400, {"error": "Create the holiday calendar first"})
            holiday_id = str(body.get("id") or "").strip()
            values = (country, holiday_date, name, day_type, 1 if body.get("is_de_facto") else 0, 1 if body.get("active", True) else 0)
            try:
                if holiday_id and db.execute("SELECT 1 FROM public_holidays WHERE id=?", (holiday_id,)).fetchone():
                    db.execute("UPDATE public_holidays SET country_code=?, holiday_date=?, name=?, day_type=?, is_de_facto=?, active=?, updated_at=datetime('now') WHERE id=?", values + (holiday_id,))
                else:
                    holiday_id = holiday_id or ("HOL-" + country + "-" + holiday_date + "-" + uuid.uuid4().hex[:6].upper())
                    db.execute("INSERT INTO public_holidays (id, country_code, holiday_date, name, day_type, is_de_facto, active, created_at, updated_at) VALUES (?,?,?,?,?,?,?,datetime('now'),datetime('now'))", (holiday_id,) + values)
            except sqlite3.IntegrityError:
                db.rollback()
                return self._send(409, {"error": "A holiday with that country, date, and name already exists"})
            db.commit()
            return self._send(200, {"ok": True, "id": holiday_id})
        if path == "/api/contracts/calculate":
            me = self._user()
            if not me:
                return self._send(401, {"error": "Not logged in"})
            if not _perms(me)["can_manage_contracts"] and me["role"] != "admin":
                return self._send(403, {"error": "Contract management not enabled for your user type"})
            try:
                calculation = calculate_contract_budget(body.get("start_date"), body.get("end_date"), body.get("default_hourly_rate", body.get("hourly_rate")), body.get("weekly_hours", 40), db, body.get("contract_country", body.get("country_code", "")), body.get("monthly_hours_json", body.get("monthly_overrides", {})))
            except ValueError as exc:
                return self._send(400, {"error": str(exc)})
            return self._send(200, calculation)
        if path == "/api/contracts":
            me = self._user()
            if not me: return self._send(401, {"error": "Not logged in"})
            if not (me["can_manage_contracts"] if "can_manage_contracts" in me.keys() else 0) and me["role"] != "admin": return self._send(403, {"error": "Contract management not enabled for your user type"})
            body = dict(body)
            cid = body.get("id") or ("CTR-" + uuid.uuid4().hex[:6].upper())
            existing = db.execute("SELECT * FROM contracts WHERE id=?", (cid,)).fetchone()
            exists = bool(existing)
            if body.get("customer_id"):
                customer = db.execute("SELECT id,name,status FROM customers WHERE id=?", (body["customer_id"],)).fetchone()
                if not customer or customer["status"] != "active":
                    return self._send(400, {"error": "Active customer not found"})
                body["client_name"] = customer["name"]
            effective = dict(existing) if existing else {}
            effective.update({key: value for key, value in body.items() if value is not None})
            if not str(effective.get("contract_country") or "").strip() and effective.get("customer_id"):
                customer_country = db.execute("SELECT country_code, country FROM customers WHERE id=?", (effective["customer_id"],)).fetchone()
                if customer_country:
                    country_code = str(customer_country["country_code"] or "").strip().upper()
                    if not country_code and str(customer_country["country"] or "").strip().lower() in ("sweden", "sverige"):
                        country_code = "SE"
                    effective["contract_country"] = country_code
                    body["contract_country"] = country_code
            for field in ("start_date", "end_date"):
                if effective.get(field):
                    try:
                        date.fromisoformat(str(effective[field]))
                    except ValueError:
                        return self._send(400, {"error": f"{field} must be a valid ISO date"})
            weekly_value = effective.get("weekly_hours")
            if weekly_value in (None, ""):
                weekly_hours = 40.0
            else:
                try:
                    weekly_hours = float(weekly_value)
                except (TypeError, ValueError):
                    return self._send(400, {"error": "weekly_hours must be a number"})
            if not math.isfinite(weekly_hours) or weekly_hours <= 0:
                return self._send(400, {"error": "weekly_hours must be greater than zero"})
            body["weekly_hours"] = weekly_hours
            if "budget_manual_override" in body:
                raw_override = body["budget_manual_override"]
                manual = raw_override.strip().lower() in ("1", "true", "yes", "on") if isinstance(raw_override, str) else bool(raw_override)
            elif not exists:
                manual = bool(body.get("total_budget"))
            else:
                manual = bool(existing["budget_manual_override"])
                if not manual and body.get("total_budget") not in (None, ""):
                    try:
                        manual = bool(float(body["total_budget"]))
                    except (TypeError, ValueError):
                        return self._send(400, {"error": "total_budget must be a number"})
            body["budget_manual_override"] = 1 if manual else 0
            try:
                rate = float(effective.get("default_hourly_rate") or 0)
            except (TypeError, ValueError):
                return self._send(400, {"error": "default_hourly_rate must be a number"})
            if not math.isfinite(rate) or rate < 0:
                return self._send(400, {"error": "default_hourly_rate must be finite and non-negative"})
            calculation = None
            if effective.get("start_date") and effective.get("end_date"):
                try:
                    calculation = calculate_contract_budget(effective["start_date"], effective["end_date"], rate, weekly_hours, db, effective.get("contract_country", ""), effective.get("monthly_hours_json", effective.get("monthly_overrides", {})))
                except ValueError as exc:
                    return self._send(400, {"error": str(exc)})
                body["contract_country"] = calculation["country_code"]
                body["monthly_hours_json"] = json.dumps(calculation["monthly_overrides"], separators=(",", ":"), sort_keys=True)
            elif "monthly_hours_json" in body:
                raw_monthly = body.get("monthly_hours_json")
                if isinstance(raw_monthly, str):
                    try:
                        raw_monthly = json.loads(raw_monthly or "{}")
                    except (TypeError, ValueError, json.JSONDecodeError):
                        return self._send(400, {"error": "monthly_hours_json must be valid JSON"})
                if not isinstance(raw_monthly, dict):
                    return self._send(400, {"error": "monthly_hours_json must be a JSON object keyed by YYYY-MM"})
                body["monthly_hours_json"] = json.dumps(raw_monthly, separators=(",", ":"), sort_keys=True)
            if calculation and not manual:
                body["total_budget"] = calculation["calculated_budget"]
            elif exists and manual and body.get("total_budget") in (None, ""):
                body["total_budget"] = existing["total_budget"]
            cols = "name, supplier_contract_id, client_name, supplier_entity, start_date, end_date, currency, total_budget, opening_remaining_budget, default_hourly_rate, default_task_label, default_period_hours, overtime_rate, standby_rate, travel_rate, worker_name, worker_email, worker_phone, worker_color, client_contact_name, client_contact_email, client_contact_phone, client_contact_color, supplier_contact_name, supplier_contact_email, supplier_contact_phone, supplier_contact_color, time_reporter_name, time_reporter_email, time_reporter_phone, time_reporter_color, time_reporter_same_as_worker, notice_text, allow_pdf_attachment, status, is_default"
            extra_cols = [c for c in ("customer_id", "billing_email", "weekly_hours", "budget_manual_override", "contract_country", "monthly_hours_json") if not exists or c in body]
            if extra_cols:
                cols += ", " + ", ".join(extra_cols)
            clist = cols.replace(", ", ",").split(",")
            vals = []
            for c in clist:
                v = body.get(c)
                if v is None or v == "":
                    if c == "monthly_hours_json": v = "{}"
                    elif c.endswith(("budget", "rate", "hours")): v = 0 if c != "opening_remaining_budget" else None
                    elif c in ("status",): v = "active"
                    elif c in ("allow_pdf_attachment", "is_default", "time_reporter_same_as_worker"): v = 1 if c != "is_default" else 0
                    elif c == "currency": v = "SEK"
                    else: v = ""
                elif c.endswith(("budget", "rate", "hours")):
                    try:
                        v = float(v)
                    except (TypeError, ValueError):
                        return self._send(400, {"error": f"{c} must be a number"})
                    if not math.isfinite(v):
                        return self._send(400, {"error": f"{c} must be finite"})
                    if c in ("total_budget", "default_hourly_rate") and v < 0:
                        return self._send(400, {"error": f"{c} must be non-negative"})
                vals.append(v)
            if body.get("is_default"): db.execute("UPDATE contracts SET is_default=0")
            if exists:
                db.execute(f"UPDATE contracts SET {', '.join(c+'=?' for c in clist)}, updated_at=datetime('now') WHERE id=?", vals + [cid])
            else:
                db.execute(f"INSERT INTO contracts (id, {cols}, created_at, updated_at) VALUES (?, {', '.join('?'*len(clist))}, datetime('now'), datetime('now'))", [cid] + vals)
            db.commit()
            stored = db.execute("SELECT total_budget,weekly_hours,budget_manual_override FROM contracts WHERE id=?", (cid,)).fetchone()
            budget_calculation = dict(calculation) if calculation else None
            if budget_calculation:
                budget_calculation.update({"manual_override": manual, "applied_budget": stored["total_budget"]})
            return self._send(200, {"ok": True, "id": cid, "total_budget": stored["total_budget"], "weekly_hours": stored["weekly_hours"], "budget_manual_override": bool(stored["budget_manual_override"]), "budget_calculation": budget_calculation})
        if path.endswith("/status") and path.startswith("/api/contracts/"):
            me = self._user()
            if not me: return self._send(401, {"error": "Not logged in"})
            if not _perms(me)["can_manage_contracts"] and me["role"] != "admin":
                return self._send(403, {"error": "Contract management not enabled for your user type"})
            cid = path.split("/api/contracts/")[-1].split("/")[0]
            if body.get("status") not in ("active", "archived"):
                return self._send(400, {"error": "invalid status"})
            if not db.execute("SELECT 1 FROM contracts WHERE id=?", (cid,)).fetchone():
                return self._send(404, {"error": "contract not found"})
            if body.get("status") == "archived" and db.execute("SELECT 1 FROM time_reports WHERE contract_id=?", (cid,)).fetchone():
                return self._send(409, {"error": "Contract is referenced by time reports — unlink first"})
            db.execute("UPDATE contracts SET status=?, updated_at=datetime('now') WHERE id=?", (body.get("status"), cid))
            db.commit(); return self._send(200, {"ok": True})
        if path == "/api/programs/contracts":
            me = self._user()
            if not me: return self._send(401, {"error": "Not logged in"})
            if not _perms(me)["can_manage_contracts"] and me["role"] != "admin":
                return self._send(403, {"error": "Contract management not enabled for your user type"})
            if not db.execute("SELECT 1 FROM programs WHERE id=?", (body.get("program_id"),)).fetchone():
                return self._send(404, {"error": "program not found"})
            contract_ids = [c[0] for c in body.get("contracts", [])]
            if len(contract_ids) != len(set(contract_ids)) or sum(1 for c in body.get("contracts", []) if c[1]) > 1:
                return self._send(400, {"error": "duplicate contracts or multiple primary contracts"})
            db.execute("DELETE FROM program_contracts WHERE program_id=?", (body.get("program_id"),))
            for cid, prim in body.get("contracts", []):
                db.execute("INSERT OR IGNORE INTO program_contracts (program_id, contract_id, is_primary) VALUES (?,?,?)", (body.get("program_id"), cid, 1 if prim else 0))
            db.commit(); return self._send(200, {"ok": True})
        if path == "/api/programs/projects":
            me = self._user()
            if not me: return self._send(401, {"error": "Not logged in"})
            if not _can_manage_programs(me):
                return self._send(403, {"error": "Program management not enabled for your user type"})
            shared = db.execute("SELECT value FROM app_settings WHERE key='allow_shared_projects'").fetchone()["value"] == "1"
            moved = []
            for pid in body.get("project_ids", []):
                cur = db.execute("SELECT program_id FROM program_projects WHERE project_id=? LIMIT 1", (pid,)).fetchone()
                if cur and cur["program_id"] != body.get("program_id"):
                    if not shared and not body.get("confirm_move"):
                        return self._send(409, {"error": "move", "from": cur["program_id"], "to": body.get("program_id"), "project_id": pid})
                    db.execute("DELETE FROM program_projects WHERE project_id=?", (pid,))
                    moved.append(pid)
                db.execute("INSERT OR IGNORE INTO program_projects (id, program_id, project_id, created_at) VALUES (?,?,?,datetime('now'))", ("PP-" + body.get("program_id") + "-" + pid, body.get("program_id"), pid))
                db.execute("UPDATE projects SET program_id=? WHERE id=?", (body.get("program_id"), pid))
            db.commit(); return self._send(200, {"ok": True, "moved": moved})
        if path.startswith("/api/timereport/") and path.endswith("/link"):
            me = self._user()
            if not me: return self._send(401, {"error": "Not logged in"})
            rid = path.split("/api/timereport/")[-1].split("/")[0]
            report = db.execute("SELECT owner, status FROM time_reports WHERE id=?", (rid,)).fetchone()
            if not report:
                return self._send(404, {"error": "time report not found"})
            if report["owner"] != me["username"] and me["role"] != "admin":
                return self._send(403, {"error": "forbidden"})
            if report["status"] != "draft" and me["role"] != "admin":
                return self._send(409, {"error": "time report is locked"})
            if not db.execute("SELECT 1 FROM program_contracts WHERE program_id=? AND contract_id=?", (body.get("program_id"), body.get("contract_id"))).fetchone():
                return self._send(400, {"error": "Contract is not linked to this Program"})
            db.execute("UPDATE time_reports SET program_id=?, contract_id=?, needs_link=0, updated_at=datetime('now') WHERE id=?", (body.get("program_id"), body.get("contract_id"), rid))
            log_history(db, rid, "link_changed", "Program/Contract link", None, f"{body.get('program_id')} / {body.get('contract_id')}", me["username"])
            db.commit(); return self._send(200, {"ok": True})
        contact_collection_match = re.fullmatch(r"/api/customers/([^/]+)/contacts", path)
        if contact_collection_match:
            me = self._user()
            if not me: return self._send(401, {"error": "Not logged in"})
            if not _can_manage_customer(me):
                return self._send(403, {"error": CUSTOMER_MANAGEMENT_ERROR})
            customer_id = contact_collection_match.group(1)
            if not db.execute("SELECT 1 FROM customers WHERE id=?", (customer_id,)).fetchone():
                return self._send(404, {"error": "customer not found"})
            contact_id = body.get("id") or ""
            existing = db.execute("SELECT * FROM customer_contacts WHERE id=? AND customer_id=?", (contact_id, customer_id)).fetchone() if contact_id else None
            if contact_id and not existing:
                return self._send(404, {"error": "contact not found"})
            grant_access = bool(body.get("grant_hub_access"))
            if grant_access and not _is_admin(me):
                return self._send(403, {"error": "only admin can grant Hub access"})
            name = str(body.get("name") if body.get("name") is not None else (existing["name"] if existing else "")).strip()
            if not name:
                return self._send(400, {"error": "name required"})
            linked_username = str(body.get("user_username") if "user_username" in body else (existing["user_username"] if existing else "")).strip().lower()
            if linked_username and not db.execute("SELECT 1 FROM users WHERE username=?", (linked_username,)).fetchone():
                return self._send(400, {"error": "linked Hub user not found"})
            if grant_access and linked_username:
                return self._send(400, {"error": "contact already has a linked Hub user"})
            def contact_value(key):
                return body.get(key) if body.get(key) is not None else (existing[key] if existing else "")
            contact_id = contact_id or "CONT-" + uuid.uuid4().hex[:8].upper()
            is_primary = bool(body.get("is_primary")) if "is_primary" in body else bool(existing["is_primary"]) if existing else False
            contact = {"id": contact_id, "customer_id": customer_id, "name": name, "role_title": contact_value("role_title"), "department": contact_value("department"), "email": contact_value("email"), "phone": contact_value("phone"), "notes": contact_value("notes")}
            user = None
            temporary_password = ""
            try:
                if is_primary:
                    db.execute("UPDATE customer_contacts SET is_primary=0, updated_at=datetime('now') WHERE customer_id=? AND id<>?", (customer_id, contact_id))
                if existing:
                    db.execute("""UPDATE customer_contacts SET user_username=?, name=?, role_title=?, department=?, email=?, phone=?, is_primary=?, notes=?, updated_at=datetime('now')
                        WHERE id=? AND customer_id=?""", (linked_username, name, contact["role_title"], contact["department"], contact["email"], contact["phone"], 1 if is_primary else 0, contact["notes"], contact_id, customer_id))
                else:
                    db.execute("""INSERT INTO customer_contacts (id, customer_id, user_username, name, role_title, department, email, phone, is_primary, notes, created_at, updated_at)
                        VALUES (?,?,?,?,?,?,?,?,?,?,datetime('now'),datetime('now'))""", (contact_id, customer_id, linked_username, name, contact["role_title"], contact["department"], contact["email"], contact["phone"], 1 if is_primary else 0, contact["notes"]))
                if grant_access:
                    user, temporary_password = _create_contact_hub_user(db, contact, body)
                    linked_username = user["username"]
                    db.execute("UPDATE customer_contacts SET user_username=?, updated_at=datetime('now') WHERE id=? AND customer_id=?", (linked_username, contact_id, customer_id))
                db.commit()
            except (ValueError, sqlite3.IntegrityError) as exc:
                db.rollback()
                return self._send(400, {"error": str(exc)})
            result = {"ok": True, "id": contact_id, "contact": _contact_row(db, customer_id, contact_id)}
            if user:
                result["user"] = user
                if temporary_password:
                    result["temporary_password"] = temporary_password
            return self._send(200, result)
        grant_match = re.fullmatch(r"/api/customers/([^/]+)/contacts/([^/]+)/grant-access", path)
        if grant_match:
            me = self._user()
            if not me: return self._send(401, {"error": "Not logged in"})
            if not _is_admin(me):
                return self._send(403, {"error": "only admin can grant Hub access"})
            customer_id, contact_id = grant_match.groups()
            contact = db.execute("SELECT * FROM customer_contacts WHERE id=? AND customer_id=?", (contact_id, customer_id)).fetchone()
            if not contact:
                return self._send(404, {"error": "contact not found"})
            if contact["user_username"]:
                return self._send(409, {"error": "contact already has a linked Hub user"})
            try:
                user, temporary_password = _create_contact_hub_user(db, contact, body)
                db.execute("UPDATE customer_contacts SET user_username=?, updated_at=datetime('now') WHERE id=? AND customer_id=?", (user["username"], contact_id, customer_id))
                db.commit()
            except (ValueError, sqlite3.IntegrityError) as exc:
                db.rollback()
                return self._send(400, {"error": str(exc)})
            result = {"ok": True, "contact": _contact_row(db, customer_id, contact_id), "user": user}
            if temporary_password:
                result["temporary_password"] = temporary_password
            return self._send(200, result)
        unlink_match = re.fullmatch(r"/api/customers/([^/]+)/contacts/([^/]+)/unlink-user", path)
        if unlink_match:
            me = self._user()
            if not me: return self._send(401, {"error": "Not logged in"})
            if not _is_admin(me):
                return self._send(403, {"error": "only admin can unlink Hub users"})
            customer_id, contact_id = unlink_match.groups()
            contact = db.execute("SELECT * FROM customer_contacts WHERE id=? AND customer_id=?", (contact_id, customer_id)).fetchone()
            if not contact:
                return self._send(404, {"error": "contact not found"})
            db.execute("UPDATE customer_contacts SET user_username='', updated_at=datetime('now') WHERE id=? AND customer_id=?", (contact_id, customer_id))
            db.commit()
            return self._send(200, {"ok": True, "contact": _contact_row(db, customer_id, contact_id)})
        delete_contact_match = re.fullmatch(r"/api/customers/([^/]+)/contacts/([^/]+)/delete", path)
        if delete_contact_match:
            me = self._user()
            if not me: return self._send(401, {"error": "Not logged in"})
            if not _can_manage_customer(me):
                return self._send(403, {"error": CUSTOMER_MANAGEMENT_ERROR})
            customer_id, contact_id = delete_contact_match.groups()
            if not db.execute("SELECT 1 FROM customer_contacts WHERE id=? AND customer_id=?", (contact_id, customer_id)).fetchone():
                return self._send(404, {"error": "contact not found"})
            db.execute("DELETE FROM customer_contacts WHERE id=? AND customer_id=?", (contact_id, customer_id))
            db.commit()
            return self._send(200, {"ok": True, "id": contact_id})
        logo_match = re.fullmatch(r"/api/customers/([^/]+)/logo", path)
        if logo_match:
            me = self._user()
            if not me: return self._send(401, {"error": "Not logged in"})
            if not _can_manage_customer(me):
                return self._send(403, {"error": CUSTOMER_MANAGEMENT_ERROR})
            customer_id = logo_match.group(1)
            if not db.execute("SELECT 1 FROM customers WHERE id=?", (customer_id,)).fetchone():
                return self._send(404, {"error": "customer not found"})
            if body.get("clear"):
                db.execute("UPDATE customers SET logo_data='', logo_source='', logo_url='', updated_at=datetime('now') WHERE id=?", (customer_id,))
                db.commit()
                return self._send(200, {"ok": True, "logo_data": "", "logo_source": ""})
            if body.get("logo_data") is not None:
                data_uri = validate_logo_data_uri(body.get("logo_data"))
                if not data_uri:
                    return self._send(400, {"error": "Invalid or unsafe image data URI (maximum 200 KB)"})
                source = "upload"
            elif body.get("logo_url"):
                data_uri, source = download_safe_logo_data_uri(body.get("logo_url"), "upload")
                if not data_uri:
                    return self._send(400, {"error": "Could not fetch a safe public image from that URL"})
            else:
                return self._send(400, {"error": "logo_data, logo_url, or clear is required"})
            db.execute("UPDATE customers SET logo_data=?, logo_source=?, logo_url='', updated_at=datetime('now') WHERE id=?", (data_uri, source, customer_id))
            db.commit()
            return self._send(200, {"ok": True, "logo_data": data_uri, "logo_source": source})
        linked_work_match = re.fullmatch(r"/api/customers/([^/]+)/linked-work", path)
        if linked_work_match:
            me = self._user()
            if not me: return self._send(401, {"error": "Not logged in"})
            if not _can_manage_customer(me): return self._send(403, {"error": CUSTOMER_MANAGEMENT_ERROR})
            customer_id = linked_work_match.group(1)
            customer = db.execute("SELECT * FROM customers WHERE id=?", (customer_id,)).fetchone()
            if not customer: return self._send(404, {"error": "customer not found"})
            kind = str(body.get("kind") or "")
            mode = str(body.get("mode") or "")
            if kind not in ("contract", "program", "entity", "time_report") or mode not in ("create", "link"):
                return self._send(400, {"error": "valid kind and mode are required"})
            if kind == "contract" and not _perms(me)["can_manage_contracts"] and me["role"] != "admin":
                return self._send(403, {"error": "Contract management not enabled for your user type"})
            if kind == "program" and not _can_manage_programs(me):
                return self._send(403, {"error": "Program management not enabled for your user type"})
            if kind == "time_report" and not _perms(me)["can_time_report"] and me["role"] != "admin":
                return self._send(403, {"error": "Time reporting is not enabled for your user type"})
            record_id = str(body.get("id") or "").strip()
            if mode == "link" and not record_id:
                return self._send(400, {"error": "Select a record to link"})
            if kind in ("contract", "program", "entity") and mode == "create" and not str(body.get("name") or "").strip():
                return self._send(400, {"error": "name required"})
            if kind == "contract":
                country = str(customer["country_code"] or "").upper()
                if not country and str(customer["country"] or "").lower() in ("sweden", "sverige"):
                    country = "SE"
                if mode == "link":
                    contract = db.execute("SELECT * FROM contracts WHERE id=?", (record_id,)).fetchone()
                    if not contract: return self._send(404, {"error": "contract not found"})
                    if str(contract["customer_id"] or "").strip(): return self._send(409, {"error": "contract is already linked to a customer"})
                    db.execute("UPDATE contracts SET customer_id=?, client_name=?, contract_country=CASE WHEN contract_country='' THEN ? ELSE contract_country END, updated_at=datetime('now') WHERE id=?", (customer_id, customer["name"], country, record_id))
                else:
                    record_id = "CTR-" + uuid.uuid4().hex[:6].upper()
                    try:
                        rate = float(body.get("default_hourly_rate", 0) or 0)
                        weekly_hours = float(body.get("weekly_hours", 40) or 40)
                    except (TypeError, ValueError):
                        return self._send(400, {"error": "Hourly rate and weekly hours must be numbers"})
                    if not math.isfinite(rate) or rate < 0 or not math.isfinite(weekly_hours) or weekly_hours <= 0:
                        return self._send(400, {"error": "Invalid hourly rate or weekly hours"})
                    start_date = str(body.get("start_date") or "") or None
                    end_date = str(body.get("end_date") or "") or None
                    total_budget = 0.0
                    monthly_json = "{}"
                    if start_date and end_date:
                        try:
                            calculation = calculate_contract_budget(start_date, end_date, rate, weekly_hours, db, country, body.get("monthly_hours_json", {}))
                        except ValueError as exc:
                            return self._send(400, {"error": str(exc)})
                        total_budget = calculation["calculated_budget"]
                        monthly_json = json.dumps(calculation["monthly_overrides"], separators=(",", ":"), sort_keys=True)
                    currency = str(body.get("currency") or "SEK").strip().upper()
                    if not re.fullmatch(r"[A-Z]{3}", currency): return self._send(400, {"error": "currency must be a three-letter code"})
                    db.execute("""INSERT INTO contracts (id, name, supplier_contract_id, client_name, customer_id, contract_country,
                        start_date, end_date, currency, total_budget, default_hourly_rate, weekly_hours, monthly_hours_json, status, created_at, updated_at)
                        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,'active',datetime('now'),datetime('now'))""",
                        (record_id, str(body["name"]).strip(), str(body.get("supplier_contract_id") or "").strip(), customer["name"], customer_id, country,
                         start_date, end_date, currency, total_budget, rate, weekly_hours, monthly_json))
            elif kind == "program":
                if mode == "link":
                    program = db.execute("SELECT * FROM programs WHERE id=?", (record_id,)).fetchone()
                    if not program: return self._send(404, {"error": "program not found"})
                    if str(program["customer_id"] or "").strip(): return self._send(409, {"error": "program is already linked to a customer"})
                    db.execute("UPDATE programs SET customer_id=?, customer=? WHERE id=?", (customer_id, customer["name"], record_id))
                else:
                    record_id = "PRG-" + uuid.uuid4().hex[:6].upper()
                    sort_order = db.execute("SELECT COALESCE(MAX(sort_order),-1)+1 FROM programs").fetchone()[0]
                    db.execute("""INSERT INTO programs (id, name, code, description, owner, status, customer, customer_id, program_type, color, sort_order)
                        VALUES (?,?,?,?,?,'active',?,?, 'transformation','#0a6ed1',?)""",
                        (record_id, str(body["name"]).strip(), str(body.get("code") or "").strip(), str(body.get("description") or "").strip(),
                         str(body.get("owner") or "").strip(), customer["name"], customer_id, sort_order))
            elif kind == "entity":
                if mode == "link":
                    entity = db.execute("SELECT * FROM entities WHERE id=?", (record_id,)).fetchone()
                    if not entity: return self._send(404, {"error": "entity not found"})
                    if str(entity["customer_id"] or "").strip(): return self._send(409, {"error": "entity is already linked to a customer"})
                    db.execute("UPDATE entities SET customer_id=?, updated_at=datetime('now') WHERE id=?", (customer_id, record_id))
                else:
                    name = str(body["name"]).strip()
                    if db.execute("SELECT 1 FROM entities WHERE name=? COLLATE NOCASE", (name,)).fetchone():
                        return self._send(409, {"error": "entity name already exists"})
                    record_id = "ENT-" + uuid.uuid4().hex[:6].upper()
                    db.execute("""INSERT INTO entities (id, name, code, legal_name, country, city, parent_id, lead_username, status, notes, customer_id, created_at, updated_at)
                        VALUES (?,?,?,?,?,?,NULL,'','active','',?,datetime('now'),datetime('now'))""",
                        (record_id, name, str(body.get("code") or "").strip(), str(body.get("legal_name") or "").strip(),
                         str(body.get("country") or customer["country"] or "").strip(), str(body.get("city") or "").strip(), customer_id))
            else:
                program_id = str(body.get("program_id") or "").strip()
                contract_id = str(body.get("contract_id") or "").strip()
                program = db.execute("SELECT * FROM programs WHERE id=? AND customer_id=?", (program_id, customer_id)).fetchone()
                contract = db.execute("SELECT * FROM contracts WHERE id=? AND customer_id=?", (contract_id, customer_id)).fetchone()
                if not program or not contract:
                    return self._send(400, {"error": "Choose a program and contract linked to this customer"})
                if mode == "link":
                    report = db.execute("SELECT * FROM time_reports WHERE id=?", (record_id,)).fetchone()
                    if not report: return self._send(404, {"error": "time report not found"})
                    if report["owner"] != me["username"] and me["role"] != "admin": return self._send(403, {"error": "forbidden"})
                    linked_customer = db.execute("""SELECT 1 FROM time_reports r LEFT JOIN contracts c ON c.id=r.contract_id LEFT JOIN programs p ON p.id=r.program_id
                        WHERE r.id=? AND (c.customer_id<>'' OR p.customer_id<>'')""", (record_id,)).fetchone()
                    if linked_customer: return self._send(409, {"error": "time report is already linked to a customer"})
                    if report["status"] != "draft" and me["role"] != "admin": return self._send(409, {"error": "time report is locked"})
                else:
                    try:
                        period_start = date.fromisoformat(str(body.get("period_start") or ""))
                        period_end = date.fromisoformat(str(body.get("period_end") or ""))
                    except ValueError:
                        return self._send(400, {"error": "valid period_start and period_end are required"})
                    if period_end < period_start or period_start.isoformat()[:7] != period_end.isoformat()[:7]:
                        return self._send(400, {"error": "Period must be one calendar month"})
                    worker = str(body.get("worker_name") or me["username"]).strip()
                    if worker != me["username"] and me["role"] != "admin": return self._send(403, {"error": "you can only create your own time reports"})
                    period = period_start.isoformat()[:7]
                    duplicate = db.execute("SELECT id FROM time_reports WHERE program_id=? AND contract_id=? AND period=? AND COALESCE(worker_name,owner)=?", (program_id, contract_id, period, worker)).fetchone()
                    if duplicate: return self._send(409, {"error": "A time report already exists for this program, contract, period and worker"})
                    record_id = "TR-" + uuid.uuid4().hex[:6].upper()
                    allocated = body.get("allocated_hours")
                    if allocated is None: allocated = _contract_period_hours(db, dict(contract), period_start.isoformat())
                    if allocated is not None:
                        try:
                            allocated = float(allocated)
                        except (TypeError, ValueError):
                            return self._send(400, {"error": "allocated_hours must be a number"})
                        if not math.isfinite(allocated) or allocated < 0:
                            return self._send(400, {"error": "allocated_hours must be finite and non-negative"})
                    db.execute("""INSERT INTO time_reports (id, owner, project_id, period, period_start, period_end, status, program_id, contract_id, worker_name, version, allocated_hours, needs_link, created_at, updated_at)
                        VALUES (?,?, '',?, ?,?,'draft',?,?,?,1,?,0,datetime('now'),datetime('now'))""",
                        (record_id, me["username"], period, period_start.isoformat(), period_end.isoformat(), program_id, contract_id, worker, allocated))
                    db.execute("INSERT OR IGNORE INTO program_contracts (program_id, contract_id, is_primary) VALUES (?,?,?)", (program_id, contract_id, 0))
                    db.commit()
                    return self._send(200, {"ok": True, "id": record_id, "kind": kind, "mode": mode})
                db.execute("INSERT OR IGNORE INTO program_contracts (program_id, contract_id, is_primary) VALUES (?,?,0)", (program_id, contract_id))
                db.execute("UPDATE time_reports SET program_id=?, contract_id=?, needs_link=0, updated_at=datetime('now') WHERE id=?", (program_id, contract_id, record_id))
            db.commit()
            return self._send(200, {"ok": True, "id": record_id, "kind": kind, "mode": mode})
        if path == "/api/customers":
            me = self._user()
            if not me: return self._send(401, {"error": "Not logged in"})
            if not _can_manage_customer(me): return self._send(403, {"error": CUSTOMER_MANAGEMENT_ERROR})
            if not (body.get("name") or "").strip():
                return self._send(400, {"error": "name required"})
            if body.get("status") and body["status"] not in ("active", "archived"):
                return self._send(400, {"error": "invalid status"})
            cid = body.get("id") or ("CUST-" + uuid.uuid4().hex[:6].upper())
            existing = db.execute("SELECT * FROM customers WHERE id=?", (cid,)).fetchone()
            is_new = not existing
            logo_data = ""
            logo_source = ""
            if is_new and body.get("auto_enrich") in (True, 1) and body.get("name"):
                r = enrich_customer_from_web(body.get("name", ""), body.get("country", ""), body.get("country_code", ""), body.get("website", ""), body.get("primary_contact_email", ""))
                e = r["enriched"]
                for k, v in e.items():
                    if k != "status" and v and not body.get(k): body[k] = v
                body["enrichment_sources"] = json.dumps(r["sources"])
                body["enriched_at"] = datetime.now(timezone.utc).isoformat()
                logo_data = r.get("logo_data", "")
                logo_source = r.get("logo_source", "")
            cols = "name, legal_name, code, country, country_code, city, postal_code, address, org_number, lei, industry, website, logo_url, summary, primary_contact_name, primary_contact_email, enrichment_sources, enriched_at, status, notes"
            vals = [body.get(c) if body.get(c) not in (None, "") else ("active" if c == "status" else "") for c in cols.split(", ")]
            if existing:
                old = existing["name"]
                db.execute(f"UPDATE customers SET {', '.join(c+'=?' for c in cols.split(', '))}, updated_at=datetime('now') WHERE id=?", vals + [cid])
                if body.get("name") and body.get("name") != old:
                    db.execute("UPDATE contracts SET client_name=? WHERE customer_id=?", (body.get("name"), cid))
                    db.execute("UPDATE programs SET customer=? WHERE customer_id=?", (body.get("name"), cid))
            else:
                db.execute(f"INSERT INTO customers (id, {cols}, created_at, updated_at) VALUES (?, {', '.join('?'*len(cols.split(', ')))}, datetime('now'), datetime('now'))", [cid] + vals)
                if logo_data:
                    db.execute("UPDATE customers SET logo_data=?, logo_source=? WHERE id=?", (logo_data, logo_source, cid))
            db.commit(); return self._send(200, {"ok": True, "id": cid, "logo_source": logo_source})
        if path.endswith("/status") and path.startswith("/api/customers/"):
            me = self._user()
            if not me: return self._send(401, {"error": "Not logged in"})
            if not _can_manage_customer(me):
                return self._send(403, {"error": CUSTOMER_MANAGEMENT_ERROR})
            cid = path.split("/api/customers/")[-1].split("/")[0]
            if not db.execute("SELECT 1 FROM customers WHERE id=?", (cid,)).fetchone():
                return self._send(404, {"error": "customer not found"})
            if body.get("status") not in ("active", "archived"): return self._send(400, {"error": "invalid status"})
            db.execute("UPDATE customers SET status=?, updated_at=datetime('now') WHERE id=?", (body.get("status"), cid))
            db.commit(); return self._send(200, {"ok": True})
        if path == "/api/customers/delete":
            me = self._user()
            if not _can_manage_customer(me):
                return self._send(403, {"error": CUSTOMER_MANAGEMENT_ERROR})
            cid = body.get("id")
            if not db.execute("SELECT 1 FROM customers WHERE id=?", (cid,)).fetchone():
                return self._send(404, {"error": "customer not found"})
            linked = db.execute("SELECT (SELECT COUNT(*) FROM contracts WHERE customer_id=?) + (SELECT COUNT(*) FROM programs WHERE customer_id=?) AS n", (cid, cid)).fetchone()["n"]
            if linked:
                return self._send(409, {"error": "customer is linked to contracts or programs"})
            db.execute("DELETE FROM customers WHERE id=?", (cid,))
            db.commit()
            return self._send(200, {"ok": True})
        if path == "/api/entities":
            me = self._user()
            if not _perms(me)["can_manage_customers"] and me["role"] != "admin":
                return self._send(403, {"error": "Entity management not enabled for your user type"})
            name = (body.get("name") or "").strip()
            if not name:
                return self._send(400, {"error": "name required"})
            eid = body.get("id") or "ENT-" + uuid.uuid4().hex[:6].upper()
            parent_id = body.get("parent_id") or None
            if parent_id == eid:
                return self._send(409, {"error": "entity cannot be its own parent"})
            if parent_id and not db.execute("SELECT 1 FROM entities WHERE id=?", (parent_id,)).fetchone():
                return self._send(400, {"error": "parent entity not found"})
            if parent_id:
                cursor = parent_id
                visited = set()
                while cursor and cursor not in visited:
                    visited.add(cursor)
                    if cursor == eid:
                        return self._send(409, {"error": "parent move would create a cycle"})
                    row = db.execute("SELECT parent_id FROM entities WHERE id=?", (cursor,)).fetchone()
                    cursor = row["parent_id"] if row else None
                if cursor:
                    return self._send(409, {"error": "existing entity hierarchy contains a cycle"})
            cols = ["name","code","legal_name","country","city","parent_id","lead_username","status","notes","customer_id"]
            existing_entity = db.execute("SELECT * FROM entities WHERE id=?", (eid,)).fetchone()
            vals = [body.get(c) if body.get(c) not in (None, "") else (existing_entity["customer_id"] if c == "customer_id" and existing_entity else ("active" if c == "status" else None if c == "parent_id" else "")) for c in cols]
            if existing_entity:
                db.execute(f"UPDATE entities SET {', '.join(c+'=?' for c in cols)}, updated_at=datetime('now') WHERE id=?", vals + [eid])
            else:
                db.execute(f"INSERT INTO entities (id, {', '.join(cols)}, created_at, updated_at) VALUES (?, {', '.join('?' * len(cols))}, datetime('now'), datetime('now'))", [eid] + vals)
            db.commit()
            return self._send(200, {"ok": True, "id": eid})
        if path == "/api/entities/delete":
            me = self._user()
            if not _perms(me)["can_manage_customers"] and me["role"] != "admin":
                return self._send(403, {"error": "Entity management not enabled for your user type"})
            eid = body.get("id")
            if not db.execute("SELECT 1 FROM entities WHERE id=?", (eid,)).fetchone():
                return self._send(404, {"error": "entity not found"})
            linked = db.execute("SELECT (SELECT COUNT(*) FROM projects WHERE entity_id=?) + (SELECT COUNT(*) FROM entities WHERE parent_id=?) AS n", (eid, eid)).fetchone()["n"]
            if linked:
                return self._send(409, {"error": "entity has linked projects or child entities"})
            db.execute("DELETE FROM entities WHERE id=?", (eid,))
            db.commit()
            return self._send(200, {"ok": True})
        if path == "/api/entities/move":
            me = self._user()
            if not _perms(me)["can_manage_customers"] and me["role"] != "admin":
                return self._send(403, {"error": "Entity management not enabled for your user type"})
            eid, parent_id = body.get("id"), body.get("parent_id") or None
            current = db.execute("SELECT parent_id FROM entities WHERE id=?", (eid,)).fetchone()
            if not current:
                return self._send(404, {"error": "entity not found"})
            if parent_id == eid:
                return self._send(409, {"error": "entity cannot be its own parent"})
            cursor = parent_id
            visited = set()
            while cursor and cursor not in visited:
                visited.add(cursor)
                if cursor == eid:
                    return self._send(409, {"error": "parent move would create a cycle"})
                row = db.execute("SELECT parent_id FROM entities WHERE id=?", (cursor,)).fetchone()
                if parent_id and not row:
                    return self._send(400, {"error": "parent entity not found"})
                cursor = row["parent_id"] if row else None
            if cursor:
                return self._send(409, {"error": "existing entity hierarchy contains a cycle"})
            linked = db.execute("SELECT (SELECT COUNT(*) FROM projects WHERE entity_id=?) + (SELECT COUNT(*) FROM entities WHERE parent_id=?) AS n", (eid, eid)).fetchone()["n"]
            if current["parent_id"] != parent_id and linked and not body.get("confirm_move"):
                return self._send(409, {"conflict": True, "id": eid, "from": current["parent_id"], "to": parent_id, "linked": linked})
            db.execute("UPDATE entities SET parent_id=?, updated_at=datetime('now') WHERE id=?", (parent_id, eid))
            db.commit()
            return self._send(200, {"ok": True})
        if path == "/api/entities/project-move":
            me = self._user()
            if not _perms(me)["can_manage_customers"] and me["role"] != "admin":
                return self._send(403, {"error": "Entity management not enabled for your user type"})
            pid, eid = body.get("project_id"), body.get("entity_id") or None
            project = db.execute("SELECT entity_id FROM projects WHERE id=?", (pid,)).fetchone()
            if not project:
                return self._send(404, {"error": "project not found"})
            if eid and not db.execute("SELECT 1 FROM entities WHERE id=? AND status='active'", (eid,)).fetchone():
                return self._send(400, {"error": "target entity not found or archived"})
            if project["entity_id"] != eid and project["entity_id"] and not body.get("confirm_move"):
                return self._send(409, {"conflict": True, "project_id": pid, "from": project["entity_id"], "to": eid})
            db.execute("UPDATE projects SET entity_id=? WHERE id=?", (eid, pid))
            _sync_project_entity_scope(db, pid, eid)
            db.commit()
            return self._send(200, {"ok": True})
        if path.startswith("/api/roadmap/"):
            me = self._user()
            if not me: return self._send(401, {"error": "Not logged in"})
            if not (me["can_edit_work"] if "can_edit_work" in me.keys() else 1) and me["role"] != "admin": return self._send(403, {"error": "Read-only user type cannot modify records"})
            sub = path[len("/api/roadmap/"):]
            if sub == "waves/save":
                wid = body.get("id") or ("WAVE-" + uuid.uuid4().hex[:6].upper())
                cols = "program_id, track_id, release_id, name, date_mode, start_date_override, go_live_date_override, milestone_type, show_project_callout, color_override, notes"
                vals = []
                for c in cols.split(", "):
                    v = body.get(c)
                    if v in (None, ""): v = {"date_mode": "auto", "milestone_type": "go_live"}.get(c, None if c == "release_id" else "")
                    vals.append(v)
                if db.execute("SELECT 1 FROM roadmap_waves WHERE id=?", (wid,)).fetchone():
                    db.execute(f"UPDATE roadmap_waves SET {', '.join(c+'=?' for c in cols.split(', '))}, updated_at=datetime('now') WHERE id=?", vals + [wid])
                else:
                    db.execute(f"INSERT INTO roadmap_waves (id, {cols}, created_at, updated_at) VALUES (?, {', '.join('?'*len(cols.split(', ')))}, datetime('now'), datetime('now'))", [wid] + vals)
                db.execute("DELETE FROM roadmap_wave_projects WHERE wave_id=?", (wid,))
                for i, pid in enumerate(body.get("project_ids", [])):
                    if db.execute("SELECT 1 FROM projects WHERE id=? AND program_id=?", (pid, body.get("program_id"))).fetchone():
                        db.execute("INSERT OR IGNORE INTO roadmap_wave_projects (wave_id, program_id, project_id, sort_order) VALUES (?,?,?,?)", (wid, body.get("program_id"), pid, i))
                        db.execute("UPDATE projects SET roadmap_track_id=? WHERE id=?", (body.get("track_id"), pid))
                db.commit(); return self._send(200, {"ok": True, "id": wid})
            if sub == "waves/delete":
                wid = body.get("id")
                if not db.execute("SELECT 1 FROM roadmap_waves WHERE id=?", (wid,)).fetchone() and not db.execute("SELECT 1 FROM roadmap_items WHERE id=? AND item_type='wave'", (wid,)).fetchone():
                    return self._send(404, {"error": "wave not found"})
                db.execute("DELETE FROM roadmap_dependencies WHERE source_item_id=? OR target_item_id=?", (wid, wid))
                db.execute("DELETE FROM roadmap_waves WHERE id=?", (wid,))
                db.execute("DELETE FROM roadmap_items WHERE id=? AND item_type='wave'", (wid,))
                db.commit()
                return self._send(200, {"ok": True})
            if sub == "project/place":
                db.execute("UPDATE projects SET roadmap_track_id=COALESCE(?, roadmap_track_id), go_live_date=COALESCE(NULLIF(?,''), go_live_date), milestone_type=COALESCE(?, milestone_type), show_on_roadmap=COALESCE(?, show_on_roadmap) WHERE id=?",
                           (body.get("track_id"), body.get("go_live_date", ""), body.get("milestone_type"), body.get("show_on_roadmap"), body.get("project_id")))
                if body.get("unbundle"):
                    db.execute("DELETE FROM roadmap_wave_projects WHERE project_id=? AND program_id=(SELECT program_id FROM projects WHERE id=?)", (body.get("project_id"), body.get("project_id")))
                db.commit(); return self._send(200, {"ok": True})
            if sub == "tracks/save":
                tid = body.get("id") or ("TRK-" + uuid.uuid4().hex[:6].upper())
                if db.execute("SELECT 1 FROM roadmap_tracks WHERE id=?", (tid,)).fetchone():
                    db.execute("UPDATE roadmap_tracks SET name=?, color=?, position=? WHERE id=?", (body.get("name"), body.get("color", "#1D63ED"), body.get("position", 0), tid))
                else:
                    db.execute("INSERT INTO roadmap_tracks (id, program_id, name, color, position) VALUES (?,?,?,?,?)", (tid, body.get("program_id"), body.get("name"), body.get("color", "#1D63ED"), body.get("position", 0)))
                db.commit(); return self._send(200, {"ok": True, "id": tid})
            if sub == "tracks/delete":
                tid = body.get("id")
                if not db.execute("SELECT 1 FROM roadmap_tracks WHERE id=?", (tid,)).fetchone():
                    return self._send(404, {"error": "track not found"})
                linked = db.execute("SELECT (SELECT COUNT(*) FROM roadmap_items WHERE track_id=?) + (SELECT COUNT(*) FROM roadmap_waves WHERE track_id=?) + (SELECT COUNT(*) FROM projects WHERE roadmap_track_id=?) AS n", (tid, tid, tid)).fetchone()["n"]
                if linked:
                    return self._send(409, {"error": "move projects, waves, and items off this track before deleting it"})
                db.execute("DELETE FROM roadmap_tracks WHERE id=?", (tid,))
                db.commit()
                return self._send(200, {"ok": True})
            if sub == "releases/save":
                rid = body.get("id") or ("REL-" + uuid.uuid4().hex[:6].upper())
                if db.execute("SELECT 1 FROM roadmap_releases WHERE id=?", (rid,)).fetchone():
                    db.execute("UPDATE roadmap_releases SET code=?, release_date=?, label=? WHERE id=?", (body.get("code"), body.get("release_date"), body.get("label", ""), rid))
                else:
                    db.execute("INSERT INTO roadmap_releases (id, program_id, code, release_date, label) VALUES (?,?,?,?,?)", (rid, body.get("program_id"), body.get("code"), body.get("release_date"), body.get("label", "")))
                db.commit(); return self._send(200, {"ok": True, "id": rid})
            if sub == "releases/delete":
                db.execute("DELETE FROM roadmap_releases WHERE id=?", (body.get("id"),)); db.commit(); return self._send(200, {"ok": True})
            if sub == "settings":
                program_id = body.get("program_id")
                start_year = int(body.get("start_year", date.today().year))
                length_years = int(body.get("length_years", 5))
                snap_unit = body.get("snap_unit", "month")
                if not db.execute("SELECT 1 FROM programs WHERE id=?", (program_id,)).fetchone():
                    return self._send(404, {"error": "program not found"})
                if not 2000 <= start_year <= 2100 or not 1 <= length_years <= 12 or snap_unit not in ("month", "quarter"):
                    return self._send(400, {"error": "invalid roadmap settings"})
                db.execute("INSERT OR REPLACE INTO roadmap_settings (program_id, start_year, length_years, snap_unit, updated_at) VALUES (?,?,?,?,datetime('now'))",
                           (program_id, start_year, length_years, snap_unit))
                db.commit()
                return self._send(200, {"ok": True})
            if sub == "items/save":
                iid = body.get("id") or ("RMI-" + uuid.uuid4().hex[:6].upper())
                if body.get("item_type") not in ("wave", "project", "milestone", "go_live"):
                    return self._send(400, {"error": "invalid item_type"})
                if not (body.get("title") or "").strip():
                    return self._send(400, {"error": "title required"})
                if not db.execute("SELECT 1 FROM roadmap_tracks WHERE id=? AND program_id=?", (body.get("track_id"), body.get("program_id"))).fetchone():
                    return self._send(400, {"error": "track does not belong to program"})
                try:
                    start = date.fromisoformat(body.get("start_date"))
                    end = date.fromisoformat(body.get("end_date"))
                except (TypeError, ValueError):
                    return self._send(400, {"error": "valid start_date and end_date required"})
                if start > end:
                    return self._send(400, {"error": "start_date after end_date"})
                if body.get("item_type") == "project" and body.get("project_id") and not db.execute("SELECT 1 FROM projects WHERE id=?", (body.get("project_id"),)).fetchone():
                    return self._send(400, {"error": "project not found"})
                cols = "program_id, track_id, item_type, title, project_id, gate_id, start_date, end_date, lane_row, color_override, notes"
                vals = []
                for c in cols.split(", "):
                    v = body.get(c)
                    if v in (None, ""): v = {"lane_row": 0, "color_override": "", "notes": ""}.get(c, None)
                    vals.append(v)
                if db.execute("SELECT 1 FROM roadmap_items WHERE id=?", (iid,)).fetchone():
                    db.execute(f"UPDATE roadmap_items SET {', '.join(c+'=?' for c in cols.split(', '))}, updated_at=datetime('now') WHERE id=?", vals + [iid])
                else:
                    db.execute(f"INSERT INTO roadmap_items (id, {cols}, created_at, updated_at) VALUES (?, {', '.join('?'*len(cols.split(', ')))}, datetime('now'), datetime('now'))", [iid] + vals)
                if body.get("item_type") == "wave":
                    db.execute("INSERT OR IGNORE INTO roadmap_waves (id, program_id, track_id, name, date_mode, milestone_type, created_at, updated_at) VALUES (?,?,?,?, 'auto', 'go_live', datetime('now'), datetime('now'))",
                               (iid, body.get("program_id"), body.get("track_id") or "", body.get("title", "Wave")))
                if body.get("item_type") == "project" and body.get("project_id"):
                    db.execute("DELETE FROM roadmap_wave_projects WHERE project_id=? AND program_id=?", (body.get("project_id"), body.get("program_id")))
                    db.execute("DELETE FROM roadmap_items WHERE item_type='project' AND project_id=? AND program_id=? AND id<>?", (body.get("project_id"), body.get("program_id"), iid))
                db.commit(); return self._send(200, {"ok": True, "id": iid})
            if sub == "items/delete":
                iid = body.get("id")
                item = db.execute("SELECT item_type FROM roadmap_items WHERE id=?", (iid,)).fetchone()
                if not item:
                    return self._send(404, {"error": "item not found"})
                if item["item_type"] == "wave":
                    db.execute("DELETE FROM roadmap_waves WHERE id=?", (iid,))
                db.execute("DELETE FROM roadmap_dependencies WHERE source_item_id=? OR target_item_id=?", (iid, iid))
                db.execute("DELETE FROM roadmap_items WHERE id=?", (iid,))
                db.commit()
                return self._send(200, {"ok": True})
            if sub == "waves/assign-project":
                db.execute("DELETE FROM roadmap_wave_projects WHERE project_id=? AND program_id=?", (body.get("project_id"), body.get("program_id")))
                db.execute("DELETE FROM roadmap_items WHERE item_type='project' AND project_id=? AND program_id=?", (body.get("project_id"), body.get("program_id")))
                db.execute("INSERT OR IGNORE INTO roadmap_wave_projects (wave_id, program_id, project_id, sort_order) VALUES (?,?,?,0)", (body.get("wave_item_id"), body.get("program_id"), body.get("project_id")))
                db.commit(); return self._send(200, {"ok": True})
            if sub == "waves/remove-project":
                if not body.get("program_id"):
                    wrow = db.execute("SELECT program_id FROM roadmap_items WHERE id=?", (body.get("wave_item_id"),)).fetchone()
                    body["program_id"] = wrow["program_id"] if wrow else "PRG-01"
                db.execute("DELETE FROM roadmap_wave_projects WHERE wave_id=? AND project_id=?", (body.get("wave_item_id"), body.get("project_id")))
                if body.get("place_standalone"):
                    iid = "RMI-" + uuid.uuid4().hex[:6].upper()
                    pr = db.execute("SELECT * FROM projects WHERE id=?", (body.get("project_id"),)).fetchone()
                    db.execute("INSERT INTO roadmap_items (id, program_id, track_id, item_type, title, project_id, start_date, end_date, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,datetime('now'),datetime('now'))",
                               (iid, body.get("program_id"), body.get("track_id") or "", "project", pr["name"] if pr else body.get("project_id"), body.get("project_id"), body.get("start_date") or date.today().isoformat(), body.get("end_date") or body.get("start_date") or date.today().isoformat()))
                db.commit(); return self._send(200, {"ok": True})
            if sub == "dependencies/save":
                if body.get("source_item_id") == body.get("target_item_id"):
                    return self._send(400, {"error": "self-dependency"})
                if body.get("dependency_type", "FS") not in ("FS", "SS", "FF", "SF"):
                    return self._send(400, {"error": "invalid dependency_type"})
                endpoints = db.execute("SELECT COUNT(*) AS n FROM roadmap_items WHERE program_id=? AND id IN (?,?)", (body.get("program_id"), body.get("source_item_id"), body.get("target_item_id"))).fetchone()["n"]
                if endpoints != 2:
                    return self._send(400, {"error": "dependency items must belong to the program"})
                did = body.get("id") or ("RDEP-" + uuid.uuid4().hex[:6].upper())
                if db.execute("SELECT 1 FROM roadmap_dependencies WHERE id=?", (did,)).fetchone():
                    db.execute("UPDATE roadmap_dependencies SET dependency_type=?, label=? WHERE id=?", (body.get("dependency_type", "FS"), body.get("label", ""), did))
                else:
                    db.execute("INSERT OR IGNORE INTO roadmap_dependencies (id, program_id, source_item_id, target_item_id, dependency_type, label, created_at) VALUES (?,?,?,?,?,?,datetime('now'))",
                               (did, body.get("program_id"), body.get("source_item_id"), body.get("target_item_id"), body.get("dependency_type", "FS"), body.get("label", "")))
                db.commit(); return self._send(200, {"ok": True, "id": did})
            if sub == "dependencies/delete":
                db.execute("DELETE FROM roadmap_dependencies WHERE id=?", (body.get("id"),)); db.commit(); return self._send(200, {"ok": True})
            if sub == "prepopulate":
                r = prepopulate_program_roadmap(db, body.get("program_id") or "PRG-01", body.get("mode", "from_existing"))
                db.commit(); return self._send(200, {"ok": True, **r})
            return self._send(404, {"error": "not found"})
        if path == "/api/admin/role-menus":
            me = self._user()
            if not me: return self._send(401, {"error": "Not logged in"})
            if me["role"] != "admin": return self._send(403, {"error": "admin only"})
            ut = body.get("user_type", "consultant")
            if not db.execute("SELECT 1 FROM role_menu_configs WHERE user_type=?", (ut,)).fetchone():
                return self._send(400, {"error": "invalid user_type"})
            if body.get("reset"):
                reset_role_menu(db, ut, updated_by=me["username"])
            else:
                raw_sb = body.get("sidebar_items") or []
                raw_sub = body.get("settings_submenus") or []
                if not isinstance(raw_sb, list) or not isinstance(raw_sub, list):
                    return self._send(400, {"error": "sidebar_items and settings_submenus must be arrays"})
                sb = _normalize_role_items(db, raw_sb, "sidebar")
                sub = _normalize_role_items(db, raw_sub, "settings")
                db.execute("INSERT OR REPLACE INTO role_menu_configs (user_type, sidebar_items_json, settings_submenus_json, updated_at, updated_by) VALUES (?,?,?,?,?)",
                           (ut, json.dumps(sb), json.dumps(sub), datetime.now(timezone.utc).isoformat(), me["username"]))
            db.commit()
            return self._send(200, {"ok": True})
        if path == "/api/preferences":
            me = self._user()
            if not me: return self._send(401, {"error": "Not logged in"})
            allowed = {"theme_mode": {"light", "dark", "system"}, "background_preset": {"icy_blue", "nordic_mist", "midnight_ocean", "warm_sand", "minimal_slate", "unsplash_subtle"}, "glass_intensity": {"subtle", "balanced", "deep"}}
            for key, choices in allowed.items():
                if body.get(key) is not None and body[key] not in choices:
                    return self._send(400, {"error": f"invalid {key}"})
            if body.get("accent_color") is not None and not re.match(r"^#[0-9A-Fa-f]{6}$", body["accent_color"]):
                return self._send(400, {"error": "invalid accent_color"})
            dashboard = body.get("dashboard_config")
            if dashboard is not None and not isinstance(dashboard, dict):
                return self._send(400, {"error": "dashboard_config must be an object"})
            if dashboard and dashboard.get("unsplash_custom_url") and not str(dashboard["unsplash_custom_url"]).startswith("https://"):
                return self._send(400, {"error": "unsplash_custom_url must use https"})
            cols = [c for c in ("theme_mode", "background_preset", "glass_intensity", "accent_color") if body.get(c) is not None]
            vals = [body.get(c) for c in cols]
            if dashboard is not None:
                cols.append("dashboard_config_json")
                vals.append(json.dumps(merged_dashboard_config(dashboard)))
            if db.execute("SELECT 1 FROM user_preferences WHERE username=?", (me["username"],)).fetchone():
                if cols:
                    db.execute(f"UPDATE user_preferences SET {', '.join(c+'=?' for c in cols)}, updated_at=datetime('now') WHERE username=?", vals + [me["username"]])
            else:
                insert_cols = ["username"] + (cols or ["theme_mode"])
                insert_vals = [me["username"]] + (vals or ["light"])
                if "dashboard_config_json" not in insert_cols:
                    insert_cols.append("dashboard_config_json")
                    insert_vals.append(json.dumps(merged_dashboard_config({})))
                db.execute(f"INSERT INTO user_preferences ({', '.join(insert_cols)}, updated_at) VALUES ({', '.join('?' * len(insert_vals))}, datetime('now'))", insert_vals)
            db.commit()
            return self._send(200, {"ok": True})
        if path == "/api/menu-config":
            me = self._user()
            if not me: return self._send(401, {"error": "Not logged in"})
            if me["role"] != "admin": return self._send(403, {"error": "admin only"})
            if body.get("reset"):
                reset_role_menu(db, "admin", "sidebar", me["username"])
                db.commit()
                return self._send(200, {"ok": True, "reset": True})
            items = body.get("items") or []
            if not isinstance(items, list):
                return self._send(400, {"error": "items must be an array"})
            normalized = _normalize_role_items(db, items, "sidebar")
            db.execute("UPDATE role_menu_configs SET sidebar_items_json=?, updated_at=?, updated_by=? WHERE user_type='admin'", (json.dumps(normalized), datetime.now(timezone.utc).isoformat(), me["username"]))
            db.commit(); return self._send(200, {"ok": True, "items": normalized})
        if path == "/api/status-reports/create":
            me = self._user()
            if not me: return self._send(401, {"error": "Not logged in"})
            pid = body.get("project_id")
            if not pid or not db.execute("SELECT 1 FROM projects WHERE id=?", (pid,)).fetchone(): return self._send(400, {"error": "project_id required"})
            iso = date.today().isocalendar()
            y, w = body.get("iso_year") or iso[0], body.get("iso_week") or iso[1]
            dup = db.execute("SELECT id FROM weekly_status_reports WHERE project_id=? AND iso_year=? AND iso_week=?", (pid, y, w)).fetchone()
            if dup: return self._send(409, {"exists": True, "existing_id": dup["id"]})
            prj = db.execute("SELECT * FROM projects WHERE id=?", (pid,)).fetchone()
            ws = date.fromisocalendar(int(y), int(w), 1)
            we = date.fromisocalendar(int(y), int(w), 7)
            previous = (ws - timedelta(days=7)).isocalendar()
            prev = db.execute("SELECT * FROM weekly_status_reports WHERE project_id=? AND iso_year=? AND iso_week=?", (pid, previous[0], previous[1])).fetchone()
            lead = body.get("lead_username") or (prev["lead_username"] if prev else None) or prj["pm"] or me["username"]
            u = db.execute("SELECT name FROM users WHERE username=?", (lead,)).fetchone()
            rid = f"WSR-{pid}-{y}-W{w:02d}"
            summary = prev["summary"] if prev else ""
            overview = prev["overview_bullets_json"] if prev else "[]"
            prev_acts = json_object(prev["previewed_activities_json"], []) if prev else []
            prev_res = json_object(prev["results_achieved_json"], []) if prev else []
            results = prev_acts or prev_res
            db.execute("INSERT INTO weekly_status_reports (id, project_id, program_id, iso_year, iso_week, week_label, week_start, week_end, lead_username, lead_name, summary, overview_bullets_json, results_achieved_json, previewed_activities_json, status, created_by, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,datetime('now'),datetime('now'))",
                       (rid, pid, prj["program_id"], y, w, f"W{w:02d} · {y}", ws.isoformat(), we.isoformat(), lead, (u["name"] if u else lead), summary, overview, json.dumps(results), json.dumps(prev_acts), "draft", me["username"]))
            db.commit(); return self._send(200, {"ok": True, "id": rid, "copied_from": prev["id"] if prev else None})
        if path == "/api/status-reports/copy-last-week":
            me = self._user()
            if not me: return self._send(401, {"error": "Not logged in"})
            r = db.execute("SELECT * FROM weekly_status_reports WHERE id=?", (body.get("id"),)).fetchone()
            if not r: return self._send(404, {"error": "not found"})
            if r["status"] == "saved": return self._send(409, {"error": "saved report is locked"})
            previous = (date.fromisocalendar(r["iso_year"], r["iso_week"], 1) - timedelta(days=7)).isocalendar()
            prev = db.execute("SELECT * FROM weekly_status_reports WHERE project_id=? AND iso_year=? AND iso_week=?", (r["project_id"], previous[0], previous[1])).fetchone()
            if not prev: return self._send(404, {"error": "no prior week"})
            acts = json_object(prev["previewed_activities_json"], [])
            res = json_object(prev["results_achieved_json"], [])
            db.execute("UPDATE weekly_status_reports SET summary=?, overview_bullets_json=?, results_achieved_json=?, previewed_activities_json=?, lead_username=?, lead_name=?, updated_at=datetime('now') WHERE id=?",
                       (prev["summary"], prev["overview_bullets_json"], json.dumps(acts or res), json.dumps(acts), prev["lead_username"], prev["lead_name"], r["id"]))
            db.commit(); return self._send(200, {"ok": True, "copied_from": prev["id"]})
        if path == "/api/status-reports/update":
            me = self._user()
            if not me: return self._send(401, {"error": "Not logged in"})
            r = db.execute("SELECT * FROM weekly_status_reports WHERE id=?", (body.get("id"),)).fetchone()
            if not r: return self._send(404, {"error": "not found"})
            if r["status"] == "saved": return self._send(409, {"error": "saved report is locked — reopen first"})
            lead_username = body.get("lead_username", r["lead_username"])
            lead_name = r["lead_name"]
            if body.get("lead_username") is not None:
                lead = db.execute("SELECT name FROM users WHERE username=?", (lead_username,)).fetchone()
                lead_name = lead["name"] if lead else lead_username
            db.execute("UPDATE weekly_status_reports SET summary=?, overview_bullets_json=?, results_achieved_json=?, previewed_activities_json=?, lead_username=?, lead_name=?, updated_at=datetime('now') WHERE id=?",
                       (body.get("summary", r["summary"]), json.dumps(body.get("overview_bullets", json_object(r["overview_bullets_json"], []))), json.dumps(body.get("results_achieved", json_object(r["results_achieved_json"], []))), json.dumps(body.get("previewed_activities", json_object(r["previewed_activities_json"], []))), lead_username, lead_name, body.get("id")))
            db.commit(); return self._send(200, {"ok": True})
        if path == "/api/status-reports/save":
            me = self._user()
            if not me: return self._send(401, {"error": "Not logged in"})
            r = db.execute("SELECT * FROM weekly_status_reports WHERE id=?", (body.get("id"),)).fetchone()
            if not r: return self._send(404, {"error": "not found"})
            rag = _compute_project_hub_rag(db, r["project_id"])
            db.execute("UPDATE weekly_status_reports SET hub_rag=?, hub_rag_reason=?, deliverables_snapshot_json=?, raid_snapshot_json=?, status='saved', saved_at=?, saved_by=?, updated_at=datetime('now') WHERE id=?",
                       (rag["rag"], rag["reason"], json.dumps(rag["deliverables"]), json.dumps(rag["raid"]), datetime.now(timezone.utc).isoformat(), me["username"], body.get("id")))
            db.commit(); return self._send(200, {"ok": True, "hub_rag": rag["rag"]})
        if path == "/api/status-reports/reopen":
            me = self._user()
            if not me: return self._send(401, {"error": "Not logged in"})
            db.execute("UPDATE weekly_status_reports SET status='draft', saved_at=NULL, saved_by=NULL, updated_at=datetime('now') WHERE id=?", (body.get("id"),))
            db.commit(); return self._send(200, {"ok": True})
        if path == "/api/status-reports/delete":
            me = self._user()
            if not me: return self._send(401, {"error": "Not logged in"})
            r = db.execute("SELECT * FROM weekly_status_reports WHERE id=?", (body.get("id"),)).fetchone()
            if not r: return self._send(404, {"error": "not found"})
            if r["status"] == "saved" and me["role"] != "admin": return self._send(403, {"error": "only admin can delete saved reports"})
            db.execute("DELETE FROM weekly_status_reports WHERE id=?", (body.get("id"),))
            db.commit(); return self._send(200, {"ok": True})
        if path == "/api/customers/enrich":
            me = self._user()
            if not me: return self._send(401, {"error": "Not logged in"})
            if not _can_manage_customer(me): return self._send(403, {"error": CUSTOMER_MANAGEMENT_ERROR})
            return self._send(200, enrich_customer_from_web(body.get("name", ""), body.get("country", ""), body.get("country_code", ""), body.get("website", ""), body.get("primary_contact_email", "")))
        if path.endswith("/refresh") and path.startswith("/api/customers/"):
            me = self._user()
            if not me: return self._send(401, {"error": "Not logged in"})
            if not _can_manage_customer(me): return self._send(403, {"error": CUSTOMER_MANAGEMENT_ERROR})
            cid = path.split("/api/customers/")[-1].split("/")[0]
            cu = db.execute("SELECT * FROM customers WHERE id=?", (cid,)).fetchone()
            if not cu: return self._send(404, {"error": "not found"})
            primary_contact = db.execute("SELECT email FROM customer_contacts WHERE customer_id=? AND is_primary=1 ORDER BY updated_at DESC, created_at DESC LIMIT 1", (cid,)).fetchone()
            primary_email = (primary_contact["email"] if primary_contact else "") or cu["primary_contact_email"]
            r = enrich_customer_from_web(cu["name"], cu["country"], cu["country_code"], cu["website"], primary_email)
            e = r["enriched"]
            if e:
                db.execute("UPDATE customers SET legal_name=COALESCE(NULLIF(?, ''), legal_name), lei=COALESCE(NULLIF(?, ''), lei), org_number=COALESCE(NULLIF(?, ''), org_number), address=COALESCE(NULLIF(?, ''), address), city=COALESCE(NULLIF(?, ''), city), postal_code=COALESCE(NULLIF(?, ''), postal_code), industry=COALESCE(NULLIF(?, ''), industry), website=COALESCE(NULLIF(?, ''), website), logo_url=COALESCE(NULLIF(?, ''), logo_url), logo_data=COALESCE(NULLIF(?, ''), logo_data), logo_source=COALESCE(NULLIF(?, ''), logo_source), summary=COALESCE(NULLIF(?, ''), summary), enrichment_sources=?, enriched_at=datetime('now'), updated_at=datetime('now') WHERE id=?",
                           (e.get("legal_name", ""), e.get("lei", ""), e.get("org_number", ""), e.get("address", ""), e.get("city", ""), e.get("postal_code", ""), e.get("industry", ""), e.get("website", ""), e.get("logo_url", ""), e.get("logo_data", ""), e.get("logo_source", ""), e.get("summary", ""), json.dumps(r["sources"]), cid))
                db.commit()
            return self._send(200, r)
        if path == "/api/resources/import-existing":
            me = self._user()
            if not me: return self._send(401, {"error": "Not logged in"})
            cands = set()
            for u in db.execute("SELECT username, name FROM users"): cands.add((u["username"], u["name"]))
            for p in db.execute("SELECT pm FROM projects WHERE pm<>''"): cands.add((p["pm"], p["pm"]))
            for d in db.execute("SELECT DISTINCT owner FROM deliverables WHERE owner<>''"): cands.add((d["owner"], d["owner"]))
            for t in db.execute("SELECT DISTINCT owner FROM time_entries WHERE owner<>''"): cands.add((t["owner"], t["owner"]))
            imported, skipped = [], 0
            for handle, name in sorted(cands):
                if handle.lower() in GENERIC_OWNERS: skipped += 1; continue
                if db.execute("SELECT 1 FROM resources WHERE username=? OR lower(full_name)=lower(?)", (handle, name)).fetchone(): continue
                rid = "RES-" + uuid.uuid4().hex[:6].upper()
                u = db.execute("SELECT email, phone FROM users WHERE username=?", (handle,)).fetchone()
                db.execute("INSERT INTO resources (id, full_name, username, email, phone, weekly_capacity_hours, status, created_at, updated_at) VALUES (?,?,?,?,?,40,'active',datetime('now'),datetime('now'))",
                           (rid, name or handle, handle if db.execute("SELECT 1 FROM users WHERE username=?", (handle,)).fetchone() else None, u["email"] if u else "", u["phone"] if u else ""))
                imported.append({"id": rid, "name": name or handle})
            db.commit()
            return self._send(200, {"imported_count": len(imported), "skipped_generic": skipped, "resources": imported})
        if path == "/api/resources/reassign-owner":
            me = self._user()
            if not me: return self._send(401, {"error": "Not logged in"})
            r = db.execute("SELECT * FROM resources WHERE id=?", (body.get("resource_id"),)).fetchone()
            if not r: return self._send(404, {"error": "resource not found"})
            name = r["full_name"]
            if body.get("entity_type") == "deliverable":
                db.execute("UPDATE deliverables SET owner=? WHERE id=?", (name, body.get("id")))
            else:
                db.execute("UPDATE projects SET pm=? WHERE id=?", (name, body.get("id")))
            db.commit(); return self._send(200, {"ok": True})
        if path == "/api/resources/allocations":
            me = self._user()
            if not me: return self._send(401, {"error": "Not logged in"})
            if body.get("end_date") < body.get("start_date"): return self._send(400, {"error": "end_date before start_date"})
            aid = body.get("id") or ("ALC-" + uuid.uuid4().hex[:6].upper())
            if not db.execute("SELECT 1 FROM resources WHERE id=?", (body.get("resource_id"),)).fetchone():
                return self._send(400, {"error": "unknown resource_id"})
            warn = None
            for t in db.execute("SELECT * FROM resource_time_off WHERE resource_id=? AND start_date<=? AND end_date>=?", (body.get("resource_id"), body.get("end_date"), body.get("start_date"))):
                warn = "overlaps time off " + t["start_date"]
            cols = "resource_id, program_id, project_id, role_on_project, allocation_type, input_mode, allocation_pct, hours_per_week, start_date, end_date, status, notes"
            vals = [body.get(c) if body.get(c) not in (None, "") else ("active" if c == "status" else ("hard" if c == "allocation_type" else ("pct" if c == "input_mode" else ""))) for c in cols.split(", ")]
            if db.execute("SELECT 1 FROM resource_allocations WHERE id=?", (aid,)).fetchone():
                db.execute(f"UPDATE resource_allocations SET {', '.join(c+'=?' for c in cols.split(', '))}, updated_at=datetime('now') WHERE id=?", vals + [aid])
            else:
                db.execute(f"INSERT INTO resource_allocations (id, {cols}, created_at, updated_at) VALUES (?, {', '.join('?'*len(cols.split(', ')))}, datetime('now'), datetime('now'))", [aid] + vals)
            db.commit(); return self._send(200, {"ok": True, "id": aid, "warning": warn})
        if path.startswith("/api/resources/allocations/") and path.endswith("/delete"):
            db.execute("DELETE FROM resource_allocations WHERE id=?", (path.split("/")[-2],)); db.commit()
            return self._send(200, {"ok": True})
        if path == "/api/resources/time-off":
            me = self._user()
            if not me: return self._send(401, {"error": "Not logged in"})
            if body.get("end_date") < body.get("start_date"): return self._send(400, {"error": "end_date before start_date"})
            tid = body.get("id") or ("OFF-" + uuid.uuid4().hex[:6].upper())
            cols = "resource_id, start_date, end_date, hours_per_day, reason_type, note"
            vals = [body.get(c) if body.get(c) not in (None, "") else (8.0 if c == "hours_per_day" else ("vacation" if c == "reason_type" else "")) for c in cols.split(", ")]
            if db.execute("SELECT 1 FROM resource_time_off WHERE id=?", (tid,)).fetchone():
                db.execute(f"UPDATE resource_time_off SET {', '.join(c+'=?' for c in cols.split(', '))} WHERE id=?", vals + [tid])
            else:
                db.execute(f"INSERT INTO resource_time_off (id, {cols}, created_at) VALUES (?, {', '.join('?'*len(cols.split(', ')))}, datetime('now'))", [tid] + vals)
            db.commit(); return self._send(200, {"ok": True, "id": tid})
        if path.startswith("/api/resources/time-off/") and path.endswith("/delete"):
            db.execute("DELETE FROM resource_time_off WHERE id=?", (path.split("/")[-2],)); db.commit()
            return self._send(200, {"ok": True})
        if path.endswith("/status") and path.startswith("/api/resources/"):
            me = self._user()
            if not me: return self._send(401, {"error": "Not logged in"})
            rid = path.split("/api/resources/")[-1].split("/")[0]
            db.execute("UPDATE resources SET status=?, updated_at=datetime('now') WHERE id=?", (body.get("status"), rid))
            db.commit(); return self._send(200, {"ok": True})
        if path == "/api/resources":
            me = self._user()
            if not me: return self._send(401, {"error": "Not logged in"})
            rid = body.get("id") or ("RES-" + uuid.uuid4().hex[:6].upper())
            cols = "full_name, username, email, phone, role_title, resource_type, vendor_org, department, region, site_name, weekly_capacity_hours, hourly_cost_rate, hourly_bill_rate, currency, avatar_color, status, notes"
            vals = []
            for c in cols.split(", "):
                v = body.get(c)
                if v in (None, "") and c.endswith(("rate",)): v = None
                elif v in (None, "") and c not in ("username", "hourly_cost_rate", "hourly_bill_rate"): v = {"resource_type": "internal", "currency": "SEK", "status": "active", "weekly_capacity_hours": 40.0}.get(c, "")
                elif c == "weekly_capacity_hours" and v not in (None, ""): v = float(v)
                vals.append(v)
            if db.execute("SELECT 1 FROM resources WHERE id=?", (rid,)).fetchone():
                db.execute(f"UPDATE resources SET {', '.join(c+'=?' for c in cols.split(', '))}, updated_at=datetime('now') WHERE id=?", vals + [rid])
            else:
                db.execute(f"INSERT INTO resources (id, {cols}, created_at, updated_at) VALUES (?, {', '.join('?'*len(cols.split(', ')))}, datetime('now'), datetime('now'))", [rid] + vals)
            db.execute("DELETE FROM resource_skills WHERE resource_id=?", (rid,))
            for sk in body.get("skills") or []:
                db.execute("INSERT OR IGNORE INTO resource_skills (id, resource_id, skill_name, proficiency) VALUES (?,?,?,?)", ("SK-" + uuid.uuid4().hex[:8], rid, sk["name"], int(sk.get("proficiency", 2))))
            db.commit(); return self._send(200, {"ok": True, "id": rid})
        if path == "/api/kanban/move-project-program":
            me = self._user()
            if not me: return self._send(401, {"error": "Not logged in"})
            if not _can_manage_programs(me):
                return self._send(403, {"error": "Program management not enabled for your user type"})
            pid, tgt = body.get("project_id"), body.get("target_program_id")
            tables = {r[0] for r in db.execute("SELECT name FROM sqlite_master WHERE type='table'")}
            shared = db.execute("SELECT value FROM app_settings WHERE key='allow_shared_projects'").fetchone()["value"] == "1"
            if "program_projects" in tables:
                cur = db.execute("SELECT program_id FROM program_projects WHERE project_id=? LIMIT 1", (pid,)).fetchone()
                if tgt and cur and cur["program_id"] != tgt and not shared and not body.get("confirm_move"):
                    cp = db.execute("SELECT name FROM programs WHERE id=?", (cur["program_id"],)).fetchone()
                    return self._send(409, {"conflict": True, "project_id": pid, "current_program_id": cur["program_id"], "current_program_name": cp["name"] if cp else cur["program_id"], "target_program_id": tgt})
                if cur and cur["program_id"] != tgt:
                    db.execute("DELETE FROM program_projects WHERE project_id=?", (pid,))
                if tgt:
                    db.execute("INSERT OR IGNORE INTO program_projects (id, program_id, project_id, created_at) VALUES (?,?,?,datetime('now'))", ("PP-" + tgt + "-" + pid, tgt, pid))
                else:
                    db.execute("DELETE FROM program_projects WHERE project_id=?", (pid,))
                db.execute("UPDATE projects SET program_id=? WHERE id=?", (tgt or "PRG-01", pid))
            else:
                db.execute("UPDATE projects SET program_id=? WHERE id=?", (tgt or "PRG-01", pid))
            db.commit(); return self._send(200, {"ok": True})
        if path == "/api/kanban/link-contract-program":
            me = self._user()
            if not me: return self._send(401, {"error": "Not logged in"})
            if not _perms(me)["can_manage_contracts"] and me["role"] != "admin":
                return self._send(403, {"error": "Contract management not enabled for your user type"})
            tables = {r[0] for r in db.execute("SELECT name FROM sqlite_master WHERE type='table'")}
            if "program_contracts" not in tables:
                return self._send(400, {"error": "multi-contract tables not initialized yet"})
            cid, pg, act = body.get("contract_id"), body.get("program_id"), body.get("action", "attach")
            if act == "detach":
                db.execute("DELETE FROM program_contracts WHERE program_id=? AND contract_id=?", (pg, cid))
            elif act == "set_primary":
                db.execute("UPDATE program_contracts SET is_primary=0 WHERE program_id=?", (pg,))
                db.execute("UPDATE program_contracts SET is_primary=1 WHERE program_id=? AND contract_id=?", (pg, cid))
            else:
                db.execute("INSERT OR IGNORE INTO program_contracts (program_id, contract_id, is_primary) VALUES (?,?,0)", (pg, cid))
            db.commit(); return self._send(200, {"ok": True})
        if path == "/api/kanban/move-card":
            me = self._user()
            if not me: return self._send(401, {"error": "Not logged in"})
            et, cid, tcol = body.get("entity_type"), body.get("id"), body.get("target_column")
            if et == "project":
                db.execute("UPDATE projects SET program_phase_id=?, kanban_order=? WHERE id=?", (tcol, body.get("target_order", 0), cid))
                db.commit(); return self._send(200, {"ok": True})
            STATUSES = {"not_started", "in_progress", "in_review", "blocked", "completed", "accepted", "approved", "verified"}
            if tcol not in STATUSES: return self._send(400, {"error": "invalid status " + str(tcol)})
            d = db.execute("SELECT * FROM deliverables WHERE id=?", (cid,)).fetchone()
            if d: d = dict(d)
            if not d: return self._send(404, {"error": "not found"})
            done = tcol in ("completed", "accepted", "approved", "verified")
            if done and not (body.get("evidence_link") or d["evidence_ref"]) and not body.get("confirm_unverified"):
                return self._send(409, {"needs_evidence": True, "missing_evidence": True, "missing_criterion": not (d["description"] if "description" in d.keys() else "")})
            db.execute("UPDATE deliverables SET state=?, kanban_order=?, status_updated_at=datetime('now'), completed_at=?, evidence_ref=COALESCE(?, evidence_ref), status_change_reason=? WHERE id=?",
                       (tcol, body.get("target_order", 0), datetime.now(timezone.utc).isoformat() if done else None, body.get("evidence_link"), body.get("reason", ""), cid))
            tables = {r[0] for r in db.execute("SELECT name FROM sqlite_master WHERE type='table'")}
            if "deliverable_snapshots" in tables:
                tot = db.execute("SELECT COUNT(*) c FROM deliverables").fetchone()["c"]
                comp = db.execute("SELECT COUNT(*) c FROM deliverables WHERE state IN ('completed','accepted','approved','verified')").fetchone()["c"]
                db.execute("INSERT OR REPLACE INTO deliverable_snapshots (id, snapshot_date, program_id, total_count, completed_count, remaining_count, unverified_count) VALUES (?,?,NULL,?,?,?,?)",
                           ("SNAP-" + date.today().isoformat(), date.today().isoformat(), tot, comp, tot - comp, 0))
            db.commit(); return self._send(200, {"ok": True})
        if path == "/api/deliverables/add":
            me = self._user()
            if not me: return self._send(401, {"error": "Not logged in"})
            title = (body.get("title") or "").strip()
            if not title:
                return self._send(400, {"error": "title required"})
            did = "DEL-" + uuid.uuid4().hex[:6].upper()
            workstream = body.get("workstream_id") or "WS-CORE"
            gate = body.get("gate_id") or "E-030"
            if not db.execute("SELECT 1 FROM workstreams WHERE id=?", (workstream,)).fetchone():
                return self._send(400, {"error": "unknown workstream_id"})
            if not db.execute("SELECT 1 FROM gates WHERE id=?", (gate,)).fetchone():
                return self._send(400, {"error": "unknown gate_id"})
            project_id = body.get("project_id") or ""
            if project_id and not db.execute("SELECT 1 FROM projects WHERE id=?", (project_id,)).fetchone():
                return self._send(400, {"error": "unknown project_id"})
            cols = [c for c in ("title","description","workstream_id","owner","gate_id","state","due_date","forecast_date","evidence_ref","acceptance_criterion","project_id","priority","dtype","planned_hours","kanban_order") if c in [r[1] for r in db.execute("PRAGMA table_info(deliverables)")]]
            defaults = {"title": title, "workstream_id": workstream, "owner": body.get("owner") or me["username"], "gate_id": gate, "state": "not_started", "priority": "medium", "dtype": "task", "project_id": project_id}
            vals = [body.get(c) or defaults.get(c, "") for c in cols]
            vals = [float(v) if c == "planned_hours" and v not in (None, "") else v for c, v in zip(cols, vals)]
            db.execute(f"INSERT INTO deliverables (id, {', '.join(cols)}) VALUES (?, {', '.join('?' * len(cols))})", [did] + vals)
            db.commit()
            return self._send(200, {"ok": True, "id": did})
        if path == "/api/raid/add":
            me = self._user()
            if not me: return self._send(401, {"error": "Not logged in"})
            rid = "RAID-" + uuid.uuid4().hex[:4].upper()
            db.execute("INSERT INTO raid (id, type, title, description, severity, status, owner, raised_date) VALUES (?,?,?,?,?,?,?,date('now'))", (rid, body.get("type","risk"), body.get("title",""), body.get("description",""), body.get("severity","medium"), body.get("status","open"), body.get("owner","")))
            db.commit(); return self._send(200, {"ok": True, "id": rid})
        if path == "/api/raid/update":
            me = self._user()
            if not me: return self._send(401, {"error": "Not logged in"})
            cols = [c for c in ("type","title","description","severity","status","owner") if body.get(c) is not None]
            if cols: db.execute(f"UPDATE raid SET {', '.join(c+'=?' for c in cols)} WHERE id=?", [body.get(c) for c in cols] + [body.get("id")])
            db.commit(); return self._send(200, {"ok": True})
        if path == "/api/raid/delete":
            me = self._user()
            if not me: return self._send(401, {"error": "Not logged in"})
            db.execute("UPDATE raid SET status='closed' WHERE id=?", (body.get("id"),))
            db.commit(); return self._send(200, {"ok": True})
        if path == "/api/deliverables/update":
            me = self._user()
            if not me: return self._send(401, {"error": "Not logged in"})
            current = db.execute("SELECT evidence_ref FROM deliverables WHERE id=?", (body.get("id"),)).fetchone()
            if not current:
                return self._send(404, {"error": "deliverable not found"})
            cols = [c for c in ("title","description","acceptance_criterion","evidence_ref","owner","due_date","forecast_date","state","status_change_reason","priority","kanban_order") if c in [r[1] for r in db.execute("PRAGMA table_info(deliverables)")] and body.get(c) is not None]
            if body.get("state"):
                done = body["state"] in ("completed","accepted","approved","verified")
                if done and not (body.get("evidence_ref") or current["evidence_ref"]) and not body.get("confirm_unverified"):
                    return self._send(409, {"needs_evidence": True, "missing_evidence": True})
                db.execute("UPDATE deliverables SET status_updated_at=datetime('now'), completed_at=? WHERE id=?", (datetime.now(timezone.utc).isoformat() if done else None, body.get("id")))
            if cols:
                db.execute(f"UPDATE deliverables SET {', '.join(c+'=?' for c in cols)} WHERE id=?", [body.get(c) for c in cols] + [body.get("id")])
            db.commit(); return self._send(200, {"ok": True})
        if path == "/api/kanban/reorder":
            me = self._user()
            if not me: return self._send(401, {"error": "Not logged in"})
            for i, cid in enumerate(body.get("ids", [])):
                t = body.get("entity_type", "deliverable")
                tbl = {"deliverable": "deliverables", "deliverables": "deliverables", "project": "projects", "projects": "projects"}.get(t, "deliverables")
                db.execute(f"UPDATE {tbl} SET kanban_order=? WHERE id=?", (i, cid))
            db.commit(); return self._send(200, {"ok": True})
        if path == "/api/timereports/invoice-basis/send":
            me = self._user()
            if not me: return self._send(401, {"error": "Not logged in"})
            ids = list(dict.fromkeys(body.get("report_ids") or []))
            to = (body.get("to") or "").strip()
            if not ids or len(ids) > 100 or any(not isinstance(rid, str) for rid in ids): return self._send(400, {"error": "report_ids required (maximum 100)"})
            if body.get("mark_as_invoiced") and not _perms(me)["can_approve_time"] and me["role"] != "admin":
                return self._send(403, {"error": "Time approval is not enabled for your user type"})
            if not re.match(r"^[^@\s]+@[^@\s]+\.[^@\s]+$", to): return self._send(400, {"error": "invalid recipient email"})
            sent = []
            via = "outbox"
            for rid in ids:
                r = db.execute("SELECT * FROM time_reports WHERE id=?", (rid,)).fetchone()
                if not r: return self._send(404, {"error": "report not found " + rid})
                r = dict(r)
                if r["owner"] != me["username"] and me["role"] != "admin": return self._send(403, {"error": "forbidden"})
                d = self._report_detail(db, rid, me)
                c = d["contract"] or {}
                ref = f"IB-{rid}"
                payload = {"ref": ref, "report_id": rid, "period": r.get("period"), "contract": c.get("name"), "customer": c.get("client_name"), "hours": d["budget"]["reported_hours"], "amount": d["budget"]["reported_amount"], "daily_entries": len(d["entries"])}
                bodytxt = f"Invoice Basis {ref}\nPeriod {r.get('period')} ({r['period_start']} - {r['period_end']})\nCustomer: {c.get('client_name','')}\nContract: {c.get('name','')} ({c.get('supplier_contract_id','')})\nHours: {d['budget']['reported_hours']}  Amount: {d['budget']['reported_amount']} {c.get('currency','SEK')}\n\n{body.get('cover_note') or ''}"
                via = send_mail(db, to, body.get("subject") or f"Invoice Basis {ref} — {r.get('period')}", bodytxt)
                ibid = "IB-" + date.today().isoformat() + "-" + uuid.uuid4().hex[:6].upper()
                db.execute("INSERT INTO invoice_basis_log (id, report_id, recipient, subject, cover_note, payload_json, via, sent_by, sent_at) VALUES (?,?,?,?,?,?,?,?,datetime('now'))",
                           (ibid, rid, to, body.get("subject") or "", body.get("cover_note") or "", json.dumps(payload), via, me["username"]))
                db.execute("UPDATE time_reports SET invoice_basis_ref=?, invoice_basis_sent_at=datetime('now'), invoice_basis_sent_to=? WHERE id=?", (ref, to, rid))
                log_history(db, rid, "Invoice basis sent", "Invoice", ref, to, me["username"])
                if body.get("mark_as_invoiced") and r["status"] == "approved":
                    db.execute("UPDATE time_reports SET status='invoiced', invoiced_at=datetime('now'), updated_at=datetime('now') WHERE id=?", (rid,))
                    log_history(db, rid, "Status changed", "Status", "approved", "invoiced", me["username"])
                sent.append({"report_id": rid, "invoice_basis_ref": ref, "status": "invoiced" if (body.get("mark_as_invoiced") and r["status"] == "approved") else r["status"]})
            db.commit()
            return self._send(200, {"ok": True, "via": via, "sent": sent})
        if path == "/api/timereports/add":
            me = self._user()
            if not me: return self._send(401, {"error": "Not logged in"})
            if not _perms(me)["can_time_report"] and me["role"] != "admin":
                return self._send(403, {"error": "Time reporting is not enabled for your user type"})
            pg, cid = body.get("program_id"), body.get("contract_id")
            if not pg or not cid:
                return self._send(400, {"error": "program_id and contract_id are required"})
            if not db.execute("SELECT 1 FROM program_contracts WHERE program_id=? AND contract_id=?", (pg, cid)).fetchone():
                return self._send(400, {"error": "Contract is not linked to this Program"})
            ps, pe = body.get("period_start"), body.get("period_end")
            try:
                start, end = date.fromisoformat(ps), date.fromisoformat(pe)
            except (TypeError, ValueError):
                return self._send(400, {"error": "valid period_start and period_end required"})
            period = body.get("period") or ps[:7]
            if end < start or ps[:7] != pe[:7] or period != ps[:7]:
                return self._send(400, {"error": "Period must be one calendar month"})
            worker = body.get("worker_name") or me["username"]
            if worker != me["username"] and me["role"] != "admin":
                return self._send(403, {"error": "you can only create your own time reports"})
            project_id = body.get("project_id") or ""
            if project_id and not db.execute("SELECT 1 FROM projects WHERE id=?", (project_id,)).fetchone():
                return self._send(400, {"error": "unknown project_id"})
            dup = db.execute("SELECT id, version FROM time_reports WHERE program_id=? AND contract_id=? AND period=? AND COALESCE(worker_name,owner)=? ORDER BY version DESC LIMIT 1", (pg, cid, period, worker)).fetchone()
            if dup and not body.get("create_new_version"):
                return self._send(409, {"error": "A time report already exists for this program, contract, period and worker", "id": dup["id"], "next_version": dup["version"] + 1})
            ver = (dup["version"] + 1) if (dup and body.get("create_new_version")) else 1
            rid = "TR-" + uuid.uuid4().hex[:6].upper()
            allocated = body.get("allocated_hours")
            if allocated is None:
                contract_row = db.execute("SELECT * FROM contracts WHERE id=?", (cid,)).fetchone()
                allocated = _contract_period_hours(db, dict(contract_row) if contract_row else None, ps)
            if allocated is not None:
                try:
                    allocated = float(allocated)
                except (TypeError, ValueError):
                    return self._send(400, {"error": "allocated_hours must be a number"})
                if not math.isfinite(allocated) or allocated < 0:
                    return self._send(400, {"error": "allocated_hours must be finite and non-negative"})
            db.execute("INSERT INTO time_reports (id, owner, project_id, period, period_start, period_end, status, program_id, contract_id, worker_name, version, allocated_hours, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,datetime('now'),datetime('now'))",
                       (rid, me["username"], project_id, period, ps, pe, "draft", pg, cid, worker, ver, allocated))
            log_history(db, rid, "Created", "Report", "New report", "draft", me["username"])
            db.commit()
            return self._send(200, {"ok": True, "id": rid, "version": ver})
        if path == "/api/timereports/status":
            me = self._user()
            if not me: return self._send(401, {"error": "Not logged in"})
            report = db.execute("SELECT * FROM time_reports WHERE id=?", (body.get("id"),)).fetchone()
            if not report:
                return self._send(404, {"error": "not found"})
            new_status = body.get("status")
            states = ["draft", "submitted", "approved", "invoiced", "paid"]
            if new_status not in states:
                return self._send(400, {"error": "invalid status"})
            permissions = _perms(me)
            if report["owner"] != me["username"] and me["role"] != "admin":
                delegated_approval = permissions["can_approve_time"] and report["status"] == "submitted" and new_status == "approved"
                if not delegated_approval:
                    return self._send(403, {"error": "forbidden"})
            if new_status != "submitted" and new_status != "draft" and not permissions["can_approve_time"] and me["role"] != "admin":
                return self._send(403, {"error": "Time approval is not enabled for your user type"})
            if states.index(new_status) < states.index(report["status"]) and me["role"] != "admin":
                return self._send(409, {"error": "status cannot move backwards"})
            if new_status != report["status"]:
                snapshot = report["snapshot_json"]
                if new_status == "draft":
                    snapshot = None
                elif report["status"] == "draft" or not snapshot:
                    contract = db.execute("SELECT * FROM contracts WHERE id=?", (report["contract_id"] or "",)).fetchone()
                    snapshot = json.dumps(dict(contract)) if contract else None
                log_history(db, body.get("id"), "Status changed", "Status", report["status"], new_status, me["username"])
                db.execute("UPDATE time_reports SET status=?, snapshot_json=?, updated_at=datetime('now') WHERE id=?", (new_status, snapshot, body.get("id")))
            db.commit()
            return self._send(200, {"ok": True})
        if path == "/api/timereports/attachment":
            me = self._user()
            if not me: return self._send(401, {"error": "Not logged in"})
            report = db.execute("SELECT owner, status FROM time_reports WHERE id=?", (body.get("id"),)).fetchone()
            if not report:
                return self._send(404, {"error": "not found"})
            if report["owner"] != me["username"] and me["role"] != "admin":
                return self._send(403, {"error": "forbidden"})
            if report["status"] != "draft":
                return self._send(409, {"error": "Report is locked (submitted/approved)"})
            if body.get("remove"):
                db.execute("UPDATE time_reports SET attachment_name=NULL, attachment_size=NULL, attachment_data=NULL WHERE id=?", (body.get("id"),))
            else:
                name = body.get("name") or ""
                if not name.lower().endswith(".pdf"):
                    return self._send(400, {"error": "Only PDF files are allowed"})
                try:
                    raw = base64.b64decode(body.get("data") or "", validate=True)
                except (ValueError, TypeError):
                    return self._send(400, {"error": "invalid attachment encoding"})
                max_mb = float(db.execute("SELECT value FROM app_settings WHERE key='billing_pdf_max_mb'").fetchone()["value"] or 5)
                if not raw.startswith(b"%PDF-") or len(raw) > max_mb * 1024 * 1024 or int(body.get("size", 0)) > max_mb * 1024 * 1024:
                    return self._send(400, {"error": "invalid or oversized PDF"})
                db.execute("UPDATE time_reports SET attachment_name=?, attachment_size=?, attachment_data=? WHERE id=?", (name, len(raw), body.get("data"), body.get("id")))
            db.commit()
            return self._send(200, {"ok": True})
        if path == "/api/timereports/delete":
            me = self._user()
            report = db.execute("SELECT owner, status FROM time_reports WHERE id=?", (body.get("id"),)).fetchone()
            if not report:
                return self._send(404, {"error": "not found"})
            if report["owner"] != me["username"] and me["role"] != "admin":
                return self._send(403, {"error": "forbidden"})
            if report["status"] != "draft" and me["role"] != "admin":
                return self._send(409, {"error": "only draft reports can be deleted"})
            db.execute("DELETE FROM time_entries WHERE time_report_id=?", (body.get("id"),))
            db.execute("DELETE FROM time_report_history WHERE report_id=?", (body.get("id"),))
            db.execute("DELETE FROM time_reports WHERE id=?", (body.get("id"),))
            db.commit()
            return self._send(200, {"ok": True})
        if path == "/api/ledger/add":
            me = self._user()
            if not me: return self._send(401, {"error": "Not logged in"})
            did = "DEC-" + uuid.uuid4().hex[:6].upper()
            db.execute("INSERT INTO decisions (id, title, description, owner, raised_date, needed_by, status, blocks, decision, decided_date) VALUES (?,?,?,?,?,?,?,?,?,?)",
                       (did, body.get("title", "New decision"), body.get("description", ""), body.get("owner") or me["username"],
                        body.get("raised_date") or datetime.now(timezone.utc).date().isoformat(), body.get("needed_by", ""), body.get("status", "open"),
                        body.get("blocks", ""), body.get("decision"), body.get("decided_date")))
            db.commit(); return self._send(200, {"ok": True, "id": did})
        if path == "/api/ledger/update":
            me = self._user()
            if not me: return self._send(401, {"error": "Not logged in"})
            db.execute("UPDATE decisions SET title=?, description=?, owner=?, needed_by=?, status=?, blocks=?, decision=?, decided_date=? WHERE id=?",
                       (body.get("title",""), body.get("description",""), body.get("owner",""), body.get("needed_by",""), body.get("status","open"),
                        body.get("blocks",""), body.get("decision"), body.get("decided_date"), body.get("id")))
            db.commit(); return self._send(200, {"ok": True})
        if path == "/api/ledger/delete":
            me = self._user()
            if not me: return self._send(401, {"error": "Not logged in"})
            db.execute("DELETE FROM decisions WHERE id=?", (body.get("id"),))
            db.commit(); return self._send(200, {"ok": True})
        if path == "/api/timereport/add":
            me = self._user()
            if not me: return self._send(401, {"error": "Not logged in"})
            if not _perms(me)["can_time_report"] and me["role"] != "admin":
                return self._send(403, {"error": "Time reporting is not enabled for your user type"})
            owner = body.get("owner") or me["username"]
            if owner != me["username"] and me["role"] != "admin":
                return self._send(403, {"error": "you can only log your own time"})
            hours = float(body.get("hours", 0))
            if not 0 < hours <= 24:
                return self._send(400, {"error": "hours must be greater than 0 and at most 24"})
            day = body.get("day") or ""
            try:
                day_value = date.fromisoformat(day)
            except (TypeError, ValueError):
                return self._send(400, {"error": "valid day required"})
            week = body.get("week") or (day_value - timedelta(days=day_value.weekday())).isoformat()
            rate_type = body.get("rate_type", "standard")
            if rate_type not in ("standard", "overtime", "standby", "travel"):
                return self._send(400, {"error": "invalid rate_type"})
            project_id = body.get("project_id") or ""
            if project_id and not db.execute("SELECT 1 FROM projects WHERE id=?", (project_id,)).fetchone():
                return self._send(400, {"error": "unknown project_id"})
            report_id = body.get("time_report_id")
            rep = None
            if report_id:
                rep = db.execute("SELECT id, owner, status, period_start, period_end FROM time_reports WHERE id=?", (report_id,)).fetchone()
                if not rep:
                    return self._send(404, {"error": "time report not found"})
                if rep["owner"] != me["username"] and me["role"] != "admin":
                    return self._send(403, {"error": "forbidden"})
                owner = rep["owner"]
                if rep["status"] != "draft":
                    return self._send(409, {"error": "time report is locked"})
                if not rep["period_start"] <= day <= rep["period_end"]:
                    return self._send(400, {"error": "day is outside the time report period"})
            else:
                rep = db.execute("SELECT id, status FROM time_reports WHERE owner=? AND period_start<=? AND period_end>=? ORDER BY period_start DESC LIMIT 1", (owner, day, day)).fetchone()
                if rep and rep["status"] != "draft":
                    return self._send(409, {"error": "time report is locked"})
            tid = 'TE-' + uuid.uuid4().hex[:8].upper()
            db.execute("INSERT INTO time_entries (id, deliverable_id, owner, hours, week, project_id, day, note, time_report_id, rate_type, task_label) VALUES (?,?,?,?,?,?,?,?,?,?,?)", (tid, body.get("deliverable_id") or None, owner, hours, week, project_id, day, body.get("note", ""), report_id or (rep["id"] if rep else None), rate_type, body.get("task_label", "")))
            if rep:
                log_history(db, rep["id"], "Hours updated", f"{project_id or '?'} · {day}", "0 h", f"{hours} h", owner)
                had = db.execute("SELECT COUNT(*) c FROM time_entries WHERE time_report_id=? AND project_id=? AND id<>?", (rep["id"], project_id, tid)).fetchone()["c"]
                if had == 0:
                    log_history(db, rep["id"], "Project added", "Project row", "— none —", project_id, owner)
            db.commit()
            return self._send(200, {"ok": True, "id": tid})
        if path == "/api/program/phases/add":
            pid = f"PH-{str(body.get('name','phase')).upper().replace(' ','-')[:12]}-{db.execute('SELECT COUNT(*) c FROM program_phases').fetchone()['c'] + 1}"
            pos = db.execute("SELECT COALESCE(MAX(position), -1) + 1 m FROM program_phases").fetchone()["m"]
            db.execute("INSERT INTO program_phases VALUES (?,?,?,?,?)", (pid, body.get("name"), body.get("start_date"), body.get("end_date"), pos))
            db.commit()
            return self._send(200, {"ok": True, "id": pid})
        if path == "/api/program/phases/update":
            db.execute("UPDATE program_phases SET name=?, start_date=?, end_date=? WHERE id=?",
                       (body.get("name"), body.get("start_date"), body.get("end_date"), body.get("id")))
            db.commit()
            return self._send(200, {"ok": True})
        if path == "/api/program/projects/add":
            name = (body.get("name") or "").strip()
            if not name:
                return self._send(400, {"error": "name required"})
            pid = body.get("id") or "PRJ-" + uuid.uuid4().hex[:6].upper()
            if db.execute("SELECT 1 FROM projects WHERE id=?", (pid,)).fetchone():
                return self._send(409, {"error": "project already exists"})
            program_id = body.get("program_id") or "PRG-01"
            if not db.execute("SELECT 1 FROM programs WHERE id=?", (program_id,)).fetchone():
                return self._send(400, {"error": "unknown program_id"})
            phase_id = body.get("program_phase_id") or (db.execute("SELECT id FROM program_phases ORDER BY position LIMIT 1").fetchone() or {"id": ""})["id"]
            if phase_id and not db.execute("SELECT 1 FROM program_phases WHERE id=?", (phase_id,)).fetchone():
                return self._send(400, {"error": "unknown program_phase_id"})
            entity_id = body.get("entity_id") or None
            if entity_id and not db.execute("SELECT 1 FROM entities WHERE id=?", (entity_id,)).fetchone():
                return self._send(400, {"error": "unknown entity_id"})
            cols = ["name","program_phase_id","sap_phase","start_date","end_date","status","light","project_type","charter_scope","description","quality","cost","time_kpi","pm","trend","program_id","department","region","entity_id"]
            existing_cols = [r[1] for r in db.execute("PRAGMA table_info(projects)")]
            cols = [c for c in cols if c in existing_cols]
            defaults = {"program_phase_id": phase_id, "sap_phase": "Discover", "status": "planned", "light": "green", "project_type": "template", "quality": "green", "cost": "green", "time_kpi": "green", "trend": "stable", "program_id": program_id, "entity_id": entity_id}
            vals = [body.get(c) or defaults.get(c, "") for c in cols]
            if "entity_id" in cols:
                vals[cols.index("entity_id")] = entity_id
            db.execute(f"INSERT INTO projects (id, {', '.join(cols)}) VALUES (?, {', '.join('?' * len(cols))})", [pid] + vals)
            _sync_project_entity_scope(db, pid, entity_id)
            db.commit()
            return self._send(200, {"ok": True, "id": pid})
        if path == "/api/program/projects/update":
            pid = body.get("id")
            if not db.execute("SELECT 1 FROM projects WHERE id=?", (pid,)).fetchone():
                return self._send(404, {"error": "project not found"})
            allowed = ("name","program_phase_id","sap_phase","start_date","end_date","status","light","project_type","charter_scope","description","quality","cost","time_kpi","pm","trend","department","region","site_name","site_lat","site_lng","budget","planned_hours","entity_id","roadmap_track_id","go_live_date","milestone_type","show_on_roadmap")
            cols = [c for c in allowed if c in [r[1] for r in db.execute("PRAGMA table_info(projects)")] and body.get(c) is not None]
            if body.get("name") is not None and not str(body["name"]).strip():
                return self._send(400, {"error": "name required"})
            if body.get("light") is not None and body["light"] not in ("green", "amber", "red"):
                return self._send(400, {"error": "invalid light"})
            if body.get("program_phase_id") and not db.execute("SELECT 1 FROM program_phases WHERE id=?", (body["program_phase_id"],)).fetchone():
                return self._send(400, {"error": "unknown program_phase_id"})
            if body.get("entity_id") == "":
                body["entity_id"] = None
            if body.get("entity_id") is not None and "entity_id" in cols and not db.execute("SELECT 1 FROM entities WHERE id=?", (body["entity_id"],)).fetchone():
                return self._send(400, {"error": "unknown entity_id"})
            if cols:
                db.execute(f"UPDATE projects SET {', '.join(c+'=?' for c in cols)} WHERE id=?", [body.get(c) for c in cols] + [pid])
            if "entity_id" in cols:
                _sync_project_entity_scope(db, pid, body.get("entity_id"))
            db.commit()
            return self._send(200, {"ok": True})
        if path == "/api/program/docrepo":
            db.execute("INSERT INTO doc_repo (id, provider, webhook_url, enabled) VALUES (1,?,?,?) ON CONFLICT(id) DO UPDATE SET provider=excluded.provider, webhook_url=excluded.webhook_url, enabled=excluded.enabled",
                       (body.get("provider", "teams"), body.get("webhook_url", ""), 1 if body.get("enabled") else 0))
            db.commit()
            return self._send(200, {"ok": True})
        if path == "/api/agents/update":
            name = body.get("name")
            agent = db.execute("SELECT name FROM ai_agents WHERE name=?", (name,)).fetchone()
            if not agent:
                return self._send(404, {"error": "unknown agent"})
            db.execute("UPDATE ai_agents SET role=?, owner=?, grounding=?, accuracy_gate=?, enabled=? WHERE name=?",
                       (body.get("role"), body.get("owner"), body.get("grounding"),
                        float(body.get("accuracy_gate", 90)), 1 if body.get("enabled") else 0, name))
            db.commit()
            return self._send(200, {"ok": True})
        if path == "/api/agents/add":
            name = (body.get("name") or "").strip()
            if not name:
                return self._send(400, {"error": "name required"})
            if db.execute("SELECT name FROM ai_agents WHERE name=?", (name,)).fetchone():
                return self._send(400, {"error": "agent already exists"})
            pos = db.execute("SELECT COALESCE(MAX(position), -1) + 1 m FROM ai_agents").fetchone()["m"]
            cols = ["name","role","owner","grounding","accuracy_gate","enabled","position","slug","layer","fabric_group","phase","release_tag","is_anchor","tagline","who_for","what_you_ask","what_you_get","boundary_not_do","preconditions","what_changes","icon_key","accent_from","accent_to"]
            existing_cols = [r[1] for r in db.execute("PRAGMA table_info(ai_agents)")]
            cols = [c for c in cols if c in existing_cols]
            values = {
                "name": name, "role": body.get("role") or "custom", "owner": body.get("owner") or "unassigned",
                "grounding": body.get("grounding") or "", "accuracy_gate": float(body.get("accuracy_gate", 90)),
                "enabled": 1 if body.get("enabled", True) else 0, "position": pos,
                "slug": body.get("slug") or re.sub(r"[^a-z0-9]+", "_", name.lower()).strip("_"),
                "layer": "Custom", "fabric_group": body.get("fabric_group") or "Milestone Hub",
                "phase": body.get("phase") or "Component", "release_tag": body.get("release_tag") or "Custom",
                "is_anchor": 0, "tagline": body.get("tagline") or "Custom Hub agent",
                "who_for": body.get("who_for") or "Program team", "what_you_ask": body.get("what_you_ask") or "Review the current Hub data",
                "what_you_get": body.get("what_you_get") or "A review-ready summary",
                "boundary_not_do": body.get("boundary_not_do") or "Never acts without human approval",
                "preconditions": body.get("preconditions") or "Owner and source data confirmed",
                "what_changes": body.get("what_changes") or "No automatic changes", "icon_key": "pulse",
                "accent_from": "#2563EB", "accent_to": "#1E40AF",
            }
            db.execute(f"INSERT INTO ai_agents ({', '.join(cols)}) VALUES ({', '.join('?' * len(cols))})", [values[c] for c in cols])
            db.commit()
            return self._send(200, {"ok": True, "name": name})
        if path == "/api/taskapps/save":
            provider = body.get("provider")
            row = db.execute("SELECT provider FROM task_integrations WHERE provider=?", (provider,)).fetchone()
            if not row:
                return self._send(404, {"error": "unknown provider"})
            db.execute("UPDATE task_integrations SET enabled=?, token=?, list_id=? WHERE provider=?",
                       (1 if body.get("enabled") else 0, body.get("token", ""), body.get("list_id", ""), provider))
            db.commit()
            return self._send(200, {"ok": True})
        if path == "/api/taskapps/send":
            provider = body.get("provider")
            did = body.get("deliverable_id")
            d = db.execute("SELECT * FROM deliverables WHERE id=?", (did,)).fetchone()
            if not d:
                return self._send(404, {"error": "deliverable not found"})
            integ = db.execute("SELECT * FROM task_integrations WHERE provider=?", (provider,)).fetchone()
            if not integ or not integ["enabled"] or not integ["token"]:
                return self._send(400, {"error": f"{provider} not configured (enable + token required in settings)"})
            title = f"[{d['id']}] {d['title']} (gate {d['gate_id']}, due {d['due_date']})"
            notes = f"Owner: {d['owner']}. {d['description']}"
            try:
                if provider == "todoist":
                    result = _todoist_create(integ["token"], integ["list_id"], title, notes, d["due_date"])
                elif provider == "google_tasks":
                    result = _google_tasks_create(integ["token"], integ["list_id"], title, notes, d["due_date"])
                elif provider == "ms_todo":
                    result = _ms_todo_create(integ["token"], integ["list_id"], title, notes, d["due_date"])
                else:
                    return self._send(400, {"error": "unknown provider"})
            except urllib.error.HTTPError as e:
                return self._send(502, {"error": f"{provider} API error {e.code}: {e.read().decode()[:200]}"})
            except Exception as e:
                return self._send(502, {"error": f"{provider} call failed: {e}"})
            return self._send(200, {"ok": True, "provider": provider, "deliverable_id": did, "remote": result})
        if path == "/api/share/create":
            did = body.get("deliverable_id")
            d = db.execute("SELECT id FROM deliverables WHERE id=?", (did,)).fetchone()
            if not d:
                return self._send(404, {"error": "deliverable not found"})
            token = base64.urlsafe_b64encode(os.urandom(9)).decode().rstrip("=")
            db.execute("INSERT INTO shares VALUES (?,?,?,0)", (token, did, date.today().isoformat()))
            db.commit()
            return self._send(200, {"ok": True, "token": token, "url": f"/share/{token}"})
        return self._send(404, {"error": "not found"})

    def _serve_static(self, path, _classic=False):
        # /classic/* always serves the classic SPA (all RP1 modules: gates, roadmap, charter…)
        if path.startswith("/classic"):
            path = path[len("/classic"):] or "/"
            return self._serve_static(path, _classic=True)
        if path == "/reset":
            return self._send_reset_page()
        if path.startswith("/report/"):
            return self._send(200, REPORT_PAGE, "text/html")
        if path.startswith("/share/"):
            return self._send(200, SHARE_PAGE, "text/html")
        # serve the React redesign build (ui/dist) if present, else the classic SPA
        dist = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "ui", "dist"))
        if os.path.isdir(dist) and not _classic:
            fpath = os.path.abspath(os.path.join(dist, path.lstrip("/") or "index.html"))
            if os.path.commonpath((dist, fpath)) == dist and os.path.isfile(fpath):
                ctype = {"html": "text/html", "js": "text/javascript", "css": "text/css", "svg": "image/svg+xml", "png": "image/png", "json": "application/json"}.get(fpath.rsplit(".", 1)[-1], "application/octet-stream")
                with open(fpath, "rb") as f:
                    return self._send(200, f.read(), ctype)
            if not path.startswith("/api/"):
                with open(os.path.join(dist, "index.html"), "rb") as f:
                    return self._send(200, f.read(), "text/html")
        if path == "/" or path == "":
            path = "/index.html"
        full = os.path.abspath(os.path.join(STATIC_DIR, path.lstrip("/")))
        if os.path.commonpath((STATIC_DIR, full)) != STATIC_DIR or not os.path.isfile(full):
            return self._send(404, {"error": "not found"})
        ctype = {".html": "text/html", ".js": "application/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png"}.get(os.path.splitext(full)[1], "application/octet-stream")
        with open(full, "rb") as f:
            self._send(200, f.read(), ctype)


def main():
    init_db()
    port = int(os.environ.get("PORT", 8080))
    server = ThreadingHTTPServer(("127.0.0.1", port), Handler)
    print(f"The Hub on http://127.0.0.1:{port}")
    server.serve_forever()


if __name__ == "__main__":
    main()
