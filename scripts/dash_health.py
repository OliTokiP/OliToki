"""Read-only diagnostics for the local Mac app. Never return raw errors or paths."""
import json
import re
import sqlite3
import subprocess
import threading
import time
from contextlib import closing
from pathlib import Path
from urllib.parse import quote
from urllib.request import Request, urlopen

import deploy_tracker
import toki_deploy as deploy

ROOT = Path(__file__).resolve().parents[1]
REPO = "repos/" + deploy.GITHUB_REPO


def row(label, value, level="info", detail=""):
    return dict(label=label, value=value, level=level, detail=detail)


def storage(root):
    root = root.resolve()
    mounted = any(p.name == "Dropbox" or p.name.startswith("Dropbox-") for p in root.parents)
    required = ("scripts/toki_server.py", "scripts/toki_credentials.py",
                "scripts/dash_health.py", "manager-model.html", "mac/Dash.swift")
    missing = [f for f in required if not (root / f).is_file()]
    if missing:
        return row("Project files", "Missing files", "warn", ", ".join(missing))
    if mounted:
        return row("Dropbox folder", root.name, "ok", "Project files present locally. Cloud sync is unverified.")
    return row("Project folder", root.name, "info", "Outside a recognized Dropbox folder.")


def git(*args):
    return subprocess.run(["git", "--no-optional-locks", *args], cwd=ROOT, timeout=5,
                          capture_output=True, check=True, text=True).stdout.strip()


def github():
    try:
        branch = git("branch", "--show-current")
        head = git("rev-parse", "HEAD")
        dirty = bool(git("status", "--porcelain"))
    except (OSError, subprocess.SubprocessError):
        return [row("Git", "Unavailable", "warn", "Check the local checkout.")]
    rows = [row("Local version", head[:7], "info",
                (branch or "Detached HEAD") + (" · Uncommitted changes" if dirty else " · Clean"))]
    try:
        repo = deploy._gh_api(REPO, timeout=6)
        writable = repo.get("permissions", {}).get("push")
        rows.append(row("GitHub", "Connected", "ok" if writable else "info",
                        "Repository allows pushes." if writable else "Push permission unverified."))
    except Exception:
        return rows + [row("GitHub", "Check sign-in", "warn", "Check the connection and OliTokiP login.")]
    for ref in dict.fromkeys([branch, "main"]):
        if not ref:
            continue
        try:
            commit = deploy._gh_api(REPO + "/commits/" + quote(ref, safe=""), timeout=6)
            sha = commit["sha"]
        except Exception:
            rows.append(row("GitHub " + ref, "Unavailable", "warn", "Check that this branch has been pushed."))
            continue
        match = ref == branch and sha == head
        note = "Matches local commit." if match else "Different from local commit." if ref == branch else "Default deployment source."
        rows.append(row("GitHub " + ref, sha[:7], "ok" if match else "info", note))
    return rows


def google(backend, source, gid):
    rows = [row("Google key", source, "info" if backend else "warn")]
    if backend is None:
        return rows + [row("Google Sheets", "Unavailable", "warn", "Check the key and reconnect.")]
    try:
        live = backend.refresh_settings()
        sid = live["sheetId"]
        rows.append(row("Active workbook", live.get("sourceName") or live.get("dataSource") or "Unnamed"))
    except Exception:
        sid = backend.sheet_id
        rows.append(row("Active workbook", "Using fallback", "warn", "Settings could not be checked."))
    try:
        # A fresh, bounded values request, independent of the board's CSV cache.
        title = backend.refresh_meta_for(sid)["title_by_gid"][str(gid)]
        values = backend._read_values(sid, "'" + title.replace("'", "''") + "'!A1:A8")
        if not values:
            raise ValueError("Empty board")
        rows.append(row("Sheets read", "Verified", "ok"))
    except Exception:
        rows.append(row("Sheets read", "Unconfirmed", "warn", "Check workbook sharing and network access."))
    try:
        with backend._drive_lock:
            info = backend.drive.files().get(fileId=sid, fields="capabilities(canEdit)",
                                             supportsAllDrives=True).execute()
        allowed = info["capabilities"]["canEdit"]
        rows.append(row("Workbook access", "Editor" if allowed else "Read only",
                        "ok" if allowed else "warn", "Drive permissions only. No test edit was made."))
    except Exception:
        rows.append(row("Workbook access", "Unverified", "info", "Drive permission check unavailable."))
    return rows


