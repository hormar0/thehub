#!/usr/bin/env python3
import argparse
import base64
import calendar
import csv
import hashlib
import hmac
import io
import json
import os
import posixpath
import re
import secrets
import signal
import shutil
import sqlite3
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
import uuid
import zipfile
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from xml.etree import ElementTree as ET

ROOT = Path(__file__).resolve().parents[1]
FALLBACK_PASSWORD = "hub123"
PERM_KEYS = ("can_time_report", "can_approve_time", "can_expenses", "can_manage_contracts", "can_manage_customers", "can_edit_work")
USER_TYPES = ("admin", "program_manager", "consultant", "client_stakeholder", "viewer")
PLAN_TITLES = {
    "TP-01": "Access, Users & Security",
    "TP-02": "Time Reporting & Invoice Basis",
    "TP-03": "Program & Project Dashboards",
    "TP-04": "Roadmap & Milestones",
    "TP-05": "Weekly Status Reports",
    "TP-06": "Customers, Contracts & Settings",
    "TP-07": "App Store & Agents",
    "TP-08": "System & Exports",
}
WORKFLOW_SHEETS = {
    "NU": "TP-01 Add New User",
    "NP": "TP-02 Add New Period",
    "MS": "TP-04 Add Milestone",
    "NC": "TP-06 Add New Customer",
    "CT": "TP-06 New & Edit Contract",
}
WORKFLOW_PLANS = {"NU": "TP-01", "NP": "TP-02", "MS": "TP-04", "NC": "TP-06", "CT": "TP-06"}
REQUIRED_SHEETS = ("Test Plans", "Test Users", "Backend Test Cases", "Frontend Test Cases", *WORKFLOW_SHEETS.values())
P0_IDS = {"BE-001", "BE-002", "BE-004", "BE-010", "BE-011", "BE-012", "BE-013", "BE-014", "BE-023", "BE-029", "BE-030", "NP-10", "NP-13", "CT-04", "CT-05"}
BE_PLAN = {
    **{f"BE-{number:03d}": "TP-01" for number in range(1, 6)},
    **{f"BE-{number:03d}": "TP-02" for number in range(6, 15)},
    **{f"BE-{number:03d}": "TP-03" for number in range(15, 18)},
    **{f"BE-{number:03d}": "TP-04" for number in range(18, 21)},
    **{f"BE-{number:03d}": "TP-05" for number in range(21, 23)},
    **{f"BE-{number:03d}": "TP-06" for number in range(23, 26)},
    **{f"BE-{number:03d}": "TP-07" for number in range(26, 29)},
    **{f"BE-{number:03d}": "TP-08" for number in range(29, 31)},
}
BE_TITLES = {
    "BE-001": "Unauthenticated API requests return 401",
    "BE-002": "User administration, PBKDF2 storage, and password non-exposure",
    "BE-003": "PSG label user creation",
    "BE-004": "Client stakeholder capabilities and menu hiding",
    "BE-005": "Empty and duplicate username validation",
    "BE-006": "Customer, contract, and primary program link",
    "BE-007": "New Period without project selector and cross-month validation",
    "BE-008": "Duplicate period conflict and Version 2 creation",
    "BE-009": "Client and viewer Time Reporting denial",
    "BE-010": "Standard and overtime hours with Gantt ordering",
    "BE-011": "PDF validation and Submit snapshot freeze",
    "BE-012": "Five-stage lifecycle and approval RBAC",
    "BE-013": "Restart preserves time-entry linkage and rate metadata",
    "BE-014": "Invoice Basis, recipient validation, and cross-user detail denial",
    "BE-015": "Dashboard risk and verified-deliverable math",
    "BE-016": "Empty program dashboard zero state",
    "BE-017": "Project Dashboard success and missing-project response",
    "BE-018": "Roadmap auto-seed and six-year settings",
    "BE-019": "Wave assignment and standalone restoration",
    "BE-020": "Milestone, go-live, and dependency validation",
    "BE-021": "Status Report prior-week copy and lead-name synchronization",
    "BE-022": "Live RAG and saved Status Report snapshot freeze",
    "BE-023": "Role-menu RBAC and database-driven menu configuration",
    "BE-024": "Entity CRUD",
    "BE-025": "Dark preferences and daily Unsplash persistence",
    "BE-026": "Canonical App Store catalog and agent trust boundaries",
    "BE-027": "Module and agent toggle authorization",
    "BE-028": "Offline core and Milestone Hub agent execution",
    "BE-029": "Clean Mistral configuration error and project creation",
    "BE-030": "Safe file export and administrator database backup",
}
DEEP_TITLES = {
    "NU": (
        "Role escalation is denied",
        "Provisioned capability flags remain exact",
        "SMTP password is masked",
        "Password reset link is generated locally",
        "Password reset and new login succeed",
        "Reset token is single-use",
        "Index response uses Cache-Control no-store",
        "All seven predefined users have valid sessions",
    ),
    "NP": (
        "Create customer, contract, and primary program link",
        "Create New Period without a project selector",
        "Cross-month period is rejected",
        "Duplicate period returns conflict and next version",
        "Create Version 2 explicitly",
        "Client and viewer cannot access Time Reporting",
        "Log standard and overtime hours on PRJ-R1",
        "Gantt sorting and live weekly bars are correct",
        "PDF size and type are validated",
        "Submit writes a snapshot and freezes entries",
        "Lifecycle and approval RBAC are enforced",
        "Invoice Basis JSON and send validation work",
        "Restart preserves period entries and metadata",
    ),
    "MS": (
        "Roadmap auto-seed and year range",
        "Wave assignment and standalone restoration",
        "Create a milestone",
        "Create a go-live and verify diamond rendering",
        "Inverted milestone dates are rejected",
        "FS violation and self-dependency validation",
        "Work Register milestone and viewer RBAC",
        "Deleting an item cascades dependencies",
    ),
    "NC": (
        "Create a customer with two fields",
        "Customer enrichment is offline-safe",
        "Link customer to contract and program",
        "Customer rename cascades to contracts and programs",
        "Archive customer",
        "Restore customer",
        "Linked customer deletion is protected",
        "Customer validation and non-manager RBAC",
    ),
    "CT": (
        "Create contract at the initial rate",
        "Link contract as PRG-01 primary",
        "Create Draft, Submitted, and Approved periods",
        "First rate change propagates only to Draft",
        "Second rate change preserves locked snapshots",
        "Default contract toggle remains unique",
        "Referenced contract archive and non-manager RBAC",
        "Unreferenced contract archive and restore",
    ),
}

FE_PLAN = {
    **{f"FE-{number:03d}": "TP-01" for number in range(1, 5)},
    **{f"FE-{number:03d}": "TP-02" for number in range(5, 11)},
    **{f"FE-{number:03d}": "TP-03" for number in range(11, 13)},
    **{f"FE-{number:03d}": "TP-04" for number in range(13, 17)},
    "FE-017": "TP-05",
    **{f"FE-{number:03d}": "TP-06" for number in range(18, 23)},
    **{f"FE-{number:03d}": "TP-07" for number in range(23, 26)},
    **{f"FE-{number:03d}": "TP-08" for number in range(26, 29)},
}
FE_TITLES = {
    "FE-001": "Sign in as all five QA roles and enforce session/RBAC contracts",
    "FE-002": "Render one DB-driven sidebar with no duplicate Hub or Settings entries",
    "FE-003": "Administer users without exposing passwords or allowing role escalation",
    "FE-004": "Persist Dark Liquid Glass and restore Light through Display & Theme",
    "FE-005": "Open Time Reporting with created periods sorted current month first",
    "FE-006": "Create a New Period from + New Period without a project selector",
    "FE-007": "Log 8h standard and 2h overtime and render live Gantt bars",
    "FE-008": "Submit a period, freeze its snapshot, and block later edits",
    "FE-009": "Open Invoice Basis, reject bad email, and send a valid IB-TR-* pack",
    "FE-010": "Execute the five-stage lifecycle with consultant 403 and PM approval",
    "FE-011": "Render Program Overview hero and seven monochrome KPIs",
    "FE-012": "Open a Project Dashboard and handle a missing project cleanly",
    "FE-013": "Render Roadmap years on top and Q1–Q4 on the bottom",
    "FE-014": "Render Roadmap cards with zero visual collisions",
    "FE-015": "Render milestone/go-live diamonds and orthogonal dependency arrows",
    "FE-016": "Keep the Roadmap header and palette usable at 390px and 1440px",
    "FE-017": "Copy a weekly Status Report, flip live RAG, and freeze on Save",
    "FE-018": "Render all DB-driven Settings tiles and open their sub-pages",
    "FE-019": "Create, enrich, rename, archive, and restore a customer",
    "FE-020": "Create, update, and delete an entity from Settings",
    "FE-021": "Modify a contract rate while Draft moves and locked periods stay frozen",
    "FE-022": "Configure Role Menus & Sub-Menus and restore defaults",
    "FE-023": "Render all 38 canonical Implex agents across five layers and three components",
    "FE-024": "Run offline agents and enforce App Store toggle RBAC",
    "FE-025": "Open admin Run Nightly QA and show verdict, plans, and failed IDs",
    "FE-026": "Download exports safely and create an admin SQLite backup",
    "FE-027": "Verify 1440px and 390px layouts have no horizontal or sidebar overflow",
    "FE-028": "Verify zero pageerror, console.error, and unexpected failed requests across every view",
}
FE_P0_IDS = {"FE-001", "FE-006", "FE-008", "FE-025"}
FE_MANUAL_IDS = {"FE-004", "FE-006", "FE-007", "FE-008", "FE-011", "FE-013", "FE-014", "FE-015", "FE-016", "FE-017", "FE-018", "FE-022", "FE-027", "FE-028"}
FE_CHECKS = {
    "FE-004": "In the phone browser, open Settings → Display & Theme, switch Dark Liquid Glass and back to Light Frosted, and confirm text, inputs, badges, and modals remain readable after reload.",
    "FE-006": "In the phone browser, tap + New Period, create a current-month period with Program and Contract only, and confirm there is no Project selector.",
    "FE-007": "In the phone browser, log 8h standard and 2h overtime and confirm the live Gantt bars are visible and color-coded.",
    "FE-008": "In the phone browser, submit a period, attempt a later edit, and confirm the snapshot is frozen and the edit is blocked.",
    "FE-011": "In the phone browser, open Program Overview and confirm the Unsplash Welcome Hero, live greeting/status pill, and seven monochrome KPIs render correctly.",
    "FE-013": "In the phone browser, open Program Roadmap and confirm Years are on the top axis and Q1–Q4 are on the bottom axis under every year.",
    "FE-014": "In the phone browser at 390px and 1440px, confirm Roadmap wave, project, milestone, and go-live cards have zero visual overlaps.",
    "FE-015": "In the phone browser, confirm milestone/go-live ◆ markers and orthogonal SVG dependency arrows render and remain aligned.",
    "FE-016": "In the phone browser at 390px and 1440px, confirm the Roadmap header and Palette control are fully usable with no header scrollbar.",
    "FE-017": "In the phone browser, copy last week's Status Report, change a critical RAID item to flip RAG red, then Save and confirm editing is blocked.",
    "FE-018": "In the phone browser, open Settings and each of the 10 DB-driven tiles and confirm every sub-page opens without a second sidebar or App Store tile.",
    "FE-022": "In the phone browser as admin, change Role Menus & Sub-Menus visibility for a role, verify the sidebar/Settings tiles update, then restore defaults.",
    "FE-027": "In the phone browser at 1440×900 and 390×844, verify document.documentElement.scrollWidth <= window.innerWidth + 2 and sidebar scrollHeight <= clientHeight + 2 on every view.",
    "FE-028": "In the phone browser, click through every view as all five QA roles and confirm zero pageerror, zero console.error, and zero unexpected 4xx/5xx requests.",
}


@dataclass
class CaseSpec:
    id: str
    plan_id: str
    title: str
    priority: str = "P1"
    workflow: str = ""
    missing: bool = False
    check: str = ""


@dataclass
class WorkbookData:
    loaded: bool = False
    path: str = "Built-in offline fallback"
    sheets: dict = field(default_factory=dict)
    users: list = field(default_factory=list)
    cases: dict = field(default_factory=dict)
    plans: dict = field(default_factory=dict)
    frontend: list = field(default_factory=list)
    manual_blockers: list = field(default_factory=list)


class WorkbookError(RuntimeError):
    pass


class CaseFailure(RuntimeError):
    pass


class PrerequisiteError(RuntimeError):
    pass


class TransportError(PrerequisiteError):
    pass


def normalize_text(value):
    return re.sub(r"[^a-z0-9]+", " ", str(value or "").lower()).strip()


def normalize_key(value):
    return normalize_text(value).replace(" ", "_")


def normalize_id(value, prefix=""):
    text = str(value or "").strip().upper()
    if not text:
        return ""
    if text.isdigit() and prefix:
        width = 3 if prefix == "BE" else 2
        return f"{prefix}-{int(text):0{width}d}"
    return text


def normalize_plan(value):
    text = normalize_id(value, "TP")
    return text if re.match(r"^TP-0[1-8]$", text) else ""


def normalize_role(value):
    role = normalize_text(value).replace(" ", "_")
    aliases = {"pm": "program_manager", "program_manager": "program_manager", "client": "client_stakeholder", "client_stakeholder": "client_stakeholder", "viewer": "viewer", "consultant": "consultant", "admin": "admin", "administrator": "admin"}
    return aliases.get(role, role)


def parse_bool(value):
    if value is None or value == "":
        return None
    if isinstance(value, bool):
        return value
    if isinstance(value, (int, float)):
        return bool(value)
    text = normalize_text(value)
    if text in ("1", "true", "yes", "y", "enabled", "active", "x"):
        return True
    if text in ("0", "false", "no", "n", "disabled", "inactive"):
        return False
    return None


def pick(row, *aliases):
    for alias in aliases:
        key = normalize_key(alias)
        if key in row and row[key] not in (None, ""):
            return row[key]
    return ""


def column_index(reference):
    match = re.match(r"([A-Z]+)", reference or "")
    if not match:
        return 0
    result = 0
    for character in match.group(1):
        result = result * 26 + ord(character) - 64
    return result - 1


def xml_text(element):
    return "".join(node.text or "" for node in element.iter() if node.tag.rsplit("}", 1)[-1] == "t")


def read_xlsx(path):
    try:
        archive = zipfile.ZipFile(path)
    except (OSError, zipfile.BadZipFile) as exc:
        raise WorkbookError(f"Cannot read workbook {path}: {exc}") from exc
    with archive:
        names = set(archive.namelist())
        shared = []
        if "xl/sharedStrings.xml" in names:
            root = ET.fromstring(archive.read("xl/sharedStrings.xml"))
            shared = [xml_text(item) for item in root if item.tag.rsplit("}", 1)[-1] == "si"]
        workbook = ET.fromstring(archive.read("xl/workbook.xml"))
        relationships = ET.fromstring(archive.read("xl/_rels/workbook.xml.rels"))
        targets = {rel.attrib.get("Id"): rel.attrib.get("Target", "") for rel in relationships}
        sheets = {}
        for sheet in workbook.iter():
            if sheet.tag.rsplit("}", 1)[-1] != "sheet":
                continue
            name = sheet.attrib.get("name", "")
            relation_id = next((value for key, value in sheet.attrib.items() if key.rsplit("}", 1)[-1] == "id"), "")
            target = targets.get(relation_id, "")
            if target.startswith("/"):
                member = target.lstrip("/")
            else:
                member = posixpath.normpath(posixpath.join("xl", target))
            if member not in names:
                raise WorkbookError(f"Worksheet part missing for {name}: {member}")
            root = ET.fromstring(archive.read(member))
            rows = []
            for row in (node for node in root.iter() if node.tag.rsplit("}", 1)[-1] == "row"):
                values = []
                for cell in (node for node in row if node.tag.rsplit("}", 1)[-1] == "c"):
                    index = column_index(cell.attrib.get("r", ""))
                    while len(values) <= index:
                        values.append("")
                    cell_type = cell.attrib.get("t", "")
                    value_node = next((node for node in cell if node.tag.rsplit("}", 1)[-1] == "v"), None)
                    if cell_type == "inlineStr":
                        value = xml_text(cell)
                    elif value_node is None:
                        value = ""
                    elif cell_type == "s":
                        try:
                            value = shared[int(value_node.text or "0")]
                        except (ValueError, IndexError) as exc:
                            raise WorkbookError(f"Invalid shared string in {name}") from exc
                    elif cell_type == "b":
                        value = "TRUE" if value_node.text == "1" else "FALSE"
                    else:
                        value = value_node.text or ""
                    values[index] = value
                while values and values[-1] == "":
                    values.pop()
                if values:
                    rows.append(values)
            sheets[name] = rows
        return sheets


