"""Isolated API contract suite. Run: python3 app/test_hub.py from the repository root."""
import json, os, shutil, socket, subprocess, sys, time, urllib.request, urllib.error, tempfile
import signal
import threading
import traceback

TEST_TEMP_DIR = tempfile.mkdtemp(prefix="thehub-api-")
os.environ["HUB_DB_PATH"] = os.path.join(TEST_TEMP_DIR, "test.db")
os.environ.pop("MISTRAL_API_KEY", None)
os.environ["HUB_EXPORT_DIR"] = tempfile.mkdtemp()
TEST_EXPORT_DIR = os.environ["HUB_EXPORT_DIR"]
os.environ["HUB_NIGHTLY_DIR"] = os.path.join(TEST_TEMP_DIR, "Nightly_Test_Runs")
TEST_NIGHTLY_DIR = os.environ["HUB_NIGHTLY_DIR"]
os.makedirs(TEST_NIGHTLY_DIR, exist_ok=True)
with socket.socket() as sock:
    sock.bind(("127.0.0.1", 0))
    PORT = sock.getsockname()[1]
BASE = f"http://127.0.0.1:{PORT}"
os.chdir(os.path.dirname(os.path.abspath(__file__)))
SERVER_LOG_PATH = os.path.join(TEST_TEMP_DIR, "server.log")
SERVER_LOG = open(SERVER_LOG_PATH, "w+")


def start_server():
    process = subprocess.Popen([sys.executable, "server.py"], env={**os.environ, "PORT": str(PORT)},
                               stdout=SERVER_LOG, stderr=subprocess.STDOUT)
    deadline = time.monotonic() + 20
    while time.monotonic() < deadline:
        if process.poll() is not None:
            SERVER_LOG.flush()
            SERVER_LOG.seek(0)
            raise RuntimeError("server exited during startup:\n" + SERVER_LOG.read())
        try:
            with urllib.request.urlopen(BASE + "/api/version", timeout=1) as response:
                if response.status == 200:
                    return process
        except (urllib.error.URLError, TimeoutError):
            time.sleep(0.1)
    process.terminate()
    raise RuntimeError("server did not become ready within 20 seconds")


proc = start_server()


def call(p, body=None, tok=None, base=None):
    h = {"Content-Type": "application/json"}
    if tok: h["X-Auth-Token"] = tok
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request((base or BASE) + "/api" + p, data=data, headers=h, method="POST" if body is not None else "GET")
    try:
        with urllib.request.urlopen(req, timeout=15) as r:
            raw = r.read()
            try: return r.status, json.loads(raw)
            except (ValueError, UnicodeDecodeError): return r.status, raw[:200]
    except urllib.error.HTTPError as e:
        raw = e.read().decode()[:400]
        try: return e.code, json.loads(raw)
        except ValueError: return e.code, raw


results = []
def chk(name, cond): results.append((name, bool(cond))); print(("PASS" if cond else "FAIL"), name, flush=True)


def roadmap_entries(payload):
    items = payload.get("items", [])
    item_ids = {item["id"] for item in items}
    return items + [bar for bar in payload.get("bars", []) if bar["id"] not in item_ids]


def roadmap_collision_free(payload):
    entries = roadmap_entries(payload)
    for track in payload.get("tracks", []):
        lanes = {}
        for entry in entries:
            if entry.get("track_id") != track["id"]:
                continue
            if not isinstance(entry.get("lane_row"), int):
                return False
            lanes.setdefault(entry["lane_row"], []).append(entry)
        for lane_entries in lanes.values():
            latest_end = ""
            for entry in sorted(lane_entries, key=lambda item: item.get("start_date") or "0000-01-01"):
                start = entry.get("start_date") or "0000-01-01"
                end = entry.get("end_date") or start
                if latest_end and start <= latest_end:
                    return False
                latest_end = max(latest_end, end)
    return True


