"""Local deployment receipts shared by Suite and Dash on this Mac."""
import json
import re
import sqlite3
import threading
import time
import uuid
from contextlib import closing
from pathlib import Path
from urllib.parse import quote
from urllib.request import Request, urlopen

import toki_deploy as deploy

DB = Path.home() / ".toki-dash" / "deployments.sqlite3"
REPO = "repos/" + deploy.GITHUB_REPO
ACTIONS = "https://github.com/" + deploy.GITHUB_REPO + "/actions"
STALE = 180


def _connect():
    DB.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    db = sqlite3.connect(DB)
    db.execute("CREATE TABLE IF NOT EXISTS jobs (id TEXT PRIMARY KEY, updated REAL, data TEXT)")
    return db


def _save(job, stage, message, done=False):
    job.update(stage=stage, message=message, done=done)
    with closing(_connect()) as db, db:
        db.execute("UPDATE jobs SET updated=?, data=? WHERE id=?",
                   (time.time(), json.dumps(job), job["id"]))


def _read(row):
    updated, data = row
    job = json.loads(data)
    if not job["done"] and time.time() - updated > STALE:
        job.update(stage="Unconfirmed", done=True,
                   message="Tracking stopped. Check GitHub Actions before submitting again.")
    return job


def status(request_id):
    with closing(_connect()) as db:
        row = db.execute("SELECT updated,data FROM jobs WHERE id=?", (request_id,)).fetchone()
    if not row:
        raise ValueError("Request not found on this Mac. Check GitHub Actions before retrying.")
    return _read(row)


def submit(fields, notify):
    plan = deploy.issue_payload(fields)
    request_id = str(fields.get("requestId") or uuid.uuid4())
    if not re.fullmatch(r"[a-zA-Z0-9_-]{8,80}", request_id):
        raise ValueError("Invalid request ID")
    job = dict(ok=True, id=request_id, stage="Preparing", done=False, runUrl=ACTIONS,
               message="Checking the source version on GitHub.",
               **{k: plan[k] for k in ("target", "ship", "source", "pin", "dry")})
    # Take the reservation before any network call, across both local ports.
    with closing(_connect()) as db, db:
        db.execute("BEGIN IMMEDIATE")
        row = db.execute("SELECT updated,data FROM jobs WHERE id=?", (request_id,)).fetchone()
        if row:
            return _read(row)
        for row in db.execute("SELECT updated,data FROM jobs WHERE updated>? ORDER BY updated DESC",
                              (time.time() - STALE,)):
            prior = _read(row)
            same = all(prior[k] == job[k] for k in ("target", "ship", "source", "pin", "dry"))
            if same and (not prior["done"] or time.time() - row[0] < 15):
                return prior
            if not prior["done"]:
                raise ValueError("Another deployment is in progress on this Mac. Wait for it to finish.")
        db.execute("INSERT INTO jobs VALUES (?,?,?)", (request_id, time.time(), json.dumps(job)))
    threading.Thread(target=_run, args=(job.copy(), plan, notify), daemon=True).start()
    return job


def _fetch(url):
    req = Request(url + "?t=" + str(time.time_ns()), headers={"Cache-Control": "no-cache"})
    with urlopen(req, timeout=8) as reply:
        return reply.read(65536).decode()


def _verify(job):
    testing = job["target"] == "testing"
    site = deploy.DEFAULT_TESTING_SITE if testing else deploy.RESTAURANT_SITE
    api = deploy.DEFAULT_TESTING_API if testing else deploy.RESTAURANT_API
    if job["ship"] in ("website", "both"):
        stamp = _fetch(site.rstrip("/") + "/js/live-stamp.js")
        live = json.loads(stamp.split("=", 1)[1].strip().rstrip(";"))
        if live.get("hashFull") != job["sha"]:
            return "The website still shows a different version."
    if job["ship"] in ("api", "both"):
        live = json.loads(_fetch(api.rstrip("/") + "/api/health"))
        if live.get("deploySha") != job["sha"]:
            return "The API has not confirmed the requested version."
        if not live.get("ok") or not live.get("sheetsApi") or live.get("env") != job["target"]:
            return "The API has not confirmed its environment and Sheets connection."
    return ""


def _run(job, plan, notify):
    def report(stage, text, done=False):
        _save(job, stage, text, done)
        if done or stage == "Submitted":
            try:
                notify(job.copy())
            except Exception:
                pass  # Notification delivery cannot affect dispatch or verification.

    try:
        commit = deploy._gh_api(REPO + "/commits/" + quote(plan["source"], safe=""), timeout=15)
        sha = commit["sha"]
        if not re.fullmatch("[a-f0-9]{40}", sha):
            raise ValueError("Missing commit")
    except Exception:
        report("Not submitted", "Could not find that version. Check the branch and GitHub sign-in, then retry.", True)
        return
    job["sha"] = sha
    pinned = dict(plan, source=sha, promote=False)
    try:
        receipt = deploy.dispatch_workflow(pinned)
        run_id = int(receipt["workflow_run_id"])
    except Exception:
        report("Unconfirmed", "GitHub did not confirm a run number. Check Actions before retrying. No second request was sent.", True)
        return
    job.update(runId=run_id, runUrl=f"{ACTIONS}/runs/{run_id}")
    report("Submitted", "GitHub accepted the request.")
    try:
        issue = deploy.file_deploy_issue(dict(pinned, dispatched=True))
        job["issueUrl"] = issue["issueUrl"]
    except Exception:
        job["warning"] = "The GitHub issue could not be confirmed. The run is already submitted."
    deadline = time.monotonic() + 1800
    while time.monotonic() < deadline:
        try:
            run = deploy._gh_api(f"{REPO}/actions/runs/{run_id}", timeout=15)
            if run["id"] != run_id:
                raise ValueError("Mismatched run")
            state = run["status"]
        except Exception:
            report("Tracking", "Waiting for GitHub to respond. Do not resubmit.")
            time.sleep(10)
            continue
        if state == "completed":
            if run.get("conclusion") != "success":
                report("Stopped", "GitHub reported " + str(run.get("conclusion") or "an error") +
                       ". Check the run for partial changes before retrying.", True)
                return
            if job["dry"]:
                report("Complete", "Dry run passed. Nothing was published.", True)
                return
            break
        if state == "in_progress":
            report("Deploying" if not job["dry"] else "Checking", "GitHub is running the workflow.")
        else:
            _save(job, "Submitted", "Waiting for GitHub to start the workflow.")
        time.sleep(8)
    else:
        report("Unconfirmed", "Tracking timed out. Check the linked run before retrying.", True)
        return
    report("Verifying", "Checking the published version.")
    for attempt in range(18):
        try:
            problem = _verify(job)
        except Exception:
            problem = "Could not read the published version."
        if not problem:
            report("Complete", "Verified the requested version on the live destination.", True)
            return
        report("Verifying", problem)
        time.sleep(10)
    report("Unconfirmed", "GitHub finished. " + problem + " Check the destination before retrying.", True)