def sheet_records(rows):
    if not rows:
        return []
    known = {"id", "case_id", "test_case_id", "test_id", "step_id", "username", "login", "title", "name", "full_name", "plan_id", "priority", "user_type", "role", "password", "status", "can_time_report", "can_approve_time"}
    best_index = 0
    best_score = -1
    for index, row in enumerate(rows[:25]):
        keys = {normalize_key(value) for value in row if value != ""}
        score = len(keys & known)
        if score > best_score:
            best_index, best_score = index, score
    if best_score < 2:
        raise WorkbookError("Worksheet header row could not be identified")
    headers = [normalize_key(value) for value in rows[best_index]]
    records = []
    for values in rows[best_index + 1:]:
        record = {headers[index]: values[index].strip() if index < len(values) and isinstance(values[index], str) else (values[index] if index < len(values) else "") for index in range(len(headers)) if headers[index]}
        if any(value not in (None, "") for value in record.values()):
            records.append(record)
    return records


def canonical_case(row, prefix):
    case_id = normalize_id(pick(row, "id", "case id", "case_id", "test case id", "test_case_id", "test id", "test_id", "step id", "step_id", "activity id", "number"), prefix)
    if not case_id:
        return None
    return {
        "id": case_id,
        "plan_id": normalize_plan(pick(row, "plan id", "plan_id", "plan", "tp", "test plan id")),
        "title": str(pick(row, "title", "case title", "test case title", "test case", "name", "step", "test step", "description")).strip(),
        "priority": str(pick(row, "priority", "prio") or "P1").strip().upper(),
        "raw": row,
    }


def canonical_user(row):
    username = str(pick(row, "username", "login", "account", "account name", "user id", "user name")).strip().lower()
    if not username:
        return None
    role_value = pick(row, "user type", "user_type", "profile", "role")
    capabilities = {}
    aliases = {
        "can_time_report": ("can_time_report", "time reporting", "time_report", "can_report_time"),
        "can_approve_time": ("can_approve_time", "approve time", "time approval", "can_approve"),
        "can_expenses": ("can_expenses", "expenses", "expense access"),
        "can_manage_contracts": ("can_manage_contracts", "manage contracts", "contract management"),
        "can_manage_customers": ("can_manage_customers", "manage customers", "customer management", "can_manage_programs"),
        "can_edit_work": ("can_edit_work", "edit work", "can edit", "work edit"),
    }
    for key in PERM_KEYS:
        value = parse_bool(pick(row, *aliases[key]))
        if value is not None:
            capabilities[key] = value
    return {
        "username": username,
        "name": str(pick(row, "full name", "display name", "name", "user name") or username).strip(),
        "password": str(pick(row, "password", "pwd", "initial password")),
        "user_type": normalize_role(role_value),
        "email": str(pick(row, "email", "email address")).strip(),
        "phone": str(pick(row, "phone", "telephone")).strip(),
        "project_id": str(pick(row, "project id", "project_id")).strip(),
        "skills": str(pick(row, "skills", "skill")).strip(),
        "labels": str(pick(row, "labels", "label")).strip(),
        "capabilities": capabilities,
        "enabled": parse_bool(pick(row, "enabled", "active")) is not False,
        "raw": row,
    }


def fallback_users():
    defaults = {
        "admin": (1, 1, 1, 1, 1, 1),
        "program_manager": (1, 1, 1, 1, 1, 1),
        "consultant": (1, 0, 1, 0, 0, 1),
        "client_stakeholder": (0, 1, 0, 0, 0, 0),
        "viewer": (0, 0, 0, 0, 0, 0),
    }
    rows = [
        ("areinhart", "A. Reinhart", "admin"),
        ("mokafor", "M. Okafor", "consultant"),
        ("qa_admin", "QA Admin", "admin"),
        ("qa_pm", "QA Program Manager", "program_manager"),
        ("qa_consultant", "QA Consultant", "consultant"),
        ("qa_client", "QA Client", "client_stakeholder"),
        ("qa_viewer", "QA Viewer", "viewer"),
    ]
    users = []
    for username, name, user_type in rows:
        users.append({"username": username, "name": name, "password": FALLBACK_PASSWORD, "user_type": user_type, "email": "", "phone": "", "project_id": "", "skills": "", "labels": "program management,psg" if username == "areinhart" else "", "capabilities": dict(zip(PERM_KEYS, defaults[user_type])), "enabled": True, "raw": {}})
    return users


def fallback_specs():
    specs = []
    for number in range(1, 31):
        case_id = f"BE-{number:03d}"
        specs.append(CaseSpec(case_id, BE_PLAN[case_id], BE_TITLES[case_id], "P0" if case_id in P0_IDS else "P1"))
    for workflow, titles in DEEP_TITLES.items():
        for index, title in enumerate(titles, 1):
            case_id = f"{workflow}-{index:02d}"
            specs.append(CaseSpec(case_id, WORKFLOW_PLANS[workflow], title, "P0" if case_id in P0_IDS else "P1", workflow))
    plan_order = {plan: index for index, plan in enumerate(PLAN_TITLES)}
    return sorted(specs, key=lambda spec: (plan_order[spec.plan_id], 0 if spec.id.startswith("BE-") else 1, spec.id))


def frontend_check(record):
    if not record:
        return ""
    raw = record.get("raw", {})
    value = pick(raw, "check", "ui check", "test step", "step", "procedure", "action", "title", "case title", "test case", "name", "description")
    return re.sub(r"\s+", " ", str(value or record.get("title", ""))).strip()


def fallback_frontend_specs():
    return [CaseSpec(case_id, FE_PLAN[case_id], title, "P0" if case_id in FE_P0_IDS else "P1", "FE", False, FE_CHECKS.get(case_id, title)) for case_id, title in FE_TITLES.items()]


def ui_enabled(args):
    return not args.backend_only and not args.plan and not args.workflow


def frontend_error_result(spec, reason, automated_status="BLOCKED"):
    check = spec.check or spec.title or spec.id
    manual = spec.id in FE_MANUAL_IDS
    status = "FAIL" if automated_status == "FAIL" else "MANUAL_SPOTCHECK" if manual else automated_status
    suffix = f" MANUAL_SPOTCHECK: {check}" if manual else ""
    return {"id": spec.id, "plan_id": spec.plan_id, "priority": spec.priority, "status": status, "duration_ms": 0.0, "detail": f"{reason}{suffix}"}


def frontend_error_results(registry, reason, automated_status="BLOCKED"):
    return [frontend_error_result(spec, reason, automated_status) for spec in registry.frontend_specs]


def workbook_candidates(explicit):
    if explicit:
        return [Path(explicit).expanduser()]
    home = Path.home()
    names = ("The Hub — Nightly Test Plans & Cases.xlsx", "TheHub_Nightly_Test_Plans_and_Cases.xlsx")
    candidates = []
    for name in names:
        candidates.append(home / "storage" / "shared" / "Download" / "thehub" / "Nightly_Test_Runs" / name)
    for name in names:
        candidates.append(home / "storage" / "shared" / "Download" / "thehub" / name)
    for name in names:
        candidates.append(Path("/sdcard/Download/thehub/Nightly_Test_Runs") / name)
    for name in names:
        candidates.append(Path("/sdcard/Download/thehub") / name)
    return candidates


def resolve_workbook(explicit=None):
    candidates = workbook_candidates(explicit)
    for candidate in candidates:
        if candidate.is_file():
            return candidate
    if explicit:
        raise WorkbookError(f"Explicit workbook not found: {candidates[0]}")
    return None


def load_workbook(path=None):
    resolved = resolve_workbook(path)
    if not resolved:
        return WorkbookData(users=fallback_users(), plans=dict(PLAN_TITLES), sheets={name: [] for name in REQUIRED_SHEETS})
    raw_sheets = read_xlsx(resolved)
    by_normalized_name = {normalize_text(name): name for name in raw_sheets}
    missing = [name for name in REQUIRED_SHEETS if normalize_text(name) not in by_normalized_name]
    if missing:
        raise WorkbookError("Workbook is missing required tabs: " + ", ".join(missing))
    records = {name: sheet_records(raw_sheets[by_normalized_name[normalize_text(name)]]) for name in REQUIRED_SHEETS}
    data = WorkbookData(loaded=True, path=str(resolved), sheets={name: records[name] for name in REQUIRED_SHEETS})
    for row in records["Test Plans"]:
        plan_id = normalize_plan(pick(row, "id", "plan id", "plan_id", "plan", "tp"))
        if plan_id:
            data.plans[plan_id] = str(pick(row, "title", "plan title", "name", "description") or PLAN_TITLES.get(plan_id, plan_id)).strip()
    for row in records["Test Users"]:
        user = canonical_user(row)
        if user and user["enabled"]:
            data.users.append(user)
    case_rows = [(row, "BE") for row in records["Backend Test Cases"]]
    for workflow, sheet in WORKFLOW_SHEETS.items():
        case_rows.extend((row, workflow) for row in records[sheet])
    for row, prefix in case_rows:
        case = canonical_case(row, prefix)
        if case:
            data.cases[case["id"]] = case
    for row in records["Frontend Test Cases"]:
        case = canonical_case(row, "FE")
        if case:
            data.frontend.append(case)
            raw = case["raw"]
            flag = any(parse_bool(pick(raw, alias)) is True for alias in ("manual blocker", "manual_blocker", "blocker", "is blocker"))
            status = normalize_text(pick(raw, "manual status", "execution status", "status", "result"))
            if flag or "blocked" in status or "blocker" in status or ("manual" in status and "pass" not in status):
                data.manual_blockers.append(case)
    return data


class CaseRegistry:
    def __init__(self, data):
        self.data = data
        self.specs = []
        for fallback in fallback_specs():
            record = data.cases.get(fallback.id)
            if data.loaded:
                self.specs.append(CaseSpec(fallback.id, record["plan_id"] if record and record["plan_id"] else fallback.plan_id, record["title"] if record else "", record["priority"] if record and re.match(r"^P[0-3]$", record["priority"]) else "P1", fallback.workflow, record is None))
            else:
                self.specs.append(fallback)
        frontend_records = {case["id"]: case for case in data.frontend}
        self.frontend_specs = []
        for fallback in fallback_frontend_specs():
            record = frontend_records.get(fallback.id)
            if data.loaded:
                self.frontend_specs.append(CaseSpec(fallback.id, record["plan_id"] if record and record["plan_id"] else fallback.plan_id, record["title"] if record else "", record["priority"] if record and re.match(r"^P[0-3]$", record["priority"]) else "P1", "FE", record is None, frontend_check(record) if record else ""))
            else:
                self.frontend_specs.append(fallback)
        self.plan_titles = dict(PLAN_TITLES)
        self.plan_titles.update(data.plans)

    def select(self, plan=None, workflow=None, backend_only=False):
        selected = []
        for spec in self.specs:
            if backend_only and not spec.id.startswith("BE-"):
                continue
            if workflow and spec.workflow != workflow:
                continue
            if plan and spec.plan_id != plan:
                continue
            selected.append(spec)
        return selected

    def frontend_metadata(self):
        return [{"id": spec.id, "plan_id": spec.plan_id, "priority": spec.priority, "title": spec.title, "check": spec.check or spec.title, "missing": spec.missing, "manual": spec.id in FE_MANUAL_IDS} for spec in self.frontend_specs]


@dataclass
class Response:
    status: int
    data: object
    headers: dict
    raw: str