try:
    s0, b0 = call("/version")
    chk("GET /api/version 200", s0 == 200)
    with urllib.request.urlopen(BASE + "/", timeout=15) as r:
        index_html = r.read().decode()
        chk("static / 200 with no-store", r.status == 200 and "no-store" in r.headers.get("Cache-Control", ""))
        chk("static / serves built React index", '<div id="root"></div>' in index_html and '/assets/' in index_html)
    chk("unauth timereport 401", call("/timereport")[0] == 401)
    chk("unauth timereports 401", call("/timereports")[0] == 401)
    chk("bad login 401", call("/login", {"username": "x", "password": "y"})[0] == 401)
    import base64 as _logo_base64
    from unittest.mock import patch as _logo_patch
    import server as _hub_server

    chk("customer permission helper normalizes rows nesting and string booleans", not _hub_server._can_manage_customer({"role": "user", "user_type": "consultant", "can_manage_customers": "0"}) and not _hub_server._can_manage_customer({"role": "user", "user_type": "consultant", "can_manage_customers": "false"}) and _hub_server._can_manage_customer({"role": "user", "user_type": "consultant", "can_manage_customers": "1"}) and _hub_server._can_manage_customer({"role": "user", "user_type": "consultant", "permissions": {"can_manage_customers": True}}) and _hub_server._can_manage_customer({"role": "user", "user_type": "admin", "can_manage_customers": 0}))
    chk("admin and program_manager default to customer management", _hub_server.USER_TYPE_DEFAULTS["admin"]["can_manage_customers"] == 1 and _hub_server.USER_TYPE_DEFAULTS["program_manager"]["can_manage_customers"] == 1 and _hub_server.USER_TYPE_DEFAULTS["consultant"]["can_manage_customers"] == 0)

    def fake_logo_download(payload, content_type):
        class Response:
            def __init__(self, url):
                self.url = url
                self.headers = {"Content-Type": content_type, "Content-Length": str(len(payload))}
            def __enter__(self): return self
            def __exit__(self, *args): return False
            def geturl(self): return self.url
            def read(self, limit): return payload[:limit]
        class Opener:
            def open(self, request, timeout): return Response(request.full_url)
        real_getaddrinfo = _hub_server.socket.getaddrinfo
        def public_getaddrinfo(host, port, *args, **kwargs):
            if host == "example.com":
                return [(_hub_server.socket.AF_INET, _hub_server.socket.SOCK_STREAM, 6, "", ("93.184.216.34", port))]
            return real_getaddrinfo(host, port, *args, **kwargs)
        with _logo_patch.object(_hub_server.socket, "getaddrinfo", public_getaddrinfo), _logo_patch.object(_hub_server.urllib.request, "build_opener", return_value=Opener()):
            return _hub_server.download_safe_logo_data_uri("https://example.com/logo.png")

    chk("logo downloader blocks loopback and link-local SSRF", _hub_server.download_safe_logo_data_uri("http://127.0.0.1/logo.png") == ("", "") and _hub_server.download_safe_logo_data_uri("http://169.254.169.254/") == ("", ""))
    png_bytes = _logo_base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=")
    png_data_uri, png_source = fake_logo_download(png_bytes, "image/png")
    chk("logo downloader caches valid PNG bytes", png_data_uri.startswith("data:image/png;base64,") and _logo_base64.b64decode(png_data_uri.split(",", 1)[1]) == png_bytes and png_source == "website")
    unsafe_svg = b'<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'
    unsafe_event_svg = b'<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"></svg>'
    chk("logo downloader rejects unsafe SVG scripts and handlers", fake_logo_download(unsafe_svg, "image/svg+xml") == ("", "") and fake_logo_download(unsafe_event_svg, "image/svg+xml") == ("", ""))
    logo_urls = []
    def fake_email_logo_download(url, source=""):
        logo_urls.append(url)
        return (png_data_uri, "favicon") if "domain=polypeptide.com" in url else ("", "")
    with _logo_patch.object(_hub_server, "_wikidata_logo_filename", return_value=""), _logo_patch.object(_hub_server, "_fetch_public_logo_bytes", side_effect=RuntimeError("offline")), _logo_patch.object(_hub_server, "_validate_public_logo_url", return_value=None), _logo_patch.object(_hub_server, "download_safe_logo_data_uri", side_effect=fake_email_logo_download):
        email_logo = _hub_server._fetch_company_logo("Polypeptide", "", None, None, "info@polypeptide.com")
    chk("Polypeptide email domain derives and caches a safe favicon fallback", email_logo == (png_data_uri, "favicon") and any("domain=polypeptide.com" in url for url in logo_urls))
    chk("email logo fallback rejects private and malformed domains", all(_hub_server._logo_site_from_email(value) == "" for value in ("info@127.0.0.1", "info@localhost", "info@polypeptide..com", "info@169.254.169.254")))
    s, r = call("/login", {"username": "mokafor", "password": "hub123"}); tok = r.get("token", "")
    _s, _ar = call("/login", {"username": "areinhart", "password": "hub123"}); atok = _ar.get("token", "")
    chk("login 200 + token", s == 200 and bool(tok))
    mo_permission_keys = ("can_time_report", "can_approve_time", "can_expenses", "can_manage_contracts", "can_manage_customers", "can_edit_work")

    def set_mokafor_consultant():
        connection = _hub_server.get_db()
        connection.execute("""UPDATE users SET role='user', user_type='consultant', can_time_report=1, can_approve_time=0,
            can_expenses=1, can_manage_contracts=0, can_manage_customers=0, can_edit_work=1 WHERE username='mokafor'""")
        connection.commit()
        connection.close()

    def user_role_row(username):
        connection = _hub_server.get_db()
        row = connection.execute("""SELECT role, user_type, can_time_report, can_approve_time, can_expenses,
            can_manage_contracts, can_manage_customers, can_edit_work FROM users WHERE username=?""", (username,)).fetchone()
        connection.close()
        return dict(row) if row else {}

    def mo_migration_marker_count():
        connection = _hub_server.get_db()
        count = connection.execute("SELECT COUNT(*) FROM schema_migrations WHERE name=?", (_hub_server.MOKAFOR_ADMIN_MIGRATION,)).fetchone()[0]
        connection.close()
        return count

    s, fresh_mo_me = call("/me", tok=tok)
    chk("fresh seed promotes exact username mokafor to full administrator", s == 200 and fresh_mo_me.get("username") == "mokafor" and fresh_mo_me.get("role") == "admin" and fresh_mo_me.get("user_type") == "admin" and all(fresh_mo_me.get("permissions", {}).get(key) is True for key in mo_permission_keys) and mo_migration_marker_count() == 1)
    s, fresh_mo_customer = call("/customers", {"name": "MO Fresh Seed Admin", "auto_enrich": False}, tok=tok)
    chk("fresh seed mokafor can POST customers with 200", s == 200 and fresh_mo_customer.get("id", "").startswith("CUST-"))
    set_mokafor_consultant()
    connection = _hub_server.get_db()
    connection.execute("DELETE FROM schema_migrations WHERE name=?", (_hub_server.MOKAFOR_ADMIN_MIGRATION,))
    connection.execute("INSERT INTO users (username,name,role,user_type,can_manage_customers) VALUES ('mo','MO Decoy','user','consultant',0)")
    connection.commit()
    connection.close()
    _hub_server.init_db()
    migrated_mo = user_role_row("mokafor")
    s, migrated_mo_me = call("/me", tok=tok)
    customer_status, existing_mo_customer = call("/customers", {"name": "MO Existing DB Admin", "auto_enrich": False}, tok=tok)
    chk("existing DB migration sets every mokafor admin column once", migrated_mo.get("role") == "admin" and migrated_mo.get("user_type") == "admin" and all(migrated_mo.get(key) == 1 for key in mo_permission_keys) and mo_migration_marker_count() == 1)
    chk("migrated mokafor POST customers returns 200 and me permissions are all true", customer_status == 200 and existing_mo_customer.get("id", "").startswith("CUST-") and s == 200 and all(migrated_mo_me.get("permissions", {}).get(key) is True for key in mo_permission_keys))
    decoy_mo = user_role_row("mo")
    chk("migration targets mokafor and never username mo", decoy_mo.get("role") == "user" and decoy_mo.get("user_type") == "consultant" and decoy_mo.get("can_manage_customers") == 0)
    connection = _hub_server.get_db()
    connection.execute("UPDATE users SET can_manage_customers=0 WHERE username='mokafor'")
    connection.commit()
    connection.close()
    _hub_server.init_db()
    capability_mo = user_role_row("mokafor")
    chk("restart guard preserves later capability revocation", capability_mo.get("role") == "admin" and capability_mo.get("user_type") == "admin" and capability_mo.get("can_manage_customers") == 0 and mo_migration_marker_count() == 1)
    set_mokafor_consultant()
    _hub_server.init_db()
    preserved_mo = user_role_row("mokafor")
    chk("schema_migrations guard preserves later admin edits on restart", preserved_mo.get("role") == "user" and preserved_mo.get("user_type") == "consultant" and preserved_mo.get("can_manage_customers") == 0 and mo_migration_marker_count() == 1)
    connection = _hub_server.get_db()
    connection.execute("DELETE FROM users WHERE username='mo'")
    connection.commit()
    connection.close()
    for mo_customer in (fresh_mo_customer, existing_mo_customer):
        if mo_customer.get("id"):
            call("/customers/delete", {"id": mo_customer["id"]}, tok=atok)
    s, consultant_menu = call("/menu-config", tok=tok)
    consultant_ids = [item["id"] for item in consultant_menu.get("sidebar_items", [])]
    chk("consultant menu includes Roadmap + App Store and excludes footer Settings", s == 200 and all(item in consultant_ids for item in ("roadmap", "app_store")) and "settings" not in consultant_ids)
    required_tiles = {"display", "customers", "entities", "programs", "contracts", "mapping"}
    consultant_tiles = {item["id"]: item for item in consultant_menu.get("settings_submenus", [])}
    chk("consultant Settings tiles are DB-configurable with metadata", required_tiles <= set(consultant_tiles) and all(all(key in consultant_tiles[tile] for key in ("group_name", "label", "subtitle", "icon_key", "position")) for tile in required_tiles))
    s, admin_menu = call("/menu-config", tok=atok)
    admin_ids = [item["id"] for item in admin_menu.get("sidebar_items", [])]
    chk("admin menu has canonical Roadmap + App Store without duplicates", s == 200 and all(item in admin_ids for item in ("roadmap", "app_store")) and admin_ids.count("home") == 1 and len(admin_ids) == len(set(admin_ids)) and not {"dashboard", "list", "settings"} & set(admin_ids))
    expected_primary = ["home", "roadmap", "program", "projects", "work", "gates", "time", "status_reports", "app_store"]
    admin_by_id = {item["id"]: item for item in admin_menu.get("sidebar_items", [])}
    chk("admin primary destinations are pinned in canonical order before secondary items", admin_ids[:len(expected_primary)] == expected_primary and all(admin_by_id[item]["pinned"] is True for item in expected_primary) and all(item.get("pinned") is False for item in admin_menu.get("sidebar_items", []) if item["id"] in ("ledger", "raid", "expenses", "resources", "readiness", "files")))
    import schema as _hub_schema
    import sqlite3 as _sidebar_sqlite
    sidebar_db = _sidebar_sqlite.connect(":memory:")
    sidebar_db.row_factory = _sidebar_sqlite.Row
    sidebar_db.executescript(_hub_server.SCHEMA)
    sidebar_db.execute("ALTER TABLE app_modules ADD COLUMN id TEXT")
    _hub_schema.seed_menu_catalogs(sidebar_db)
    for required in sorted({item[5] for item in _hub_schema.NAV_CATALOG_SEED if item[5]}):
        sidebar_db.execute("INSERT INTO app_modules (name,id,label,enabled) VALUES (?,?,?,1)", (required, "module_" + required, required))
    drifted = [{"id": item[0], "visible": True, "pinned": False, "position": 100 - item[4]} for item in _hub_schema.NAV_CATALOG_SEED]
    drifted[-1]["pinned"] = True
    sidebar_db.execute("UPDATE role_menu_configs SET sidebar_items_json=? WHERE user_type='admin'", (json.dumps(drifted),))
    sidebar_db.execute("UPDATE nav_catalog SET default_pinned=0")
    sidebar_db.execute("UPDATE nav_catalog SET position=12 WHERE id='roadmap'")
    sidebar_db.execute("UPDATE nav_catalog SET position=13, default_pinned=0 WHERE id='app_store'")
    migrated_sidebar = _hub_server.migrate_admin_sidebar(sidebar_db)
    migrated_admin = json.loads(sidebar_db.execute("SELECT sidebar_items_json FROM role_menu_configs WHERE user_type='admin'").fetchone()[0])
    migrated_by_id = {item["id"]: item for item in migrated_admin}
    primary_ids = {item[0] for item in _hub_schema.NAV_CATALOG_SEED if item[3] and item[0] != "settings"}
    catalog_rows = {row["id"]: row for row in sidebar_db.execute("SELECT * FROM nav_catalog")}
    chk("one-time admin sidebar migration restores canonical positions and pins", migrated_sidebar is True and [item["id"] for item in migrated_admin] == [item[0] for item in _hub_schema.NAV_CATALOG_SEED] and all(migrated_by_id[item_id]["pinned"] is True and migrated_by_id[item_id]["position"] == next(item[4] for item in _hub_schema.NAV_CATALOG_SEED if item[0] == item_id) for item_id in primary_ids) and all(migrated_by_id[item_id]["pinned"] is False for item_id in set(migrated_by_id) - primary_ids) and migrated_by_id["files"]["visible"] is False and migrated_by_id["settings"]["position"] == 15 and all(catalog_rows[item_id]["default_pinned"] == 1 for item_id in primary_ids))
    module_rows = list(sidebar_db.execute("SELECT name,id FROM app_modules"))
    module_keys = {row[0] for row in sidebar_db.execute("SELECT id FROM app_modules UNION SELECT name FROM app_modules")}
    required_modules = {row["id"]: row["requires_module"] for row in sidebar_db.execute("SELECT id,requires_module FROM nav_catalog WHERE requires_module<>''")}
    chk("nav requires_module values use stable canonical app_modules keys", all(row["name"] == row["id"] for row in module_rows) and all(required in module_keys and required == next(item[5] for item in _hub_schema.NAV_CATALOG_SEED if item[0] == item_id) for item_id, required in required_modules.items()))
    edited_admin = json.loads(json.dumps(migrated_admin))
    edited_admin[1]["position"] = 99
    edited_admin[1]["pinned"] = False
    edited_json = json.dumps(edited_admin)
    sidebar_db.execute("UPDATE role_menu_configs SET sidebar_items_json=? WHERE user_type='admin'", (edited_json,))
    reapplied_sidebar = _hub_server.migrate_admin_sidebar(sidebar_db)
    _hub_schema.migrate_menu_configs(sidebar_db)
    preserved_admin_json = sidebar_db.execute("SELECT sidebar_items_json FROM role_menu_configs WHERE user_type='admin'").fetchone()[0]
    migration_marker_count = sidebar_db.execute("SELECT COUNT(*) FROM schema_migrations WHERE name=?", (_hub_server.ADMIN_SIDEBAR_MIGRATION,)).fetchone()[0]
    chk("admin sidebar migration is idempotent and preserves future admin edits", reapplied_sidebar is False and preserved_admin_json == edited_json and migration_marker_count == 1)
    sidebar_db.close()
    industry_db = _sidebar_sqlite.connect(":memory:")
    industry_db.row_factory = _sidebar_sqlite.Row
    industry_db.executescript(_hub_server.SCHEMA)
    _hub_schema.seed_menu_catalogs(industry_db)
    industry_db.execute("INSERT INTO customers (id,name,industry) VALUES ('CUST-LEGACY-1','Legacy One','Legacy Industry')")
    industry_db.execute("INSERT INTO customers (id,name,industry) VALUES ('CUST-LEGACY-2','Legacy Two','legacy industry')")
    industry_db.execute("INSERT INTO customers (id,name,industry) VALUES ('CUST-LEGACY-3','Legacy Three',' Legacy Industry ')")
    first_industry_migration = _hub_server.migrate_industries(industry_db)
    migrated_industry_rows = list(industry_db.execute("SELECT * FROM industries"))
    migrated_admin_settings = json.loads(industry_db.execute("SELECT settings_submenus_json FROM role_menu_configs WHERE user_type='admin'").fetchone()[0])
    migrated_industry_tile = next(item for item in migrated_admin_settings if item["id"] == "industries")
    chk("industry migration seeds once and backfills distinct customer values", first_industry_migration is True and len(migrated_industry_rows) == 18 and industry_db.execute("SELECT COUNT(*) FROM industries WHERE name='legacy industry' COLLATE NOCASE").fetchone()[0] == 1 and industry_db.execute("SELECT 1 FROM industries WHERE name=' Legacy Industry '").fetchone() is not None and migrated_admin_settings[1]["id"] == "industries" and migrated_industry_tile["visible"] is True and industry_db.execute("SELECT 1 FROM settings_catalog WHERE id='industries'").fetchone() is not None)
    industry_db.execute("DELETE FROM industries WHERE name='Life Sciences & Pharmaceuticals'")
    for item in migrated_admin_settings:
        if item["id"] == "industries":
            item["visible"] = False
            item["position"] = 99
    industry_db.execute("UPDATE role_menu_configs SET settings_submenus_json=?, updated_at=CURRENT_TIMESTAMP WHERE user_type='admin'", (json.dumps(migrated_admin_settings),))
    _hub_schema.migrate_menu_configs(industry_db)
    second_industry_migration = _hub_server.migrate_industries(industry_db)
    preserved_industry_tile = next(item for item in json.loads(industry_db.execute("SELECT settings_submenus_json FROM role_menu_configs WHERE user_type='admin'").fetchone()[0]) if item["id"] == "industries")
    chk("industry seed and Settings migrations preserve deletions and later admin edits", second_industry_migration is False and industry_db.execute("SELECT 1 FROM industries WHERE name='Life Sciences & Pharmaceuticals'").fetchone() is None and industry_db.execute("SELECT 1 FROM industries WHERE name='Legacy Industry' COLLATE NOCASE").fetchone() is not None and preserved_industry_tile["visible"] is False and preserved_industry_tile["position"] == 99)
    industry_db.close()
    admin_tiles = {item["id"]: item for item in admin_menu.get("settings_submenus", [])}
    mistral_tile = admin_tiles.get("mistral", {})
    chk("Mistral Settings tile is DB-driven, visible, and admin-only", mistral_tile.get("group_name") == "Display & System" and mistral_tile.get("label") == "Mistral AI" and mistral_tile.get("subtitle") == "API key, model & Hub chat" and mistral_tile.get("visible") is True and mistral_tile.get("admin_only") == 1 and "mistral" not in consultant_tiles)
    industry_tile = admin_tiles.get("industries", {})
    chk("Industries Settings tile is DB-driven and visible to admin", industry_tile.get("group_name") == "Organization" and industry_tile.get("label") == "Industries" and industry_tile.get("visible") is True and "industries" not in consultant_tiles)
    chk("GET /api/industries 401 unauthenticated", call("/industries")[0] == 401)
    s, industry_payload = call("/industries", tok=atok)
    industry_items = industry_payload.get("items", []) if isinstance(industry_payload, dict) else []
    industry_names = [item.get("name") for item in industry_items]
    chk("GET /api/industries returns seeded rows and usage counts", s == 200 and len(industry_items) == 16 and industry_names[0] == "Life Sciences & Pharmaceuticals" and "Public Sector" in industry_names and all({"id", "name", "sort_order", "active", "usage_count"} <= set(item) for item in industry_items) and industry_items == sorted(industry_items, key=lambda item: (item["sort_order"], item["name"])))
    chk("enrichment industry matching uses active canonical names and preserves unmatched labels", _hub_server._canonical_active_industry("life sciences & pharmaceuticals") == "Life Sciences & Pharmaceuticals" and _hub_server._canonical_active_industry("Unlisted Industry") == "Unlisted Industry")
    seed_industry_id = industry_items[0]["id"]
    chk("industry mutations return 403 for non-admin", call("/industries", {"name": "Forbidden Industry"}, tok=tok)[0] == 403 and call(f"/industries/{seed_industry_id}/status", {"active": 0}, tok=tok)[0] == 403 and call("/industries/delete", {"id": seed_industry_id}, tok=tok)[0] == 403)
    chk("industry create rejects a blank name", call("/industries", {"name": "   "}, tok=atok)[0] == 400)
    s, created_industry = call("/industries", {"name": "  Industry API Test  ", "sort_order": 90}, tok=atok)
    industry_id = created_industry.get("item", {}).get("id", "")
    chk("admin creates a trimmed industry", s == 200 and bool(industry_id) and created_industry.get("item", {}).get("name") == "Industry API Test" and created_industry.get("item", {}).get("sort_order") == 90)
    duplicate_create_status = call("/industries", {"name": "industry api test"}, tok=atok)[0]
    s, linked_industry_customer = call("/customers", {"name": "Industry Linked Customer", "industry": "industry api test", "auto_enrich": False}, tok=atok)
    linked_customer_id = linked_industry_customer.get("id", "")
    s, linked_industry_payload = call("/industries?include_inactive=1", tok=atok)
    linked_industry = next((item for item in linked_industry_payload.get("items", []) if item.get("id") == industry_id), {})
    chk("industry usage_count matches customers case-insensitively", s == 200 and bool(linked_customer_id) and linked_industry.get("usage_count") == 1)
    chk("linked industry cannot be deleted", call("/industries/delete", {"id": industry_id}, tok=atok)[0] == 409)
    s, renamed_industry = call("/industries", {"id": industry_id, "name": "Industry API Renamed", "sort_order": 42, "active": 1}, tok=atok)
    s, renamed_customer = call(f"/customers/{linked_customer_id}", tok=atok)
    duplicate_update_status = call("/industries", {"id": seed_industry_id, "name": "industry api renamed"}, tok=atok)[0]
    chk("admin rename syncs customers and rejects case-insensitive duplicates", s == 200 and renamed_industry.get("item", {}).get("name") == "Industry API Renamed" and renamed_customer.get("industry") == "Industry API Renamed" and duplicate_create_status in (400, 409) and duplicate_update_status in (400, 409))
    s, archived_industry = call(f"/industries/{industry_id}/status", {"active": 0}, tok=atok)
    s, archived_customer = call(f"/customers/{linked_customer_id}", tok=atok)
    s, active_industry_payload = call("/industries", tok=atok)
    s, all_industry_payload = call("/industries?include_inactive=1", tok=atok)
    archived_item = next((item for item in all_industry_payload.get("items", []) if item.get("id") == industry_id), {})
    chk("archiving preserves customer industry and filters the active list", s == 200 and archived_industry.get("item", {}).get("active") == 0 and archived_customer.get("industry") == "Industry API Renamed" and industry_id not in {item.get("id") for item in active_industry_payload.get("items", [])} and archived_item.get("active") == 0 and archived_item.get("usage_count") == 1)
    s, restored_industry = call(f"/industries/{industry_id}/status", {"active": 1}, tok=atok)
    chk("archived industry can be restored", s == 200 and restored_industry.get("item", {}).get("active") == 1 and call(f"/customers/{linked_customer_id}", tok=atok)[1].get("industry") == "Industry API Renamed")
    call("/customers/delete", {"id": linked_customer_id}, tok=atok)
    s, deleted_industry = call("/industries/delete", {"id": industry_id}, tok=atok)
    chk("admin deletes an industry after it becomes unused", s == 200 and deleted_industry.get("ok") is True and industry_id not in {item.get("id") for item in call("/industries?include_inactive=1", tok=atok)[1].get("items", [])})
    chk("POST /api/chat 401 unauthenticated", call("/chat", {"message": "status"})[0] == 401)
    import sqlite3 as _chat_sqlite
    chat_db = _chat_sqlite.connect(os.environ["HUB_DB_PATH"])
    chk("GET /api/mistral 401 unauthenticated", call("/mistral")[0] == 401)
    s, nonadmin_mistral = call("/mistral", tok=tok)
    chk("GET /api/mistral allows authenticated non-admin with masked status", s == 200 and nonadmin_mistral.get("configured") is False and not nonadmin_mistral.get("api_key"))
    chk("POST /api/mistral/save and /test 401 unauthenticated", call("/mistral/save", {})[0] == 401 and call("/mistral/test", {})[0] == 401)
    chk("POST /api/mistral/save 403 non-admin", call("/mistral/save", {}, tok=tok)[0] == 403)
    chk("POST /api/mistral/test 403 non-admin", call("/mistral/test", {}, tok=tok)[0] == 403)
    s, no_mistral_key = call("/mistral/test", {}, tok=atok)
    chk("POST /api/mistral/test returns clean 400 without saved key", s == 400 and "not configured" in no_mistral_key.get("error", ""))
    call("/mistral/save", {"api_key": "test-key-not-a-credential", "model": "mistral-small-latest", "base_url": "https://api.mistral.ai/v1", "enabled": 0}, tok=atok)
    call("/mistral/save", {"api_key": "", "model": "mistral-large-latest", "base_url": "https://api.mistral.ai/v1", "enabled": 0}, tok=atok)
    s, masked_mistral = call("/mistral", tok=atok)
    call("/mistral/save", {"api_key": masked_mistral.get("api_key", ""), "model": "mistral-large-latest", "base_url": "https://api.mistral.ai/v1", "enabled": 0}, tok=atok)
    preserved_key = chat_db.execute("SELECT api_key FROM mistral_config WHERE id=1").fetchone()[0]
    chk("Mistral save preserves existing key for blank and masked input", preserved_key == "test-key-not-a-credential" and masked_mistral.get("api_key", "").startswith("•••") and "test-key-not-a-credential" not in json.dumps(masked_mistral))
    chat_db.execute("UPDATE mistral_config SET api_key='' WHERE id=1")
    chat_db.commit()
    s, chat_preferences = call("/preferences", tok=tok)
    hub_chat_widget = next((widget for widget in chat_preferences.get("dashboard_config", {}).get("widgets", []) if widget.get("id") == "hub_chat"), {})
    chk("hub_chat dashboard widget is present and visible by default", s == 200 and hub_chat_widget.get("visible") is True)
    chat_db.close()
    s, role_payload = call("/admin/role-menus?user_type=consultant", tok=atok)
    expected_roles = {"admin", "program_manager", "consultant", "client_stakeholder", "viewer"}
    chk("role menu API exposes all five DB roles", s == 200 and set(role_payload.get("user_types", [])) == expected_roles)
    import sqlite3 as _catalog_sqlite

    def project_entity_state(project_id):
        connection = _catalog_sqlite.connect(os.environ["HUB_DB_PATH"])
        project_entity = connection.execute("SELECT entity_id FROM projects WHERE id=?", (project_id,)).fetchone()[0]
        scopes = list(connection.execute("SELECT entity_id, is_primary FROM project_entities WHERE project_id=? ORDER BY entity_id", (project_id,)))
        connection.close()
        return project_entity, scopes

    catalog_db = _catalog_sqlite.connect(os.environ["HUB_DB_PATH"])
    catalog_db.row_factory = _catalog_sqlite.Row
    expected_nav = {"home", "roadmap", "program", "projects", "work", "gates", "time", "status_reports", "app_store", "ledger", "raid", "expenses", "resources", "readiness", "files", "settings"}
    expected_settings = {"customers", "industries", "entities", "programs", "contracts", "mapping", "users", "role_menus", "display", "billing", "mail", "mistral"}
    nav_ids = {row[0] for row in catalog_db.execute("SELECT id FROM nav_catalog")}
    settings_ids = {row[0] for row in catalog_db.execute("SELECT id FROM settings_catalog")}
    chk("nav_catalog seeds exactly 16 canonical views", len(nav_ids) == 16 and nav_ids == expected_nav)
    chk("settings_catalog seeds all 12 tiles in three groups", len(settings_ids) == 12 and settings_ids == expected_settings and {row[0] for row in catalog_db.execute("SELECT DISTINCT group_name FROM settings_catalog")} == {"Organization", "Access & Navigation", "Display & System"})
    role_rows = list(catalog_db.execute("SELECT * FROM role_menu_configs"))
    role_configs_valid = len(role_rows) == 5 and {row["user_type"] for row in role_rows} == expected_roles
    for row in role_rows:
        sidebar_ids = {item["id"] for item in json.loads(row["sidebar_items_json"])}
        tile_ids = {item["id"] for item in json.loads(row["settings_submenus_json"])}
        role_configs_valid = role_configs_valid and sidebar_ids == expected_nav and tile_ids == expected_settings
        files_state = next(item for item in json.loads(row["sidebar_items_json"]) if item["id"] == "files")
        settings_state = next(item for item in json.loads(row["sidebar_items_json"]) if item["id"] == "settings")
        role_configs_valid = role_configs_valid and not files_state["visible"] and not files_state["pinned"] and not settings_state["pinned"]
    chk("role_menu_configs seeds full catalogs for all five roles with Files unpinned", role_configs_valid)
    consultant_row = catalog_db.execute("SELECT * FROM role_menu_configs WHERE user_type='consultant'").fetchone()
    consultant_sidebar = {item["id"]: item for item in json.loads(consultant_row["sidebar_items_json"])}
    consultant_settings = {item["id"]: item for item in json.loads(consultant_row["settings_submenus_json"])}
    chk("consultant role row enables required nav and tiles", all(consultant_sidebar[item]["visible"] for item in ("roadmap", "app_store", "settings")) and all(consultant_settings[item]["visible"] for item in required_tiles))
    chk("legacy sidebar_menu_config removed", catalog_db.execute("SELECT COUNT(*) FROM app_settings WHERE key='sidebar_menu_config'").fetchone()[0] == 0)
    expected_entities = {"PRJ-R1": "China Plant", "PRJ-R2": "Gallin Plant", "PRJ-R3": "Western Europe Market", "PRJ-R4": "North America Market"}
    linked_entities = {row["project_id"]: row["name"] for row in catalog_db.execute("SELECT pe.project_id, e.name FROM project_entities pe JOIN entities e ON e.id=pe.entity_id WHERE pe.project_id IN ('PRJ-R1','PRJ-R2','PRJ-R3','PRJ-R4')")}
    chk("starter project_entities links seeded for PRJ-R1..R4", linked_entities == expected_entities)
    catalog_db.close()
    s, seeded_roadmap = call("/roadmap?program_id=PRG-01", tok=tok)
    chk("roadmap combined items and bars have non-overlapping lane_row values", s == 200 and roadmap_collision_free(seeded_roadmap))
    layout_metrics_valid = all(entry.get("row_height", 0) > 0 and entry.get("row_top", -1) >= 0 for entry in roadmap_entries(seeded_roadmap))
    expected_layout_height = 36 + sum(track["height"] for track in seeded_roadmap.get("track_layout", {}).values()) + 28
    chk("roadmap dynamic track metrics and total height are consistent", layout_metrics_valid and all(track["height"] >= 84 for track in seeded_roadmap.get("track_layout", {}).values()) and seeded_roadmap.get("layout_height") == expected_layout_height)
    roadmap_projects = {project["id"]: project for project in seeded_roadmap.get("all_program_projects", [])}
    chk("GET roadmap returns starter entity scopes", all(any(scope.get("name") == name for scope in roadmap_projects.get(project_id, {}).get("entity_scopes", [])) for project_id, name in expected_entities.items()))
    wave_projects = [project for item in seeded_roadmap.get("items", []) if item.get("item_type") == "wave" for project in item.get("projects", [])]
    chk("roadmap Wave cards carry real entity badges", wave_projects and all(project.get("entity_scopes") for project in wave_projects))
    lane_db = _catalog_sqlite.connect(os.environ["HUB_DB_PATH"])
    persisted_lanes = {row[0]: row[1] for row in lane_db.execute("SELECT id, lane_row FROM roadmap_items")}
    lane_db.close()
    chk("roadmap_items lane_row persisted from interval packer", all(persisted_lanes.get(item["id"]) == item.get("lane_row") for item in seeded_roadmap.get("items", [])))
    s, reps = call("/timereports", tok=tok)
    chk("own reports only", s == 200 and all(x["owner"] == "mokafor" for x in reps))
    s, e = call("/timereport", tok=tok)
    chk("own entries only", s == 200 and all(x["owner"] == "mokafor" for x in e["entries"]))
    s, _c = call("/contracts", {"name": "Contract A", "client_name": "ClientA", "supplier_entity": "SupplierA", "currency": "SEK", "default_hourly_rate": 1200, "total_budget": 2404800, "default_period_hours": 203, "is_default": 1}, tok=atok)
    _cid = _c.get("id", "")
    call("/programs/contracts", {"program_id": "PRG-01", "contracts": [[_cid, True]]}, tok=atok)
    s, r2 = call("/timereports/add", {"program_id": "PRG-01", "contract_id": _cid, "project_id": "PRJ-V1", "period_start": "2026-12-01", "period_end": "2026-12-31"}, tok=tok)
    chk("create report 200", s == 200)
    chk("duplicate 409", call("/timereports/add", {"program_id": "PRG-01", "contract_id": _cid, "project_id": "PRJ-V1", "period_start": "2026-12-01", "period_end": "2026-12-31"}, tok=tok)[0] == 409)
    s, _ = call("/timereport/add", {"deliverable_id":"","owner":"mokafor","hours":8,"week":"2026-12-07","project_id":"PRJ-V1","day":"2026-12-08","note":"","time_report_id":r2.get("id", "")}, tok=tok)
    chk(f"timereport/add draft 8h ({s} {_})", s == 200)
    s, h = call("/timereports/history?report_id=" + r2.get("id", ""), tok=tok)
    chk("history >=2 entries", s == 200 and len(h) >= 2)
    s, h2 = call("/timereports/history?report_id=" + r2.get("id", ""), tok=tok)
    acts = [x.get("action") for x in h2]
    chk("audit: Created + Hours updated logged", "Created" in acts and "Hours updated" in acts)
    s, r5 = call("/timereport/add", {"deliverable_id":"","owner":"mokafor","hours":3,"week":"2026-12-07","project_id":"PRJ-C1","day":"2026-12-09","note":"","time_report_id":r2.get("id", "")}, tok=tok)
    s, h3 = call("/timereports/history?report_id=" + r2.get("id", ""), tok=tok)
    chk("audit: Project added logged", any(x.get("action") == "Project added" for x in h3))
    cell_status, cell = call("/timereport/set-cell", {"time_report_id": r2["id"], "owner": "mokafor", "hours": 2, "project_id": "PRJ-V1", "day": "2026-12-08"}, tok=tok)
    s, cell_detail = call("/timereport/" + r2["id"] + "/detail", tok=tok)
    chk("atomic set-cell replaces hours", cell_status == 200 and s == 200 and cell_detail["budget"]["reported_hours"] == 5)
    chk("set-cell rejects >24h", call("/timereport/set-cell", {"time_report_id": r2["id"], "hours": 25, "project_id": "PRJ-V1", "day": "2026-12-08"}, tok=tok)[0] == 400)
    chk("set-cell rejects outside period", call("/timereport/set-cell", {"time_report_id": r2["id"], "hours": 1, "project_id": "PRJ-V1", "day": "2027-01-08"}, tok=tok)[0] == 400)
    chk("set-cell rejects owner mismatch", call("/timereport/set-cell", {"time_report_id": r2["id"], "owner": "areinhart", "hours": 1, "project_id": "PRJ-V1", "day": "2026-12-08"}, tok=atok)[0] == 400)
    chk("set-cell cross-owner 403", call("/timereport/set-cell", {"time_report_id": "TR-SEED2", "hours": 1, "project_id": "PRJ-V1", "day": "2026-12-08"}, tok=tok)[0] == 403)
    chk("submit 200", call("/timereports/status", {"id": r2.get("id", ""), "status": "submitted"}, tok=tok)[0] == 200)
    s, reps2 = call("/timereports", tok=atok)
    chk("admin sees all", s == 200 and len(reps2) >= 2)
    for ep in ["dashboard","program","roadmap","gates","deliverables","org","users","workstreams","raid","ledger","readiness","timereport","timereports","expenses","sapphases","modules","programs"]:
        s, _ = call("/" + ep, tok=tok)
        chk(f"GET /api/{ep} 200", s == 200)
    s, nonadmin_settings = call("/settings", tok=tok)
    chk("GET /api/settings 200 non-admin with secrets masked", s == 200 and all(r["value"] in ("", "••••••••") for r in nonadmin_settings["program_settings"] if any(t in r["key"] for t in ("password", "token", "api_key", "secret"))))
    chk("GET /api/errors 403 non-admin", call("/errors", tok=tok)[0] == 403)
    for ep in ["settings", "errors"]:
        chk(f"GET /api/{ep} 200 admin", call("/" + ep, tok=atok)[0] == 200)
    s, _ = call("/timereport/add", {"deliverable_id":"","owner":"mokafor","hours":8,"week":"2026-12-07","project_id":"PRJ-V1","day":"2026-12-08","note":"","time_report_id":r2.get("id", "")}, tok=tok)
    chk("timereport/add locked report 409", s == 409)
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
    chk("settings roundtrip", call("/settings/set", {"key": "hourly_rate", "value": "1200.00"}, tok=atok)[0] == 200)
    chk("settings write 403 non-admin", call("/settings/set", {"key": "hourly_rate", "value": "1"}, tok=tok)[0] == 403)
    s, inv = call("/timereports/invoice?report_id=" + r2.get("id", ""), tok=tok)
    chk("invoice endpoint", s == 200 and inv.get("invoice_no", "").startswith("INV-") and isinstance(inv.get("lines"), list) and "amount" in inv)
    s, c1 = call("/contracts", {"name": "Contract A", "client_name": "ClientA", "supplier_entity": "SupplierA", "currency": "SEK", "default_hourly_rate": 1200, "total_budget": 2404800, "default_period_hours": 203, "is_default": 1}, tok=atok)
    chk("contract create", s == 200 and c1.get("id", "").startswith("CTR-"))
    cid = c1["id"]
    s, c2 = call("/contracts", {"name": "Contract B", "supplier_entity": "SupplierB"}, tok=atok)
    chk("contract B", s == 200)
    s, updated_contract = call("/contracts", {"id": c2["id"], "name": "Contract B Updated", "supplier_entity": "SupplierB", "currency": "EUR"}, tok=atok)
    s, contract_list = call("/contracts", tok=atok)
    chk("contract update", s == 200 and updated_contract.get("id") == c2["id"] and any(c["id"] == c2["id"] and c["name"] == "Contract B Updated" and c["currency"] == "EUR" for c in contract_list))
    chk("contract archive + restore", call(f"/contracts/{c2['id']}/status", {"status": "archived"}, tok=atok)[0] == 200 and call(f"/contracts/{c2['id']}/status", {"status": "active"}, tok=atok)[0] == 200)
    s, _ = call("/programs/contracts", {"program_id": "PRG-01", "contracts": [[cid, True], [c2["id"], False]]}, tok=atok)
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
    chk("legacy link forbidden for another user", call("/timereport/TR-SEED2/link", {"program_id": "PRG-01", "contract_id": cid}, tok=tok)[0] == 403)
    s, lk = call("/timereport/TR-SEED2/link", {"program_id": "PRG-01", "contract_id": cid}, tok=atok)
    chk("legacy link clears needs_link for owner or admin", s == 200)
    chk("program create 403 without management capability", call("/programs/add", {"name": "Forbidden Program"}, tok=tok)[0] == 403)
    call("/programs/add", {"name": "Program Y"}, tok=atok)
    s, disposable_program = call("/programs/add", {"name": "Disposable Program"}, tok=atok)
    chk("program update", call("/programs/update", {"id": disposable_program.get("id"), "name": "Disposable Updated"}, tok=atok)[0] == 200)
    chk("program delete", call("/programs/delete", {"id": disposable_program.get("id")}, tok=atok)[0] == 200)
    s, program_list_after_delete = call("/programs", tok=atok)
    chk("program CRUD list", s == 200 and all(p["id"] != disposable_program.get("id") for p in program_list_after_delete))
    import urllib.request as _u
    with _u.urlopen(_u.Request(BASE + "/api/programs", headers={"X-Auth-Token": tok})) as _r:
        _pg2 = next(p["id"] for p in json.loads(_r.read()) if p["name"] == "Program Y")
    chk("mapping write 403 without management capability", call("/programs/projects", {"program_id": _pg2, "project_ids": ["PRJ-V1"]}, tok=tok)[0] == 403)
    s, pps = call("/programs/projects", {"program_id": _pg2, "project_ids": ["PRJ-V1"]}, tok=atok)
    chk("mapping move 409 without confirm", s == 409)
    s, pps2 = call("/programs/projects", {"program_id": _pg2, "project_ids": ["PRJ-V1"], "confirm_move": True}, tok=atok)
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
    chk("program-dashboard payload", s == 200 and all(k in pd for k in ("meta","kpis","roadmap","burndown","projects_overview","status_distribution","risk_summary","by_workstream")))
    chk("program-dashboard has no budget/hours clutter", not ({"total_budget","total_actual_cost","budget_variance","planned_hours","actual_hours","hours_variance","resource_utilization_pct"} & set(pd["kpis"])) and "hours_trend" not in pd and "resource_utilization" not in pd and all("budget" not in p for p in pd["projects_overview"]))
    s, pd2 = call("/program-dashboard?program_id=PRG-01&date_from=2026-01-01&date_to=2026-12-31", tok=tok)
    chk("dashboard filters+no div0", s == 200 and pd2["kpis"]["deliverables_progress_pct"] is not None)
    s, ks = call("/kanban/setup", tok=tok)
    chk("kanban/setup", s == 200 and "unassigned_project_ids" in ks and ks["contracts_enabled"] == True and "setup_steps" in ks)
    s, mv = call("/kanban/move-project-program", {"project_id": "PRJ-C1", "target_program_id": _pg2}, tok=atok)
    chk("move conflict 409", s == 409 and mv.get("conflict"))
    chk("move with confirm", call("/kanban/move-project-program", {"project_id": "PRJ-C1", "target_program_id": _pg2, "confirm_move": True}, tok=atok)[0] == 200)
    s, pf = call("/kanban/program-flow?mode=deliverables", tok=tok)
    chk("program-flow deliverables", s == 200 and "deliverable_columns" in pf and "cards" in pf and "phases" in pf)
    s, mc = call("/kanban/move-card", {"entity_type": "deliverable", "id": "DEL-006", "target_column": "completed"}, tok=tok)
    chk("move-card needs evidence 409", s == 409 and mc.get("needs_evidence"))
    chk("move-card with evidence", call("/kanban/move-card", {"entity_type": "deliverable", "id": "DEL-006", "target_column": "completed", "evidence_link": "http://x"}, tok=tok)[0] == 200)
    chk("move-card project phase", call("/kanban/move-card", {"entity_type": "project", "id": "PRJ-C1", "target_column": "Realize"}, tok=tok)[0] == 200)
    chk("reorder", call("/kanban/reorder", {"entity_type": "deliverable", "ids": ["DEL-006", "DEL-002"]}, tok=tok)[0] == 200)
    s, cu = call("/customers", {"name": "ClientA", "code": "CA"}, tok=atok)
    chk("customer create", s == 200 and cu.get("id", "").startswith("CUST-"))
    s, cul = call("/customers", tok=atok)
    chk("customers list+backfill", s == 200 and any(c["name"] == "ClientA" for c in cul))
    s, ul = call("/users", tok=tok)
    chk("users never leak password", s == 200 and all("password" not in u for u in ul))
    s, st = call("/settings", tok=atok)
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
        s, _ = call("/timereports/status", {"id": r2["id"], "status": st}, tok=atok)
        chk(f"status {st}", s == 200)
    chk("status approval 403 non-admin", call("/timereports/status", {"id": r4["id"], "status": "approved"}, tok=tok)[0] == 403)
    s, ib = call("/timereports/invoice-basis?report_id=" + r2["id"], tok=tok)
    chk("invoice-basis payload", s == 200 and all(k in ib for k in ("weekly_breakdown","project_breakdown","daily_entries","totals","approval_trail","suggested_recipients")))
    s, sn = call("/timereports/invoice-basis/send", {"report_ids": [r2["id"]], "to": "billing@example.com", "mark_as_invoiced": False}, tok=tok)
    chk("invoice-basis send + log", s == 200 and sn["sent"][0]["invoice_basis_ref"].startswith("IB-"))
    s, _ = call("/timereports/invoice-basis/send", {"report_ids": [r2["id"]], "to": "not-an-email"}, tok=tok)
    chk("send rejects bad email", s == 400)
    s, ks2 = call("/kanban/setup", tok=tok)
    chk("setup enriched", s == 200 and "customers" in ks2 and "unlinked_contract_ids" in ks2 and "wip_limit_default" in ks2 and ks2["setup_steps"]["has_programs"])
    s, pf2 = call("/kanban/program-flow?mode=phases", tok=tok)
    ph_ids = {p["id"] for p in pf2["phases"]}
    chk("phase flow column_id matches phases[].id", all(c["column_id"] in ph_ids for c in pf2["cards"]))
    chk("unassign via null target", call("/kanban/move-project-program", {"project_id": "PRJ-C1", "target_program_id": None}, tok=atok)[0] == 200)
    chk("deliverables/update evidence guard", call("/deliverables/update", {"id": "DEL-007", "state": "completed"}, tok=tok)[0] == 409)
    s, pd3 = call("/program-dashboard", tok=tok)
    rs = pd3["risk_summary"]
    chk("risk donut math consistent", rs["total"] == sum(rs["counts"].values()) == pd3["kpis"]["open_risks"])
    s, gt2 = call("/timereports/overview-gantt?year=2026", tok=tok)
    weeks = [w["iso_week"] for m in gt2.get("periods", []) for w in m["weeks"]]
    chk("unique non-duplicated gantt weeks", len(weeks) == len(set(weeks)))
    # log 8h in current period -> week fill
    if gt3.get("id"):
        call("/timereport/add", {"deliverable_id": "", "owner": "mokafor", "hours": 8, "week": cur_ym + "-08", "project_id": "PRJ-V1", "day": cur_ym + "-08", "note": "", "time_report_id": gt3["id"]}, tok=tok)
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
    chk("menu-config 401 unauth", call("/menu-config")[0] == 401)
    s, mc = call("/menu-config", tok=tok)
    chk("menu-config user", s == 200 and mc["is_admin"] == False and len(mc["items"]) >= 7)
    s, ar = call("/login", {"username": "areinhart", "password": "hub123"})
    s, mca = call("/menu-config", tok=atok)
    chk("menu-config admin", s == 200 and mca["is_admin"] == True and len(mca["all_items"]) >= 10)
    chk("menu-config 403 for user", call("/menu-config", {"items": []}, tok=tok)[0] == 403)
    custom = [{"id": "home", "label": "Program Overview", "visible": True, "pinned": True}, {"id": "time", "label": "Time", "visible": True, "pinned": False}]
    s, sv = call("/menu-config", {"items": custom}, tok=atok)
    chk("menu-config save admin 200", s == 200)
    s, mc2 = call("/menu-config", tok=atok)
    chk("menu-config persists", any(i["id"] == "time" and i["pinned"] == False for i in mc2["items"]))
    chk("menu-config reset", call("/menu-config", {"reset": True}, tok=atok)[0] == 200)
    chk("role escalation 403", call("/users/update", {"username": "mokafor", "role": "admin"}, tok=tok)[0] == 403)
    chk("admin can set role", call("/users/update", {"username": "mokafor", "role": "user"}, tok=atok)[0] == 200)
    s, nu = call("/users/add", {"username": "client1", "name": "Client One", "password": "pw123456", "user_type": "client_stakeholder"}, tok=atok)
    chk("add client_stakeholder", s == 200)
    s, cl = call("/login", {"username": "client1", "password": "pw123456"})
    ctok = cl["token"] if isinstance(cl, dict) else ""
    s, me2 = call("/me", tok=ctok)
    chk("me perms no time", me2["permissions"]["can_time_report"] == False and me2["permissions"]["can_expenses"] == False)
    chk("client timereports/add 403", call("/timereports/add", {"program_id": "PRG-01", "contract_id": _cid, "period": "2027-06", "period_start": "2027-06-01", "period_end": "2027-06-30"}, tok=ctok)[0] == 403)
    chk("client timereport/add 403", call("/timereport/add", {"owner": "client1", "hours": 1, "week": "2027-06-08", "day": "2027-06-08"}, tok=ctok)[0] == 403)
    for endpoint in ("/timereport", "/timereports", "/timereports/overview-gantt"):
        chk(f"client {endpoint} 403", call(endpoint, tok=ctok)[0] == 403)
    s, mc3 = call("/menu-config", tok=ctok)
    chk("menu hides time/expenses for client", all(i["id"] not in ("time", "expenses") for i in mc3["items"]))
    chk("client role sidebar hides time/app-store/settings", all(i["id"] not in ("time", "app_store", "settings") for i in mc3["sidebar_items"]))
    chk("client customers write 403", call("/customers", {"name": "X"}, tok=ctok)[0] == 403)
    s, consultant_me = call("/me", tok=tok)
    chk("consultant session exposes normalized customer permission false", s == 200 and consultant_me.get("permissions", {}).get("can_manage_customers") is False)
    denied_create_status, denied_create = call("/customers", {"name": "Polypeptide", "country": "Sweden", "auto_enrich": False}, tok=tok)
    denied_enrich_status, denied_enrich = call("/customers/enrich", {"name": "Polypeptide", "country": "Sweden", "country_code": "SE"}, tok=tok)
    chk("consultant customer create and enrich return actionable 403", denied_create_status == 403 and denied_enrich_status == 403 and denied_create.get("error") == _hub_server.CUSTOMER_MANAGEMENT_ERROR and denied_enrich.get("error") == _hub_server.CUSTOMER_MANAGEMENT_ERROR)
    call("/users/update", {"username": "mokafor", "can_manage_customers": True}, tok=atok)
    permission_db = _catalog_sqlite.connect(os.environ["HUB_DB_PATH"])
    stored_grant = permission_db.execute("SELECT can_manage_customers FROM users WHERE username='mokafor'").fetchone()[0]
    permission_db.close()
    granted_me_status, granted_me = call("/me", tok=tok)
    granted_create_status, granted_customer = call("/customers", {"name": "RBAC Consultant", "country": "Sweden", "auto_enrich": False}, tok=tok)
    chk("admin grant persists and works on the existing consultant session", stored_grant == 1 and granted_me_status == 200 and granted_me.get("permissions", {}).get("can_manage_customers") is True and granted_create_status == 200 and granted_customer.get("id"))
    call("/users/update", {"username": "mokafor", "can_manage_customers": False}, tok=atok)
    permission_db = _catalog_sqlite.connect(os.environ["HUB_DB_PATH"])
    stored_revocation = permission_db.execute("SELECT can_manage_customers FROM users WHERE username='mokafor'").fetchone()[0]
    permission_db.close()
    revoked_me_status, revoked_me = call("/me", tok=tok)
    revoked_create_status, revoked_create = call("/customers", {"name": "RBAC Revoked", "auto_enrich": False}, tok=tok)
    chk("admin revocation persists and blocks the same session immediately", stored_revocation == 0 and revoked_me_status == 200 and revoked_me.get("permissions", {}).get("can_manage_customers") is False and revoked_create_status == 403 and revoked_create.get("error") == _hub_server.CUSTOMER_MANAGEMENT_ERROR)
    call("/customers/delete", {"id": granted_customer.get("id")}, tok=atok)
    override_add_status, _ = call("/users/add", {"username": "rbac_consultant", "name": "RBAC Override", "password": "pw123456", "user_type": "consultant", "can_manage_customers": "true"}, tok=atok)
    _, override_login = call("/login", {"username": "rbac_consultant", "password": "pw123456"})
    override_token = override_login.get("token", "")
    _, override_me = call("/me", tok=override_token)
    permission_db = _catalog_sqlite.connect(os.environ["HUB_DB_PATH"])
    override_added = permission_db.execute("SELECT can_manage_customers FROM users WHERE username='rbac_consultant'").fetchone()[0]
    permission_db.close()
    call("/users/update", {"username": "rbac_consultant", "can_manage_customers": "false"}, tok=atok)
    _, override_revoked_me = call("/me", tok=override_token)
    permission_db = _catalog_sqlite.connect(os.environ["HUB_DB_PATH"])
    override_updated = permission_db.execute("SELECT can_manage_customers FROM users WHERE username='rbac_consultant'").fetchone()[0]
    permission_db.execute("DELETE FROM sessions WHERE username='rbac_consultant'")
    permission_db.execute("DELETE FROM users WHERE username='rbac_consultant'")
    permission_db.commit(); permission_db.close()
    chk("users add/update persist individual overrides as normalized integers", override_add_status == 200 and override_added == 1 and override_me.get("permissions", {}).get("can_manage_customers") is True and override_updated == 0 and override_revoked_me.get("permissions", {}).get("can_manage_customers") is False)
    chk("non-admin user_type escalation 403", call("/users/update", {"username": "client1", "user_type": "admin"}, tok=ctok)[0] == 403)
    s, cu2 = call("/customers", {"name": "TestCo", "country": "Sweden", "country_code": "SE", "auto_enrich": False}, tok=atok)
    chk("customer 2-field create", s == 200 and cu2.get("id", "").startswith("CUST-"))
    s, cul2 = call("/customers", tok=atok)
    chk("customer listed w/ counts", any(c["name"] == "TestCo" and "contract_count" in c for c in cul2))
    s, en = call("/customers/enrich", {"name": "TestCo", "country": "Sweden", "country_code": "SE"}, tok=atok)
    chk("enrich structured (offline-safe)", s == 200 and isinstance(en, dict) and "found" in en and "sources" in en)
    enrichment_http = _hub_server.ThreadingHTTPServer(("127.0.0.1", 0), _hub_server.Handler)
    enrichment_thread = threading.Thread(target=enrichment_http.serve_forever, daemon=True)
    enrichment_thread.start()
    enrichment_base = f"http://127.0.0.1:{enrichment_http.server_address[1]}"
    enrichment_customer_ids = []
    try:
        gleif_payload = {
            "data": [{
                "attributes": {
                    "lei": "549300TEST",
                    "status": "ACTIVE",
                    "entity": {
                        "legalName": {"name": "PolyPeptide Group", "language": "en"},
                        "registeredAs": "556404-4651",
                        "legalAddress": {
                            "addressLines": ["Main Street 1", {"unexpected": True}],
                            "city": "Malmö",
                            "postalCode": "211 19",
                            "country": "SE",
                        },
                        "headquartersAddress": "invalid",
                    },
                },
            }],
        }

        def fake_gleif_fetch(url, timeout=6):
            if "api.gleif.org" in url:
                return gleif_payload
            if "wikidata.org" in url:
                return {"search": []}
            raise AssertionError("unexpected external URL: " + url)

        with _logo_patch.object(_hub_server, "_fetch_json", side_effect=fake_gleif_fetch), _logo_patch.object(_hub_server, "fetch_company_logo", return_value=("", "")):
            enrich_status, enrich_body = call("/customers/enrich", {"name": "Polypeptide", "country": "Sweden", "country_code": "SE"}, tok=atok, base=enrichment_base)
            create_status, create_body = call("/customers", {"name": "Polypeptide", "country": "Sweden", "country_code": "SE", "auto_enrich": True}, tok=atok, base=enrichment_base)
            enriched_customer_id = create_body.get("id", "") if isinstance(create_body, dict) else ""
            if enriched_customer_id:
                enrichment_customer_ids.append(enriched_customer_id)
            detail_status, detail_body = call(f"/customers/{enriched_customer_id}", tok=atok, base=enrichment_base) if enriched_customer_id else (0, {})
        enriched_view = enrich_body.get("enriched", {}) if isinstance(enrich_body, dict) else {}
        chk("malformed GLEIF enrich returns 200 with normalized legal name and org number", enrich_status == 200 and enriched_view.get("org_number") == "556404-4651" and enriched_view.get("legal_name") == "PolyPeptide Group" and isinstance(enriched_view.get("legal_name"), str) and all(isinstance(value, str) for value in enriched_view.values()))
        chk("malformed GLEIF customer create returns 200 and persists clean strings", create_status == 200 and detail_status == 200 and detail_body.get("org_number") == "556404-4651" and detail_body.get("legal_name") == "PolyPeptide Group" and isinstance(detail_body.get("legal_name"), str) and detail_body.get("address") == "Main Street 1" and detail_body.get("status") == "active")

        with _logo_patch.object(_hub_server, "enrich_customer_from_web", side_effect=AssertionError("manual create invoked enrichment")) as enrich_guard, _logo_patch.object(_hub_server, "fetch_company_logo", side_effect=AssertionError("manual create invoked logo lookup")) as logo_guard:
            false_status, false_body = call("/customers", {"name": "Offline False", "country": "Sweden", "website": "https://example.com", "auto_enrich": False}, tok=atok, base=enrichment_base)
            omitted_status, omitted_body = call("/customers", {"name": "Offline Omitted", "country": "Sweden", "legal_name": "Manual Legal", "website": "https://example.com"}, tok=atok, base=enrichment_base)
            manual_ids = [body.get("id", "") for body in (false_body, omitted_body) if isinstance(body, dict) and body.get("id")]
            enrichment_customer_ids.extend(manual_ids)
            manual_details = [call(f"/customers/{customer_id}", tok=atok, base=enrichment_base) for customer_id in manual_ids]
        chk("manual customer create never invokes enrichment or logo lookup", false_status == 200 and omitted_status == 200 and len(manual_ids) == 2 and enrich_guard.call_count == 0 and logo_guard.call_count == 0 and all(status == 200 and body.get("logo_data") == "" and body.get("logo_source") == "" for status, body in manual_details) and manual_details[1][1].get("legal_name") == "Manual Legal")

        with _logo_patch.object(_hub_server, "_fetch_json", side_effect=RuntimeError("offline")), _logo_patch.object(_hub_server, "fetch_company_logo", side_effect=RuntimeError("logo offline")):
            failure_status, failure_body = call("/customers/enrich", {"name": "Polypeptide", "country": "Sweden", "country_code": "SE"}, tok=atok, base=enrichment_base)
        failure_warning = failure_body.get("warning", "") if isinstance(failure_body, dict) else ""
        chk("raising external sources return 200 with response shape and warnings", failure_status == 200 and {"found", "enriched", "candidates", "sources", "warning"} <= set(failure_body) and all(source in failure_warning for source in ("GLEIF", "Wikidata", "Logo lookup")))

        def fake_wikipedia_failure(url, timeout=6):
            if "api.gleif.org" in url:
                return {"data": []}
            if "wbsearchentities" in url:
                return {"search": [{"id": "Q1", "description": "company"}]}
            if "wbgetentities" in url:
                return {"entities": {"Q1": {"claims": {}, "descriptions": {}, "sitelinks": {"enwiki": {"title": "Polypeptide"}}}}}
            if "wikipedia.org" in url:
                raise RuntimeError("Wikipedia offline")
            raise AssertionError("unexpected external URL: " + url)

        with _logo_patch.object(_hub_server, "_fetch_json", side_effect=fake_wikipedia_failure), _logo_patch.object(_hub_server, "fetch_company_logo", return_value=("", "")):
            wikipedia_status, wikipedia_body = call("/customers/enrich", {"name": "Polypeptide", "country": "Sweden", "country_code": "SE"}, tok=atok, base=enrichment_base)
        chk("Wikipedia source failure returns 200 with a concise warning", wikipedia_status == 200 and "Wikipedia failed (RuntimeError)" in wikipedia_body.get("warning", ""))

        def fake_malformed_sources(url, timeout=6):
            if "api.gleif.org" in url:
                return {"data": {"unexpected": True}}
            if "wbsearchentities" in url:
                return {"search": [{"id": "Q1", "description": "company"}]}
            if "wbgetentities" in url:
                return {"entities": {"Q1": {
                    "claims": {
                        "P856": "invalid",
                        "P452": [{"mainsnak": {"datavalue": {"value": {"id": ["invalid"]}}}}],
                        "P159": [None],
                    },
                    "descriptions": {"en": ["invalid"]},
                    "sitelinks": {"enwiki": {"title": "Polypeptide"}},
                }}}
            if "wikipedia.org" in url:
                return {"extract": {"unexpected": True}, "thumbnail": {"source": ["invalid"]}}
            raise AssertionError("unexpected external URL: " + url)

        with _logo_patch.object(_hub_server, "_fetch_json", side_effect=fake_malformed_sources), _logo_patch.object(_hub_server, "fetch_company_logo", return_value=("", "")):
            malformed_status, malformed_body = call("/customers/enrich", {"name": "Polypeptide", "country": "Sweden", "country_code": "SE"}, tok=atok, base=enrichment_base)
        malformed_view = malformed_body.get("enriched", {}) if isinstance(malformed_body, dict) else {}
        malformed_warning = malformed_body.get("warning", "") if isinstance(malformed_body, dict) else ""
        chk("malformed nested source values stay clean strings with warnings", malformed_status == 200 and isinstance(malformed_view, dict) and all(isinstance(value, str) for value in malformed_view.values()) and "GLEIF malformed response" in malformed_warning and "Wikipedia malformed response" in malformed_warning and malformed_body.get("found") is False)
    finally:
        for customer_id in enrichment_customer_ids:
            call("/customers/delete", {"id": customer_id}, tok=atok, base=enrichment_base)
        enrichment_http.shutdown()
        enrichment_http.server_close()
        enrichment_thread.join(timeout=5)
    chk("customer update", call("/customers", {"id": cu2["id"], "name": "TestCo Updated", "code": "TU"}, tok=atok)[0] == 200)
    chk("customer archive + restore", call(f"/customers/{cu2['id']}/status", {"status": "archived"}, tok=atok)[0] == 200 and call(f"/customers/{cu2['id']}/status", {"status": "active"}, tok=atok)[0] == 200)
    denied_mutations = [
        ("refresh", f"/customers/{cu2['id']}/refresh", {}),
        ("status", f"/customers/{cu2['id']}/status", {"status": "archived"}),
        ("logo", f"/customers/{cu2['id']}/logo", {"clear": True}),
        ("contacts", f"/customers/{cu2['id']}/contacts", {"name": "Forbidden Person"}),
        ("contact delete", f"/customers/{cu2['id']}/contacts/CONT-NOPE/delete", {}),
        ("delete", "/customers/delete", {"id": cu2["id"]}),
    ]
    for label, endpoint, payload in denied_mutations:
        mutation_status, mutation = call(endpoint, payload, tok=tok)
        chk(f"customer {label} uses normalized actionable 403", mutation_status == 403 and mutation.get("error") == _hub_server.CUSTOMER_MANAGEMENT_ERROR)
    chk("customer delete", call("/customers/delete", {"id": cu2["id"]}, tok=atok)[0] == 200)
    s, entity_parent = call("/entities", {"name": "Entity Parent", "code": "EP"}, tok=atok)
    s, entity_child = call("/entities", {"name": "Entity Child", "parent_id": entity_parent["id"]}, tok=atok)
    s, entity_target = call("/entities", {"name": "Entity Target"}, tok=atok)
    chk("entities create", all(x.get("id", "").startswith("ENT-") for x in (entity_parent, entity_child, entity_target)))
    s, entity_move = call("/entities/move", {"id": entity_parent["id"], "parent_id": entity_target["id"]}, tok=atok)
    chk("entity linked move 409", s == 409 and entity_move.get("conflict") is True)
    chk("entity linked move confirmed", call("/entities/move", {"id": entity_parent["id"], "parent_id": entity_target["id"], "confirm_move": True}, tok=atok)[0] == 200)
    chk("entity cycle 409", call("/entities/move", {"id": entity_target["id"], "parent_id": entity_parent["id"]}, tok=atok)[0] == 409)
    chk("entity update", call("/entities", {"id": entity_child["id"], "name": "Entity Child Updated", "parent_id": entity_parent["id"], "status": "archived"}, tok=atok)[0] == 200)
    s, entity_list = call("/entities", tok=atok)
    chk("entities list + counts", s == 200 and any(e["id"] == entity_child["id"] and e["name"] == "Entity Child Updated" and "project_count" in e and "child_count" in e for e in entity_list))
    s, seeded_entity_move = call("/entities/project-move", {"project_id": "PRJ-R1", "entity_id": entity_parent["id"]}, tok=atok)
    chk("entity project move protects starter entity with 409", s == 409 and seeded_entity_move.get("conflict") is True)
    chk("entity project move confirmed", call("/entities/project-move", {"project_id": "PRJ-R1", "entity_id": entity_parent["id"], "confirm_move": True}, tok=atok)[0] == 200)
    s, entity_project_conflict = call("/entities/project-move", {"project_id": "PRJ-R1", "entity_id": entity_target["id"]}, tok=atok)
    chk("entity project move conflict 409", s == 409 and entity_project_conflict.get("conflict") is True)
    chk("entity project move confirmed + reset", call("/entities/project-move", {"project_id": "PRJ-R1", "entity_id": entity_target["id"], "confirm_move": True}, tok=atok)[0] == 200 and call("/entities/project-move", {"project_id": "PRJ-R1", "entity_id": None, "confirm_move": True}, tok=atok)[0] == 200)
    chk("entity delete linked 409", call("/entities/delete", {"id": entity_parent["id"]}, tok=atok)[0] == 409)
    call("/entities", {"id": entity_child["id"], "name": "Entity Child Updated", "parent_id": None, "status": "active"}, tok=atok)
    chk("entity delete", call("/entities/delete", {"id": entity_child["id"]}, tok=atok)[0] == 200 and call("/entities/delete", {"id": entity_parent["id"]}, tok=atok)[0] == 200 and call("/entities/delete", {"id": entity_target["id"]}, tok=atok)[0] == 200)
    chk("project dashboard 401", call("/projects/PRJ-R1/dashboard")[0] == 401)
    chk("project dashboard 404", call("/projects/NOPE/dashboard", tok=tok)[0] == 404)
    s, pd4 = call("/projects/PRJ-R1/dashboard", tok=tok)
    chk("project dashboard 200 full", s == 200 and all(k in pd4 for k in ("project","program","kpis","sap_phases","deliverables","gates","raid","wbs","calculated_rag")) and "recent_status_reports" in pd4)
    chk("roadmap 401", call("/roadmap")[0] == 401)
    s, rm = call("/roadmap?program_id=PRG-01", tok=tok)
    chk("roadmap tracks/releases/bars", s == 200 and len(rm["tracks"]) == 5 and len(rm["releases"]) == 5 and any(b["kind"] == "project" for b in rm["bars"]))
    s, wv = call("/roadmap/waves/save", {"program_id": "PRG-01", "track_id": rm["tracks"][1]["id"], "name": "Test Wave", "project_ids": ["PRJ-C5", "PRJ-C6"]}, tok=tok)
    chk("wave save", s == 200)
    s, rm2 = call("/roadmap?program_id=PRG-01", tok=tok)
    wave = next(b for b in rm2["bars"] if b["kind"] == "wave" and b["title"] == "Test Wave")
    chk("wave auto-dates + callout", wave["start_date"] <= wave["end_date"] and set(wave["callout_items"]) == {"PRJ-C5", "PRJ-C6"} or len(wave["callout_items"]) == 2)
    chk("wave members not standalone", all(b["project_id"] not in ("PRJ-C5", "PRJ-C6") for b in rm2["bars"] if b["kind"] == "project"))
    s, _ = call("/roadmap/waves/delete", {"id": wave["id"]}, tok=tok)
    s, rm3 = call("/roadmap?program_id=PRG-01", tok=tok)
    chk("unbundle back to standalone, no deletes", all(any(b["project_id"] == p for b in rm3["bars"] if b["kind"] == "project") for p in ("PRJ-C5", "PRJ-C6")))
    s, pp = call("/roadmap/prepopulate", {"program_id": "PRG-01"}, tok=atok)
    chk("prepopulate idempotent", s == 200 and call("/roadmap/prepopulate", {"program_id": "PRG-01"}, tok=atok)[0] == 200)
    s, empty_track = call("/roadmap/tracks/save", {"program_id": "PRG-01", "name": "Empty Test Lane", "position": 99}, tok=atok)
    s, empty_roadmap = call("/roadmap?program_id=PRG-01", tok=atok)
    empty_layout = empty_roadmap.get("track_layout", {}).get(empty_track.get("id"), {})
    chk("empty swimlane uses dynamic 84px minimum", s == 200 and empty_layout.get("height") == 84 and empty_layout.get("lane_count") == 0)
    chk("empty swimlane cleanup", call("/roadmap/tracks/delete", {"id": empty_track.get("id")}, tok=atok)[0] == 200)
    s, cl2 = call("/users/add", {"username": "viewer1", "name": "V", "password": "pw123456", "user_type": "viewer"}, tok=atok)
    s, vw = call("/login", {"username": "viewer1", "password": "pw123456"})
    vtok = vw["token"] if isinstance(vw, dict) and "token" in vw else ""
    call("/users/add", {"username": "manager1", "name": "Customer Manager", "password": "pw123456", "user_type": "program_manager"}, tok=atok)
    _s, manager_login = call("/login", {"username": "manager1", "password": "pw123456"})
    mtok = manager_login.get("token", "") if isinstance(manager_login, dict) else ""
    manager_create_status, manager_rbac_customer = call("/customers", {"name": "RBAC Program Manager", "country": "Sweden", "auto_enrich": False}, tok=mtok)
    admin_create_status, admin_rbac_customer = call("/customers", {"name": "RBAC Admin", "country": "Sweden", "auto_enrich": False}, tok=atok)
    chk("program_manager and admin customer creation both return 200", manager_create_status == 200 and admin_create_status == 200 and manager_rbac_customer.get("id") and admin_rbac_customer.get("id"))
    call("/customers/delete", {"id": manager_rbac_customer.get("id")}, tok=atok)
    call("/customers/delete", {"id": admin_rbac_customer.get("id")}, tok=atok)
    s, logo_customer = call("/customers", {"name": "Logo Contacts Co", "country": "Sweden", "auto_enrich": False}, tok=atok)
    logo_customer_id = logo_customer.get("id", "")
    chk("customer created for logo and contact contracts", s == 200 and bool(logo_customer_id))
    logo_payload = "data:image/png;base64," + _logo_base64.b64encode(png_bytes).decode()
    s, saved_logo = call(f"/customers/{logo_customer_id}/logo", {"logo_data": logo_payload}, tok=atok)
    chk("POST customer logo saves custom offline data", s == 200 and saved_logo.get("logo_source") == "upload" and saved_logo.get("logo_data", "").startswith("data:image/png;base64,"))
    s, logo_detail = call(f"/customers/{logo_customer_id}", tok=atok)
    chk("GET customer detail returns cached logo", s == 200 and logo_detail.get("logo_data") == logo_payload and logo_detail.get("logo_source") == "upload")
    chk("POST customer logo 403 for non-manager", call(f"/customers/{logo_customer_id}/logo", {"clear": True}, tok=tok)[0] == 403)
    s, manager_logo = call(f"/customers/{logo_customer_id}/logo", {"logo_data": logo_payload}, tok=mtok)
    chk("POST customer logo allows can_manage_customers manager", s == 200 and manager_logo.get("ok") is True)
    s, cleared_logo = call(f"/customers/{logo_customer_id}/logo", {"clear": True}, tok=atok)
    _s, cleared_detail = call(f"/customers/{logo_customer_id}", tok=atok)
    chk("POST customer logo clear resets to initials", s == 200 and cleared_logo.get("logo_data") == "" and cleared_detail.get("logo_data") == "" and cleared_detail.get("logo_url") == "" and cleared_detail.get("logo_source") == "")
    unsafe_data_uri = "data:image/svg+xml;base64," + _logo_base64.b64encode(unsafe_svg).decode()
    chk("POST customer logo rejects unsafe SVG", call(f"/customers/{logo_customer_id}/logo", {"logo_data": unsafe_data_uri}, tok=atok)[0] == 400)
    contact_db = _catalog_sqlite.connect(os.environ["HUB_DB_PATH"])
    users_before_contact = contact_db.execute("SELECT COUNT(*) FROM users").fetchone()[0]
    contact_db.close()
    s, external_contact = call(f"/customers/{logo_customer_id}/contacts", {"name": "External Person", "role_title": "Director", "department": "Operations", "email": "external@example.com", "phone": "+46 70 000 00 00"}, tok=atok)
    external_contact_id = external_contact.get("id", "")
    contact_db = _catalog_sqlite.connect(os.environ["HUB_DB_PATH"])
    external_row = contact_db.execute("SELECT user_username FROM customer_contacts WHERE id=?", (external_contact_id,)).fetchone()
    users_after_contact = contact_db.execute("SELECT COUNT(*) FROM users").fetchone()[0]
    contact_db.close()
    chk("external contact stays decoupled from Hub users", s == 200 and external_row and external_row[0] == "" and users_after_contact == users_before_contact)
    _s, external_detail = call(f"/customers/{logo_customer_id}", tok=atok)
    external_view = next((item for item in external_detail.get("contacts", []) if item.get("id") == external_contact_id), {})
    chk("GET customer detail badges external contact", external_view.get("is_hub_user") is False and external_view.get("hub_user_type") == "" and external_view.get("hub_user_active") is False)
    consultant_grant = call(f"/customers/{logo_customer_id}/contacts/{external_contact_id}/grant-access", {"username": "forbiddenhub", "password": "pw123456"}, tok=tok)[0]
    viewer_grant = call(f"/customers/{logo_customer_id}/contacts/{external_contact_id}/grant-access", {"username": "forbiddenhub", "password": "pw123456"}, tok=vtok)[0]
    chk("consultant and viewer receive 403 on grant-access", consultant_grant == 403 and viewer_grant == 403)
    chk("non-admin customer manager receives 403 on grant-access", call(f"/customers/{logo_customer_id}/contacts/{external_contact_id}/grant-access", {"username": "forbiddenhub", "password": "pw123456"}, tok=mtok)[0] == 403)
    s, granted = call(f"/customers/{logo_customer_id}/contacts/{external_contact_id}/grant-access", {"username": "contacthub", "password": "pw123456"}, tok=atok)
    granted_user = granted.get("user", {})
    chk("admin grant-access creates default client_stakeholder safely", s == 200 and granted_user.get("user_type") == "client_stakeholder" and granted_user.get("can_time_report") == 0 and granted_user.get("can_expenses") == 0 and "password" not in granted_user and "pbkdf2$" not in json.dumps(granted))
    contact_db = _catalog_sqlite.connect(os.environ["HUB_DB_PATH"])
    grant_stored = contact_db.execute("SELECT password, can_time_report, can_expenses FROM users WHERE username='contacthub'").fetchone()
    grant_link = contact_db.execute("SELECT user_username FROM customer_contacts WHERE id=?", (external_contact_id,)).fetchone()[0]
    contact_db.close()
    chk("grant-access stores PBKDF2 hash and contact link", bool(grant_stored) and grant_stored[0].startswith("pbkdf2$") and grant_stored[1] == 0 and grant_stored[2] == 0 and grant_link == "contacthub")
    _s, granted_detail = call(f"/customers/{logo_customer_id}", tok=atok)
    granted_view = next((item for item in granted_detail.get("contacts", []) if item.get("id") == external_contact_id), {})
    chk("GET customer detail enriches linked Hub user", granted_view.get("is_hub_user") is True and granted_view.get("hub_user_type") == "client_stakeholder" and granted_view.get("hub_user_active") is True and granted_view.get("user_username") == "contacthub")
    s, inline_grant = call(f"/customers/{logo_customer_id}/contacts", {"name": "Inline Hub Person", "grant_hub_access": True, "username": "inlinehub", "password": "pw123456", "user_type": "viewer"}, tok=atok)
    chk("inline admin Hub-user creation works transactionally", s == 200 and inline_grant.get("user", {}).get("user_type") == "viewer" and inline_grant.get("contact", {}).get("user_username") == "inlinehub")
    s, duplicate_inline = call(f"/customers/{logo_customer_id}/contacts", {"name": "Rollback Person", "grant_hub_access": True, "username": "inlinehub", "password": "pw123456"}, tok=atok)
    contact_db = _catalog_sqlite.connect(os.environ["HUB_DB_PATH"])
    rollback_count = contact_db.execute("SELECT COUNT(*) FROM customer_contacts WHERE name='Rollback Person'").fetchone()[0]
    contact_db.close()
    chk("duplicate inline username rolls back contact creation", s == 400 and rollback_count == 0)
    s, unlinked = call(f"/customers/{logo_customer_id}/contacts/{external_contact_id}/unlink-user", {}, tok=atok)
    contact_db = _catalog_sqlite.connect(os.environ["HUB_DB_PATH"])
    unlink_link = contact_db.execute("SELECT user_username FROM customer_contacts WHERE id=?", (external_contact_id,)).fetchone()[0]
    unlink_user_count = contact_db.execute("SELECT COUNT(*) FROM users WHERE username='contacthub'").fetchone()[0]
    contact_db.close()
    chk("unlink-user clears link without deleting user or contact", s == 200 and unlinked.get("contact", {}).get("user_username") == "" and unlink_link == "" and unlink_user_count == 1)
    chk("non-admin receives 403 on unlink-user", call(f"/customers/{logo_customer_id}/contacts/{external_contact_id}/unlink-user", {}, tok=mtok)[0] == 403)
    call("/customers/delete", {"id": logo_customer_id}, tok=atok)
    contact_db = _catalog_sqlite.connect(os.environ["HUB_DB_PATH"])
    contact_db.execute("DELETE FROM sessions WHERE username IN ('manager1','contacthub','inlinehub')")
    contact_db.execute("DELETE FROM users WHERE username IN ('manager1','contacthub','inlinehub')")
    contact_db.commit()
    contact_db.close()
    s, viewer_menu = call("/menu-config", tok=vtok)
    chk("viewer role sidebar keeps roadmap but hides app-store/time/settings", any(i["id"] == "roadmap" for i in viewer_menu["sidebar_items"]) and all(i["id"] not in ("app_store", "time", "settings") for i in viewer_menu["sidebar_items"]))
    for endpoint in ("/timereport", "/timereports", "/timereports/overview-gantt"):
        chk(f"viewer {endpoint} 403", call(endpoint, tok=vtok)[0] == 403)
    chk("viewer time-cell mutation 403", call("/timereport/set-cell", {"time_report_id": r2["id"], "hours": 1, "day": "2026-12-08"}, tok=vtok)[0] == 403)
    chk("viewer roadmap write 403", call("/roadmap/waves/save", {"program_id": "PRG-01", "name": "x", "track_id": "t"}, tok=vtok)[0] == 403)
    s, st = call("/roadmap/settings", {"program_id": "PRG-01", "start_year": 2026, "length_years": 6}, tok=tok)
    s, rm4 = call("/roadmap?program_id=PRG-01", tok=tok)
    chk("roadmap settings end_year 2031", s == 200 and rm4["settings"]["end_year"] == 2031)
    s, wv2 = call("/roadmap/items/save", {"program_id": "PRG-01", "track_id": rm4["tracks"][0]["id"], "item_type": "wave", "title": "Visio Wave", "start_date": "2026-01-01", "end_date": "2026-12-31"}, tok=tok)
    wid = wv2.get("id", "")
    s, pi = call("/roadmap/items/save", {"program_id": "PRG-01", "track_id": rm4["tracks"][1]["id"], "item_type": "project", "title": "Solo", "project_id": "PRJ-R1", "start_date": "2027-01-01", "end_date": "2027-06-30"}, tok=tok)
    s, mi = call("/roadmap/items/save", {"program_id": "PRG-01", "track_id": rm4["tracks"][0]["id"], "item_type": "milestone", "title": "MS1", "start_date": "2026-06-30", "end_date": "2026-06-30"}, tok=tok)
    s, gi = call("/roadmap/items/save", {"program_id": "PRG-01", "track_id": rm4["tracks"][0]["id"], "item_type": "go_live", "title": "Go-Live 1", "start_date": "2026-12-31", "end_date": "2026-12-31"}, tok=tok)
    chk("items wave/project/milestone/go-live saved", all(x.get("id") for x in (wv2, pi, mi, gi)))
    chk("assign into wave removes standalone", call("/roadmap/waves/assign-project", {"wave_item_id": wid, "project_id": "PRJ-R1", "program_id": "PRG-01"}, tok=tok)[0] == 200)
    s, rm5 = call("/roadmap?program_id=PRG-01", tok=tok)
    chk("project in wave, not unplaced", "PRJ-R1" not in rm5["unplaced_projects"] and any(p["id"] == "PRJ-R1" for it in rm5["items"] if it["item_type"] == "wave" for p in it["projects"]))
    s, dp = call("/roadmap/dependencies/save", {"program_id": "PRG-01", "source_item_id": wid, "target_item_id": mi.get("id", ""), "dependency_type": "FS"}, tok=tok)
    s, rm6 = call("/roadmap?program_id=PRG-01", tok=tok)
    dep = next((d for d in rm6["dependencies"] if d["source_item_id"] == wid), None)
    chk("dependency violation flagged", dep is not None and dep["is_violation"] == True)
    chk("roadmap stays collision-free after item edits", roadmap_collision_free(rm6))
    chk("self-dep 400", call("/roadmap/dependencies/save", {"program_id": "PRG-01", "source_item_id": wid, "target_item_id": wid}, tok=tok)[0] == 400)
    chk("remove-project place_standalone", call("/roadmap/waves/remove-project", {"wave_item_id": wid, "project_id": "PRJ-R1", "place_standalone": True, "track_id": rm4["tracks"][2]["id"], "start_date": "2027-01-01", "end_date": "2027-03-31"}, tok=tok)[0] == 200)
    s, dynamic_program = call("/programs/add", {"name": "Dynamic Roadmap Years"}, tok=atok)
    s, dynamic_project = call("/program/projects/add", {"name": "Dynamic Year Project", "program_id": dynamic_program["id"], "start_date": "2032-02-01", "end_date": "2032-11-30"}, tok=atok)
    chk("dynamic roadmap project create", s == 200 and dynamic_project.get("id"))
    chk("project create validates entity", call("/program/projects/add", {"name": "Invalid Entity Project", "program_id": dynamic_program["id"], "entity_id": "ENT-NOPE"}, tok=atok)[0] == 400)
    chk("project create duplicate 409", call("/program/projects/add", {"id": dynamic_project.get("id"), "name": "Duplicate", "program_id": dynamic_program["id"]}, tok=atok)[0] == 409)
    chk("dynamic roadmap settings save", call("/roadmap/settings", {"program_id": dynamic_program["id"], "start_year": 2032, "length_years": 2}, tok=atok)[0] == 200)
    s, dynamic_roadmap = call("/roadmap?program_id=" + dynamic_program["id"], tok=atok)
    dynamic_dates = [value for item in dynamic_roadmap.get("items", []) for value in (item["start_date"], item["end_date"])]
    chk("roadmap auto-populate respects configured years", s == 200 and dynamic_roadmap["settings"]["end_year"] == 2033 and dynamic_dates and all(value.startswith(("2032-", "2033-")) for value in dynamic_dates))
    s, entity_sync_project = call("/program/projects/add", {"id": "PRJ-ENTITY-SYNC", "name": "Entity Sync Project", "program_id": dynamic_program["id"], "entity_id": "ENT-CHINA-PLANT", "start_date": "2032-02-01", "end_date": "2032-11-30"}, tok=atok)
    chk("project create synchronizes primary entity scope", s == 200 and project_entity_state("PRJ-ENTITY-SYNC") == ("ENT-CHINA-PLANT", [("ENT-CHINA-PLANT", 1)]))
    s, _ = call("/program/projects/update", {"id": "PRJ-ENTITY-SYNC", "entity_id": "ENT-GALLIN-PLANT"}, tok=atok)
    chk("project update replaces stale entity scope", s == 200 and project_entity_state("PRJ-ENTITY-SYNC") == ("ENT-GALLIN-PLANT", [("ENT-GALLIN-PLANT", 1)]))
    s, _ = call("/program/projects/update", {"id": "PRJ-ENTITY-SYNC", "entity_id": ""}, tok=atok)
    chk("project entity clear removes join scope", s == 200 and project_entity_state("PRJ-ENTITY-SYNC") == (None, []))
    chk("viewer write 403", call("/roadmap/items/save", {"program_id": "PRG-01", "track_id": "t", "item_type": "wave", "title": "x", "start_date": "2026-01-01", "end_date": "2026-02-01"}, tok=vtok)[0] == 403)
    s, w1 = call("/status-reports/create", {"project_id": "PRJ-C2"}, tok=tok)
    call("/status-reports/update", {"id": w1["id"], "summary": "Week A summary", "previewed_activities": ["ship X"], "results_achieved": ["did Y"]}, tok=tok)
    import datetime as _dt
    iso = _dt.date.today().isocalendar()
    ny, nw = (iso[0] + 1, 1) if iso[1] >= 52 else (iso[0], iso[1] + 1)
    s, w2 = call("/status-reports/create", {"project_id": "PRJ-C2", "iso_year": ny, "iso_week": nw}, tok=tok)
    chk("auto copy from last week", s == 200 and w2.get("copied_from") == w1["id"])
    s, w2d = call("/status-reports/" + w2["id"], tok=tok)
    chk("copied summary+results carried", w2d["summary"] == "Week A summary" and json.loads(w2d["results_achieved_json"]) == ["ship X"])
    chk("copy-last-week endpoint", call("/status-reports/copy-last-week", {"id": w2["id"]}, tok=tok)[0] == 200)
    s, iso_prev = call("/status-reports/create", {"project_id": "PRJ-C4", "iso_year": 2020, "iso_week": 53}, tok=tok)
    call("/status-reports/update", {"id": iso_prev["id"], "summary": "ISO year boundary"}, tok=tok)
    s, iso_next = call("/status-reports/create", {"project_id": "PRJ-C4", "iso_year": 2021, "iso_week": 1}, tok=tok)
    chk("ISO year-boundary auto-copy", s == 200 and iso_next.get("copied_from") == iso_prev["id"])
    s, iso_list = call("/status-reports?project_id=PRJ-C4", tok=tok)
    iso_pairs = [(r["iso_year"], r["iso_week"]) for r in iso_list["reports"]]
    chk("status overview newest ISO week first", s == 200 and iso_pairs == sorted(iso_pairs, reverse=True) and iso_pairs[0] == (2021, 1))
    s, store = call("/app-store", tok=tok)
    chk("app-store payload", s == 200 and len(store["modules"]) >= 9 and len(store["agents"]) >= 25)
    chk("no Copilot wording", all("copilot" not in (a["name"] + a.get("tagline", "")).lower() for a in store["agents"]) and all("copilot" not in (m["label"] + m.get("tagline", "")).lower() for m in store["modules"]))
    chk("retired agents gone", all(a["name"] not in ("Status Drafter", "Executive Briefing", "Health Predictor") for a in store["agents"]))
    chk("app-store 401", call("/app-store")[0] == 401)
    chk("module toggle 403 non-admin", call("/modules/toggle", {"id": "expenses", "enabled": 0}, tok=tok)[0] == 403)
    chk("module toggle admin", call("/modules/toggle", {"id": "expenses", "enabled": 0}, tok=atok)[0] == 200)
    chk("preview cannot enable 400", call("/modules/toggle", {"id": "invoicing", "enabled": 1}, tok=atok)[0] == 400)
    chk("agent toggle 403 non-admin", call("/agents/toggle", {"name": "Program Pulse", "enabled": 0}, tok=tok)[0] == 403)
    chk("agent toggle admin", call("/agents/toggle", {"name": "Program Pulse", "enabled": 1}, tok=atok)[0] == 200)
    s, run = call("/agents/run", {"name": "Program Pulse", "prompt": "status?"}, tok=tok)
    chk("agent run hub-live-engine offline", s == 200 and run.get("engine") == "hub-live-engine" and len(run.get("reply", "")) > 10)
    s, st2 = call("/app-store", tok=tok)
    ag = st2["agents"]
    from collections import Counter
    layers = Counter(a["fabric_group"] for a in ag)
    chk("38 canonical agents", st2["counts"]["agents_total"] == 38 and layers.get("Program Intelligence") == 5 and layers.get("Knowledge Management") == 5 and layers.get("Delivery Acceleration") == 5 and layers.get("Change & Adoption") == 6 and layers.get("Template Governance") == 4 and layers.get("Milestone Hub") == 5 and layers.get("Explore Compression") == 3 and layers.get("Wave Accelerator") == 5)
    chk("no Copilot/retired", all("copilot" not in a["name"].lower() for a in ag) and all(a["name"] not in ("Status Drafter","Executive Briefing","Health Predictor","Template Guardian") for a in ag))
    chk("all agents have boundary+preconditions", all(a.get("boundary_not_do") and a.get("preconditions") for a in ag))
    store_items = st2["modules"] + st2["agents"]
    chk("store has 20 modules and 38 agents with unique metadata", len(st2["modules"]) == 20 and len(st2["agents"]) == 38 and len({item["icon_key"] for item in store_items}) == 58 and len({(item["kind"], item["id"]) for item in store_items}) == 58)
    chk("store covers are cohesive local office photos with one icon gradient", len({item["cover_image_url"] for item in store_items}) == 6 and len({item["description"] for item in store_items}) == 58 and {(item["accent_from"], item["accent_to"]) for item in store_items} == {("#60A5FA", "#1E40AF")} and all(item["cover_image_url"].startswith("/images/app-store/office-") and item["cover_image_url"].endswith(".jpg") and len(item.get("screenshots", [])) == 3 and all(slide["image_url"].startswith("/images/app-store/office-") for slide in item["screenshots"]) for item in store_items) and all(os.path.isfile(os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "ui", "public", item["cover_image_url"].lstrip("/"))) for item in store_items))
    chk("store detail metadata includes three complete preview slides", all(item.get("long_description") and item.get("publisher") and item.get("usage_label") and item.get("app_size_label") and len(item.get("screenshots", [])) == 3 and all(set(("title", "image_url", "caption")) <= set(slide) for slide in item["screenshots"]) for item in store_items))
    expected_routes = {"status_reports": "status_reports", "roadmap": "roadmap", "time_reporting": "time", "timereport": "time", "gantt": "time", "resources": "resources", "allocation": "resources", "gates_readiness": "gates", "decisions": "ledger", "risks": "raid", "raid_decisions": "raid", "expenses": "expenses", "agents": "app_store", "kanban": "program", "hub_files": "files"}
    actual_routes = {module["id"]: module["route_view"] for module in st2["modules"]}
    live_routes = {"home", "program", "projects", "work", "gates", "ledger", "raid", "time", "resources", "status_reports", "project_dashboard", "roadmap", "app_store", "expenses", "readiness", "settings", "files"}
    chk("all Open routes match real frontend views", all(actual_routes.get(key) == value for key, value in expected_routes.items()) and all(module["route_view"] in live_routes for module in st2["modules"] if module["openable"]))
    chk("unavailable integrations never advertise dead Open routes", all(not module["openable"] and not module["route_view"] for module in st2["modules"] if module["id"] in {"sap_sync", "invoicing", "bookkeeping", "consolidation", "projaccounting"}))
    chk("app-store detail 401", call("/app-store/detail?kind=module&id=status_reports")[0] == 401)
    s, module_detail = call("/app-store/detail?kind=module&id=status_reports", tok=tok)
    chk("module detail returns full Play Store payload", s == 200 and module_detail.get("kind") == "module" and module_detail.get("openable") is True and module_detail.get("route_view") == "status_reports" and all(key in module_detail for key in ("screenshots", "owned", "enabled", "price_cents", "billing_cycle", "cover_credit_name", "cover_credit_url", "whats_new", "highlights")))
    s, agent_detail = call("/app-store/detail?kind=agent&id=program_pulse", tok=tok)
    chk("agent detail returns trust boundary and run state", s == 200 and agent_detail.get("kind") == "agent" and agent_detail.get("openable") is True and agent_detail.get("boundary_not_do") and agent_detail.get("preconditions") and len(agent_detail.get("screenshots", [])) == 3)
    chk("app-store detail missing app 404", call("/app-store/detail?kind=module&id=not-real", tok=tok)[0] == 404)
    chk("app-store status 401 and 403", call("/app-store/status", {"kind": "module", "id": "status_reports", "enabled": False})[0] == 401 and call("/app-store/status", {"kind": "module", "id": "status_reports", "enabled": False}, tok=tok)[0] == 403)
    chk("App Store itself cannot be disabled", call("/app-store/status", {"kind": "module", "id": "app_store", "enabled": False}, tok=atok)[0] == 400)
    s, disabled_module = call("/app-store/status", {"kind": "module", "id": "status_reports", "enabled": False}, tok=atok)
    s, menu_after_disable = call("/menu-config", tok=atok)
    chk("disable module synchronizes sidebar immediately", s == 200 and disabled_module.get("item", {}).get("enabled") == 0 and "status_reports" not in {item["id"] for item in menu_after_disable.get("sidebar_items", [])})
    s, enabled_module = call("/app-store/status", {"kind": "module", "id": "status_reports", "enabled": True}, tok=atok)
    s, menu_after_enable = call("/menu-config", tok=atok)
    chk("enable module restores sidebar immediately", s == 200 and enabled_module.get("item", {}).get("enabled") == 1 and "status_reports" in {item["id"] for item in menu_after_enable.get("sidebar_items", [])})
    call("/app-store/status", {"kind": "agent", "id": "program_pulse", "enabled": False}, tok=atok)
    s, disabled_agent_detail = call("/app-store/detail?kind=agent&id=program_pulse", tok=tok)
    call("/app-store/status", {"kind": "agent", "id": "program_pulse", "enabled": True}, tok=atok)
    chk("disabled agent is not openable", s == 200 and disabled_agent_detail.get("enabled") == 0 and disabled_agent_detail.get("openable") is False)
    chk("unowned paid app cannot be enabled", call("/app-store/status", {"kind": "module", "id": "sap_sync", "enabled": True}, tok=atok)[0] == 409)
    chk("app-store purchase 401", call("/app-store/purchase", {"kind": "module", "id": "sap_sync"})[0] == 401)
    s, purchase_request = call("/app-store/purchase", {"kind": "module", "id": "sap_sync"}, tok=vtok)
    commerce_db = _catalog_sqlite.connect(os.environ["HUB_DB_PATH"])
    requested_count = commerce_db.execute("SELECT COUNT(*) FROM app_purchases WHERE kind='module' AND item_id='sap_sync' AND status='requested'").fetchone()[0]
    owned_after_request = commerce_db.execute("SELECT owned FROM app_modules WHERE name='sap_sync'").fetchone()[0]
    commerce_db.close()
    chk("non-admin purchase creates request without ownership", s == 200 and purchase_request.get("requested") is True and requested_count == 1 and owned_after_request == 0)
    call("/app-store/purchase", {"kind": "module", "id": "sap_sync"}, tok=vtok)
    commerce_db = _catalog_sqlite.connect(os.environ["HUB_DB_PATH"])
    duplicate_requests = commerce_db.execute("SELECT COUNT(*) FROM app_purchases WHERE kind='module' AND item_id='sap_sync' AND status='requested'").fetchone()[0]
    commerce_db.close()
    chk("duplicate purchase request is idempotent", duplicate_requests == 1)
    s, admin_purchase = call("/app-store/purchase", {"kind": "module", "id": "sap_sync"}, tok=atok)
    commerce_db = _catalog_sqlite.connect(os.environ["HUB_DB_PATH"])
    purchase_row = commerce_db.execute("SELECT status,price_cents,billing_cycle FROM app_purchases WHERE kind='module' AND item_id='sap_sync' AND status='purchased'").fetchone()
    commerce_db.close()
    chk("admin purchase marks paid add-on owned and enabled", s == 200 and admin_purchase.get("item", {}).get("owned") == 1 and admin_purchase.get("item", {}).get("enabled") == 1 and admin_purchase.get("item", {}).get("openable") is False and purchase_row == ("purchased", 2900, "monthly"))
    s, free_get = call("/app-store/purchase", {"kind": "module", "id": "projaccounting"}, tok=atok)
    chk("free Get marks included add-on owned without inventing a route", s == 200 and free_get.get("item", {}).get("price_cents") == 0 and free_get.get("item", {}).get("owned") == 1 and free_get.get("item", {}).get("enabled") == 1 and free_get.get("item", {}).get("openable") is False)
    original_cover = module_detail.get("cover_image_url")
    commerce_db = _catalog_sqlite.connect(os.environ["HUB_DB_PATH"])
    commerce_db.execute("UPDATE app_modules SET cover_image_url='' WHERE name='status_reports'")
    commerce_db.commit(); commerce_db.close()
    chk("photo reset 403 non-admin", call("/app-store/reset-photo", {"kind": "module", "id": "status_reports"}, tok=tok)[0] == 403)
    s, reset_photo = call("/app-store/reset-photo", {"kind": "module", "id": "status_reports"}, tok=atok)
    chk("admin reset restores verified seed photo", s == 200 and reset_photo.get("item", {}).get("cover_image_url") == original_cover)
    s, files_payload = call("/files", tok=tok)
    chk("Hub Files returns metadata only", s == 200 and isinstance(files_payload.get("files"), list) and all(set(item) == {"filename", "size", "modified_at"} for item in files_payload["files"]))
    s, r1 = call("/agents/run", {"name": "Register Hygiene Auditor", "prompt": "audit"}, tok=tok)
    chk("run hygiene auditor", s == 200 and r1.get("engine") == "hub-live-engine")
    s, r2 = call("/agents/run", {"name": "Program Pulse", "prompt": "pulse"}, tok=tok)
    chk("run program pulse", s == 200 and "Program Pulse" in r2.get("reply", ""))
    s, pr = call("/preferences", tok=tok)
    chk("preferences GET defaults+unsplash", s == 200 and pr["theme_mode"] == "light" and pr["unsplash_photo"]["url"].startswith("https://images.unsplash.com/"))
    s, pr2 = call("/preferences", {"theme_mode": "dark", "dashboard_config": {"show_welcome_hero": True, "unsplash_daily_rotate": False, "widgets": [{"id": "kpis", "visible": True}]}}, tok=tok)
    s, pr3 = call("/preferences", tok=tok)
    chk("preferences POST persists", s == 200 and pr3["theme_mode"] == "dark" and pr3["dashboard_config"]["unsplash_daily_rotate"] == False)
    chk("preferences invalid theme 400", call("/preferences", {"theme_mode": "blue"}, tok=tok)[0] == 400)
    call("/preferences", {"theme_mode": "light", "background_preset": "icy_blue", "glass_intensity": "balanced"}, tok=tok)
    s, pr4 = call("/preferences", tok=tok)
    chk("preferences Dark -> Light + background/glass persist", s == 200 and pr4["theme_mode"] == "light" and pr4["background_preset"] == "icy_blue" and pr4["glass_intensity"] == "balanced" and pr4["unsplash_photo"]["url"].startswith("https://images.unsplash.com/"))
    chk("preferences 401", call("/preferences")[0] == 401)
    chk("role-menus GET 403 non-admin", call("/admin/role-menus?user_type=viewer", tok=tok)[0] == 403)
    s, rm9 = call("/admin/role-menus?user_type=viewer", tok=atok)
    chk("role-menus GET admin", s == 200 and rm9["user_type"] == "viewer" and "sidebar_items" in rm9 and "settings_submenus" in rm9)
    s, sv9 = call("/admin/role-menus", {"user_type": "viewer", "sidebar_items": [{"id": "home", "visible": True, "pinned": True, "position": 0}], "settings_submenus": [{"id": "display", "visible": True}]}, tok=atok)
    chk("role-menus POST admin 200", s == 200)
    s, mc9 = call("/menu-config", tok=tok)
    chk("menu-config has sidebar_items+submenus", "sidebar_items" in mc9 and "settings_submenus" in mc9 and len(mc9["settings_submenus"]) >= 1)
    s, pd5 = call("/program-dashboard?program_id=PRG-01", tok=tok)
    chk("critical_risks == risk_summary.critical", pd5["kpis"]["critical_risks"] == pd5["risk_summary"]["counts"]["critical"] and sum(pd5["risk_summary"]["counts"].values()) == pd5["kpis"]["open_risks"])
    chk("burndown total > 0 on seeded PRG-01", pd5["burndown"]["summary"]["total"] > 0 and pd5["kpis"]["total_deliverables"] > 0)
    chk("by_workstream non-zero", sum(w["deliverable_count"] for w in pd5["by_workstream"]) > 0)
    chk("export save-file 401 unauthenticated", call("/exports/save-file", {"filename": "unauth.txt", "text": "no"})[0] == 401)
    s, saved_text = call("/exports/save-file", {"filename": "viewer-note.txt", "text": "hello ✓"}, tok=vtok)
    chk("export save-file text 200 for authenticated viewer", s == 200 and saved_text.get("filename") == "viewer-note.txt" and open(saved_text.get("path", ""), encoding="utf-8").read() == "hello ✓" and os.path.dirname(saved_text.get("path", "")) == TEST_EXPORT_DIR)
    import base64 as _base64
    png_bytes = b"\x89PNG\r\n\x1a\n\x00\x01\x02"
    s, saved_png = call("/exports/save-file", {"filename": "chart.png", "content_base64": _base64.b64encode(png_bytes).decode()}, tok=tok)
    chk("export save-file base64 writes exact bytes", s == 200 and open(saved_png.get("path", ""), "rb").read() == png_bytes and os.path.dirname(saved_png.get("path", "")) == TEST_EXPORT_DIR)
    s, saved_alias = call("/export/save", {"filename": "alias.csv", "text": "a,b\n1,2\n"}, tok=tok)
    chk("legacy export save alias writes in export dir", s == 200 and open(saved_alias.get("path", ""), encoding="utf-8").read() == "a,b\n1,2\n" and os.path.dirname(saved_alias.get("path", "")) == TEST_EXPORT_DIR)
    escape_name = f"thehub-escape-{os.path.basename(TEST_EXPORT_DIR)}.txt"
    escape_path = os.path.join(os.path.dirname(TEST_EXPORT_DIR), escape_name)
    s, _ = call("/exports/save-file", {"filename": "../" + escape_name, "text": "blocked"}, tok=tok)
    chk("export save-file blocks ../ traversal", s == 400 and not os.path.exists(escape_path))
    chk("export save-file rejects invalid base64", call("/exports/save-file", {"filename": "bad.png", "content_base64": "%%%"}, tok=tok)[0] == 400)
    chk("export save-file requires content", call("/exports/save-file", {"filename": "missing.txt"}, tok=tok)[0] == 400)
    chk("export backup-db 403 non-admin", call("/exports/backup-db", {}, tok=vtok)[0] == 403)
    s, backup = call("/exports/backup-db", {}, tok=atok)
    import sqlite3 as _sqlite3
    backup_db = _sqlite3.connect(backup.get("path", "")) if s == 200 else None
    backup_integrity = backup_db.execute("PRAGMA integrity_check").fetchone()[0] if backup_db else ""
    backup_users = backup_db.execute("SELECT COUNT(*) FROM users").fetchone()[0] if backup_db else 0
    if backup_db: backup_db.close()
    chk("export backup-db admin writes valid SQLite snapshot", s == 200 and backup.get("filename", "").startswith("milestonehub_backup_") and backup.get("filename", "").endswith(".db") and os.path.dirname(backup.get("path", "")) == TEST_EXPORT_DIR and backup_integrity == "ok" and backup_users > 0)
    chk("mail/test 403 non-admin", call("/mail/test", {"to": "t@localhost"}, tok=tok)[0] == 403)
    chk("mail/test (outbox fallback)", call("/mail/test", {"to": "t@localhost"}, tok=atok)[1].get("via") == "outbox")
    mail_path = os.path.join(TEST_EXPORT_DIR, "mail_outbox.log")
    chk("mail outbox writes inside HUB_EXPORT_DIR", os.path.isfile(mail_path) and "SMTP test" in open(mail_path, encoding="utf-8").read())
    call("/settings/set", {"key": "smtp_host", "value": ""}, tok=atok)
    s, r3 = call("/register", {"username": "newuser1", "password": "secret1", "name": "New User"}, tok=tok)
    chk("register 200 + token", s == 200 and bool(r3.get("token")))
    chk("register duplicate 409", call("/register", {"username": "newuser1", "password": "secret1"})[0] == 409)
    s, rf = call("/forgot", {"username": "mokafor"})
    chk("forgot response is generic", s == 200 and 'If the account exists' in rf.get('message',''))
    chk("forgot unknown account is identical", call("/forgot", {"username": "missing-user"})[1] == rf)
    import re as _re
    mail = open(os.path.join(TEST_EXPORT_DIR, "mail_outbox.log"), encoding="utf-8").read()
    mt = None
    for m2 in _re.finditer(r'token=([0-9a-f]+)', mail): mt = m2  # last (freshest) token
    tok2 = mt.group(1) if mt else ''
    chk('reset link in mail outbox', bool(tok2))
    chk('reset/validate ok', call('/reset/validate', {'token': tok2})[0] == 200)
    chk('reset sets new password', call('/reset', {'token': tok2, 'password': 'newpass123'})[0] == 200)
    chk('login with new password', call('/login', {'username': 'mokafor', 'password': 'newpass123'})[0] == 200)
    chk('reset token single-use', call('/reset', {'token': tok2, 'password': 'other99'})[0] == 400)
    with urllib.request.urlopen(BASE + '/reset?token=' + tok2, timeout=15) as r: chk('/reset page 200', r.status == 200)
    chk('qa nightly latest 401 unauthenticated', call('/qa/nightly/latest')[0] == 401)
    chk('qa nightly latest 403 non-admin', call('/qa/nightly/latest', tok=vtok)[0] == 403)
    s, qa_empty = call('/qa/nightly/latest', tok=atok)
    chk('qa nightly latest 200 with no reports', s == 200 and qa_empty.get('latest') is None and qa_empty.get('recent_runs') == [] and qa_empty.get('directory') == TEST_NIGHTLY_DIR)
    chk('qa nightly run 401 unauthenticated', call('/qa/nightly/run', {})[0] == 401)
    chk('qa nightly run 403 non-admin', call('/qa/nightly/run', {}, tok=vtok)[0] == 403)
    qa_fixture = {'verdict': 'GO', 'started_at': '2099-01-01T00:00:00+00:00', 'summary': {'total': 1, 'pass': 1, 'fail': 0, 'blocked': 0, 'manual_spotcheck': 0}, 'results': [], 'ui': {'mode': 'TEST'}}
    with open(os.path.join(TEST_NIGHTLY_DIR, 'nightly_test_results_20990101.json'), 'w', encoding='utf-8') as handle:
        json.dump(qa_fixture, handle)
    s, qa_latest = call('/qa/nightly/latest', tok=atok)
    chk('qa nightly latest reads dated JSON and recent runs', s == 200 and qa_latest.get('latest', {}).get('verdict') == 'GO' and len(qa_latest.get('recent_runs', [])) == 1 and qa_latest['recent_runs'][0]['summary']['pass'] == 1)
    import importlib.util as _importlib_util
    import zipfile as _zipfile
    from xml.sax.saxutils import escape as _xml_escape
    root_dir = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    agent_path = os.path.join(root_dir, 'scripts', 'nightly_test_agent.py')
    spec = _importlib_util.spec_from_file_location('thehub_nightly_test_agent', agent_path)
    nightly_module = _importlib_util.module_from_spec(spec)
    sys.modules[spec.name] = nightly_module
    spec.loader.exec_module(nightly_module)
    workbook_path = os.path.join(TEST_TEMP_DIR, 'workbook-contract.xlsx')
    def workbook_sheet(rows):
        xml_rows = []
        for row_index, values in enumerate(rows, 1):
            cells = []
            for col_index, value in enumerate(values):
                letters = ''
                number = col_index + 1
                while number:
                    number, remainder = divmod(number - 1, 26)
                    letters = chr(65 + remainder) + letters
                cells.append(f'<c r="{letters}{row_index}" t="inlineStr"><is><t>{_xml_escape(str(value))}</t></is></c>')
            xml_rows.append('<row r="' + str(row_index) + '">' + ''.join(cells) + '</row>')
        return '<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>' + ''.join(xml_rows) + '</sheetData></worksheet>'
    frontend_rows = [['ID', 'Plan ID', 'Priority', 'Title', 'UI check'], ['FE-001', 'TP-01', 'P0', 'Workbook-specific frontend title', 'Workbook-specific exact UI check']]
    with _zipfile.ZipFile(workbook_path, 'w') as archive:
        sheets = []
        relationships = []
        for index, name in enumerate(nightly_module.REQUIRED_SHEETS, 1):
            sheets.append(f'<sheet name="{_xml_escape(name)}" sheetId="{index}" r:id="rId{index}"/>')
            relationships.append(f'<Relationship Id="rId{index}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet{index}.xml"/>')
            archive.writestr(f'xl/worksheets/sheet{index}.xml', workbook_sheet(frontend_rows if name == 'Frontend Test Cases' else []))
        archive.writestr('xl/workbook.xml', '<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>' + ''.join(sheets) + '</sheets></workbook>')
        archive.writestr('xl/_rels/workbook.xml.rels', '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' + ''.join(relationships) + '</Relationships>')
    workbook_data = nightly_module.load_workbook(workbook_path)
    workbook_registry = nightly_module.CaseRegistry(workbook_data)
    workbook_fe = workbook_registry.frontend_metadata()[0]
    chk('stdlib XLSX parser loads every required tab', workbook_data.loaded and len(workbook_data.sheets) == len(nightly_module.REQUIRED_SHEETS))
    chk('workbook FE title and exact check are dynamic', workbook_fe['title'] == 'Workbook-specific frontend title' and workbook_fe['check'] == 'Workbook-specific exact UI check' and workbook_fe['priority'] == 'P0')
    fallback_registry = nightly_module.CaseRegistry(nightly_module.WorkbookData(users=nightly_module.fallback_users(), plans=dict(nightly_module.PLAN_TITLES)))
    fallback_fe = fallback_registry.frontend_metadata()
    chk('zero-browser FE metadata separates automated and manual scopes', len(fallback_fe) == 28 and {item['id'] for item in fallback_fe if item['manual']} == nightly_module.FE_MANUAL_IDS and all(item['check'] and '\n' not in item['check'] for item in fallback_fe))
    fe_specs = {item.id: item for item in fallback_registry.frontend_specs}
    chk('FE runner errors block automated cases and preserve manual instructions', nightly_module.frontend_error_result(fe_specs['FE-002'], 'runner unavailable')['status'] == 'BLOCKED' and nightly_module.frontend_error_result(fe_specs['FE-006'], 'runner unavailable')['status'] == 'MANUAL_SPOTCHECK' and 'MANUAL_SPOTCHECK:' in nightly_module.frontend_error_result(fe_specs['FE-006'], 'runner unavailable')['detail'] and nightly_module.frontend_error_result(fe_specs['FE-006'], 'build failed', 'FAIL')['status'] == 'FAIL')
    p0_manual = [{'id': 'FE-001', 'priority': 'P0', 'status': 'MANUAL_SPOTCHECK'}]
    p1_manual = [{'id': 'FE-002', 'priority': 'P1', 'status': 'MANUAL_SPOTCHECK'}]
    chk('P0 MANUAL_SPOTCHECK forces NO-GO', nightly_module.verdict_for(p0_manual, []) == 'NO-GO')
    chk('P1 MANUAL_SPOTCHECK remains CONDITIONAL', nightly_module.verdict_for(p1_manual, []) == 'CONDITIONAL')
    chk('all PASS returns GO', nightly_module.verdict_for([{'id': 'BE-001', 'priority': 'P0', 'status': 'PASS'}], []) == 'GO')
    server_path = os.path.join(root_dir, 'app', 'server.py')
    server_spec = _importlib_util.spec_from_file_location('thehub_server_contract_test', server_path)
    server_module = _importlib_util.module_from_spec(server_spec)
    sys.modules[server_spec.name] = server_module
    server_spec.loader.exec_module(server_module)
    chk('chat status 401 unauthenticated', call('/chat')[0] == 401)
    s, chat_status = call('/chat', tok=atok)
    chk('chat status reports unconfigured without secrets', s == 200 and chat_status.get('configured') is False and chat_status.get('model') == 'mistral-large-latest' and 'api_key' not in chat_status)
    chk('chat unconfigured returns 400', call('/chat', {'message': 'Status?'}, tok=atok)[0] == 400)
    context_db = _catalog_sqlite.connect(os.environ['HUB_DB_PATH'])
    context_db.row_factory = _catalog_sqlite.Row
    context_db.execute("INSERT INTO deliverables (id,title,description,workstream_id,owner,gate_id,state,due_date,responsible_user,project_id,dtype) VALUES ('DEL-QA-CHAT-MINE','Chat mine','','WS-CORE','Someone Else','M-MID','not_started','2026-05-01','mokafor','PRJ-R1','task')")
    context_db.execute("INSERT INTO deliverables (id,title,description,workstream_id,owner,gate_id,state,due_date,responsible_user,project_id,dtype) VALUES ('DEL-QA-CHAT-OTHER','Chat other','','WS-CORE','A. Reinhart','M-MID','not_started','2026-05-02','areinhart','PRJ-R1','task')")
    context_db.commit()
    mokafor_me = context_db.execute("SELECT * FROM users WHERE username='mokafor'").fetchone()
    chat_context = server_module.build_chat_context(context_db, mokafor_me, 'PRG-01', '2026-01-01')
    assigned_ids = {item['id'] for item in chat_context['assigned_deliverables']}
    active_project_ids = {item['id'] for item in chat_context['active_projects']}
    gate_dates = [item['scheduled_date'] for item in chat_context['upcoming_gates']]
    chk('chat context uses authenticated profile and assigned deliverables', chat_context['user']['username'] == 'mokafor' and chat_context['user']['name'] == 'M. Okafor' and 'DEL-QA-CHAT-MINE' in assigned_ids and 'DEL-QA-CHAT-OTHER' not in assigned_ids)
    chk('chat context filters active projects and sorts upcoming gates', 'PRJ-R1' in active_project_ids and 'PRJ-R3' not in active_project_ids and gate_dates == sorted(gate_dates) and all(item >= '2026-01-01' for item in gate_dates))
    chat_prompt = server_module.format_chat_system_prompt(chat_context)
    chk('chat prompt is bounded and grounded in real IDs', all(token in chat_prompt for token in ('DEL-QA-CHAT-MINE', 'M-', 'RAID-', 'DEC-', 'PRJ-')) and mokafor_me['password'] not in chat_prompt and 'api_key' not in chat_prompt)
    context_db.execute("DELETE FROM deliverables WHERE id IN ('DEL-QA-CHAT-MINE','DEL-QA-CHAT-OTHER')")
    context_db.commit()
    context_db.execute("UPDATE mistral_config SET api_key='unit-test-key',model='mistral-large-latest',base_url='https://api.mistral.ai/v1',enabled=1 WHERE id=1")
    context_db.commit()
    admin_me = context_db.execute("SELECT * FROM users WHERE username='areinhart'").fetchone()
    class ChatHandlerHarness:
        def __init__(self, user):
            self.user = user
            self.response = None
        def _user(self):
            return self.user
        def _send(self, code, body, content_type='application/json'):
            self.response = (code, body)
    chat_handler = ChatHandlerHarness(admin_me)
    captured_chat = {}
    original_urlopen = urllib.request.urlopen
    class MockMistralResponse:
        def __enter__(self):
            return self
        def __exit__(self, *args):
            return False
        def read(self):
            return json.dumps({'choices': [{'message': {'content': 'Mocked Mistral reply'}}]}).encode()
    def mock_urlopen(request, timeout):
        captured_chat['url'] = request.full_url
        captured_chat['payload'] = json.loads(request.data.decode())
        captured_chat['authorization'] = request.get_header('Authorization')
        return MockMistralResponse()
    try:
        urllib.request.urlopen = mock_urlopen
        server_module.Handler._do_post(chat_handler, '/api/chat', {'message': 'Summarize status', 'program_id': 'PRG-01', 'user': 'mokafor'}, context_db)
    finally:
        urllib.request.urlopen = original_urlopen
    s, chat_reply = chat_handler.response
    mock_payload = captured_chat.get('payload', {})
    mock_system = mock_payload.get('messages', [{}])[0].get('content', '')
    chk('chat route uses official Mistral URL and model', s == 200 and chat_reply.get('engine') == 'mistral' and chat_reply.get('via') == 'mistral-large-latest' and chat_reply.get('reply') == 'Mocked Mistral reply' and captured_chat.get('url') == 'https://api.mistral.ai/v1/chat/completions' and mock_payload.get('model') == 'mistral-large-latest')
    chk('chat route ignores impersonated user and never sends key in prompt', '"username":"areinhart"' in mock_system and '"username":"mokafor"' not in mock_system and 'unit-test-key' not in mock_system and captured_chat.get('authorization') == 'Bearer unit-test-key')
    context_db.execute("UPDATE mistral_config SET api_key='',enabled=0 WHERE id=1")
    context_db.commit()
    context_db.close()
    s, consultant_login = call('/login', {'username': 'mokafor', 'password': 'newpass123'})
    consultant_tok = consultant_login.get('token', '')
    chk('quick invite forbidden for non-admin', call('/users/add', {'username': 'quick_denied', 'name': 'Quick Denied', 'invite': True}, tok=consultant_tok)[0] == 403)
    s, invited = call('/users/add', {'username': 'quick_invite', 'name': 'Quick Invite', 'email': 'quick.invite@example.com', 'user_type': 'consultant', 'invite': True}, tok=atok)
    invite_db = _catalog_sqlite.connect(os.environ['HUB_DB_PATH'])
    invite_row = invite_db.execute("SELECT password,user_type FROM users WHERE username='quick_invite'").fetchone()
    invite_db.close()
    chk('quick invite creates PBKDF2 user without returning credentials', s == 200 and invited.get('username') == 'quick_invite' and invited.get('reset_email_sent') is True and not {'password', 'token', 'reset_token'} & set(invited) and invite_row and invite_row[0].startswith('pbkdf2$') and invite_row[1] == 'consultant' and not server_module.verify_pw('', invite_row[0]) and not server_module.verify_pw('hub123', invite_row[0]))
    chk('quick invite blank password cannot sign in', call('/login', {'username': 'quick_invite', 'password': ''})[0] == 401)
    direct_db = server_module.get_db()
    direct_budget = server_module.calculate_contract_budget('2026-01-01', '2026-01-31', 1200, 40, direct_db, 'SE')
    chk('contract budget helper uses SE weekday holiday monthly math', direct_budget['inclusive_days'] == 31 and direct_budget['working_hours'] == 160 and direct_budget['calculated_budget'] == 192000 and direct_budget['months'][0]['weekdays'] == 22 and direct_budget['months'][0]['holiday_count'] == 2 and direct_budget['months'][0]['workdays'] == 20)
    chk('contract calculate 401 unauthenticated', call('/contracts/calculate', {'start_date': '2026-01-01', 'end_date': '2026-01-31', 'default_hourly_rate': 1200, 'weekly_hours': 40})[0] == 401)
    chk('contract calculate 403 without permission', call('/contracts/calculate', {'start_date': '2026-01-01', 'end_date': '2026-01-31', 'default_hourly_rate': 1200, 'weekly_hours': 40}, tok=consultant_tok)[0] == 403)
    s, calculated = call('/contracts/calculate', {'start_date': '2026-01-01', 'end_date': '2026-01-31', 'default_hourly_rate': 1200, 'weekly_hours': 40, 'contract_country': 'SE'}, tok=atok)
    chk('contract calculate API returns derived hours and budget', s == 200 and calculated.get('working_hours') == direct_budget['working_hours'] and calculated.get('calculated_budget') == 192000 and calculated.get('months')[0]['default_hours'] == 160)
    chk('contract calculate rejects inverted period', call('/contracts/calculate', {'start_date': '2026-02-01', 'end_date': '2026-01-01', 'default_hourly_rate': 1200, 'weekly_hours': 40}, tok=atok)[0] == 400)
    s, quick_customer = call('/customers', {'name': 'Budget Customer', 'country': 'Sweden', 'auto_enrich': False}, tok=atok)
    customer_id = quick_customer.get('id', '')
    contract_body = {'name': 'Budget Contract', 'customer_id': customer_id, 'start_date': '2026-01-01', 'end_date': '2026-01-31', 'default_hourly_rate': 1200, 'weekly_hours': 40, 'contract_country': 'SE', 'budget_manual_override': False}
    s, created_budget_contract = call('/contracts', contract_body, tok=atok)
    contract_id = created_budget_contract.get('id', '')
    budget_db = _catalog_sqlite.connect(os.environ['HUB_DB_PATH'])
    budget_db.row_factory = _catalog_sqlite.Row
    stored_contract = budget_db.execute('SELECT client_name,total_budget,weekly_hours,budget_manual_override FROM contracts WHERE id=?', (contract_id,)).fetchone()
    chk('quick customer creation is offline-safe', s == 200 and customer_id and budget_db.execute('SELECT country FROM customers WHERE id=?', (customer_id,)).fetchone()[0] == 'Sweden')
    chk('contract customer dropdown synchronizes client name and auto budget', s == 200 and stored_contract and stored_contract['client_name'] == 'Budget Customer' and stored_contract['total_budget'] == 192000 and stored_contract['weekly_hours'] == 40 and stored_contract['budget_manual_override'] == 0 and created_budget_contract.get('budget_calculation', {}).get('applied_budget') == 192000)
    s, updated_budget_contract = call('/contracts', {**contract_body, 'id': contract_id, 'default_hourly_rate': 1450}, tok=atok)
    expected_1450 = server_module.calculate_contract_budget('2026-01-01', '2026-01-31', 1450, 40, direct_db, 'SE')['calculated_budget']
    chk('automatic contract budget follows rate changes', s == 200 and updated_budget_contract.get('total_budget') == expected_1450 and updated_budget_contract.get('budget_manual_override') is False)
    s, manual_budget_contract = call('/contracts', {**contract_body, 'id': contract_id, 'default_hourly_rate': 1600, 'total_budget': 50000, 'budget_manual_override': True}, tok=atok)
    chk('manual contract cap overrides derived budget', s == 200 and manual_budget_contract.get('total_budget') == 50000 and manual_budget_contract.get('budget_manual_override') is True and manual_budget_contract.get('budget_calculation', {}).get('manual_override') is True)
    s, preserved_budget_contract = call('/contracts', {**contract_body, 'id': contract_id, 'default_hourly_rate': 1700, 'budget_manual_override': True}, tok=atok)
    chk('manual contract cap survives rate-only updates', s == 200 and preserved_budget_contract.get('total_budget') == 50000)
    s, reset_budget_contract = call('/contracts', {**contract_body, 'id': contract_id, 'default_hourly_rate': 1600, 'budget_manual_override': False}, tok=atok)
    expected_1600 = server_module.calculate_contract_budget('2026-01-01', '2026-01-31', 1600, 40, direct_db, 'SE')['calculated_budget']
    chk('recalculate from period clears manual cap', s == 200 and reset_budget_contract.get('total_budget') == expected_1600 and reset_budget_contract.get('budget_manual_override') is False)
    budget_db.close()
    holiday_counts = [tuple(row) for row in direct_db.execute("SELECT substr(holiday_date,1,4), COUNT(*), SUM(CASE WHEN CAST(strftime('%w',holiday_date) AS INTEGER) BETWEEN 1 AND 5 THEN 1 ELSE 0 END) FROM public_holidays WHERE country_code='SE' GROUP BY substr(holiday_date,1,4) ORDER BY 1")]
    january_2027 = server_module.calculate_contract_budget('2027-01-01', '2027-01-31', 1550, 40, direct_db, 'SE')
    chk('Sweden 2026 and 2027 seeds have exact entries and weekday deductions', holiday_counts == [('2026', 14, 10), ('2027', 14, 8)] and january_2027['months'][0]['workdays'] == 19 and january_2027['working_hours'] == 152)
    exact_override = server_module.calculate_contract_budget('2026-01-01', '2026-01-31', 1550, 40, direct_db, 'SE', {'2026-01': 155.5})
    chk('monthly override drives exact hours and budget without display rounding gap', exact_override['working_hours'] == 155.5 and exact_override['calculated_budget'] == 241025 and exact_override['months'][0]['override_hours'] == 155.5)
    direct_db.execute("INSERT INTO public_holidays (id,country_code,holiday_date,name,day_type,is_de_facto,active) VALUES ('HOL-TEST-HALF','SE','2026-01-02','Half day test','half',0,1)")
    half_day = server_module.calculate_contract_budget('2026-01-01', '2026-01-31', 1550, 40, direct_db, 'SE')
    direct_db.rollback()
    chk('half-day holidays deduct half a working day', half_day['months'][0]['holiday_days'] == 2.5 and half_day['months'][0]['workdays'] == 19.5 and half_day['working_hours'] == 156)
    s, linked_customer = call('/customers', {'name': 'Batch1 Linked Customer', 'country': 'Sweden', 'country_code': 'SE', 'auto_enrich': False}, tok=atok)
    linked_customer_id = linked_customer.get('id', '')
    s1, linked_contract = call(f'/customers/{linked_customer_id}/linked-work', {'mode': 'create', 'kind': 'contract', 'name': 'Batch1 Monthly Contract', 'start_date': '2026-01-01', 'end_date': '2026-01-31', 'default_hourly_rate': 1550, 'weekly_hours': 40, 'currency': 'SEK'}, tok=atok)
    s2, linked_program = call(f'/customers/{linked_customer_id}/linked-work', {'mode': 'create', 'kind': 'program', 'name': 'Batch1 Monthly Program', 'code': 'B1-PROGRAM'}, tok=atok)
    s3, linked_period = call(f'/customers/{linked_customer_id}/linked-work', {'mode': 'create', 'kind': 'time_report', 'program_id': linked_program.get('id'), 'contract_id': linked_contract.get('id'), 'period_start': '2026-01-01', 'period_end': '2026-01-31', 'worker_name': 'areinhart'}, tok=atok)
    allocated_row = direct_db.execute('SELECT allocated_hours FROM time_reports WHERE id=?', (linked_period.get('id'),)).fetchone()
    chk('customer linked-work creates contract program and exact default period', s == 200 and s1 == 200 and s2 == 200 and s3 == 200 and allocated_row and allocated_row[0] == 160)
    s4, unlinked_program = call('/programs/add', {'name': 'Batch1 Linkable Program'}, tok=atok)
    s5, unlinked_contract = call('/contracts', {'name': 'Batch1 Linkable Contract', 'total_budget': 1000, 'budget_manual_override': True}, tok=atok)
    s6, unlinked_entity = call('/entities', {'name': 'Batch1 Linkable Entity'}, tok=atok)
    direct_db.execute("INSERT INTO time_reports (id,owner,project_id,period,period_start,period_end,status,worker_name,version,needs_link) VALUES ('TR-BATCH1-LINK','areinhart','','2026-02','2026-02-01','2026-02-28','draft','areinhart',1,1)")
    direct_db.commit()
    link_statuses = [
        call(f'/customers/{linked_customer_id}/linked-work', {'mode': 'link', 'kind': 'program', 'id': unlinked_program.get('id')}, tok=atok)[0],
        call(f'/customers/{linked_customer_id}/linked-work', {'mode': 'link', 'kind': 'contract', 'id': unlinked_contract.get('id')}, tok=atok)[0],
        call(f'/customers/{linked_customer_id}/linked-work', {'mode': 'link', 'kind': 'entity', 'id': unlinked_entity.get('id')}, tok=atok)[0],
        call(f'/customers/{linked_customer_id}/linked-work', {'mode': 'link', 'kind': 'time_report', 'id': 'TR-BATCH1-LINK', 'program_id': linked_program.get('id'), 'contract_id': linked_contract.get('id')}, tok=atok)[0],
    ]
    s7, linked_detail = call(f'/customers/{linked_customer_id}', tok=atok)
    chk('customer linked-work links existing unlinked records and refreshes counts', s4 == 200 and s5 == 200 and s6 == 200 and link_statuses == [200, 200, 200, 200] and s7 == 200 and linked_detail.get('link_counts') == {'contracts': 2, 'programs': 2, 'entities': 1, 'time_reports': 2})
    _s, entity_rows = call('/entities', tok=atok)
    linked_entity = next(row for row in entity_rows if row.get('id') == unlinked_entity.get('id'))
    call('/entities', {**linked_entity, 'status': 'archived'}, tok=atok)
    preserved_entity_customer = direct_db.execute('SELECT customer_id FROM entities WHERE id=?', (unlinked_entity.get('id'),)).fetchone()[0]
    chk('entity status updates preserve its customer link', preserved_entity_customer == linked_customer_id)
    direct_db.close()
    guard_db = _catalog_sqlite.connect(':memory:')
    guard_db.row_factory = _catalog_sqlite.Row
    guard_db.execute('CREATE TABLE app_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL DEFAULT \'\')')
    _hub_server.seed_workspace_plan(guard_db)
    guarded_plan = _hub_server._workspace_plan(guard_db)
    guard_db.close()
    chk('workspace plan guards missing usage tables and seeds defaults', guarded_plan.get('name') == 'Self-Hosted · Pro' and guarded_plan.get('seat_limit') == 25 and guarded_plan.get('seats_used') == 0 and guarded_plan.get('modules_installed') == 0 and guarded_plan.get('agents_installed') == 0)
    s, account_created = call('/users/add', {'username': 'account_qa', 'name': 'Account QA', 'email': 'account.qa@example.com', 'password': 'oldpass123', 'user_type': 'viewer'}, tok=atok)
    s, account_login = call('/login', {'username': 'account_qa', 'password': 'oldpass123'})
    account_tok = account_login.get('token', '')
    chk('account QA viewer provisioning succeeds', s == 200 and bool(account_tok) and account_created.get('username') == 'account_qa')
    chk('workspace plan and password routes require authentication', call('/workspace-plan')[0] == 401 and call('/workspace-plan', {})[0] == 401 and call('/me/password', {'current_password': 'oldpass123', 'new_password': 'newpass789'})[0] == 401)
    s, account_plan = call('/workspace-plan', tok=account_tok)
    account_db = _catalog_sqlite.connect(os.environ['HUB_DB_PATH'])
    live_seats = account_db.execute('SELECT COUNT(*) FROM users').fetchone()[0]
    live_modules = account_db.execute('SELECT COUNT(*) FROM app_modules WHERE enabled=1').fetchone()[0]
    live_agents = account_db.execute('SELECT COUNT(*) FROM ai_agents WHERE enabled=1').fetchone()[0]
    account_db.close()
    chk('workspace plan GET returns seeded defaults and live usage', s == 200 and account_plan.get('name') == 'Self-Hosted · Pro' and account_plan.get('status') == 'active' and account_plan.get('billing_cycle') == 'Annual' and account_plan.get('seat_limit') == 25 and account_plan.get('seats_used') == live_seats and account_plan.get('modules_installed') == live_modules and account_plan.get('agents_installed') == live_agents and account_plan.get('notes') == 'Includes Milestone Hub & Implex AI Fabric')
    s, account_me = call('/me', tok=account_tok)
    chk('GET me returns safe identity role label plan and version', s == 200 and account_me.get('username') == 'account_qa' and account_me.get('email') == 'account.qa@example.com' and account_me.get('user_type_label') == 'Executive / Viewer' and account_me.get('plan', {}).get('seats_used') == live_seats and account_me.get('version') == '34.10.0' and not {'password', 'password_hash'} & set(account_me) and 'pbkdf2$' not in json.dumps(account_me))
    identity_db = server_module.get_db()
    identity_db.execute("INSERT INTO users (username,name,password,role,user_type) VALUES ('legacy_split','Legacy Split','','user','consultant')")
    identity_db.execute("DELETE FROM schema_migrations WHERE name=?", (server_module.BATCH1_MIGRATION,))
    identity_db.commit()
    server_module.migrate_batch1(identity_db)
    backfilled = identity_db.execute("SELECT name,first_name,last_name FROM users WHERE username='legacy_split'").fetchone()
    identity_db.execute("UPDATE users SET first_name='Edited',last_name='Name' WHERE username='legacy_split'")
    identity_db.commit()
    server_module.migrate_batch1(identity_db)
    preserved = identity_db.execute("SELECT first_name,last_name FROM users WHERE username='legacy_split'").fetchone()
    identity_db.execute("DELETE FROM users WHERE username='legacy_split'")
    identity_db.commit()
    chk('user split-name backfill is one-time and preserves later edits', tuple(backfilled) == ('Legacy Split', 'Legacy', 'Split') and tuple(preserved) == ('Edited', 'Name'))
    s, split_created = call('/users/add', {'username': 'split_hopper', 'first_name': 'Grace', 'last_name': 'Hopper', 'password': 'pw123456', 'user_type': 'consultant', 'employer_company': 'Implex AB', 'employer_entity_id': 'ENT-CHINA-PLANT'}, tok=atok)
    s_split_update, split_updated = call('/users/update', {'username': 'split_hopper', 'first_name': 'Grace', 'last_name': 'Brewer', 'employer_company': 'Analytical Engines AB', 'employer_entity_id': ''}, tok=atok)
    s_users, user_rows = call('/users', tok=atok)
    split_row = next((row for row in user_rows if row.get('username') == 'split_hopper'), {})
    chk('user create update syncs full name and employer without password leakage', s == 200 and s_split_update == 200 and split_created.get('name') == 'Grace Hopper' and split_created.get('first_name') == 'Grace' and split_created.get('last_name') == 'Hopper' and split_created.get('employer_company') == 'Implex AB' and split_created.get('employer_entity_id') == 'ENT-CHINA-PLANT' and split_updated.get('user', {}).get('name') == 'Grace Brewer' and split_row.get('first_name') == 'Grace' and split_row.get('last_name') == 'Brewer' and split_row.get('employer_company') == 'Analytical Engines AB' and split_row.get('employer_entity_id') is None and s_users == 200 and not {'password', 'password_hash'} & set(split_created) and not {'password', 'password_hash'} & set(split_updated.get('user', {})) and all(not {'password', 'password_hash'} & set(row) for row in user_rows) and 'pbkdf2$' not in json.dumps([split_created, split_updated, user_rows]))
    chk('user employer entity must exist', call('/users/add', {'username': 'bad_employer', 'first_name': 'Bad', 'last_name': 'Employer', 'password': 'pw123456', 'employer_entity_id': 'ENT-NOT-REAL'}, tok=atok)[0] == 400)
    identity_db.close()
    expected_type_labels = {'admin': 'Administrator', 'program_manager': 'Program / Project Manager', 'consultant': 'Consultant / Delivery', 'client_stakeholder': 'Client / Stakeholder', 'viewer': 'Executive / Viewer'}
    chk('all five user type labels are explicit', _hub_server.USER_TYPE_LABELS == expected_type_labels)
    plan_update = {'name': 'Self-Hosted · Enterprise', 'status': 'enterprise', 'billing_cycle': 'Monthly', 'seat_limit': 42, 'renewal_date': '2027-12-31', 'notes': 'Account menu contract test'}
    chk('workspace plan POST is admin only', call('/workspace-plan', plan_update, tok=account_tok)[0] == 403)
    s, saved_plan = call('/workspace-plan', plan_update, tok=atok)
    s_me, updated_account_me = call('/me', tok=account_tok)
    chk('admin plan update persists into workspace plan and every GET me', s == 200 and saved_plan.get('ok') is True and saved_plan.get('plan', {}).get('name') == plan_update['name'] and saved_plan.get('plan', {}).get('seat_limit') == 42 and s_me == 200 and updated_account_me.get('plan', {}).get('status') == 'enterprise' and updated_account_me.get('plan', {}).get('billing_cycle') == 'Monthly' and updated_account_me.get('plan', {}).get('renewal_date') == '2027-12-31' and updated_account_me.get('plan', {}).get('notes') == plan_update['notes'])
    invalid_plans = [{**plan_update, 'name': ''}, {**plan_update, 'status': 'invalid'}, {**plan_update, 'seat_limit': 0}, {**plan_update, 'seat_limit': '1.5'}, {**plan_update, 'renewal_date': '2027-02-30'}, {**plan_update, 'renewal_date': '12-31-2027'}]
    chk('workspace plan validates name status seats and renewal date', all(call('/workspace-plan', invalid, tok=atok)[0] == 400 for invalid in invalid_plans))
    wrong_status, wrong_password = call('/me/password', {'current_password': 'wrongpass', 'new_password': 'newpass789'}, tok=account_tok)
    chk('password change rejects wrong current password without hash leakage', wrong_status == 403 and wrong_password.get('ok') is None and 'pbkdf2$' not in json.dumps(wrong_password))
    chk('password change enforces six characters', call('/me/password', {'current_password': 'oldpass123', 'new_password': 'short'}, tok=account_tok)[0] == 400)
    s, password_changed = call('/me/password', {'current_password': 'oldpass123', 'new_password': 'newpass789'}, tok=account_tok)
    chk('password change succeeds for a read-only viewer without hash leakage', s == 200 and password_changed == {'ok': True})
    chk('old password fails and new password signs in', call('/login', {'username': 'account_qa', 'password': 'oldpass123'})[0] == 401 and call('/login', {'username': 'account_qa', 'password': 'newpass789'})[0] == 200)
    migration_db = _catalog_sqlite.connect(os.environ["HUB_DB_PATH"])
    migration_db.execute("UPDATE role_menu_configs SET updated_at=NULL WHERE user_type='admin'")
    legacy_items = [{"id": "home", "visible": True, "pinned": True}, {"id": "home", "visible": True, "pinned": False}, {"id": "dashboard", "visible": True, "pinned": True}, {"id": "list", "visible": True, "pinned": False}, {"id": "time", "visible": True, "pinned": False}]
    migration_db.execute("INSERT OR REPLACE INTO app_settings (key, value) VALUES ('sidebar_menu_config', ?)", (json.dumps(legacy_items),))
    migration_db.commit()
    migration_db.close()
    proc.send_signal(signal.SIGTERM)
    proc.wait(timeout=10)
    proc = start_server()
    chk("idempotent restart + persisted login", call("/login", {"username": "areinhart", "password": "hub123"})[0] == 200)
    s, migrated_menu = call("/menu-config", tok=atok)
    migrated_ids = [item["id"] for item in migrated_menu.get("sidebar_items", [])]
    chk("legacy menu migration removes duplicates and keeps Settings footer-only", s == 200 and migrated_ids.count("home") == 1 and len(migrated_ids) == len(set(migrated_ids)) and not {"dashboard", "list", "settings"} & set(migrated_ids) and all(item in migrated_ids for item in ("roadmap", "app_store")))
    restart_db = _catalog_sqlite.connect(os.environ["HUB_DB_PATH"])
    restart_counts = [restart_db.execute(f"SELECT COUNT(*) FROM {table}").fetchone()[0] for table in ("nav_catalog", "settings_catalog", "role_menu_configs")]
    legacy_after_restart = restart_db.execute("SELECT COUNT(*) FROM app_settings WHERE key='sidebar_menu_config'").fetchone()[0]
    persisted_commerce = restart_db.execute("SELECT owned,enabled FROM app_modules WHERE name='sap_sync'").fetchone()
    persisted_purchases = restart_db.execute("SELECT COUNT(*) FROM app_purchases").fetchone()[0]
    restart_db.close()
    chk("catalog and role seeds are idempotent after restart", restart_counts == [16, 12, 5] and legacy_after_restart == 0)
    chk("restart preserves ownership enabled state and purchase history", tuple(persisted_commerce) == (1, 1) and persisted_purchases >= 3)
    s, restarted_plan = call('/workspace-plan', tok=atok)
    chk('additive workspace plan seed preserves customized values after restart', s == 200 and restarted_plan.get('name') == 'Self-Hosted · Enterprise' and restarted_plan.get('status') == 'enterprise' and restarted_plan.get('seat_limit') == 42 and restarted_plan.get('renewal_date') == '2027-12-31')
    chk('changed password survives restart', call('/login', {'username': 'account_qa', 'password': 'newpass789'})[0] == 200)
    chk("bounded query parsing returns 400", call("/timereports?" + "&".join(f"k{i}=v{i}" for i in range(51)), tok=atok)[0] == 400)
except Exception:
    chk("test harness completed without exception", False)
    traceback.print_exc()
finally:
    if proc.poll() is None:
        proc.send_signal(signal.SIGTERM)
        try:
            proc.wait(timeout=10)
        except subprocess.TimeoutExpired:
            proc.kill()
            proc.wait(timeout=5)
    SERVER_LOG.close()
    shutil.rmtree(TEST_TEMP_DIR, ignore_errors=True)
    shutil.rmtree(TEST_EXPORT_DIR, ignore_errors=True)


fails = [n for n, c in results if not c]
print(f"\nTOTAL {len(results)}  FAILS {len(fails)}  {fails}")
sys.exit(1 if fails else 0)
