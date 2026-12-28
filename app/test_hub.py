"""Exact test routine for The Hub. Run: python3 test_hub.py  (server must NOT be running; it starts its own on :8099)"""
import json, os, subprocess, sys, time, urllib.request, urllib.error, tempfile
import signal
os.environ["HUB_DB_PATH"] = os.path.join(tempfile.mkdtemp(), "test.db")

PORT = 8099
BASE = f"http://127.0.0.1:{PORT}"
os.chdir(os.path.dirname(os.path.abspath(__file__)))

proc = subprocess.Popen([sys.executable, "server.py"], env={**os.environ, "PORT": str(PORT)},
                        stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
time.sleep(5)

def call(p, body=None, tok=None):
    h = {"Content-Type": "application/json"}
    if tok: h["X-Auth-Token"] = tok
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(BASE + "/api" + p, data=data, headers=h, method="POST" if body is not None else "GET")
    try:
        with urllib.request.urlopen(req) as r:
            raw = r.read()
            try: return r.status, json.loads(raw)
            except Exception: return r.status, raw[:200]
    except urllib.error.HTTPError as e:
        raw = e.read().decode()[:400]
        try: return e.code, json.loads(raw)
        except Exception: return e.code, raw

results = []
def chk(name, cond): results.append((name, bool(cond))); print(("PASS" if cond else "FAIL"), name)

try:
    s0, b0 = call("/version")
    chk("GET /api/version 200", s0 == 200)
    with urllib.request.urlopen(BASE + "/") as r: chk("static / 200", r.status == 200)
    chk("unauth timereport 401", call("/timereport")[0] == 401)
    chk("unauth timereports 401", call("/timereports")[0] == 401)
    chk("bad login 401", call("/login", {"username": "x", "password": "y"})[0] == 401)
    s, r = call("/login", {"username": "mokafor", "password": "hub123"}); tok = r.get("token", "")
    chk("login 200 + token", s == 200 and bool(tok))
    s, reps = call("/timereports", tok=tok)
    chk("own reports only", s == 200 and all(x["owner"] == "mokafor" for x in reps))
    s, e = call("/timereport", tok=tok)
    chk("own entries only", s == 200 and all(x["owner"] == "mokafor" for x in e["entries"]))
    s, _c = call("/contracts", {"name": "Contract A", "client_name": "ClientA", "supplier_entity": "SupplierA", "currency": "SEK", "default_hourly_rate": 1200, "total_budget": 2404800, "default_period_hours": 203, "is_default": 1}, tok=tok)
    _cid = _c.get("id", "")
    call("/programs/contracts", {"program_id": "PRG-01", "contracts": [[_cid, True]]}, tok=tok)
    s, r2 = call("/timereports/add", {"program_id": "PRG-01", "contract_id": _cid, "project_id": "PRJ-02", "period_start": "2026-12-01", "period_end": "2026-12-31"}, tok=tok)
    chk("create report 200", s == 200)
    chk("duplicate 409", call("/timereports/add", {"program_id": "PRG-01", "contract_id": _cid, "project_id": "PRJ-02", "period_start": "2026-12-01", "period_end": "2026-12-31"}, tok=tok)[0] == 409)
    chk("submit 200", call("/timereports/status", {"id": r2.get("id", ""), "status": "submitted"}, tok=tok)[0] == 200)
    s, h = call("/timereports/history?report_id=" + r2.get("id", ""), tok=tok)
    chk("history >=2 entries", s == 200 and len(h) >= 2)
    s, _ = call("/timereport/add", {"deliverable_id":"","owner":"mokafor","hours":8,"week":"2026-12-07","project_id":"PRJ-02","day":"2026-12-08","note":""}, tok=tok)
    s, h2 = call("/timereports/history?report_id=" + r2.get("id", ""), tok=tok)
    acts = [x.get("action") for x in h2]
    chk("audit: Created + Hours updated logged", "Created" in acts and "Hours updated" in acts)
    s, r5 = call("/timereport/add", {"deliverable_id":"","owner":"mokafor","hours":3,"week":"2026-12-07","project_id":"PRJ-C1","day":"2026-12-09","note":""}, tok=tok)
    s, h3 = call("/timereports/history?report_id=" + r2.get("id", ""), tok=tok)
    chk("audit: Project added logged", any(x.get("action") == "Project added" for x in h3))
    s, ra = call("/login", {"username": "areinhart", "password": "hub123"})
    s, reps2 = call("/timereports", tok=ra.get("token", ""))
    chk("admin sees all", s == 200 and len(reps2) >= 2)
    for ep in ["dashboard","program","roadmap","gates","deliverables","org","users","workstreams","raid","ledger","readiness","timereport","timereports","expenses","settings","sapphases","modules","programs","errors"]:
        s, _ = call("/" + ep, tok=tok)
        chk(f"GET /api/{ep} 200", s == 200)
    s, _ = call("/timereport/add", {"deliverable_id":"","owner":"mokafor","hours":8,"week":"2026-12-07","project_id":"PRJ-02","day":"2026-12-08","note":""}, tok=tok)
    chk("timereport/add 8h", s == 200)
    s, r4 = call("/timereports/add", {"program_id": "PRG-01", "contract_id": _cid, "period": "2027-01", "period_start": "2027-01-01", "period_end": "2027-01-31"}, tok=tok)
    s, reps3 = call("/timereports", tok=tok)
    chk("created report owned by session user & visible", s == 200 and any(x["id"] == r4.get("id") and x["owner"] == "mokafor" for x in reps3))
    import urllib.request as _u
    with _u.urlopen(_u.Request(BASE + "/api/ledger", headers={"X-Auth-Token": tok})) as _r:
        _ct = _r.headers.get("Content-Type", ""); _lr = json.loads(_r.read())
    chk("GET /api/ledger JSON 200", _ct == "application/json" and isinstance(_lr, list))
    s, a = call("/ledger/add", {"title": "T"}, tok=tok)
    chk("ledger/add", s == 200)
    chk("ledger/update", call("/ledger/update", {"id": a["id"], "title": "T2", "status": "closed"}, tok=tok)[0] == 200)
    chk("ledger/delete", call("/ledger/delete", {"id": a["id"]}, tok=tok)[0] == 200)
    s, a2 = call("/timereports/add", {"program_id": "PRG-01", "contract_id": _cid, "period_start": "2027-02-01", "period_end": "2027-02-28"}, tok=tok)
    chk("attachment upload (pdf)", call("/timereports/attachment", {"id": a2["id"], "name": "x.pdf", "size": 1000, "data": "JVBERi0="}, tok=tok)[0] == 200)
    chk("attachment locked after submit", call("/timereports/status", {"id": a2["id"], "status": "submitted"}, tok=tok)[0] == 200 and call("/timereports/attachment", {"id": a2["id"], "name": "y.pdf", "size": 1, "data": "x"}, tok=tok)[0] == 409)
    chk("settings roundtrip", call("/settings/set", {"key": "hourly_rate", "value": "1200.00"}, tok=tok)[0] == 200)
    s, inv = call("/timereports/invoice?report_id=" + r2.get("id", ""), tok=tok)
    chk("invoice endpoint", s == 200 and inv.get("invoice_no", "").startswith("INV-") and isinstance(inv.get("lines"), list) and "amount" in inv)
    s, c1 = call("/contracts", {"name": "Contract A", "client_name": "ClientA", "supplier_entity": "SupplierA", "currency": "SEK", "default_hourly_rate": 1200, "total_budget": 2404800, "default_period_hours": 203, "is_default": 1}, tok=tok)
    chk("contract create", s == 200 and c1.get("id", "").startswith("CTR-"))
    cid = c1["id"]
    s, c2 = call("/contracts", {"name": "Contract B", "supplier_entity": "SupplierB"}, tok=tok)
    chk("contract B", s == 200)
    s, _ = call("/programs/contracts", {"program_id": "PRG-01", "contracts": [[cid, True], [c2["id"], False]]}, tok=tok)
    chk("program-contracts link", s == 200)
    s, lr = call("/timereports", tok=tok)
    chk("list has joins (program/contract names)", s == 200 and all("program_name" in x and "client_name" in x for x in lr))
    s, a3 = call("/timereports/add", {"program_id": "PRG-01", "contract_id": cid, "period": "2027-03", "period_start": "2027-03-01", "period_end": "2027-03-31", "worker_name": "mokafor"}, tok=tok)
    chk("period create (program+contract)", s == 200)
    chk("dup 409 with next_version", call("/timereports/add", {"program_id": "PRG-01", "contract_id": cid, "period": "2027-03", "period_start": "2027-03-01", "period_end": "2027-03-31", "worker_name": "mokafor"}, tok=tok)[0] == 409)
    s, v2 = call("/timereports/add", {"program_id": "PRG-01", "contract_id": cid, "period": "2027-03", "period_start": "2027-03-01", "period_end": "2027-03-31", "worker_name": "mokafor", "create_new_version": True}, tok=tok)
    chk("new version v2", s == 200 and v2.get("version") == 2)
    s, det = call("/timereport/" + a3["id"] + "/detail", tok=tok)
    chk("detail: budget+mapped+contract", s == 200 and "budget" in det and "mapped_projects" in det and det["contract"]["name"] == "Contract A" and det["budget"]["allocated_hours"] == 203)
    s, lk = call("/timereport/TR-SEED2/link", {"program_id": "PRG-01", "contract_id": cid}, tok=tok)
    chk("legacy link clears needs_link", s == 200)
    call("/programs/add", {"name": "Program Y"}, tok=tok)
    import urllib.request as _u
    with _u.urlopen(_u.Request(BASE + "/api/programs", headers={"X-Auth-Token": tok})) as _r:
        _pg2 = next(p["id"] for p in json.loads(_r.read()) if p["name"] == "Program Y")
    s, pps = call("/programs/projects", {"program_id": _pg2, "project_ids": ["PRJ-V1"]}, tok=tok)
    chk("mapping move 409 without confirm", s == 409)
    s, pps2 = call("/programs/projects", {"program_id": _pg2, "project_ids": ["PRJ-V1"], "confirm_move": True}, tok=tok)
    chk("mapping move with confirm + projects.program_id sync", s == 200)
    s, imp = call("/resources/import-existing", {}, tok=tok)
    chk("import-existing imports real users", s == 200 and imp["imported_count"] >= 4 and imp["skipped_generic"] >= 0)
    s, rl = call("/resources", tok=tok)
    res = rl["resources"]; chk("resources list", s == 200 and len(res) >= 4 and "filter_options" in rl)
    rid = res[0]["id"]
    s, r1 = call("/resources", {"id": rid, "full_name": res[0]["full_name"], "skills": [{"name": "SAP", "proficiency": 3}, {"name": "SQL", "proficiency": 2}], "department": "IT"}, tok=tok)
    chk("resource update + skills", s == 200)
    s, al = call("/resources/allocations", {"resource_id": rid, "allocation_type": "hard", "input_mode": "pct", "allocation_pct": 60, "start_date": "2026-12-01", "end_date": "2027-03-31"}, tok=tok)
    s, al2 = call("/resources/allocations", {"resource_id": rid, "allocation_type": "hard", "input_mode": "pct", "allocation_pct": 60, "start_date": "2026-12-01", "end_date": "2027-03-31"}, tok=tok)
    s, cap = call("/resources/capacity?bucket=month&periods=4&start=2026-12-01", tok=tok)
    row = next(r for r in cap["rows"] if r["resource_id"] == rid)
    dec = row["cells"][0]
    chk("120% conflict detected", dec["utilization_pct"] == 120)
    s, off = call("/resources/time-off", {"resource_id": rid, "start_date": "2027-01-04", "end_date": "2027-01-08", "reason_type": "vacation"}, tok=tok)
    chk("time-off create", s == 200)
    s, cap2 = call("/resources/capacity?bucket=month&periods=4&start=2026-12-01", tok=tok)
    jan = next(r for r in cap2["rows"] if r["resource_id"] == rid)["cells"][1]
    chk("time-off reduces net capacity", jan["time_off"] == 40 and jan["net"] < jan["capacity"])
    s, sug = call("/resources/suggestions?skill=SAP&hours_per_week=20&start_date=2026-12-01&end_date=2027-03-31", tok=tok)
    chk("suggestions ranked", s == 200 and isinstance(sug, list))
    s, act = call("/resources/actuals?date_from=2026-12-01&date_to=2026-12-31", tok=tok)
    chk("actuals reconcile", s == 200 and all("status_flag" in a for a in act))
    s, ov = call("/resources/overview", tok=tok)
    chk("overview kpis+conflicts", s == 200 and ov["kpis"]["over_allocated_count"] >= 1 and "capacity_trend" in ov)
    s, det = call("/resources/" + rid, tok=tok)
    chk("resource detail", s == 200 and "skills" in det and "allocations" in det)
    s, rr = call("/resources/reassign-owner", {"entity_type": "deliverable", "id": "DEL-001", "resource_id": rid}, tok=tok)
    chk("reassign-owner", s == 200)
    s, pd = call("/program-dashboard", tok=tok)
    chk("program-dashboard payload", s == 200 and all(k in pd for k in ("meta","kpis","roadmap","burndown","projects_overview","status_distribution","risk_summary","by_workstream","hours_trend","resource_utilization")))
    s, pd2 = call("/program-dashboard?program_id=PRG-01&date_from=2026-01-01&date_to=2026-12-31", tok=tok)
    chk("dashboard filters+no div0", s == 200 and pd2["kpis"]["deliverables_progress_pct"] is not None)
    s, ks = call("/kanban/setup", tok=tok)
    chk("kanban/setup", s == 200 and "unassigned_project_ids" in ks and ks["contracts_enabled"] == True and "setup_steps" in ks)
    s, mv = call("/kanban/move-project-program", {"project_id": "PRJ-C1", "target_program_id": _pg2}, tok=tok)
    chk("move conflict 409", s == 409 and mv.get("conflict"))
    chk("move with confirm", call("/kanban/move-project-program", {"project_id": "PRJ-C1", "target_program_id": _pg2, "confirm_move": True}, tok=tok)[0] == 200)
    s, pf = call("/kanban/program-flow?mode=deliverables", tok=tok)
    chk("program-flow deliverables", s == 200 and "deliverable_columns" in pf and "cards" in pf and "phases" in pf)
    s, mc = call("/kanban/move-card", {"entity_type": "deliverable", "id": "DEL-006", "target_column": "completed"}, tok=tok)
    chk("move-card needs evidence 409", s == 409 and mc.get("needs_evidence"))
    chk("move-card with evidence", call("/kanban/move-card", {"entity_type": "deliverable", "id": "DEL-006", "target_column": "completed", "evidence_link": "http://x"}, tok=tok)[0] == 200)
    chk("move-card project phase", call("/kanban/move-card", {"entity_type": "project", "id": "PRJ-C1", "target_column": "Realize"}, tok=tok)[0] == 200)
    chk("reorder", call("/kanban/reorder", {"entity_type": "deliverable", "ids": ["DEL-006", "DEL-002"]}, tok=tok)[0] == 200)
    s, cu = call("/customers", {"name": "ClientA", "code": "CA"}, tok=tok)
    chk("customer create", s == 200 and cu.get("id", "").startswith("CUST-"))
    s, cul = call("/customers", tok=tok)
    chk("customers list+backfill", s == 200 and any(c["name"] == "ClientA" for c in cul))
    s, ul = call("/users", tok=tok)
    chk("users never leak password", s == 200 and all("password" not in u for u in ul))
    s, st = call("/settings", tok=tok)
    sp = next((r for r in st["program_settings"] if r["key"] == "smtp_password"), None)
    chk("smtp password masked", sp is None or sp["value"] in ("", "•" * 8))
    s, lg = call("/login", {"username": "mokafor", "password": "hub123"})
    chk("pbkdf2 login upgrade", s == 200)
    import sqlite3 as _s3
    _d = _s3.connect(os.environ["HUB_DB_PATH"])
    chk("password stored hashed", _d.execute("SELECT password FROM users WHERE username='mokafor'").fetchone()[0].startswith("pbkdf2$"))
    _d.close()
    s, ts = call("/timereports?supplier_entity=SupplierA", tok=tok)
    chk("supplier_entity filter no 500", s == 200)
    s, gt = call("/timereports/overview-gantt", tok=tok)
    chk("gantt only created periods", s == 200 and len(gt["periods"]) >= 1 and all(p.get("report_id") for p in gt["periods"]) and "kpis" in gt)
    cur_ym = __import__("datetime").date.today().strftime("%Y-%m")
    s, gt3 = call("/timereports/add", {"program_id": "PRG-01", "contract_id": _cid, "period": cur_ym, "period_start": cur_ym + "-01", "period_end": cur_ym + "-28"}, tok=tok)
    s, gt4 = call("/timereports/overview-gantt", tok=tok)
    ps = [p["period"] for p in gt4["periods"]]
    past = [p for p in ps[1:] if p < cur_ym]; fut = [p for p in ps[1:] if p > cur_ym]
    chk("current month first then descending", ps[0] == cur_ym and past == sorted(past, reverse=True) and fut == sorted(fut))
    s, gt2 = call("/timereports/overview-gantt?year=2026", tok=tok)
    chk("gantt 401 unauth", call("/timereports/overview-gantt")[0] == 401)
    for st in ("submitted", "approved", "invoiced", "paid"):
        s, _ = call("/timereports/status", {"id": r2["id"], "status": st}, tok=tok)
        chk(f"status {st}", s == 200)
    s, ib = call("/timereports/invoice-basis?report_id=" + r2["id"], tok=tok)
    chk("invoice-basis payload", s == 200 and all(k in ib for k in ("weekly_breakdown","project_breakdown","daily_entries","totals","approval_trail","suggested_recipients")))
    s, sn = call("/timereports/invoice-basis/send", {"report_ids": [r2["id"]], "to": "billing@example.com", "mark_as_invoiced": False}, tok=tok)
    chk("invoice-basis send + log", s == 200 and sn["sent"][0]["invoice_basis_ref"].startswith("IB-"))
    s, bad = call("/timereports/invoice-basis/send", {"report_ids": [r2["id"]], "to": "not-an-email"}, tok=tok)
    chk("send rejects bad email", bad if isinstance(bad, int) else s == 400)
    s, ks2 = call("/kanban/setup", tok=tok)
    chk("setup enriched", s == 200 and "customers" in ks2 and "unlinked_contract_ids" in ks2 and "wip_limit_default" in ks2 and ks2["setup_steps"]["has_programs"])
    s, pf2 = call("/kanban/program-flow?mode=phases", tok=tok)
    ph_ids = {p["id"] for p in pf2["phases"]}
    chk("phase flow column_id matches phases[].id", all(c["column_id"] in ph_ids for c in pf2["cards"]))
    chk("unassign via null target", call("/kanban/move-project-program", {"project_id": "PRJ-C1", "target_program_id": None}, tok=tok)[0] == 200)
    chk("deliverables/update evidence guard", call("/deliverables/update", {"id": "DEL-007", "state": "completed"}, tok=tok)[0] == 409)
    s, pd3 = call("/program-dashboard", tok=tok)
    rs = pd3["risk_summary"]
    chk("risk donut math consistent", rs["total"] == sum(rs["counts"].values()) == pd3["kpis"]["open_risks"])
    s, gt2 = call("/timereports/overview-gantt?year=2026", tok=tok)
    weeks = [w["iso_week"] for m in gt2.get("periods", []) for w in m["weeks"]]
    chk("unique non-duplicated gantt weeks", len(weeks) == len(set(weeks)))
    # log 8h in current period -> week fill
    if gt3.get("id"):
        call("/timereport/add", {"deliverable_id": "", "owner": "mokafor", "hours": 8, "week": cur_ym + "-08", "project_id": "PRJ-02", "day": cur_ym + "-08", "note": "", "time_report_id": gt3["id"]}, tok=tok)
        s, gt5 = call("/timereports/overview-gantt", tok=tok)
        cp = next(p for p in gt5["periods"] if p["period"] == cur_ym)
        wk = next(w for w in cp["weeks"] if w["logged_hours"] > 0)
        chk("8h week bar data", wk["logged_hours"] == 8 and wk["fill_pct"] > 0 and abs(wk["expected_amount"] - 8 * 1200) < 1)
    import sqlite3 as _s4
    _d = _s4.connect(os.environ["HUB_DB_PATH"])
    chk("status_reports module registered", _d.execute("SELECT COUNT(*) FROM app_modules WHERE name='status_reports' AND enabled=1").fetchone()[0] == 1)
    chk("weekly_status_reports table", _d.execute("SELECT COUNT(*) FROM sqlite_master WHERE name='weekly_status_reports'").fetchone()[0] == 1)
    _d.close()
    s, sr = call("/status-reports/create", {"project_id": "PRJ-C1", "copy_from_last_week": True}, tok=tok)
    chk("wsr create draft", s == 200 and sr.get("id", "").startswith("WSR-"))
    chk("wsr duplicate 409", call("/status-reports/create", {"project_id": "PRJ-C1"}, tok=tok)[0] == 409)
    chk("wsr 401 unauth", call("/status-reports")[0] == 401)
    call("/raid/add", {"type": "risk", "title": "PRJ-C1 critical blocker", "severity": "critical", "status": "open", "owner": "mokafor"}, tok=tok)
    s, lst = call("/status-reports", tok=tok)
    draft = next(r for r in lst["reports"] if r["id"] == sr["id"])
    chk("live RAG flips red on critical raid", draft["hub_rag"] == "red")
    s, sv = call("/status-reports/save", {"id": sr["id"]}, tok=tok)
    chk("wsr save freezes", s == 200)
    chk("update saved 409", call("/status-reports/update", {"id": sr["id"], "summary": "x"}, tok=tok)[0] == 409)
    call("/raid/update", {"id": "RAID-", "status": "closed"}, tok=tok)
    s, sv2 = call("/status-reports/" + sr["id"], tok=tok)
    chk("saved snapshot immutable", sv2["hub_rag"] == "red" and sv2["status"] == "saved")
    chk("mail/test (outbox fallback)", call("/mail/test", {"to": "t@localhost"}, tok=tok)[1].get("via") == "outbox")
    call("/settings/set", {"key": "smtp_host", "value": ""}, tok=tok)
    s, r3 = call("/register", {"username": "newuser1", "password": "secret1", "name": "New User"}, tok=tok)
    chk("register 200 + token", s == 200 and bool(r3.get("token")))
    chk("register duplicate 409", call("/register", {"username": "newuser1", "password": "secret1"})[0] == 409)
    s, rf = call("/forgot", {"username": "mokafor"})
    chk("forgot sends reset mail", s == 200 and 'Reset link sent' in rf.get('message',''))
    import re as _re
    mail = open('mail_outbox.log').read()
    mt = None
    for m2 in _re.finditer(r'token=([0-9a-f]+)', mail): mt = m2  # last (freshest) token
    tok2 = mt.group(1) if mt else ''
    chk('reset link in mail outbox', bool(tok2))
    chk('reset/validate ok', call('/reset/validate', {'token': tok2})[0] == 200)
    chk('reset sets new password', call('/reset', {'token': tok2, 'password': 'newpass123'})[0] == 200)
    chk('login with new password', call('/login', {'username': 'mokafor', 'password': 'newpass123'})[0] == 200)
    chk('reset token single-use', call('/reset', {'token': tok2, 'password': 'other99'})[0] == 400)
    with urllib.request.urlopen(BASE + '/reset?token=' + tok2) as r: chk('/reset page 200', r.status == 200)
finally:
    proc.send_signal(signal.SIGTERM)
    

fails = [n for n, c in results if not c]
print(f"\nTOTAL {len(results)}  FAILS {len(fails)}  {fails}")
sys.exit(1 if fails else 0)