class NightlyAgent:
    def __init__(self, registry, args):
        self.registry = registry
        self.args = args
        self.base = f"http://127.0.0.1:{args.port}"
        self.temp_dir = None
        self.db_path = None
        self.export_dir = None
        self.log_path = None
        self.process = None
        self.log_handle = None
        self.tokens = {}
        self.users = {}
        self.state = {}
        self.global_error = ""
        self.ui_mode = "NOT_RUN"
        self.ui_view_checks = []
        self.ui_static_checks = []
        self.ui_guard_results_path = ""
        self.started_at = datetime.now(timezone.utc)

    def unique(self, prefix):
        return f"{prefix}-{uuid.uuid4().hex[:8].upper()}"

    def api(self, method, path, token=None, body=None):
        headers = {"Accept": "application/json"}
        data = None
        if body is not None:
            data = json.dumps(body).encode("utf-8")
            headers["Content-Type"] = "application/json"
        if token:
            headers["X-Auth-Token"] = token
        request = urllib.request.Request(self.base + path, data=data, headers=headers, method=method)
        try:
            with urllib.request.urlopen(request, timeout=20) as response:
                raw = response.read().decode("utf-8", "replace")
                status = response.status
                response_headers = dict(response.headers)
        except urllib.error.HTTPError as exc:
            raw = exc.read().decode("utf-8", "replace")
            status = exc.code
            response_headers = dict(exc.headers)
        except (urllib.error.URLError, TimeoutError, OSError) as exc:
            raise TransportError(f"{method} {path}: {exc}") from exc
        try:
            payload = json.loads(raw) if raw else None
        except json.JSONDecodeError:
            payload = raw
        return Response(status, payload, response_headers, raw)

    def safe_payload(self, payload):
        if isinstance(payload, dict):
            redacted = {}
            for key, value in payload.items():
                normalized = normalize_key(key)
                sensitive = normalized in ("content_base64", "attachment_data") or any(word in normalized for word in ("token", "password", "api_key", "secret"))
                redacted[key] = "[redacted]" if sensitive else self.safe_payload(value)
            return redacted
        if isinstance(payload, list):
            return [self.safe_payload(value) for value in payload]
        return payload

    def expect(self, response, status, label):
        if response.status != status:
            detail = json.dumps(self.safe_payload(response.data), ensure_ascii=False)[:500]
            raise CaseFailure(f"{label}: expected HTTP {status}, got {response.status}: {detail}")
        return response.data

    def require(self, condition, message):
        if not condition:
            raise CaseFailure(message)

    def db_rows(self, sql, args=()):
        connection = sqlite3.connect(self.db_path)
        connection.row_factory = sqlite3.Row
        try:
            return [dict(row) for row in connection.execute(sql, args).fetchall()]
        finally:
            connection.close()

    def db_one(self, sql, args=()):
        rows = self.db_rows(sql, args)
        return rows[0] if rows else None

    def start_server(self):
        env = dict(os.environ)
        env.update({"PORT": str(self.args.port), "HUB_DB_PATH": self.db_path, "HUB_EXPORT_DIR": self.export_dir, "HUB_PUBLIC_BASE_URL": self.base, "PYTHONDONTWRITEBYTECODE": "1"})
        bootstrap = self.users.get("areinhart", {}).get("password") or env.get("HUB_BOOTSTRAP_PASSWORD") or FALLBACK_PASSWORD
        env["HUB_BOOTSTRAP_PASSWORD"] = bootstrap
        self.log_handle = open(self.log_path, "a", encoding="utf-8")
        self.process = subprocess.Popen([sys.executable, str(ROOT / "app" / "server.py")], cwd=ROOT / "app", env=env, stdout=self.log_handle, stderr=subprocess.STDOUT)
        deadline = time.monotonic() + 15
        while time.monotonic() < deadline:
            if self.process.poll() is not None:
                raise PrerequisiteError(f"Server exited during startup; see {self.log_path}")
            try:
                response = self.api("GET", "/api/version")
                if response.status == 200:
                    return
            except TransportError:
                pass
            time.sleep(0.1)
        raise PrerequisiteError(f"Server did not become ready within 15s on port {self.args.port}")

    def stop_server(self):
        if self.process and self.process.poll() is None:
            self.process.terminate()
            try:
                self.process.wait(timeout=10)
            except subprocess.TimeoutExpired:
                self.process.kill()
                self.process.wait(timeout=5)
        self.process = None
        if self.log_handle:
            self.log_handle.close()
            self.log_handle = None

    def restart_server(self):
        self.stop_server()
        self.start_server()
        self.acquire_tokens()

    def set_password(self, username, password):
        salt = secrets.token_hex(16)
        digest = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), bytes.fromhex(salt), 210000).hex()
        stored = f"pbkdf2${salt}${digest}"
        connection = sqlite3.connect(self.db_path)
        try:
            connection.execute("UPDATE users SET password=? WHERE username=?", (stored, username))
            connection.commit()
        finally:
            connection.close()

    def login(self, user):
        response = self.api("POST", "/api/login", body={"username": user["username"], "password": user["password"]})
        payload = self.expect(response, 200, f"Login for {user['username']}")
        token = payload.get("token") if isinstance(payload, dict) else ""
        self.require(bool(token), f"Login for {user['username']} returned no session")
        self.tokens[user["username"]] = token

    def acquire_tokens(self):
        self.tokens = {}
        for username in self.required_usernames():
            self.login(self.users[username])

    def required_usernames(self):
        return ("areinhart", "mokafor", "qa_admin", "qa_pm", "qa_consultant", "qa_client", "qa_viewer")

    def provision_users(self):
        planned = {user["username"]: user for user in self.registry.data.users if user["enabled"]}
        missing = [username for username in self.required_usernames() if username not in planned]
        if missing:
            raise WorkbookError("Test Users is missing required users: " + ", ".join(missing))
        for username in self.required_usernames():
            user = planned[username]
            if not user["password"]:
                raise WorkbookError(f"Test Users has no password for {username}")
            if user["user_type"] not in USER_TYPES:
                raise WorkbookError(f"Test Users has invalid user_type for {username}: {user['user_type']}")
            absent = [key for key in PERM_KEYS if key not in user["capabilities"]]
            if absent:
                raise WorkbookError(f"Test Users has no exact capability flags for {username}: {', '.join(absent)}")
        self.users = planned
        for username, user in planned.items():
            if self.db_one("SELECT username FROM users WHERE username=?", (username,)):
                self.set_password(username, user["password"])
        self.login(planned["areinhart"])
        admin_token = self.tokens["areinhart"]
        for username, user in planned.items():
            payload = {key: user.get(key, "") for key in ("name", "email", "phone", "project_id", "skills", "labels", "user_type")}
            payload.update(user["capabilities"])
            if self.db_one("SELECT username FROM users WHERE username=?", (username,)):
                payload["username"] = username
                self.expect(self.api("POST", "/api/users/update", admin_token, payload), 200, f"Update predefined user {username}")
                self.set_password(username, user["password"])
            else:
                payload.update({"username": username, "password": user["password"]})
                self.expect(self.api("POST", "/api/users/add", admin_token, payload), 200, f"Provision predefined user {username}")
        self.acquire_tokens()
        self.verify_provisioned_flags()

    def verify_provisioned_flags(self):
        rows = self.db_rows("SELECT username, user_type, can_time_report, can_approve_time, can_expenses, can_manage_contracts, can_manage_customers, can_edit_work FROM users")
        by_username = {row["username"]: row for row in rows}
        for username, user in self.users.items():
            row = by_username.get(username)
            self.require(row is not None, f"Provisioned user missing: {username}")
            self.require(row["user_type"] == user["user_type"], f"User type mismatch for {username}")
            for key in PERM_KEYS:
                self.require(bool(row[key]) == bool(user["capabilities"][key]), f"Capability {key} mismatch for {username}")

    def token(self, role):
        usernames = {"admin": "areinhart", "qa_admin": "qa_admin", "pm": "qa_pm", "consultant": "qa_consultant", "client": "qa_client", "viewer": "qa_viewer", "mokafor": "mokafor"}
        return self.tokens[usernames[role]]

    def username(self, role):
        return {"admin": "areinhart", "qa_admin": "qa_admin", "pm": "qa_pm", "consultant": "qa_consultant", "client": "qa_client", "viewer": "qa_viewer", "mokafor": "mokafor"}[role]

    def load_ui_guard_results(self, path):
        payload = json.loads(Path(path).read_text(encoding="utf-8"))
        checks = payload.get("checks") if isinstance(payload, dict) else None
        self.require(isinstance(checks, list) and checks, "Static UI governance returned no check results")
        for check in checks:
            self.require(isinstance(check, dict) and all(key in check for key in ("id", "name", "status", "detail")), "Static UI governance returned an incomplete check")
            self.require(check["status"] in ("PASS", "FAIL"), f"Invalid static UI status for {check.get('id')}")
        self.ui_static_checks = checks
        self.ui_guard_results_path = str(path)
        return checks

    def run_ui_guard(self):
        if not self.ui_static_checks:
            external = os.environ.get("HUB_NIGHTLY_UI_GUARD_RESULTS", "")
            if external:
                self.load_ui_guard_results(external)
            else:
                results_path = self.temp_dir / "ui-guard.json"
                completed = subprocess.run(
                    [sys.executable, str(ROOT / "scripts" / "check_ui_rules.py"), "--json", str(results_path)],
                    cwd=ROOT,
                    env={**os.environ, "PYTHONDONTWRITEBYTECODE": "1"},
                    stdout=subprocess.PIPE,
                    stderr=subprocess.STDOUT,
                    text=True,
                    timeout=300,
                    check=False,
                )
                if completed.stdout:
                    print(completed.stdout, end="" if completed.stdout.endswith("\n") else "\n", flush=True)
                if results_path.is_file():
                    self.load_ui_guard_results(results_path)
                if completed.returncode != 0:
                    reason = "Static UI governance/typecheck/build gate failed"
                    self.global_error = reason
                    self.ui_mode = "STATIC_API_GUARD_FAILED"
                    return frontend_error_results(self.registry, reason, "FAIL")
        failures = [check for check in self.ui_static_checks if check["status"] != "PASS"]
        if failures:
            reason = "Static UI governance/typecheck/build gate failed: " + ", ".join(check["id"] for check in failures)
            self.global_error = reason
            self.ui_mode = "STATIC_API_GUARD_FAILED"
            return frontend_error_results(self.registry, reason, "FAIL")
        return None

    def run_ui_checks(self):
        if not ui_enabled(self.args):
            return []
        credentials_path = None
        try:
            guard_failure = self.run_ui_guard()
            if guard_failure is not None:
                return guard_failure
            node = shutil.which("node")
            if not node:
                reason = "Node.js is unavailable; automated static/API FE contracts did not run"
                self.global_error = reason
                self.ui_mode = "STATIC_API_RUNNER_ERROR"
                return frontend_error_results(self.registry, reason)
            credentials_path = self.temp_dir / "ui-credentials.json"
            checks_path = self.temp_dir / "ui-checks.json"
            results_path = self.temp_dir / "ui-results.json"
            credentials = {"users": [{key: self.users[username].get(key, "") for key in ("username", "password", "name", "user_type")} for username in self.required_usernames()]}
            credentials_path.write_text(json.dumps(credentials), encoding="utf-8")
            credentials_path.chmod(0o600)
            checks_path.write_text(json.dumps(self.registry.frontend_metadata(), ensure_ascii=False), encoding="utf-8")
            env = dict(os.environ)
            env.update({"HUB_BASE_URL": self.base, "HUB_NIGHTLY_CREDENTIALS": str(credentials_path), "HUB_NIGHTLY_FE_CHECKS": str(checks_path), "HUB_NIGHTLY_UI_RESULTS": str(results_path), "HUB_NIGHTLY_UI_GUARD_RESULTS": self.ui_guard_results_path, "PYTHONDONTWRITEBYTECODE": "1"})
            process = subprocess.Popen([node, str(ROOT / "scripts" / "nightly_ui_checks.mjs")], cwd=ROOT, env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, start_new_session=True)
            try:
                output, _ = process.communicate(timeout=300)
            except subprocess.TimeoutExpired:
                os.killpg(process.pid, signal.SIGTERM)
                try:
                    output, _ = process.communicate(timeout=10)
                except subprocess.TimeoutExpired:
                    os.killpg(process.pid, signal.SIGKILL)
                    output, _ = process.communicate()
                raise PrerequisiteError("UI runner exceeded 300s and was terminated")
            if output:
                print(output, end="" if output.endswith("\n") else "\n", flush=True)
            if not results_path.is_file():
                raise PrerequisiteError(f"UI runner returned {process.returncode} without a result file: {output[-800:]}")
            payload = json.loads(results_path.read_text(encoding="utf-8"))
            results = payload.get("results") if isinstance(payload, dict) else None
            expected_ids = {spec.id for spec in self.registry.frontend_specs}
            self.require(isinstance(results, list) and len(results) == len(expected_ids) and {result.get("id") for result in results} == expected_ids, "UI runner returned an incomplete FE result set")
            for result in results:
                self.require(result.get("status") in ("PASS", "FAIL", "BLOCKED", "MANUAL_SPOTCHECK") and isinstance(result.get("detail"), str), f"Invalid UI result for {result.get('id')}")
                self.require(all(key in result for key in ("id", "plan_id", "priority", "status", "duration_ms", "detail")), f"Incomplete UI result for {result.get('id')}")
            self.ui_mode = str(payload.get("mode", "UNKNOWN"))
            self.ui_view_checks = payload.get("view_checks") or []
            self.ui_static_checks = payload.get("static_checks") or self.ui_static_checks
            if payload.get("fatal"):
                self.global_error = f"UI runner: {payload['fatal']}"
            return results
        except Exception as exc:
            self.ui_mode = "STATIC_API_RUNNER_ERROR"
            self.global_error = f"UI runner: {type(exc).__name__}: {exc}"
            return frontend_error_results(self.registry, self.global_error)
        finally:
            if credentials_path and credentials_path.exists():
                credentials_path.unlink()

    def run(self, specs):
        results = []
        try:
            self.temp_dir = Path(tempfile.mkdtemp(prefix="thehub-nightly-"))
            external_guard = os.environ.get("HUB_NIGHTLY_UI_GUARD_RESULTS", "")
            if external_guard:
                self.load_ui_guard_results(external_guard)
            self.db_path = str(self.temp_dir / "nightly.db")
            self.export_dir = str(self.temp_dir / "exports")
            self.log_path = str(self.temp_dir / "server.log")
            os.makedirs(self.export_dir, exist_ok=True)
            self.start_server()
            self.provision_users()
            for spec in specs:
                started = time.perf_counter()
                if spec.missing:
                    status, detail = "BLOCKED", "Case definition is missing from the workbook"
                else:
                    try:
                        executor = getattr(self, "case_" + spec.id.lower().replace("-", "_"), None)
                        if not executor:
                            raise PrerequisiteError("Executor is not implemented")
                        detail = executor()
                        status = "PASS"
                    except CaseFailure as exc:
                        status, detail = "FAIL", str(exc)
                    except PrerequisiteError as exc:
                        status, detail = "BLOCKED", str(exc)
                    except Exception as exc:
                        status, detail = "FAIL", f"{type(exc).__name__}: {exc}"
                results.append({"id": spec.id, "plan_id": spec.plan_id, "priority": spec.priority, "status": status, "duration_ms": round((time.perf_counter() - started) * 1000, 1), "detail": detail})
                print(f"{status:7s} {spec.id} {spec.plan_id} {spec.priority} {detail}", flush=True)
            results.extend(self.run_ui_checks())
        except Exception as exc:
            self.global_error = f"{type(exc).__name__}: {exc}"
            for spec in specs:
                results.append({"id": spec.id, "plan_id": spec.plan_id, "priority": spec.priority, "status": "BLOCKED", "duration_ms": 0.0, "detail": self.global_error})
            if ui_enabled(self.args) and not any(result["id"].startswith("FE-") for result in results):
                self.ui_mode = "STATIC_API_RUNNER_ERROR"
                results.extend(frontend_error_results(self.registry, self.global_error))
        finally:
            self.stop_server()
            if self.temp_dir:
                shutil.rmtree(self.temp_dir, ignore_errors=True)
        return results

    contract_fields = ("name", "supplier_contract_id", "client_name", "supplier_entity", "start_date", "end_date", "currency", "total_budget", "opening_remaining_budget", "default_hourly_rate", "default_task_label", "default_period_hours", "overtime_rate", "standby_rate", "travel_rate", "worker_name", "worker_email", "worker_phone", "worker_color", "client_contact_name", "client_contact_email", "client_contact_phone", "client_contact_color", "supplier_contact_name", "supplier_contact_email", "supplier_contact_phone", "supplier_contact_color", "time_reporter_name", "time_reporter_email", "time_reporter_phone", "time_reporter_color", "time_reporter_same_as_worker", "notice_text", "allow_pdf_attachment", "status", "is_default", "customer_id", "billing_email")

    def create_program(self, prefix, projects=None):
        cache = self.state.setdefault("programs", {})
        if prefix in cache:
            return cache[prefix]
        name = self.unique(prefix)
        program = self.expect(self.api("POST", "/api/programs/add", self.token("admin"), {"name": name}), 200, "Create program")
        program_id = program["id"]
        project_specs = projects if projects is not None else [{"name": self.unique(prefix + "-Project"), "project_type": "rollout"}]
        project_ids = []
        for project_spec in project_specs:
            payload = {"name": project_spec["name"], "program_id": program_id, "project_type": project_spec.get("project_type", "rollout"), "start_date": project_spec.get("start_date", f"{date.today().year}-01-01"), "end_date": project_spec.get("end_date", f"{date.today().year}-12-31"), "status": "active"}
            project = self.expect(self.api("POST", "/api/program/projects/add", self.token("admin"), payload), 200, "Create program project")
            project_ids.append(project["id"])
        if project_ids:
            self.expect(self.api("POST", "/api/programs/projects", self.token("admin"), {"program_id": program_id, "project_ids": project_ids}), 200, "Map program projects")
        result = {"id": program_id, "name": name, "project_ids": project_ids}
        cache[prefix] = result
        return result

    def add_project(self, program_id, prefix, project_type="cell", start_date=None, end_date=None):
        payload = {"name": self.unique(prefix), "program_id": program_id, "project_type": project_type, "start_date": start_date or f"{date.today().year}-01-01", "end_date": end_date or f"{date.today().year}-12-31", "status": "active"}
        project = self.expect(self.api("POST", "/api/program/projects/add", self.token("admin"), payload), 200, "Add mapped project")
        self.expect(self.api("POST", "/api/programs/projects", self.token("admin"), {"program_id": program_id, "project_ids": [project["id"]]}), 200, "Map added project")
        return project["id"]

    def create_customer(self, prefix):
        name = self.unique(prefix)
        payload = {"name": name, "code": re.sub(r"[^A-Z0-9]", "", name.upper())[-12:]}
        customer = self.expect(self.api("POST", "/api/customers", self.token("admin"), payload), 200, "Create customer")
        return {"id": customer["id"], "name": name, "code": payload["code"]}

    def link_contract(self, contract_id, program_id="PRG-01"):
        existing = self.db_rows("SELECT contract_id FROM program_contracts WHERE program_id=? ORDER BY contract_id", (program_id,))
        links = [[row["contract_id"], False] for row in existing if row["contract_id"] != contract_id] + [[contract_id, True]]
        self.expect(self.api("POST", "/api/programs/contracts", self.token("admin"), {"program_id": program_id, "contracts": links}), 200, "Link primary contract")
        row = self.db_one("SELECT is_primary FROM program_contracts WHERE program_id=? AND contract_id=?", (program_id, contract_id))
        self.require(row and row["is_primary"] == 1, "Contract is not the primary program contract")

    def create_contract(self, prefix, customer=None, rate=1200, link=True):
        customer = customer or self.create_customer(prefix + "-Customer")
        name = self.unique(prefix + "-Contract")
        payload = {key: "" for key in self.contract_fields}
        payload.update({"name": name, "client_name": customer["name"], "customer_id": customer["id"], "supplier_entity": "Nightly Supplier", "currency": "SEK", "total_budget": 1000000, "default_hourly_rate": rate, "overtime_rate": rate * 1.5, "default_period_hours": 203, "default_task_label": "Nightly work", "billing_email": "billing@example.com", "status": "active", "is_default": 0, "allow_pdf_attachment": 1})
        contract = self.expect(self.api("POST", "/api/contracts", self.token("admin"), payload), 200, "Create contract")
        if link:
            self.link_contract(contract["id"])
        return {"id": contract["id"], "name": name, "customer": customer, "rate": rate}

    def update_contract(self, contract_id, **changes):
        contracts = self.expect(self.api("GET", "/api/contracts", self.token("admin")), 200, "Read contract for update")
        row = next((item for item in contracts if item["id"] == contract_id), None)
        self.require(row is not None, f"Contract not found: {contract_id}")
        payload = {key: row.get(key) for key in self.contract_fields}
        payload.update(changes)
        payload["id"] = contract_id
        self.expect(self.api("POST", "/api/contracts", self.token("admin"), payload), 200, "Update contract")
        updated = self.expect(self.api("GET", "/api/contracts", self.token("admin")), 200, "Read updated contract")
        return next(item for item in updated if item["id"] == contract_id)

    def shift_month(self, period, offset):
        year, month = int(period[:4]), int(period[5:7])
        value = year * 12 + month - 1 + offset
        return f"{value // 12:04d}-{value % 12 + 1:02d}"

    def log_time(self, period, hours, day, rate_type="standard", project_id="PRJ-R1", task_label="Nightly work", role=None):
        role = role or period["role"]
        week = (date.fromisoformat(day) - timedelta(days=date.fromisoformat(day).weekday())).isoformat()
        payload = {"owner": self.username(period["role"]), "hours": hours, "week": week, "day": day, "project_id": project_id, "time_report_id": period["id"], "rate_type": rate_type, "task_label": task_label, "note": "Nightly automated entry", "deliverable_id": ""}
        response = self.expect(self.api("POST", "/api/timereport/add", self.token(role), payload), 200, "Log time entry")
        return response["id"]

    def transition_period(self, period, new_status, role=None):
        role = role or ("pm" if new_status == "approved" else "admin" if new_status in ("invoiced", "paid", "draft") else period["role"])
        self.expect(self.api("POST", "/api/timereports/status", self.token(role), {"id": period["id"], "status": new_status}), 200, f"Move period to {new_status}")
        period["status"] = new_status

    def create_period(self, contract, period, role="consultant", hours=0, project_id="", status="draft"):
        year, month = int(period[:4]), int(period[5:7])
        start = f"{period}-01"
        end = f"{period}-{calendar.monthrange(year, month)[1]:02d}"
        payload = {"program_id": "PRG-01", "contract_id": contract["id"], "period": period, "period_start": start, "period_end": end}
        if project_id:
            payload["project_id"] = project_id
        created = self.expect(self.api("POST", "/api/timereports/add", self.token(role), payload), 200, "Create time period")
        result = {"id": created["id"], "version": created.get("version", 1), "payload": payload, "contract": contract, "period": period, "role": role, "status": "draft"}
        if hours:
            self.log_time(result, hours, f"{period}-15")
        if status in ("submitted", "approved", "invoiced", "paid"):
            self.transition_period(result, "submitted")
        if status in ("approved", "invoiced", "paid"):
            self.transition_period(result, "approved")
        if status in ("invoiced", "paid"):
            self.transition_period(result, "invoiced")
        if status == "paid":
            self.transition_period(result, "paid")
        return result

    def period_detail(self, period, role=None):
        return self.expect(self.api("GET", f"/api/timereport/{period['id']}/detail", self.token(role or period["role"])), 200, "Read period detail")

    def restart_and_verify(self, period):
        columns = {row["name"] for row in self.db_rows("PRAGMA table_info(time_entries)")}
        self.require({"time_report_id", "rate_type", "task_label"} <= columns, "Required time-entry columns are missing before restart")
        before = self.db_rows("SELECT id, time_report_id, rate_type, task_label FROM time_entries WHERE time_report_id=? ORDER BY id", (period["id"],))
        self.require(before, "No linked time entries found before restart")
        self.restart_server()
        after_columns = {row["name"] for row in self.db_rows("PRAGMA table_info(time_entries)")}
        after = self.db_rows("SELECT id, time_report_id, rate_type, task_label FROM time_entries WHERE time_report_id=? ORDER BY id", (period["id"],))
        self.require({"time_report_id", "rate_type", "task_label"} <= after_columns, "Required time-entry columns did not survive restart")
        self.require(after == before, "Time-entry linkage or rate metadata changed across restart")
        return f"Same-DB restart preserved {len(after)} entries with time_report_id, rate_type, and task_label intact"

    def create_roadmap(self, prefix):
        cache = self.state.setdefault("roadmaps", {})
        if prefix in cache:
            return cache[prefix]
        projects = [{"name": self.unique(prefix + "-Rollout"), "project_type": "rollout", "start_date": "2025-02-01", "end_date": "2025-11-30"}, {"name": self.unique(prefix + "-Data"), "project_type": "cell", "start_date": "2025-03-01", "end_date": "2025-10-31"}]
        program = self.create_program(prefix, projects)
        self.expect(self.api("POST", "/api/roadmap/settings", self.token("admin"), {"program_id": program["id"], "start_year": 2025, "length_years": 6, "snap_unit": "month"}), 200, "Configure roadmap years")
        roadmap = self.expect(self.api("GET", f"/api/roadmap?program_id={program['id']}", self.token("admin")), 200, "Load auto-seeded roadmap")
        self.require(roadmap["settings"]["end_year"] == 2030, "Six-year roadmap does not end in 2030")
        self.require(len(roadmap["tracks"]) == 5 and len(roadmap["releases"]) == 5, "Roadmap tracks/releases were not auto-seeded")
        types = {item["item_type"] for item in roadmap["items"]}
        self.require({"wave", "project", "milestone", "go_live"} <= types, f"Roadmap auto-seed item types incomplete: {sorted(types)}")
        result = {"program": program, "roadmap": roadmap, "track_id": roadmap["tracks"][0]["id"]}
        cache[prefix] = result
        return result

    def create_status_fixture(self, prefix):
        program = self.create_program(prefix)
        project_id = program["project_ids"][0]
        previous = self.expect(self.api("POST", "/api/status-reports/create", self.token("consultant"), {"project_id": project_id, "iso_year": 2020, "iso_week": 53, "lead_username": "areinhart"}), 200, "Create previous status report")
        self.expect(self.api("POST", "/api/status-reports/update", self.token("consultant"), {"id": previous["id"], "summary": "Nightly copied summary", "previewed_activities": ["Copied activity"], "results_achieved": ["Copied result"], "lead_username": "mokafor"}), 200, "Update previous status report")
        previous_detail = self.expect(self.api("GET", f"/api/status-reports/{previous['id']}", self.token("consultant")), 200, "Read previous status report")
        self.require(previous_detail.get("lead_name") == self.users["mokafor"]["name"], "lead_name did not synchronize with lead_username")
        current = self.expect(self.api("POST", "/api/status-reports/create", self.token("consultant"), {"project_id": project_id, "iso_year": 2021, "iso_week": 1}), 200, "Create copied status report")
        self.require(current.get("copied_from") == previous["id"], "Status Report did not copy the prior ISO week")
        detail = self.expect(self.api("GET", f"/api/status-reports/{current['id']}", self.token("consultant")), 200, "Read copied status report")
        self.require(detail.get("summary") == "Nightly copied summary" and detail.get("lead_username") == "mokafor" and detail.get("lead_name") == self.users["mokafor"]["name"], "Copied Status Report content or lead identity mismatch")
        return {"program": program, "project_id": project_id, "previous": previous, "current": current, "detail": detail}

    def case_be_001(self):
        for path in ("/api/users", "/api/timereports", "/api/program-dashboard", "/api/roadmap", "/api/app-store"):
            self.expect(self.api("GET", path), 401, f"Unauthenticated {path}")
        return "Five unauthenticated GET contracts returned 401"

    def case_be_002(self):
        username = "qa_case_" + uuid.uuid4().hex[:10]
        password = secrets.token_urlsafe(14)
        payload = {"username": username, "name": "Nightly Case User", "password": password, "user_type": "consultant"}
        self.expect(self.api("POST", "/api/users/add", self.token("admin"), payload), 200, "Admin user creation")
        payload["username"] = "qa_denied_" + uuid.uuid4().hex[:10]
        self.expect(self.api("POST", "/api/users/add", self.token("consultant"), payload), 403, "Non-admin user creation")
        row = self.db_one("SELECT password FROM users WHERE username=?", (username,))
        self.require(row and row["password"].startswith("pbkdf2$"), "Password is not PBKDF2 formatted")
        _, salt, expected = row["password"].split("$")
        actual = hashlib.pbkdf2_hmac("sha256", password.encode(), bytes.fromhex(salt), 210000).hex()
        self.require(hmac.compare_digest(actual, expected), "PBKDF2 hash does not verify")
        users = self.expect(self.api("GET", "/api/users", self.token("admin")), 200, "List users")
        self.require(all("password" not in user for user in users), "Password field leaked in /api/users")
        return "Admin 200/non-admin 403, PBKDF2 verified, and no password field serialized"

    def case_be_003(self):
        username = "qa_psg_" + uuid.uuid4().hex[:10]
        password = secrets.token_urlsafe(14)
        self.expect(self.api("POST", "/api/users/add", self.token("admin"), {"username": username, "name": "Nightly PSG User", "password": password, "user_type": "consultant", "labels": "program management,psg"}), 200, "Create PSG user")
        login = self.expect(self.api("POST", "/api/login", body={"username": username, "password": password}), 200, "PSG user login")
        me = self.expect(self.api("GET", "/api/me", login["token"]), 200, "Read PSG user")
        labels = {label.strip() for label in me.get("labels", "").split(",")}
        self.require({"program management", "psg"} <= labels, "PSG labels were not preserved")
        return "Created user retains both program management and psg labels"

    def case_be_004(self):
        me = self.expect(self.api("GET", "/api/me", self.token("client")), 200, "Read client capabilities")
        expected = self.users["qa_client"]["capabilities"]
        for key in PERM_KEYS:
            self.require(bool(me["permissions"][key]) == bool(expected[key]), f"Client capability mismatch: {key}")
        self.require(not me["permissions"]["can_time_report"] and not me["permissions"]["can_expenses"] and not me["permissions"]["can_edit_work"], "Client default restrictions are incorrect")
        menu = self.expect(self.api("GET", "/api/menu-config", self.token("client")), 200, "Read client menu")
        ids = {item["id"] for item in menu["sidebar_items"]}
        self.require(not {"time", "expenses", "app_store", "settings"} & ids, "Client menu exposes restricted entries")
        self.expect(self.api("GET", "/api/timereports", self.token("client")), 403, "Client Time Reporting read")
        return "Exact client capabilities, hidden menu entries, and Time Reporting 403 verified"

    def case_be_005(self):
        payload = {"username": "", "name": "Invalid User", "password": secrets.token_urlsafe(12), "user_type": "viewer"}
        self.expect(self.api("POST", "/api/users/add", self.token("admin"), payload), 400, "Empty username")
        payload.update({"username": "qa_viewer", "name": "Duplicate Viewer"})
        self.expect(self.api("POST", "/api/users/add", self.token("admin"), payload), 400, "Duplicate username")
        return "Empty and duplicate usernames both returned 400"

    def case_nu_01(self):
        self.expect(self.api("POST", "/api/users/update", self.token("consultant"), {"username": "qa_viewer", "role": "admin"}), 403, "Role escalation")
        self.expect(self.api("POST", "/api/users/update", self.token("consultant"), {"username": "qa_viewer", "user_type": "admin"}), 403, "User-type escalation")
        return "Role and user-type escalation both returned 403"

    def case_nu_02(self):
        rows = self.expect(self.api("GET", "/api/users", self.token("admin")), 200, "Read provisioned users")
        by_username = {row["username"]: row for row in rows}
        for username, user in self.users.items():
            row = by_username.get(username)
            self.require(row is not None and row["user_type"] == user["user_type"], f"Provisioned identity mismatch: {username}")
            for key in PERM_KEYS:
                self.require(bool(row[key]) == bool(user["capabilities"][key]), f"Provisioned capability mismatch: {username}/{key}")
        self.expect(self.api("POST", "/api/users/update", self.token("consultant"), {"username": "qa_consultant", "can_approve_time": 1}), 403, "Capability escalation")
        return f"Exact flags verified for {len(self.users)} workbook users; capability escalation returned 403"

    def case_nu_03(self):
        settings = self.expect(self.api("GET", "/api/settings", self.token("admin")), 200, "Read settings masking")
        rows = settings.get("program_settings", [])
        smtp = next((row for row in rows if row["key"] == "smtp_password"), None)
        self.require(smtp is not None and smtp["value"] in ("", "•" * 8), "smtp_password is not masked")
        sensitive = [row for row in rows if any(word in row["key"] for word in ("password", "token", "api_key", "secret"))]
        self.require(all(row["value"] in ("", "•" * 8) for row in sensitive), "A sensitive setting is unmasked")
        return "SMTP and all other sensitive settings remain masked"

    def case_nu_04(self):
        outbox = Path(self.export_dir) / "mail_outbox.log"
        offset = outbox.stat().st_size if outbox.exists() else 0
        response = self.expect(self.api("POST", "/api/forgot", body={"username": "mokafor"}), 200, "Request mokafor reset")
        unknown = self.expect(self.api("POST", "/api/forgot", body={"username": "missing-nightly-user"}), 200, "Request unknown reset")
        self.require(response == unknown and "If the account exists" in response.get("message", ""), "Forgot-response is not generic")
        with outbox.open("r", encoding="utf-8") as handle:
            handle.seek(offset)
            text = handle.read()
        matches = list(re.finditer(r"token=([0-9a-f]+)", text))
        self.require(matches, "Reset token was not written to the local outbox")
        self.state["reset"] = {"token": matches[-1].group(1), "old_password": self.users["mokafor"]["password"]}
        return "Generic forgot response and local reset-link generation verified without exposing the token"

    def case_nu_05(self):
        state = self.state.get("reset")
        self.require(state, "Reset fixture is unavailable")
        self.expect(self.api("POST", "/api/reset/validate", body={"token": state["token"]}), 200, "Validate reset token")
        new_password = secrets.token_urlsafe(18)
        self.expect(self.api("POST", "/api/reset", body={"token": state["token"], "password": new_password}), 200, "Set reset password")
        self.users["mokafor"]["password"] = new_password
        self.state["reset"]["new_password"] = new_password
        self.login(self.users["mokafor"])
        return "Reset validation, password update, and new mokafor login succeeded"

    def case_nu_06(self):
        state = self.state.get("reset")
        self.require(state and state.get("new_password"), "Completed reset fixture is unavailable")
        self.expect(self.api("POST", "/api/reset", body={"token": state["token"], "password": secrets.token_urlsafe(18)}), 400, "Reuse reset token")
        self.expect(self.api("POST", "/api/login", body={"username": "mokafor", "password": state["old_password"]}), 401, "Old password login")
        return "Reset-token reuse returned 400 and the old password returned 401"

    def case_nu_07(self):
        response = self.api("GET", "/")
        self.expect(response, 200, "Built index")
        cache = next((value for key, value in response.headers.items() if key.lower() == "cache-control"), "")
        self.require("no-store" in cache.lower() and '<div id="root"></div>' in response.raw, "Index no-store or built React root missing")
        return "Built index returned Cache-Control no-store"

    def case_nu_08(self):
        for username in self.required_usernames():
            me = self.expect(self.api("GET", "/api/me", self.tokens[username]), 200, f"Session for {username}")
            self.require(me["username"] == username and "password" not in me, f"Session identity mismatch for {username}")
        return "All seven predefined users acquired and used valid sessions"

    def case_be_006(self):
        contract = self.create_contract("BE006")
        customers = self.expect(self.api("GET", "/api/customers", self.token("admin")), 200, "Read linked customer")
        self.require(any(row["id"] == contract["customer"]["id"] for row in customers), "Customer was not persisted")
        contracts = self.expect(self.api("GET", "/api/contracts", self.token("admin")), 200, "Read linked contract")
        row = next(item for item in contracts if item["id"] == contract["id"])
        self.require(row.get("customer_id") == contract["customer"]["id"] and row.get("default_hourly_rate") == 1200, "Contract customer or rate mismatch")
        primary = self.db_one("SELECT is_primary FROM program_contracts WHERE program_id='PRG-01' AND contract_id=?", (contract["id"],))
        self.require(primary and primary["is_primary"] == 1, "PRG-01 primary link missing")
        return "Customer, 1200-rate contract, and PRG-01 primary link persisted"

    def case_be_007(self):
        contract = self.create_contract("BE007")
        period = self.create_period(contract, date.today().strftime("%Y-%m"))
        detail = self.period_detail(period)
        self.require(detail["report"].get("project_id") in ("", None), "New Period unexpectedly required a project selector")
        bad = dict(period["payload"])
        bad["period_end"] = self.shift_month(period["period"], 1) + "-01"
        self.expect(self.api("POST", "/api/timereports/add", self.token("consultant"), bad), 400, "Cross-month period")
        return "Period created without project_id; cross-month period returned 400"

    def case_be_008(self):
        contract = self.create_contract("BE008")
        period = self.create_period(contract, date.today().strftime("%Y-%m"))
        duplicate = self.api("POST", "/api/timereports/add", self.token("consultant"), period["payload"])
        payload = self.expect(duplicate, 409, "Duplicate period")
        self.require(payload.get("next_version") == 2, "Duplicate did not offer Version 2")
        versioned = dict(period["payload"], create_new_version=True)
        created = self.expect(self.api("POST", "/api/timereports/add", self.token("consultant"), versioned), 200, "Create Version 2")
        self.require(created.get("version") == 2, "Explicit new version was not Version 2")
        return "Duplicate returned 409/next_version=2 and explicit Version 2 was created"

    def case_be_009(self):
        contract = self.create_contract("BE009")
        period = date.today().strftime("%Y-%m")
        payload = {"program_id": "PRG-01", "contract_id": contract["id"], "period": period, "period_start": period + "-01", "period_end": period + "-28"}
        for role in ("client", "viewer"):
            for path in ("/api/timereport", "/api/timereports", "/api/timereports/overview-gantt"):
                self.expect(self.api("GET", path, self.token(role)), 403, f"{role} {path}")
            self.expect(self.api("POST", "/api/timereports/add", self.token(role), payload), 403, f"{role} period creation")
        return "Client and viewer reads and period mutations all returned 403"

    def case_be_010(self):
        contract = self.create_contract("BE010", rate=1200)
        current_month = date.today().strftime("%Y-%m")
        current = self.create_period(contract, current_month)
        self.log_time(current, 8, current_month + "-15", "standard", task_label="Standard task")
        self.log_time(current, 2, current_month + "-16", "overtime", task_label="Overtime task")
        self.create_period(contract, self.shift_month(current_month, -1), hours=1)
        self.create_period(contract, self.shift_month(current_month, 1), hours=1)
        detail = self.period_detail(current)
        self.require(detail["budget"]["reported_hours"] == 10 and detail["budget"]["reported_amount"] == 13200, "Standard/overtime hours or amount mismatch")
        self.require({entry["rate_type"] for entry in detail["entries"]} == {"standard", "overtime"}, "Rate types were not persisted")
        gantt = self.expect(self.api("GET", "/api/timereports/overview-gantt", self.token("consultant")), 200, "Read Gantt")
        keys = [row["period"] for row in gantt["periods"]]
        self.require(keys and keys[0] == current_month, "Current month is not first in Gantt")
        past = [key for key in keys[1:] if key < current_month]
        future = [key for key in keys[1:] if key > current_month]
        self.require(past == sorted(past, reverse=True) and future == sorted(future), "Gantt past/future ordering is incorrect")
        row = next(item for item in gantt["periods"] if item["report_id"] == current["id"])
        self.require(row["logged_hours"] == 10 and sum(week["logged_hours"] for week in row["weeks"]) == 10 and row["expected_amount"] == 13200, "Live Gantt bars do not show 8h standard + 2h overtime")
        return "8h standard + 2h overtime produced 10h/13200 and current-first Gantt sorting passed"

    def case_be_011(self):
        contract = self.create_contract("BE011", rate=1200)
        period = self.create_period(contract, date.today().strftime("%Y-%m"), hours=1)
        encoded = base64.b64encode(b"%PDF-1.4\nnightly").decode()
        self.expect(self.api("POST", "/api/timereports/attachment", self.token("consultant"), {"id": period["id"], "name": "large.pdf", "size": 5 * 1024 * 1024 + 1, "data": encoded}), 400, "Oversized PDF")
        self.expect(self.api("POST", "/api/timereports/attachment", self.token("consultant"), {"id": period["id"], "name": "notes.txt", "size": 10, "data": encoded}), 400, "Non-PDF attachment")
        self.expect(self.api("POST", "/api/timereports/attachment", self.token("consultant"), {"id": period["id"], "name": "nightly.pdf", "size": 15, "data": encoded}), 200, "Valid PDF")
        self.transition_period(period, "submitted")
        row = self.db_one("SELECT snapshot_json FROM time_reports WHERE id=?", (period["id"],))
        snapshot = json.loads(row["snapshot_json"]) if row and row.get("snapshot_json") else {}
        self.require(snapshot.get("default_hourly_rate") == 1200, "Submit did not freeze the contract snapshot")
        self.expect(self.api("POST", "/api/timereport/add", self.token("consultant"), {"owner": "qa_consultant", "hours": 1, "day": period["period"] + "-16", "project_id": "PRJ-R1", "time_report_id": period["id"]}), 409, "Post-submit time entry")
        return "PDF type/5MB validation passed; Submit stored snapshot_json and locked entries with 409"

    def case_be_012(self):
        contract = self.create_contract("BE012")
        period = self.create_period(contract, date.today().strftime("%Y-%m"), hours=1)
        self.transition_period(period, "submitted")
        self.expect(self.api("POST", "/api/timereports/status", self.token("consultant"), {"id": period["id"], "status": "approved"}), 403, "Consultant approval")
        self.transition_period(period, "approved", "pm")
        self.transition_period(period, "invoiced", "admin")
        self.transition_period(period, "paid", "admin")
        row = self.db_one("SELECT status FROM time_reports WHERE id=?", (period["id"],))
        history = self.db_rows("SELECT new_status FROM time_report_history WHERE report_id=?", (period["id"],))
        states = {item["new_status"] for item in history}
        self.require(row["status"] == "paid" and {"draft", "submitted", "approved", "invoiced", "paid"} <= states, "Five-stage lifecycle was not persisted")
        return "Draft→Submitted→Approved→Invoiced→Paid passed; consultant 403 and qa_pm approval 200"

    def case_be_013(self):
        contract = self.create_contract("BE013")
        month = date.today().strftime("%Y-%m")
        period = self.create_period(contract, month)
        self.log_time(period, 8, month + "-15", "standard", task_label="Standard persistence")
        self.log_time(period, 2, month + "-16", "overtime", task_label="Overtime persistence")
        detail = self.restart_and_verify(period)
        rows = self.db_rows("SELECT rate_type, task_label FROM time_entries WHERE time_report_id=?", (period["id"],))
        self.require({row["rate_type"] for row in rows} == {"standard", "overtime"} and all(row["task_label"] for row in rows), "Rate metadata content mismatch")
        return detail

    def case_be_014(self):
        contract = self.create_contract("BE014")
        period = self.create_period(contract, date.today().strftime("%Y-%m"), hours=2, status="approved")
        basis = self.expect(self.api("GET", f"/api/timereports/invoice-basis?report_id={period['id']}", self.token("consultant")), 200, "Invoice Basis JSON")
        self.require(all(key in basis for key in ("weekly_breakdown", "project_breakdown", "daily_entries", "totals", "approval_trail", "suggested_recipients")), "Invoice Basis JSON shape is incomplete")
        self.expect(self.api("POST", "/api/timereports/invoice-basis/send", self.token("consultant"), {"report_ids": [period["id"]], "to": "not-an-email", "mark_as_invoiced": False}), 400, "Invalid Invoice Basis recipient")
        sent = self.expect(self.api("POST", "/api/timereports/invoice-basis/send", self.token("consultant"), {"report_ids": [period["id"]], "to": "billing@example.com", "mark_as_invoiced": False}), 200, "Send Invoice Basis")
        self.require(sent["sent"][0]["invoice_basis_ref"].startswith("IB-TR-"), "Invoice Basis reference has wrong format")
        self.expect(self.api("GET", f"/api/timereport/{period['id']}/detail", self.token("pm")), 403, "Cross-user period detail")
        return "Invoice Basis JSON, bad-email 400, valid IB-TR-* send, and cross-user detail 403 passed"

    def np_state(self):
        state = self.state.get("NP")
        if not state or not state.get("contract"):
            raise PrerequisiteError("NP-01 customer/contract fixture is unavailable")
        return state

    def case_np_01(self):
        contract = self.create_contract("NP")
        self.state["NP"] = {"contract": contract}
        return f"NP customer {contract['customer']['id']} and primary contract {contract['id']} created"

    def case_np_02(self):
        state = self.np_state()
        period = self.create_period(state["contract"], date.today().strftime("%Y-%m"))
        state["period"] = period
        state["base_payload"] = dict(period["payload"])
        detail = self.period_detail(period)
        self.require(detail["report"].get("project_id") in ("", None), "NP period required a project")
        return f"New Period {period['id']} created without a project selector"

    def case_np_03(self):
        state = self.np_state()
        payload = dict(state["base_payload"])
        payload["period_end"] = self.shift_month(payload["period"], 1) + "-01"
        self.expect(self.api("POST", "/api/timereports/add", self.token("consultant"), payload), 400, "NP cross-month period")
        return "Cross-month New Period returned 400"

    def case_np_04(self):
        state = self.np_state()
        response = self.expect(self.api("POST", "/api/timereports/add", self.token("consultant"), state["base_payload"]), 409, "NP duplicate period")
        self.require(response.get("next_version") == 2, "NP duplicate did not return Version 2")
        return "Duplicate returned 409 with next_version=2"

    def case_np_05(self):
        state = self.np_state()
        created = self.expect(self.api("POST", "/api/timereports/add", self.token("consultant"), dict(state["base_payload"], create_new_version=True)), 200, "NP Version 2")
        self.require(created.get("version") == 2, "NP explicit version is not 2")
        replacement = dict(state["period"])
        replacement.update({"id": created["id"], "version": 2})
        state["period"] = replacement
        return f"Version 2 created as {created['id']}"

    def case_np_06(self):
        state = self.np_state()
        month = self.shift_month(state["period"]["period"], 2)
        payload = {"program_id": "PRG-01", "contract_id": state["contract"]["id"], "period": month, "period_start": month + "-01", "period_end": month + "-28"}
        for role in ("client", "viewer"):
            self.expect(self.api("GET", "/api/timereports", self.token(role)), 403, f"NP {role} read")
            self.expect(self.api("POST", "/api/timereports/add", self.token(role), payload), 403, f"NP {role} mutation")
        return "qa_client and qa_viewer received 403 for reads and mutations"

    def case_np_07(self):
        state = self.np_state()
        period = state["period"]
        month = period["period"]
        self.log_time(period, 8, month + "-15", "standard", task_label="NP standard")
        self.log_time(period, 2, month + "-16", "overtime", task_label="NP overtime")
        detail = self.period_detail(period)
        self.require(detail["budget"]["reported_hours"] == 10 and detail["budget"]["reported_amount"] == 13200, "NP hour/rate calculation mismatch")
        self.require(all(entry["project_id"] == "PRJ-R1" for entry in detail["entries"]), "NP entries are not mapped to PRJ-R1")
        return "PRJ-R1 entries contain 8h standard + 2h overtime with task labels"

    def case_np_08(self):
        state = self.np_state()
        contract, period = state["contract"], state["period"]
        current_month = period["period"]
        self.create_period(contract, self.shift_month(current_month, -1), hours=1)
        self.create_period(contract, self.shift_month(current_month, 1), hours=1)
        gantt = self.expect(self.api("GET", "/api/timereports/overview-gantt", self.token("consultant")), 200, "NP Gantt")
        keys = [row["period"] for row in gantt["periods"]]
        self.require(keys[0] == current_month, "NP current month is not first")
        past = [key for key in keys[1:] if key < current_month]
        future = [key for key in keys[1:] if key > current_month]
        self.require(past == sorted(past, reverse=True) and future == sorted(future), "NP Gantt ordering mismatch")
        row = next(item for item in gantt["periods"] if item["report_id"] == period["id"])
        self.require(row["logged_hours"] == 10 and sum(week["logged_hours"] for week in row["weeks"]) == 10, "NP live Gantt bars are incorrect")
        return "Current month first, past descending, future ascending, and live 10h bars verified"

    def case_np_09(self):
        state = self.np_state()
        period = state["period"]
        encoded = base64.b64encode(b"%PDF-1.4\nNP").decode()
        self.expect(self.api("POST", "/api/timereports/attachment", self.token("consultant"), {"id": period["id"], "name": "np-large.pdf", "size": 5 * 1024 * 1024 + 1, "data": encoded}), 400, "NP oversized PDF")
        self.expect(self.api("POST", "/api/timereports/attachment", self.token("consultant"), {"id": period["id"], "name": "np.pdf", "size": 12, "data": encoded}), 200, "NP valid PDF")
        return "Oversized PDF returned 400 and valid sub-5MB PDF returned 200"

    def case_np_10(self):
        state = self.np_state()
        period = state["period"]
        self.transition_period(period, "submitted")
        row = self.db_one("SELECT snapshot_json FROM time_reports WHERE id=?", (period["id"],))
        self.require(row and row.get("snapshot_json"), "NP Submit did not write snapshot_json")
        state["snapshot"] = row["snapshot_json"]
        self.expect(self.api("POST", "/api/timereport/add", self.token("consultant"), {"owner": "qa_consultant", "hours": 1, "day": period["period"] + "-17", "project_id": "PRJ-R1", "time_report_id": period["id"]}), 409, "NP post-submit entry")
        return "Submit froze snapshot_json and post-submit entry returned 409"

    def case_np_11(self):
        state = self.np_state()
        period = state["period"]
        self.expect(self.api("POST", "/api/timereports/status", self.token("consultant"), {"id": period["id"], "status": "approved"}), 403, "NP consultant approval")
        self.transition_period(period, "approved", "pm")
        self.transition_period(period, "invoiced", "admin")
        self.transition_period(period, "paid", "admin")
        states = {row["new_status"] for row in self.db_rows("SELECT new_status FROM time_report_history WHERE report_id=?", (period["id"],))}
        self.require({"draft", "submitted", "approved", "invoiced", "paid"} <= states, "NP five-stage history is incomplete")
        return "Five-stage lifecycle passed with consultant 403 and qa_pm 200 approval"

    def case_np_12(self):
        state = self.np_state()
        period = state["period"]
        basis = self.expect(self.api("GET", f"/api/timereports/invoice-basis?report_id={period['id']}", self.token("consultant")), 200, "NP Invoice Basis")
        self.require(basis.get("daily_entries") and basis.get("weekly_breakdown") and basis.get("approval_trail"), "NP Invoice Basis content is incomplete")
        self.expect(self.api("POST", "/api/timereports/invoice-basis/send", self.token("consultant"), {"report_ids": [period["id"]], "to": "bad-email", "mark_as_invoiced": False}), 400, "NP bad email")
        sent = self.expect(self.api("POST", "/api/timereports/invoice-basis/send", self.token("consultant"), {"report_ids": [period["id"]], "to": "billing@example.com", "mark_as_invoiced": False}), 200, "NP valid send")
        self.require(sent["sent"][0]["invoice_basis_ref"].startswith("IB-TR-"), "NP Invoice Basis reference mismatch")
        return "Invoice Basis JSON, bad-email 400, and valid IB-TR-* send passed"

    def case_np_13(self):
        state = self.np_state()
        return self.restart_and_verify(state["period"])

    def create_dashboard_fixture(self, prefix):
        program = self.create_program(prefix)
        project_id = program["project_ids"][0]
        for state in ("verified", "in_progress"):
            payload = {"title": self.unique(prefix + "-" + state), "project_id": project_id, "state": state, "due_date": date.today().isoformat(), "workstream_id": "WS-CORE", "gate_id": "E-030", "evidence_ref": "https://example.invalid/nightly-evidence", "owner": "qa_admin"}
            self.expect(self.api("POST", "/api/deliverables/add", self.token("admin"), payload), 200, "Create dashboard deliverable")
        self.expect(self.api("POST", "/api/raid/add", self.token("admin"), {"type": "risk", "title": self.unique(prefix + "-Critical"), "severity": "critical", "status": "open", "owner": "qa_admin"}), 200, "Create critical dashboard risk")
        dashboard = self.expect(self.api("GET", f"/api/program-dashboard?program_id={program['id']}", self.token("admin")), 200, "Read fixture dashboard")
        return program, dashboard

    def case_be_015(self):
        program, dashboard = self.create_dashboard_fixture("BE015")
        self.require(dashboard["kpis"]["critical_risks"] == dashboard["risk_summary"]["counts"]["critical"], "Critical risk KPI and summary differ")
        self.require(dashboard["kpis"]["total_deliverables"] == 2 and dashboard["kpis"]["completed_deliverables"] == 1, "Verified deliverable was not counted exactly once as completed")
        self.require(dashboard["burndown"]["summary"]["total"] == 2 and dashboard["burndown"]["summary"]["completed"] == 1, "Burndown did not count verified work")
        self.require(sum(row["deliverable_count"] for row in dashboard["by_workstream"]) == 2, "Workstream deliverable count is zero or inconsistent")
        seeded = self.expect(self.api("GET", "/api/program-dashboard?program_id=PRG-01", self.token("admin")), 200, "Read seeded dashboard")
        self.require(seeded["burndown"]["summary"]["total"] > 0 and sum(row["deliverable_count"] for row in seeded["by_workstream"]) > 0, "Seeded burndown/workstream is empty")
        return f"Risk math, verified completion, and non-zero burndown/workstream passed for {program['id']} and PRG-01"

    def case_be_016(self):
        program = self.create_program("BE016-Empty", [])
        dashboard = self.expect(self.api("GET", f"/api/program-dashboard?program_id={program['id']}", self.token("admin")), 200, "Read empty program dashboard")
        self.require(dashboard["kpis"]["total_deliverables"] == 0 and dashboard["kpis"]["completed_deliverables"] == 0, "Empty program has deliverables")
        self.require(dashboard["burndown"]["summary"]["total"] == 0 and sum(row["deliverable_count"] for row in dashboard["by_workstream"]) == 0, "Empty program burndown/workstream is not zero")
        return f"Empty program {program['id']} returned zero deliverables, burndown, and workstream counts"

    def case_be_017(self):
        dashboard = self.expect(self.api("GET", "/api/projects/PRJ-R1/dashboard", self.token("admin")), 200, "Project Dashboard")
        self.require(all(key in dashboard for key in ("project", "program", "kpis", "sap_phases", "deliverables", "gates", "raid", "wbs", "calculated_rag", "recent_status_reports")), "Project Dashboard shape is incomplete")
        self.expect(self.api("GET", "/api/projects/NOPE/dashboard", self.token("admin")), 404, "Missing Project Dashboard")
        return "Project Dashboard returned complete 200 payload and missing project returned 404"

    def roadmap_item(self, state, item_type, title, start_date, end_date, project_id=None):
        payload = {"program_id": state["program"]["id"], "track_id": state["track_id"], "item_type": item_type, "title": title, "start_date": start_date, "end_date": end_date}
        if project_id:
            payload["project_id"] = project_id
        response = self.expect(self.api("POST", "/api/roadmap/items/save", self.token("admin"), payload), 200, f"Save roadmap {item_type}")
        return response["id"]

    def refresh_roadmap(self, state):
        return self.expect(self.api("GET", f"/api/roadmap?program_id={state['program']['id']}", self.token("admin")), 200, "Refresh roadmap")

    def exercise_wave(self, state, prefix):
        project_id = self.add_project(state["program"]["id"], prefix + "-Wave-Project", "cell", "2025-04-01", "2025-06-30")
        standalone = self.roadmap_item(state, "project", self.unique(prefix + "-Standalone"), "2025-04-01", "2025-06-30", project_id)
        wave_id = self.roadmap_item(state, "wave", self.unique(prefix + "-Wave"), "2025-01-01", "2025-12-31")
        self.expect(self.api("POST", "/api/roadmap/waves/assign-project", self.token("admin"), {"wave_item_id": wave_id, "project_id": project_id, "program_id": state["program"]["id"]}), 200, "Assign project to wave")
        roadmap = self.refresh_roadmap(state)
        wave = next(item for item in roadmap["items"] if item["id"] == wave_id)
        self.require(any(project["id"] == project_id for project in wave["projects"]), "Project was not assigned to wave")
        self.require(all(item.get("project_id") != project_id for item in roadmap["items"] if item["item_type"] == "project"), "Assigned project remained standalone")
        self.expect(self.api("POST", "/api/roadmap/waves/remove-project", self.token("admin"), {"wave_item_id": wave_id, "project_id": project_id, "program_id": state["program"]["id"], "place_standalone": True, "track_id": state["track_id"], "start_date": "2025-07-01", "end_date": "2025-09-30"}), 200, "Remove wave project")
        roadmap = self.refresh_roadmap(state)
        wave = next(item for item in roadmap["items"] if item["id"] == wave_id)
        self.require(all(project["id"] != project_id for project in wave["projects"]), "Removed project remained in wave")
        self.require(any(item.get("project_id") == project_id for item in roadmap["items"] if item["item_type"] == "project"), "Removed project was not restored standalone")
        self.require(standalone != wave_id, "Wave and standalone identifiers collided")
        return {"wave_id": wave_id, "project_id": project_id}

    def case_be_018(self):
        state = self.create_roadmap("BE018")
        return f"Auto-seed created 5 tracks/releases and wave/project/milestone/go-live items; 2025 + 6 years ends {state['roadmap']['settings']['end_year']}"

    def case_be_019(self):
        state = self.create_roadmap("BE019")
        result = self.exercise_wave(state, "BE019")
        return f"Wave {result['wave_id']} assignment removed standalone and remove-project restored it"

    def case_be_020(self):
        state = self.create_roadmap("BE020")
        wave_id = self.roadmap_item(state, "wave", self.unique("BE020-Wave"), "2025-01-01", "2025-12-31")
        milestone_id = self.roadmap_item(state, "milestone", self.unique("BE020-Milestone"), "2025-06-30", "2025-06-30")
        go_live_id = self.roadmap_item(state, "go_live", self.unique("BE020-GoLive"), "2025-12-31", "2025-12-31")
        self.require(all((wave_id, milestone_id, go_live_id)), "Milestone/go-live creation failed")
        invalid = {"program_id": state["program"]["id"], "track_id": state["track_id"], "item_type": "milestone", "title": "Invalid dates", "start_date": "2025-12-31", "end_date": "2025-01-01"}
        self.expect(self.api("POST", "/api/roadmap/items/save", self.token("admin"), invalid), 400, "Inverted roadmap dates")
        dependency = self.expect(self.api("POST", "/api/roadmap/dependencies/save", self.token("admin"), {"program_id": state["program"]["id"], "source_item_id": wave_id, "target_item_id": milestone_id, "dependency_type": "FS"}), 200, "Create FS dependency")
        roadmap = self.refresh_roadmap(state)
        row = next(item for item in roadmap["dependencies"] if item["id"] == dependency["id"])
        self.require(row["is_violation"] is True, "FS violation was not flagged")
        self.expect(self.api("POST", "/api/roadmap/dependencies/save", self.token("admin"), {"program_id": state["program"]["id"], "source_item_id": wave_id, "target_item_id": wave_id, "dependency_type": "FS"}), 400, "Self dependency")
        return "Milestone ◆ and Go-Live ◆ items created; inversion/self-dep 400 and FS violation passed"

    def case_be_021(self):
        fixture = self.create_status_fixture("BE021")
        return f"Prior-week copy {fixture['previous']['id']}→{fixture['current']['id']} preserved content and synchronized lead_name"

    def case_be_022(self):
        fixture = self.create_status_fixture("BE022")
        project_id, report_id = fixture["project_id"], fixture["current"]["id"]
        raid = self.expect(self.api("POST", "/api/raid/add", self.token("consultant"), {"type": "risk", "title": f"{project_id} nightly critical blocker", "severity": "critical", "status": "open", "owner": "qa_consultant"}), 200, "Create status RAG risk")
        reports = self.expect(self.api("GET", f"/api/status-reports?project_id={project_id}", self.token("consultant")), 200, "Read live status RAG")
        draft = next(row for row in reports["reports"] if row["id"] == report_id)
        self.require(draft["hub_rag"] == "red", "Critical RAID did not flip live RAG to red")
        self.expect(self.api("POST", "/api/status-reports/save", self.token("consultant"), {"id": report_id}), 200, "Save Status Report")
        self.expect(self.api("POST", "/api/status-reports/update", self.token("consultant"), {"id": report_id, "summary": "Should be blocked"}), 409, "Edit saved Status Report")
        self.expect(self.api("POST", "/api/raid/update", self.token("consultant"), {"id": raid["id"], "status": "closed"}), 200, "Close status RAG risk")
        saved = self.expect(self.api("GET", f"/api/status-reports/{report_id}", self.token("consultant")), 200, "Read saved Status Report")
        self.require(saved["status"] == "saved" and saved["hub_rag"] == "red" and saved.get("deliverables_snapshot_json") and saved.get("raid_snapshot_json"), "Saved Status Report snapshot changed or is missing")
        return "Critical RAID flipped RAG red; Save froze snapshots and edit returned 409"

    def ms_state(self):
        state = self.state.get("MS")
        if not state:
            raise PrerequisiteError("MS-01 roadmap fixture is unavailable")
        return state

    def case_ms_01(self):
        state = self.create_roadmap("MS")
        self.state["MS"] = state
        return f"MS auto-seed loaded with {len(state['roadmap']['items'])} items and end_year=2030"

    def case_ms_02(self):
        state = self.ms_state()
        result = self.exercise_wave(state, "MS")
        state.update(result)
        return "Wave create/assign/remove restored the project as standalone"

    def case_ms_03(self):
        state = self.ms_state()
        state["milestone_id"] = self.roadmap_item(state, "milestone", self.unique("MS-Milestone"), "2025-06-30", "2025-06-30")
        return f"Milestone {state['milestone_id']} created"

    def case_ms_04(self):
        state = self.ms_state()
        state["go_live_id"] = self.roadmap_item(state, "go_live", self.unique("MS-GoLive"), "2025-12-31", "2025-12-31")
        source = (ROOT / "ui" / "src" / "components" / "views" / "ProgramRoadmapView.tsx").read_text(encoding="utf-8")
        self.require("◆" in source, "Roadmap diamond renderer is missing")
        roadmap = self.refresh_roadmap(state)
        types = {item["item_type"] for item in roadmap["items"]}
        self.require({"milestone", "go_live"} <= types, "Milestone/go-live items missing after creation")
        return "Milestone and Go-Live created; both use the ◆ renderer"

    def case_ms_05(self):
        state = self.ms_state()
        payload = {"program_id": state["program"]["id"], "track_id": state["track_id"], "item_type": "milestone", "title": "MS invalid inversion", "start_date": "2025-12-31", "end_date": "2025-01-01"}
        self.expect(self.api("POST", "/api/roadmap/items/save", self.token("admin"), payload), 400, "MS date inversion")
        return "Inverted milestone dates returned 400"

    def case_ms_06(self):
        state = self.ms_state()
        dependency = self.expect(self.api("POST", "/api/roadmap/dependencies/save", self.token("admin"), {"program_id": state["program"]["id"], "source_item_id": state["wave_id"], "target_item_id": state["milestone_id"], "dependency_type": "FS"}), 200, "MS FS dependency")
        state["dependency_id"] = dependency["id"]
        roadmap = self.refresh_roadmap(state)
        row = next(item for item in roadmap["dependencies"] if item["id"] == dependency["id"])
        self.require(row["is_violation"] is True, "MS FS violation was not flagged")
        self.expect(self.api("POST", "/api/roadmap/dependencies/save", self.token("admin"), {"program_id": state["program"]["id"], "source_item_id": state["wave_id"], "target_item_id": state["wave_id"], "dependency_type": "FS"}), 400, "MS self dependency")
        return "FS violation is true and self-dependency returned 400"

    def case_ms_07(self):
        state = self.ms_state()
        created = self.expect(self.api("POST", "/api/deliverables/add", self.token("admin"), {"title": self.unique("MS-Work-Register"), "project_id": state["program"]["project_ids"][0], "dtype": "milestone", "due_date": "2025-06-30", "workstream_id": "WS-CORE", "gate_id": "E-030"}), 200, "Create Work Register milestone")
        rows = self.expect(self.api("GET", "/api/deliverables", self.token("admin")), 200, "Read Work Register")
        row = next(item for item in rows if item["id"] == created["id"])
        self.require(row["dtype"] == "milestone", "Work Register dtype is not milestone")
        payload = {"program_id": state["program"]["id"], "track_id": state["track_id"], "item_type": "milestone", "title": "Viewer forbidden", "start_date": "2025-01-01", "end_date": "2025-01-01"}
        self.expect(self.api("POST", "/api/roadmap/items/save", self.token("viewer"), payload), 403, "Viewer roadmap mutation")
        return "Work Register dtype=milestone and qa_viewer roadmap write 403 verified"

    def case_ms_08(self):
        state = self.ms_state()
        self.expect(self.api("POST", "/api/roadmap/items/delete", self.token("admin"), {"id": state["wave_id"]}), 200, "Delete roadmap wave")
        remaining = self.db_rows("SELECT id FROM roadmap_dependencies WHERE source_item_id=? OR target_item_id=?", (state["wave_id"], state["wave_id"]))
        self.require(not remaining, "Dependencies remained after item deletion")
        roadmap = self.refresh_roadmap(state)
        self.require(all(item["id"] != state["dependency_id"] for item in roadmap["dependencies"]), "Deleted dependency remains in roadmap payload")
        return "Item deletion cascaded its dependency rows and API payload"

    def case_be_023(self):
        self.expect(self.api("GET", "/api/admin/role-menus?user_type=viewer", self.token("consultant")), 403, "Non-admin role-menu read")
        self.expect(self.api("POST", "/api/admin/role-menus", self.token("consultant"), {"user_type": "viewer", "sidebar_items": [], "settings_submenus": []}), 403, "Non-admin role-menu write")
        role = self.expect(self.api("GET", "/api/admin/role-menus?user_type=viewer", self.token("admin")), 200, "Admin role-menu read")
        counts = [self.db_one(f"SELECT COUNT(*) AS n FROM {table}")["n"] for table in ("nav_catalog", "settings_catalog", "role_menu_configs")]
        self.require(counts == [15, 10, 5], f"Database menu catalog counts changed: {counts}")
        sidebar = role["sidebar_items"]
        submenus = role["settings_submenus"]
        for tile in submenus:
            if tile["id"] == "display":
                tile["visible"] = False
        self.expect(self.api("POST", "/api/admin/role-menus", self.token("admin"), {"user_type": "viewer", "sidebar_items": sidebar, "settings_submenus": submenus}), 200, "Save viewer role menus")
        menu = self.expect(self.api("GET", "/api/menu-config", self.token("viewer")), 200, "Read DB-driven viewer menu")
        self.require(all(tile["id"] != "display" for tile in menu["settings_submenus"]), "Menu did not read role configuration from SQLite")
        self.expect(self.api("POST", "/api/admin/role-menus", self.token("admin"), {"user_type": "viewer", "reset": True}), 200, "Reset viewer role menus")
        restored = self.expect(self.api("GET", "/api/menu-config", self.token("viewer")), 200, "Read reset viewer menu")
        self.require(any(tile["id"] == "display" for tile in restored["settings_submenus"]), "Viewer role-menu reset did not restore Display")
        return "Role-menu 403/200, SQLite 15/10/5 catalogs, live menu change, and reset verified"

    def case_be_024(self):
        parent = self.expect(self.api("POST", "/api/entities", self.token("admin"), {"name": self.unique("BE024-Parent"), "code": "NPARENT"}), 200, "Create parent entity")
        child = self.expect(self.api("POST", "/api/entities", self.token("admin"), {"name": self.unique("BE024-Child"), "parent_id": parent["id"]}), 200, "Create child entity")
        updated_name = self.unique("BE024-Child-Updated")
        self.expect(self.api("POST", "/api/entities", self.token("admin"), {"id": child["id"], "name": updated_name, "parent_id": parent["id"], "status": "active"}), 200, "Update child entity")
        rows = self.expect(self.api("GET", "/api/entities", self.token("admin")), 200, "List entities")
        parent_row = next(row for row in rows if row["id"] == parent["id"])
        child_row = next(row for row in rows if row["id"] == child["id"])
        self.require(child_row["name"] == updated_name and parent_row["child_count"] == 1 and "project_count" in child_row, "Entity update or counts failed")
        self.expect(self.api("POST", "/api/entities/delete", self.token("admin"), {"id": child["id"]}), 200, "Delete child entity")
        self.expect(self.api("POST", "/api/entities/delete", self.token("admin"), {"id": parent["id"]}), 200, "Delete parent entity")
        return "Entity create/read/update/count/delete CRUD passed"

    def case_be_025(self):
        dashboard = {"show_welcome_hero": True, "unsplash_daily_rotate": False, "unsplash_enabled": True, "widgets": [{"id": "kpis", "visible": True}]}
        self.expect(self.api("POST", "/api/preferences", self.token("consultant"), {"theme_mode": "dark", "dashboard_config": dashboard}), 200, "Save dark preferences")
        preferences = self.expect(self.api("GET", "/api/preferences", self.token("consultant")), 200, "Read dark preferences")
        self.require(preferences["theme_mode"] == "dark" and preferences["dashboard_config"]["unsplash_daily_rotate"] is False, "Dark preferences did not persist")
        self.require(preferences["unsplash_photo"]["url"].startswith("https://images.unsplash.com/"), "Daily Unsplash URL missing")
        self.expect(self.api("POST", "/api/preferences", self.token("consultant"), {"theme_mode": "light"}), 200, "Restore light preferences")
        restored = self.expect(self.api("GET", "/api/preferences", self.token("consultant")), 200, "Read restored preferences")
        self.require(restored["theme_mode"] == "light", "Light preference restore failed")
        return "Dark theme, widget configuration, daily Unsplash, and Light restore persisted"

    def nc_state(self):
        state = self.state.get("NC")
        if not state or not state.get("customer"):
            raise PrerequisiteError("NC-01 customer fixture is unavailable")
        return state

    def case_nc_01(self):
        customer = self.create_customer("NC")
        self.state["NC"] = {"customer": customer}
        return f"Two-field customer {customer['id']} created with name and code only"

    def case_nc_02(self):
        state = self.nc_state()
        result = self.expect(self.api("POST", "/api/customers/enrich", self.token("admin"), {"name": state["customer"]["name"], "country": "Sweden", "country_code": "SE"}), 200, "Offline-safe customer enrichment")
        self.require(isinstance(result, dict) and "found" in result and isinstance(result.get("sources"), list), "Enrichment response is not structured/offline-safe")
        return "Enrichment returned structured found/sources data without requiring a public record"

    def case_nc_03(self):
        state = self.nc_state()
        contract = self.create_contract("NC-Link", state["customer"], link=False)
        program_name = self.unique("NC-Program")
        program = self.expect(self.api("POST", "/api/programs/add", self.token("admin"), {"name": program_name, "customer": state["customer"]["name"], "customer_id": state["customer"]["id"]}), 200, "Create linked program")
        state.update({"contract": contract, "program_id": program["id"]})
        contracts = self.expect(self.api("GET", "/api/contracts", self.token("admin")), 200, "Read NC contract link")
        row = next(item for item in contracts if item["id"] == contract["id"])
        self.require(row.get("customer_id") == state["customer"]["id"], "Contract customer_id was not persisted")
        return "Customer linked to contract and program through customer_id"

    def case_nc_04(self):
        state = self.nc_state()
        renamed = self.unique("NC-Renamed")
        payload = {"id": state["customer"]["id"], "name": renamed, "code": state["customer"]["code"], "country": "Sweden", "country_code": "SE", "status": "active"}
        self.expect(self.api("POST", "/api/customers", self.token("admin"), payload), 200, "Rename customer")
        contracts = self.expect(self.api("GET", "/api/contracts", self.token("admin")), 200, "Read renamed contract cascade")
        programs = self.expect(self.api("GET", "/api/programs", self.token("admin")), 200, "Read renamed program cascade")
        contract = next(row for row in contracts if row["id"] == state["contract"]["id"])
        program = next(row for row in programs if row["id"] == state["program_id"])
        self.require(contract["client_name"] == renamed and program["customer"] == renamed, "Customer rename did not cascade")
        state["customer"]["name"] = renamed
        return "Customer rename synchronized contract client_name and program customer"

    def case_nc_05(self):
        state = self.nc_state()
        customer_id = state["customer"]["id"]
        self.expect(self.api("POST", f"/api/customers/{customer_id}/status", self.token("admin"), {"status": "archived"}), 200, "Archive customer")
        rows = self.expect(self.api("GET", "/api/customers?status=archived", self.token("admin")), 200, "Read archived customer")
        self.require(any(row["id"] == customer_id and row["status"] == "archived" for row in rows), "Archived customer not listed")
        return "Customer archive persisted and appeared in archived results"

    def case_nc_06(self):
        state = self.nc_state()
        customer_id = state["customer"]["id"]
        self.expect(self.api("POST", f"/api/customers/{customer_id}/status", self.token("admin"), {"status": "active"}), 200, "Restore customer")
        rows = self.expect(self.api("GET", "/api/customers?status=active", self.token("admin")), 200, "Read restored customer")
        self.require(any(row["id"] == customer_id and row["status"] == "active" for row in rows), "Restored customer not active")
        return "Customer restore returned it to active results"

    def case_nc_07(self):
        state = self.nc_state()
        self.expect(self.api("POST", "/api/customers/delete", self.token("admin"), {"id": state["customer"]["id"]}), 409, "Delete linked customer")
        return "Linked customer deletion returned 409"

    def case_nc_08(self):
        self.expect(self.api("POST", "/api/customers", self.token("admin"), {"name": "", "code": "EMPTY"}), 400, "Empty customer name")
        self.expect(self.api("POST", "/api/customers", self.token("consultant"), {"name": self.unique("NC-Forbidden"), "code": "NO"}), 403, "Non-manager customer creation")
        return "Empty customer name returned 400 and non-manager creation returned 403"

    def ct_state(self):
        state = self.state.get("CT")
        if not state or not state.get("contract"):
            raise PrerequisiteError("CT-01 contract fixture is unavailable")
        return state

    def case_ct_01(self):
        customer = self.create_customer("CT")
        contract = self.create_contract("CT", customer, rate=1200, link=False)
        self.state["CT"] = {"contract": contract}
        return f"Contract {contract['id']} created at rate 1200"

    def case_ct_02(self):
        state = self.ct_state()
        self.link_contract(state["contract"]["id"])
        return "Contract linked as PRG-01 primary while preserving other links"

    def case_ct_03(self):
        state = self.ct_state()
        contract = state["contract"]
        state["periods"] = {
            "draft": self.create_period(contract, "2031-01", hours=1),
            "submitted": self.create_period(contract, "2031-02", hours=1, status="submitted"),
            "approved": self.create_period(contract, "2031-03", hours=1, status="approved"),
        }
        for key in ("submitted", "approved"):
            row = self.db_one("SELECT snapshot_json FROM time_reports WHERE id=?", (state["periods"][key]["id"],))
            self.require(row and row.get("snapshot_json"), f"CT {key} period has no snapshot")
        return "Draft, Submitted, and Approved periods created with one hour each"

    def assert_ct_rates(self, state, draft_rate):
        for key, period in state["periods"].items():
            detail = self.period_detail(period)
            expected = draft_rate if key == "draft" else 1200
            self.require(detail["contract"]["default_hourly_rate"] == expected, f"CT {key} rate was {detail['contract']['default_hourly_rate']}, expected {expected}")
        draft_row = self.db_one("SELECT snapshot_json FROM time_reports WHERE id=?", (state["periods"]["draft"]["id"],))
        self.require(not draft_row or not draft_row.get("snapshot_json"), "Draft period unexpectedly froze its snapshot")

    def case_ct_04(self):
        state = self.ct_state()
        self.update_contract(state["contract"]["id"], default_hourly_rate=1450, overtime_rate=2175)
        self.assert_ct_rates(state, 1450)
        state["frozen_snapshots"] = {key: self.db_one("SELECT snapshot_json FROM time_reports WHERE id=?", (state["periods"][key]["id"],))["snapshot_json"] for key in ("submitted", "approved")}
        for snapshot in state["frozen_snapshots"].values():
            self.require(json.loads(snapshot)["default_hourly_rate"] == 1200, "Locked snapshot changed to 1450")
        return "Rate 1450 propagated to Draft; Submitted/Approved stayed at 1200 on snapshot_json"

    def case_ct_05(self):
        state = self.ct_state()
        self.require(state.get("frozen_snapshots"), "CT-04 frozen snapshots are unavailable")
        self.update_contract(state["contract"]["id"], default_hourly_rate=1600, overtime_rate=2400)
        self.assert_ct_rates(state, 1600)
        for key, snapshot in state["frozen_snapshots"].items():
            current = self.db_one("SELECT snapshot_json FROM time_reports WHERE id=?", (state["periods"][key]["id"],))["snapshot_json"]
            self.require(current == snapshot and json.loads(current)["default_hourly_rate"] == 1200, f"Second rate change altered {key} snapshot")
        return "Rate 1600 propagated only to Draft; both locked snapshots remained byte-for-byte unchanged"

    def case_ct_06(self):
        state = self.ct_state()
        second = self.create_contract("CT-Default", state["contract"]["customer"], rate=1600, link=False)
        state["second_contract"] = second
        self.update_contract(second["id"], is_default=1)
        self.update_contract(state["contract"]["id"], is_default=1)
        contracts = self.expect(self.api("GET", "/api/contracts", self.token("admin")), 200, "Read default contracts")
        defaults = [row["id"] for row in contracts if row.get("is_default") == 1]
        self.require(defaults == [state["contract"]["id"]], f"Default contract toggle is not unique: {defaults}")
        return "Sequential default toggles left exactly one default contract"

    def case_ct_07(self):
        state = self.ct_state()
        contract_id = state["contract"]["id"]
        self.expect(self.api("POST", f"/api/contracts/{contract_id}/status", self.token("admin"), {"status": "archived"}), 409, "Archive referenced contract")
        self.expect(self.api("POST", "/api/contracts", self.token("consultant"), {"id": contract_id, "name": "Forbidden"}), 403, "Non-manager contract update")
        self.expect(self.api("POST", f"/api/contracts/{contract_id}/status", self.token("consultant"), {"status": "archived"}), 403, "Non-manager contract archive")
        return "Referenced contract archive returned 409 and non-manager writes returned 403"

    def case_ct_08(self):
        state = self.ct_state()
        second = state.get("second_contract")
        self.require(second, "CT-06 second contract is unavailable")
        self.expect(self.api("POST", f"/api/contracts/{second['id']}/status", self.token("admin"), {"status": "archived"}), 200, "Archive unreferenced contract")
        self.expect(self.api("POST", f"/api/contracts/{second['id']}/status", self.token("admin"), {"status": "active"}), 200, "Restore unreferenced contract")
        renamed = self.unique("CT-Modified")
        self.update_contract(second["id"], name=renamed, billing_email="modified@example.com")
        contracts = self.expect(self.api("GET", "/api/contracts", self.token("admin")), 200, "Read modified contract")
        row = next(item for item in contracts if item["id"] == second["id"])
        self.require(row["name"] == renamed and row["billing_email"] == "modified@example.com" and row["status"] == "active", "Contract modification/restore mismatch")
        legacy_payload = {key: row.get(key) for key in self.contract_fields if key not in ("customer_id", "billing_email")}
        legacy_payload["id"] = second["id"]
        self.expect(self.api("POST", "/api/contracts", self.token("admin"), legacy_payload), 200, "Legacy contract update")
        contracts = self.expect(self.api("GET", "/api/contracts", self.token("admin")), 200, "Read legacy-updated contract")
        legacy = next(item for item in contracts if item["id"] == second["id"])
        self.require(legacy.get("customer_id") == state["contract"]["customer"]["id"] and legacy.get("billing_email") == "modified@example.com", "Legacy update erased customer or billing links")
        return "Unreferenced contract archive/restore/modify passed; legacy updates preserve customer and billing links"

    def case_be_026(self):
        store = self.expect(self.api("GET", "/api/app-store", self.token("admin")), 200, "Read App Store")
        agents = store["agents"]
        groups = {agent["fabric_group"] for agent in agents}
        components = {agent["fabric_group"] for agent in agents if agent["phase"] == "Component"}
        layers = groups - components
        self.require(len(agents) == 38 and store["counts"]["agents_total"] == 38, "App Store does not contain exactly 38 agents")
        self.require(len(layers) == 5 and len(components) == 3, f"Agent layer/component split is {len(layers)}/{len(components)}")
        retired = {"Status Drafter", "Executive Briefing", "Health Predictor", "Template Guardian"}
        self.require(all("copilot" not in agent["name"].lower() and agent["name"] not in retired for agent in agents), "Retired agent name found")
        self.require(all(agent.get("boundary_not_do") and agent.get("preconditions") for agent in agents), "Agent trust boundary or preconditions missing")
        return "38 canonical agents span 5 layers + 3 components with trust boundaries and no retired names"

    def case_be_027(self):
        self.expect(self.api("POST", "/api/modules/toggle", self.token("consultant"), {"id": "expenses", "enabled": 0}), 403, "Non-admin module toggle")
        self.expect(self.api("POST", "/api/modules/toggle", self.token("admin"), {"id": "expenses", "enabled": 0}), 200, "Admin module toggle")
        self.expect(self.api("POST", "/api/modules/toggle", self.token("admin"), {"id": "expenses", "enabled": 1}), 200, "Restore module toggle")
        self.expect(self.api("POST", "/api/modules/toggle", self.token("admin"), {"id": "invoicing", "enabled": 1}), 400, "Enable preview module")
        self.expect(self.api("POST", "/api/agents/toggle", self.token("consultant"), {"name": "Program Pulse", "enabled": 0}), 403, "Non-admin agent toggle")
        self.expect(self.api("POST", "/api/agents/toggle", self.token("admin"), {"name": "Program Pulse", "enabled": 0}), 200, "Admin agent toggle")
        self.expect(self.api("POST", "/api/agents/toggle", self.token("admin"), {"name": "Program Pulse", "enabled": 1}), 200, "Restore agent toggle")
        return "Module/agent toggle 403/200, restoration, and preview-enable 400 passed"

    def case_be_028(self):
        store = self.expect(self.api("GET", "/api/app-store", self.token("admin")), 200, "Read agents for offline run")
        selected = {agent["name"]: agent for agent in store["agents"] if agent["name"] == "Program Pulse" or agent["fabric_group"] == "Milestone Hub"}
        self.require(len(selected) == 6, f"Expected 6 core/Milestone Hub agents, found {len(selected)}")
        for name in selected:
            self.expect(self.api("POST", "/api/agents/toggle", self.token("admin"), {"name": name, "enabled": 1}), 200, f"Enable {name}")
        for name, agent in selected.items():
            response = self.expect(self.api("POST", "/api/agents/run", self.token("consultant"), {"name": name, "prompt": "Nightly offline verification"}), 200, f"Offline run {name}")
            self.require(response.get("engine") == "hub-live-engine" and isinstance(response.get("reply"), str) and response["reply"], f"Offline engine reply missing for {name}")
        for name, agent in selected.items():
            self.expect(self.api("POST", "/api/agents/toggle", self.token("admin"), {"name": name, "enabled": 1 if agent["enabled"] else 0}), 200, f"Restore {name}")
        return "All 6 core/Milestone Hub agents ran offline with hub-live-engine and no KeyError/500"

    def case_be_029(self):
        response = self.api("POST", "/api/mistral/test", self.token("admin"), {})
        self.expect(response, 400, "Unconfigured Mistral test")
        self.require(response.status != 500 and "NameError" not in response.raw, "Mistral test leaked NameError/500")
        program = self.create_program("BE029")
        project_id = self.add_project(program["id"], "BE029-Added")
        self.require(bool(project_id), "Project creation returned no ID")
        return f"Mistral test returned clean 400; project {project_id} creation returned 200"

    def case_be_030(self):
        self.expect(self.api("POST", "/api/exports/save-file", body={"filename": "unauth.txt", "text": "no"}), 401, "Unauthenticated export")
        saved = self.expect(self.api("POST", "/api/exports/save-file", self.token("viewer"), {"filename": "nightly.txt", "text": "nightly ✓"}), 200, "Save export")
        path = Path(saved["path"])
        self.require(path.parent == Path(self.export_dir) and path.read_text(encoding="utf-8") == "nightly ✓", "Export did not write exact UTF-8 content in isolated export dir")
        escape = Path(self.export_dir).parent / "nightly-escape.txt"
        self.expect(self.api("POST", "/api/exports/save-file", self.token("viewer"), {"filename": "../nightly-escape.txt", "text": "blocked"}), 400, "Export traversal")
        self.require(not escape.exists(), "Export traversal created an outside file")
        self.expect(self.api("POST", "/api/exports/backup-db", self.token("consultant"), {}), 403, "Consultant DB backup")
        backup = self.expect(self.api("POST", "/api/exports/backup-db", self.token("admin"), {}), 200, "Admin DB backup")
        connection = sqlite3.connect(backup["path"])
        try:
            integrity = connection.execute("PRAGMA integrity_check").fetchone()[0]
            users = connection.execute("SELECT COUNT(*) FROM users").fetchone()[0]
        finally:
            connection.close()
        self.require(integrity == "ok" and users >= 7 and backup["filename"].endswith(".db"), "Backup SQLite file is invalid")
        return "Export write/401/traversal 400 and backup 403/200 with valid SQLite integrity passed"