def check_google(backend, source, gid, no_retry):
    with no_retry():
        return google(backend, source, gid)


def read_url(url):
    req = Request(url + "?t=" + str(time.time_ns()), headers={"Cache-Control": "no-cache"})
    with urlopen(req, timeout=5) as res:
        return res.read(65536).decode()


def destination(name, site, api):
    try:
        text = read_url(site.rstrip("/") + "/js/live-stamp.js")
        version = json.loads(text.split("=", 1)[1].strip().rstrip(";"))["hash"]
        if not re.fullmatch(r"[0-9a-f]{7,40}", version):
            raise ValueError("Invalid stamp")
        website = row(name + " site", version[:7], "ok")
    except Exception:
        website = row(name + " site", "Unverified", "warn", "Could not read the published version.")
    try:
        status = json.loads(read_url(api.rstrip("/") + "/api/health"))
        if not status.get("ok") or status.get("env") != name.lower():
            raise ValueError("Wrong environment")
        sha = str(status.get("deploySha") or "")
        detail = "Version " + sha[:7] if re.fullmatch("[a-f0-9]{40}", sha) else "Version unavailable"
        ready = status.get("sheetsApi")
        service = row(name + " API", "Online" if ready else "Sheets offline",
                      "ok" if ready else "warn", detail)
    except Exception:
        service = row(name + " API", "Unverified", "warn", "Check the network and service environment.")
    return [website, service]


def history():
    db = deploy_tracker.DB
    if not db.is_file():
        return [row("Deployment history", "No local records")]
    with closing(sqlite3.connect(db.as_uri() + "?mode=ro", uri=True, timeout=1)) as conn:
        jobs = conn.execute("SELECT updated,data FROM jobs ORDER BY updated DESC LIMIT 100").fetchall()
    rows = []
    success = None
    for updated, data in jobs:
        job = deploy_tracker._read((updated, data))
        when = time.strftime("%b %d · %H:%M", time.localtime(updated))
        label = job["target"].title() + (" dry run" if job["dry"] else "")
        if len(rows) < 3:
            level = "warn" if job["stage"] in ("Not submitted", "Stopped", "Unconfirmed") else "info"
            rows.append(row(label, job["stage"], level, when + " · " + job["message"]))
        if not job["dry"] and job["stage"] == "Complete" and success is None:
            success = row("Last verified", label + " · " + job["sha"][:7], "ok", when)
    return [success or row("Last verified", "No recent record")] + rows


class Monitor:
    """Each check refreshes independently. HTTP never waits for a provider."""
    def __init__(self, gid, no_retry):
        self.no_retry = no_retry
        self.gid = gid
        self.lock = threading.Lock()
        self.running = set()
        self.cache = {}

    def _update(self, name, check):
        try:
            rows = check()
        except Exception:
            rows = [row(name, "Check failed", "warn", "Try refreshing in a moment.")]
        with self.lock:
            self.cache[name] = dict(title=name, rows=rows, checked=time.time())
            self.running.discard(name)

    def snapshot(self, backend, source, force=False):
        checks = {
            "Google Sheets": lambda: check_google(backend, source, self.gid, self.no_retry),
            "Project": lambda: [storage(ROOT)] + github(),
            "Restaurant": lambda: destination("Restaurant", deploy.RESTAURANT_SITE, deploy.RESTAURANT_API),
            "Testing": lambda: destination("Testing", deploy.DEFAULT_TESTING_SITE, deploy.DEFAULT_TESTING_API),
            "Deployments": history,
        }
        groups = []
        with self.lock:
            for name, check in checks.items():
                last = self.cache.get(name)
                ttl = 10 if name == "Deployments" else 60
                if name not in self.running and (not last or time.time() - last["checked"] >= (5 if force else ttl)):
                    self.running.add(name)
                    threading.Thread(target=self._update, args=(name, check), daemon=True).start()
                groups.append(last or dict(title=name, rows=[], checked=0))
            return dict(groups=groups, refreshing=bool(self.running))