def resolve_output_dir():
    candidates = []
    if os.environ.get("HUB_NIGHTLY_DIR"):
        candidates.append(Path(os.environ["HUB_NIGHTLY_DIR"]).expanduser())
    candidates.extend((Path.home() / "storage" / "shared" / "Download" / "thehub" / "Nightly_Test_Runs", Path("/sdcard/Download/thehub/Nightly_Test_Runs"), ROOT / "exports" / "Nightly_Test_Runs"))
    errors = []
    for candidate in candidates:
        try:
            candidate.mkdir(parents=True, exist_ok=True)
            with tempfile.NamedTemporaryFile(dir=candidate, prefix=".nightly-write-", delete=True):
                pass
            return candidate
        except OSError as exc:
            errors.append(f"{candidate}: {exc}")
    raise RuntimeError("No writable nightly output directory: " + "; ".join(errors))


def verdict_for(results, manual_blockers):
    if any(result["priority"].upper() == "P0" and result["status"] != "PASS" for result in results):
        return "NO-GO"
    if any(str(case.get("priority", "")).upper() == "P0" for case in manual_blockers):
        return "NO-GO"
    failures = sum(result["status"] == "FAIL" for result in results)
    blocked = sum(result["status"] == "BLOCKED" for result in results)
    spotchecks = sum(result["status"] == "MANUAL_SPOTCHECK" for result in results)
    if failures == 0 and blocked == 0 and spotchecks == 0 and not manual_blockers:
        return "GO"
    return "CONDITIONAL"


def atomic_write(path, content):
    if isinstance(content, str):
        content = content.encode("utf-8")
    descriptor, temporary = tempfile.mkstemp(dir=path.parent, prefix=".nightly-", suffix=".tmp")
    try:
        with os.fdopen(descriptor, "wb") as handle:
            handle.write(content)
        os.replace(temporary, path)
    finally:
        if os.path.exists(temporary):
            os.unlink(temporary)


def write_reports(output_dir, registry, args, results, agent, started_at):
    if ui_enabled(args):
        existing = {result["id"] for result in results}
        reason = agent.global_error or "UI runner did not return a result"
        for spec in registry.frontend_specs:
            if spec.id not in existing:
                results.append(frontend_error_result(spec, reason, "FAIL" if agent.ui_mode == "STATIC_API_GUARD_FAILED" else "BLOCKED"))
        if agent.ui_mode == "NOT_RUN":
            agent.ui_mode = "STATIC_API_WITH_MANUAL_SPOTCHECK"
    finished_at = datetime.now(timezone.utc)
    verdict = verdict_for(results, registry.data.manual_blockers)
    if any(check["status"] != "PASS" for check in agent.ui_static_checks):
        verdict = "NO-GO"
    counts = {status: sum(result["status"] == status for result in results) for status in ("PASS", "FAIL", "BLOCKED", "MANUAL_SPOTCHECK")}
    date_key = started_at.strftime("%Y%m%d")
    stem = f"nightly_test_results_{date_key}"
    paths = {extension: output_dir / f"{stem}.{extension}" for extension in ("md", "json", "csv")}
    spec_by_id = {spec.id: spec for spec in registry.specs + registry.frontend_specs}
    duration_ms = round(sum(result["duration_ms"] for result in results), 1)
    payload = {
        "agent": "Manual Nightly Test Agent",
        "schema_version": 2,
        "started_at": started_at.isoformat(),
        "finished_at": finished_at.isoformat(),
        "workbook": {"loaded": registry.data.loaded, "source": registry.data.path, "tabs": list(registry.data.sheets)},
        "selection": {"plan": args.plan, "workflow": args.workflow, "backend_only": args.backend_only, "port": args.port},
        "ui": {
            "mode": agent.ui_mode,
            "scope": "PASS covers only the stated static/API assertions; visual rendering and interactive clicks require MANUAL_SPOTCHECK.",
            "static_checks": agent.ui_static_checks,
            "view_checks": agent.ui_view_checks,
        },
        "verdict": verdict,
        "summary": {
            "total": len(results),
            **{key.lower(): value for key, value in counts.items()},
            "manual_blockers": len(registry.data.manual_blockers),
            "duration_ms": duration_ms,
            "static_ui_total": len(agent.ui_static_checks),
            "static_ui_pass": sum(check["status"] == "PASS" for check in agent.ui_static_checks),
            "static_ui_fail": sum(check["status"] != "PASS" for check in agent.ui_static_checks),
            "view_api_total": len(agent.ui_view_checks),
            "view_api_pass": sum(bool(check.get("ok")) for check in agent.ui_view_checks),
        },
        "global_error": agent.global_error,
        "plan_titles": registry.plan_titles,
        "results": results,
        "manual_blockers": [{"id": case["id"], "title": case["title"], "plan_id": case["plan_id"]} for case in registry.data.manual_blockers],
    }
    atomic_write(paths["json"], json.dumps(payload, ensure_ascii=False, indent=2) + "\n")
    csv_buffer = io.StringIO(newline="")
    writer = csv.DictWriter(csv_buffer, fieldnames=("record_type", "id", "plan_id", "priority", "status", "duration_ms", "detail", "title"))
    writer.writeheader()
    for result in results:
        writer.writerow({"record_type": "CASE", **result, "title": spec_by_id[result["id"]].title})
    for check in agent.ui_static_checks:
        writer.writerow({"record_type": "STATIC_UI", "id": check["id"], "plan_id": "UI", "priority": "GATE", "status": check["status"], "duration_ms": 0, "detail": check["detail"], "title": check["name"]})
    for index, check in enumerate(agent.ui_view_checks, 1):
        writer.writerow({"record_type": "VIEW_API", "id": f"VIEW-{index:03d}", "plan_id": "UI", "priority": "CONTRACT", "status": "PASS" if check.get("ok") else "FAIL", "duration_ms": 0, "detail": check.get("detail", ""), "title": f"{check.get('view', '')} {check.get('path', '')}"})
    atomic_write(paths["csv"], csv_buffer.getvalue())
    lines = [
        "# Manual Nightly Test Agent",
        "",
        f"- **Started:** {started_at.isoformat()}",
        f"- **Finished:** {finished_at.isoformat()}",
        f"- **Verdict:** **{verdict}**",
        f"- **Workbook:** `{registry.data.path}`",
        f"- **Selection:** plan={args.plan or 'all'}, workflow={args.workflow or 'all'}, backend_only={args.backend_only}, port={args.port}",
        f"- **Results:** {len(results)} total / {counts['PASS']} PASS / {counts['FAIL']} FAIL / {counts['BLOCKED']} BLOCKED / {counts['MANUAL_SPOTCHECK']} MANUAL_SPOTCHECK",
        f"- **Manual blockers:** {len(registry.data.manual_blockers)}",
        f"- **UI mode:** {agent.ui_mode}",
        "",
        "## Gate Verdict",
        "",
        "`NO-GO` when any P0 case does not PASS (including FAIL, BLOCKED, or MANUAL_SPOTCHECK); `GO` only with zero failures, blocked cases, manual blockers, and MANUAL_SPOTCHECK results; otherwise `CONDITIONAL`.",
        "",
        "FE `PASS` covers only the stated automated static/API assertions. It does not claim visual rendering, computed layout, console cleanliness, or interactive click execution; those checks remain `MANUAL_SPOTCHECK`.",
        "",
    ]
    if agent.global_error:
        lines.extend(("## Runner Error", "", agent.global_error, ""))
    if agent.ui_static_checks:
        lines.extend(("## Static UI Governance", "", "| Check | Name | Status | Detail |", "|---|---|---|---|"))
        for check in agent.ui_static_checks:
            values = [check["id"], check["name"], check["status"], check["detail"]]
            lines.append("| " + " | ".join(str(value).replace("|", "\\|").replace("\n", " ") for value in values) + " |")
        lines.append("")
    if agent.ui_view_checks:
        lines.extend(("## Live View API Contracts", "", "| View | Endpoint | Status | Result | Detail |", "|---|---|---:|---|---|"))
        for check in agent.ui_view_checks:
            values = [check.get("view", ""), check.get("path", ""), check.get("status", 0), "PASS" if check.get("ok") else "FAIL", check.get("detail", "")]
            lines.append("| " + " | ".join(str(value).replace("|", "\\|").replace("\n", " ") for value in values) + " |")
        lines.append("")
    lines.extend(("## Results", "", "| Case | Title | Plan | Priority | Status | ms | Detail |", "|---|---|---|---|---|---:|---|"))
    for result in results:
        spec = spec_by_id[result["id"]]
        values = [result["id"], spec.title, result["plan_id"], result["priority"], result["status"], str(result["duration_ms"]), result["detail"]]
        lines.append("| " + " | ".join(str(value).replace("|", "\\|").replace("\n", " ") for value in values) + " |")
    lines.extend(("", "## Manual Blockers", ""))
    if registry.data.manual_blockers:
        for case in registry.data.manual_blockers:
            lines.append(f"- **{case['id']}** {case['title']} ({case['plan_id']})")
    spotchecks = [result for result in results if result["status"] == "MANUAL_SPOTCHECK"]
    if spotchecks:
        lines.append("### Manual phone-browser spotchecks (not executed)")
        for result in spotchecks:
            spec = spec_by_id[result["id"]]
            lines.append(f"- **{result['id']}** — {spec.check or spec.title or result['id']}")
    if not registry.data.manual_blockers and not spotchecks:
        lines.append("None")
    lines.extend(("", "## Plan Titles", ""))
    for plan_id in sorted(registry.plan_titles):
        lines.append(f"- **{plan_id}:** {registry.plan_titles[plan_id]}")
    atomic_write(paths["md"], "\n".join(lines) + "\n")
    summary_lines = [
        f"Manual Nightly Test Agent — {verdict}",
        f"Started: {started_at.isoformat()}",
        f"Workbook: {registry.data.path}",
        f"Results: {len(results)} total; {counts['PASS']} PASS; {counts['FAIL']} FAIL; {counts['BLOCKED']} BLOCKED; {counts['MANUAL_SPOTCHECK']} MANUAL_SPOTCHECK; {len(registry.data.manual_blockers)} manual blockers",
        f"UI mode: {agent.ui_mode}",
        f"Static UI: {sum(check['status'] == 'PASS' for check in agent.ui_static_checks)}/{len(agent.ui_static_checks)} PASS; view API contracts: {sum(bool(check.get('ok')) for check in agent.ui_view_checks)}/{len(agent.ui_view_checks)} PASS",
        "Scope: FE PASS is static/API only; visual rendering and interactive clicks are not claimed.",
        f"Failed IDs: {', '.join(result['id'] for result in results if result['status'] == 'FAIL') or 'none'}",
        f"Blocked IDs: {', '.join(result['id'] for result in results if result['status'] == 'BLOCKED') or 'none'}",
        f"Manual spotcheck IDs: {', '.join(result['id'] for result in results if result['status'] == 'MANUAL_SPOTCHECK') or 'none'}",
        f"Reports: {paths['md']}; {paths['json']}; {paths['csv']}",
    ]
    if agent.global_error:
        summary_lines.append(f"Runner error: {agent.global_error}")
    latest = output_dir.parent / "latest_test_log.txt"
    atomic_write(latest, "\n".join(summary_lines) + "\n")
    return verdict, paths, latest


def parse_args(argv=None):
    parser = argparse.ArgumentParser(description="Run the workbook-driven Manual Nightly Test Agent against an isolated loopback Hub server.")
    parser.add_argument("--plan", choices=tuple(PLAN_TITLES))
    parser.add_argument("--workflow", choices=tuple(WORKFLOW_SHEETS))
    parser.add_argument("--backend-only", action="store_true")
    parser.add_argument("--workbook")
    parser.add_argument("--port", type=int, default=8099)
    args = parser.parse_args(argv)
    if not 1 <= args.port <= 65535:
        parser.error("--port must be between 1 and 65535")
    if args.backend_only and args.workflow:
        parser.error("--backend-only and --workflow cannot be combined")
    return args


def main(argv=None):
    args = parse_args(argv)
    output_dir = resolve_output_dir()
    started_at = datetime.now(timezone.utc)
    registry = None
    agent = None
    specs = []
    results = []
    try:
        data = load_workbook(args.workbook)
        registry = CaseRegistry(data)
        specs = registry.select(args.plan, args.workflow, args.backend_only)
        if not specs:
            raise WorkbookError("No test cases match the requested filters")
        agent = NightlyAgent(registry, args)
        results = agent.run(specs)
    except Exception as exc:
        if registry is None:
            registry = CaseRegistry(WorkbookData(users=fallback_users(), plans=dict(PLAN_TITLES)))
            specs = registry.select(args.plan, args.workflow, args.backend_only)
        if agent is None:
            agent = NightlyAgent(registry, args)
        agent.global_error = f"{type(exc).__name__}: {exc}"
        if not results:
            results = [{"id": spec.id, "plan_id": spec.plan_id, "priority": spec.priority, "status": "BLOCKED", "duration_ms": 0.0, "detail": agent.global_error} for spec in specs]
    verdict, paths, latest = write_reports(output_dir, registry, args, results, agent, started_at)
    counts = {status: sum(result["status"] == status for result in results) for status in ("PASS", "FAIL", "BLOCKED", "MANUAL_SPOTCHECK")}
    print(f"VERDICT {verdict}  TOTAL {len(results)}  PASS {counts['PASS']}  FAIL {counts['FAIL']}  BLOCKED {counts['BLOCKED']}  MANUAL_SPOTCHECK {counts['MANUAL_SPOTCHECK']}  MANUAL_BLOCKERS {len(registry.data.manual_blockers)}")
    print(f"REPORTS {paths['md']} {paths['json']} {paths['csv']}")
    print(f"LATEST {latest}")
    return 0 if verdict == "GO" else 1


if __name__ == "__main__":
    sys.exit(main())
