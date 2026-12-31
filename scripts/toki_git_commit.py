#!/usr/bin/env python3
"""Toki Git Commit — fast by default.

When using Toki Git Commit.app (or python with UI):

  Single dialog with:
  - Commit message text field
  - Buttons:
      "Cancel"
      "Commit (fast)"               (default — no sheet snapshot)
      "Commit + full GSheet backup" (does the full Menu.xlsx + CSVs snapshot)

The full Google Sheet backup (for restore pairing) only happens when you
choose that button or pass --sheet.

Snapshots are saved locally as backups/sheet-snapshots/Menu-sheet-<sha>.zip
(these are gitignored, not pushed).

Usage (CLI):
  python3 scripts/toki_git_commit.py
  python3 scripts/toki_git_commit.py -m "describe change"
  python3 scripts/toki_git_commit.py --sheet -m "full checkpoint"
  python3 scripts/toki_git_commit.py --all -m "changed images"
"""

from __future__ import annotations

import argparse
import csv
import io
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import traceback
import zipfile
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]

DEFAULT_SHEET_ID = "1gtTQIXzTptmDxuddR0idCuataAhH6jnoEzp8dRY9g10"
# Commits and pushes stay on OliTokiP only — never the old absrdst identity.
TOKI_GITHUB_OWNER = "OliTokiP"
TOKI_GITHUB_REPO = "OliToki"
TOKI_GIT_NAME = "OliTokiP"
TOKI_GIT_EMAIL = "317138617+OliTokiP@users.noreply.github.com"
SNAPSHOT_DIR = ROOT / "backups" / "sheet-snapshots"
SCOPES = [
    "https://www.googleapis.com/auth/spreadsheets.readonly",
    "https://www.googleapis.com/auth/drive.readonly",
]


# ── UI helpers ──────────────────────────────────────────────────────────────

def _use_ui(args) -> bool:
    return not args.no_ui and sys.platform == "darwin"


def notify(title: str, message: str, ui: bool) -> None:
    print(f"[{title}] {message}", flush=True)
    if not ui:
        return
    try:
        # Escape for AppleScript string
        def esc(s: str) -> str:
            return s.replace("\\", "\\\\").replace('"', '\\"')

        subprocess.run(
            [
                "osascript",
                "-e",
                f'display notification "{esc(message)}" with title "{esc(title)}"',
            ],
            check=False,
            capture_output=True,
        )
    except Exception:
        pass


def dialog(message: str, title: str = "Toki Git Commit", ui: bool = True, fatal: bool = False) -> None:
    print(message, flush=True)
    if not ui:
        return
    try:
        def esc(s: str) -> str:
            return s.replace("\\", "\\\\").replace('"', '\\"')

        icon = "stop" if fatal else "note"
        subprocess.run(
            [
                "osascript",
                "-e",
                f'display dialog "{esc(message)}" buttons {{"OK"}} default button 1 '
                f'with icon {icon} with title "{esc(title)}"',
            ],
            check=False,
            capture_output=True,
        )
    except Exception:
        pass


def prompt_commit_options(default: str, ui: bool, preview: str = ""):
    """Single dialog for commit message + choice of full GSheet backup.

    Returns (message: str | None, include_sheet: bool)
    If user cancels, returns (None, False)
    """
    if not ui:
        # non-UI: respect CLI flags later, no prompt
        return default, False
    try:
        def esc(s: str) -> str:
            return s.replace("\\", "\\\\").replace('"', '\\"')

        script = f'''
try
  set r to display dialog "{esc(preview)}\n\nCommit message:" default answer "{esc(default)}" buttons {{"Cancel", "Commit (fast)", "Commit + full GSheet backup"}} default button "Commit (fast)" with title "Toki Git Commit"
  set btn to button returned of r
  set txt to text returned of r
  if btn is "Cancel" then
    return "CANCEL"
  else if btn is "Commit + full GSheet backup" then
    return "SHEET|" & txt
  else
    return "FAST|" & txt
  end if
on error
  return "CANCEL"
end try
'''
        out = subprocess.run(
            ["osascript", "-e", script],
            capture_output=True,
            text=True,
            check=False,
        )
        result = (out.stdout or "").strip()
        if not result or result == "CANCEL":
            return None, False
        if result.startswith("SHEET|"):
            msg = result[6:].strip()
            return (msg if msg else None), True
        else:
            # FAST| or plain
            if result.startswith("FAST|"):
                msg = result[5:].strip()
            else:
                msg = result.strip()
            return (msg if msg else None), False
    except Exception:
        return None, False


# ── Git helpers ─────────────────────────────────────────────────────────────

def _git_identity_env() -> dict[str, str]:
    env = os.environ.copy()
    env["GIT_AUTHOR_NAME"] = TOKI_GIT_NAME
    env["GIT_AUTHOR_EMAIL"] = TOKI_GIT_EMAIL
    env["GIT_COMMITTER_NAME"] = TOKI_GIT_NAME
    env["GIT_COMMITTER_EMAIL"] = TOKI_GIT_EMAIL
    return env


def run_git(args: list[str], check: bool = True) -> subprocess.CompletedProcess:
    return subprocess.run(
        ["git", *args],
        cwd=str(ROOT),
        capture_output=True,
        text=True,
        check=check,
        env=_git_identity_env(),
    )


def ensure_git_identity() -> None:
    """Pin this repo's committer to OliTokiP so global absrdst config cannot leak."""
    run_git(["config", "--local", "user.name", TOKI_GIT_NAME], check=False)
    run_git(["config", "--local", "user.email", TOKI_GIT_EMAIL], check=False)


def parse_github_owner_repo(url: str) -> tuple[str, str] | None:
    m = re.fullmatch(r"(?:https://github\.com/|git@github\.com:|ssh://git@github\.com/)([^/]+)/([^/.]+)(?:\.git)?/?", url or "", re.I)
    if not m:
        return None
    return m.group(1), m.group(2)


def assert_olitoki_origin(url: str) -> tuple[str, str]:
    parsed = parse_github_owner_repo(url)
    if not parsed:
        raise RuntimeError(
            "origin is not a GitHub URL:\n"
            f"  {url or '(empty)'}\n\n"
            "This project only publishes to OliTokiP/OliToki.\n"
            "  git remote set-url origin https://github.com/OliTokiP/OliToki.git"
        )
    user, repo = parsed
    if user.lower() != TOKI_GITHUB_OWNER.lower() or repo.lower() != TOKI_GITHUB_REPO.lower():
        raise RuntimeError(
            f"origin is {user}/{repo} — refused.\n"
            "This project only pushes to OliTokiP/OliToki.\n"
            "  git remote set-url origin https://github.com/OliTokiP/OliToki.git"
        )
    return user, repo


def git_head_full() -> str:
    return run_git(["rev-parse", "HEAD"]).stdout.strip()


def git_head_short(n: int = 12) -> str:
    full = git_head_full()
    return full[:n]


def git_branch() -> str:
    r = run_git(["rev-parse", "--abbrev-ref", "HEAD"], check=False)
    return (r.stdout or "").strip() or "HEAD"


def git_remote_url() -> str:
    r = run_git(["remote", "get-url", "origin"], check=False)
    return (r.stdout or "").strip()


def git_is_dirty() -> bool:
    r = run_git(["status", "--porcelain"], check=False)
    return bool((r.stdout or "").strip())


def _is_build_info_chore_subject(subject: str) -> bool:
    s = (subject or "").strip().lower()
    return s.startswith("chore: update build-info")


def git_meaningful_subject(max_walk: int = 12) -> str:
    """
    Latest commit message that is not the auto build-info stamp commit.
    Hash still comes from HEAD; subject should describe the real change.
    """
    r = run_git(["log", f"-{max_walk}", "--format=%s"], check=False)
    if r.returncode != 0:
        return ""
    for line in (r.stdout or "").splitlines():
        s = line.strip()
        if not s or _is_build_info_chore_subject(s):
            continue
        return s
    return ""


def write_build_info() -> Path | None:
    """Write js/build-info.js from HEAD so Pages/remote can show the commit stamp."""
    try:
        full = git_head_full()
        short = full[:7] if full else "unknown"
        r = run_git(["log", "-1", "--format=%ci%n%s"], check=False)
        lines = (r.stdout or "").strip().split("\n") if r.returncode == 0 else []
        date = lines[0] if lines else ""
        head_subject = lines[1] if len(lines) > 1 else ""
        # Skip auto "chore: update build-info.js" so Show Version shows real work
        subject = git_meaningful_subject() or head_subject
        info = {
            "hash": short,
            "hashFull": full,
            "date": date,
            "subject": subject,
            "source": "git",
        }
        out = ROOT / "js" / "build-info.js"
        out.write_text(
            "/* Auto-generated by toki_git_commit — commit stamp for Show Version */\n"
            "window.TOKI_BUILD = "
            + json.dumps(info, indent=2)
            + ";\n",
            encoding="utf-8",
        )
        stamp = ROOT / "js" / "live-stamp.js"
        stamp.write_text(
            "window.TOKI_LIVE_STAMP = "
            + json.dumps(
                {"hash": short, "hashFull": full, "subject": subject},
                indent=2,
            )
            + ";\n",
            encoding="utf-8",
        )
        return out
    except Exception as e:
        print("write_build_info failed:", e, flush=True)
        return None


def _git_paths(*args):
    return [p for p in run_git([*args, "-z"]).stdout.split("\0") if p]


def _private_path(path):
    p = Path(path.lower())
    return ("secrets" in p.parts or p.name.startswith(".env") or
            p.suffix in {".pem", ".p12", ".p8", ".key", ".pfx"} or
            p.name in {"credentials.json", "google-service-account.json", "id_rsa", "id_ed25519"})


def _normal_source(path):
    p = Path(path)
    if p.parts[0] in {"mac", "scripts", "docs", "js", "css", ".github", "deprecated",
                      "Open Toki Menus.app", "Toki Git Commit.app"}:
        return True
    if len(p.parts) == 1:
        return p.suffix.lower() in {".html", ".command", ".md", ".sh"} or p.name == ".gitignore"
    return (path == "assets/dash-icon.png" or
            (p.parts[0] in {"assets", "food-pics"} and path.endswith("-sm.webp")) or
            (p.parts[0] == "assets" and (p.suffix == ".svg" or
             p.parts[1] in {"halloween", "christmas", "fonts", "closed", "stickers"})))


def stage_plan(full=False):
    tracked = set(_git_paths("diff", "--name-only", "--no-renames", "HEAD"))
    staged = set(_git_paths("diff", "--cached", "--name-only", "--no-renames"))
    new = set(_git_paths("ls-files", "--others", "--exclude-standard"))
    blocked = sorted(p for p in tracked | staged if _private_path(p))
    if blocked:
        raise RuntimeError("Refusing to commit private files: " + ", ".join(blocked))
    add = {p for p in new if not _private_path(p) and (full or _normal_source(p))}
    return sorted(tracked | staged | add), sorted(new - add)


def git_commit(message: str, full: bool = False, reviewed=None) -> bool:
    paths, _ = stage_plan(full)
    if reviewed is not None and reviewed != paths:
        raise RuntimeError("The file list changed. Review the commit again.")
    if paths:
        # Stage tracked edits and deletions plus selected new source files.
        # Explicit literal paths prevent Git globs from pulling in other files.
        run_git(["--literal-pathspecs", "add", "-u"])
        new = set(_git_paths("ls-files", "--others", "--exclude-standard"))
        selected = [p for p in paths if p in new]
        for i in range(0, len(selected), 200):
            run_git(["--literal-pathspecs", "add", "--", *selected[i:i+200]])
        actual = set(_git_paths("diff", "--cached", "--name-only", "--no-renames"))
        if actual - set(paths) or any(_private_path(p) for p in actual):
            raise RuntimeError("Unexpected staged files. Review the commit again.")
    # Nothing staged → do not run `git commit` (it errors if only untracked leftovers).
    r = run_git(["diff", "--cached", "--quiet"], check=False)
    if r.returncode == 0:
        return False
    try:
        run_git(["commit", "-m", message])
        return True
    except subprocess.CalledProcessError as e:
        err = (e.stderr or e.stdout or str(e)).strip()
        if "nothing to commit" in err.lower():
            return False
        raise RuntimeError(f"git commit failed:\n{err}") from e


def git_push() -> str:
    """Push current branch to origin. Returns summary string."""
    remote = git_remote_url()
    if not remote:
        raise RuntimeError(
            "No git remote named 'origin'.\n\n"
            "This project only publishes to OliTokiP:\n"
            "  git remote add origin https://github.com/OliTokiP/OliToki.git\n"
            "  git push -u origin main\n\n"
            "See docs/git-howto.txt"
        )
    assert_olitoki_origin(remote)
    branch = git_branch()
    if branch in ("", "HEAD", "testing", "restaurant"):
        raise RuntimeError("Choose a work branch. Testing and restaurant publish through Deployer.")
    urls = run_git(["remote", "get-url", "--push", "--all", "origin"]).stdout.splitlines()
    if len(urls) != 1:
        raise RuntimeError("Expected one GitHub push destination.")
    assert_olitoki_origin(urls[0])
    sha = git_head_full()
    ref = "refs/heads/" + branch
    r = run_git(["push", "origin", sha + ":" + ref], check=False)
    if r.returncode:
        raise RuntimeError("Git push failed: " + (r.stderr or r.stdout).strip())
    result = run_git(["ls-remote", "--exit-code", urls[0], ref], check=False)
    if result.returncode or result.stdout.split() != [sha, ref]:
        raise RuntimeError("Push sent but remote version could not be verified. Check GitHub before retrying.")
    return f"Verified origin/{branch} at {sha[:12]}"


def github_commit_url(full_sha: str) -> str:
    remote = git_remote_url()
    if not remote:
        return ""
    parsed = parse_github_owner_repo(remote)
    if not parsed:
        return ""
    user, repo = parsed
    return f"https://github.com/{user}/{repo}/commit/{full_sha}"


# ── Google Sheet export ─────────────────────────────────────────────────────

def _load_google(key_path: Path):
    try:
        from google.oauth2 import service_account
        from googleapiclient.discovery import build
        from googleapiclient.http import MediaIoBaseDownload
    except ImportError as e:
        raise RuntimeError(
            "Missing Google libraries. Install once:\n"
            "  python3 -m pip install --user google-api-python-client google-auth\n"
            f"({e})"
        ) from e
    if not key_path.is_file():
        raise RuntimeError(
            f"Service account key not found:\n  {key_path}\n"
            "See scripts/gsheet_api.md"
        )
    creds = service_account.Credentials.from_service_account_file(
        str(key_path), scopes=SCOPES
    )
    sheets = build("sheets", "v4", credentials=creds, cache_discovery=False)
    drive = build("drive", "v3", credentials=creds, cache_discovery=False)
    return creds, sheets, drive, MediaIoBaseDownload


def fetch_xlsx_bytes(sheet_id: str, key_path: Path) -> bytes:
    """Full workbook via Drive export — preserves fills, fonts, rich text."""
    _creds, _sheets, drive, MediaIoBaseDownload = _load_google(key_path)
    request = drive.files().export_media(
        fileId=sheet_id,
        mimeType=(
            "application/vnd.openxmlformats-officedocument"
            ".spreadsheetml.sheet"
        ),
    )
    fh = io.BytesIO()
    downloader = MediaIoBaseDownload(fh, request)
    done = False
    while not done:
        _status, done = downloader.next_chunk()
    data = fh.getvalue()
    if len(data) < 100 or data[:2] != b"PK":
        raise RuntimeError(
            "Drive export did not return xlsx. Enable Google Drive API and "
            "share the sheet with the service account (see scripts/gsheet_api.md)."
        )
    return data


def fetch_tabs_and_csvs(sheet_id: str, key_path: Path) -> list[tuple[str, str, str]]:
    """Return list of (title, gid, csv_text) for every tab."""
    _creds, sheets, _drive, _dl = _load_google(key_path)
    meta = (
        sheets.spreadsheets()
        .get(
            spreadsheetId=sheet_id,
            fields="sheets.properties(sheetId,title)",
        )
        .execute()
    )
    out: list[tuple[str, str, str]] = []
    for sh in meta.get("sheets", []):
        p = sh.get("properties", {})
        title = p.get("title") or "Sheet"
        gid = str(p.get("sheetId"))
        # Safe range name (escape single quotes)
        safe = title.replace("'", "''")
        result = (
            sheets.spreadsheets()
            .values()
            .get(spreadsheetId=sheet_id, range=f"'{safe}'")
            .execute()
        )
        values = result.get("values", [])
        buf = io.StringIO()
        writer = csv.writer(buf, lineterminator="\n")
        for row in values:
            writer.writerow(row)
        out.append((title, gid, buf.getvalue()))
    return out


def safe_filename(name: str) -> str:
    s = re.sub(r"[^\w\-.# ]+", "_", name, flags=re.UNICODE).strip()
    return s or "sheet"


def build_snapshot_zip(
    zip_path: Path,
    xlsx_bytes: bytes,
    tabs: list[tuple[str, str, str]],
    *,
    full_sha: str,
    short_sha: str,
    branch: str,
    remote: str,
    sheet_id: str,
    sa_email: str,
) -> None:
    """Write zip with Menu.xlsx + values/*.csv + MANIFEST.txt; no loose leftovers."""
    zip_path.parent.mkdir(parents=True, exist_ok=True)
    if zip_path.exists():
        zip_path.unlink()

    now = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    commit_url = github_commit_url(full_sha)
    tab_lines = "\n".join(f"  - {t} (gid={g})" for t, g, _ in tabs)

    manifest = f"""TokiMenu sheet snapshot
=======================

Linked git commit (primary key)
  short:  {short_sha}
  full:   {full_sha}
  branch: {branch}
  remote: {remote or "(no origin)"}
  github: {commit_url or "(set origin to enable URL)"}

When:     {now}
Sheet ID: {sheet_id}
Service:  {sa_email}

Contents
--------
  Menu.xlsx          Full workbook (Drive export). Use this for fills,
                     fonts, rich text, and offline style matching.
  values/*.csv       One CSV per tab (Sheets API VALUES). Same shape the
                     live boards read via /api/sheets/csv — plain cell text,
                     no formatting.
  tabs.json          Tab titles + gids for tooling.
  MANIFEST.txt       This file.

Tabs exported
-------------
{tab_lines}

Restore pairing
---------------
  Code:  git checkout {full_sha}
         (or open the GitHub commit URL above)
  Sheet: unzip this archive; open Menu.xlsx in Excel/Sheets or drop it
         next to the boards as a local fallback.

Zip filename encodes the short SHA so you can match any snapshot to
`git log` / GitHub without opening the archive:
  Menu-sheet-{short_sha}.zip  ↔  commit {full_sha}
"""

    tabs_meta = [
        {"title": t, "gid": g, "csv": f"values/{safe_filename(t)}.csv"}
        for t, g, _ in tabs
    ]

    with zipfile.ZipFile(zip_path, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("MANIFEST.txt", manifest)
        zf.writestr("Menu.xlsx", xlsx_bytes)
        zf.writestr(
            "tabs.json",
            json.dumps(
                {
                    "sheet_id": sheet_id,
                    "git_commit_full": full_sha,
                    "git_commit_short": short_sha,
                    "branch": branch,
                    "remote": remote,
                    "github_commit_url": commit_url,
                    "exported_at_utc": now,
                    "tabs": tabs_meta,
                },
                indent=2,
            )
            + "\n",
        )
        for title, _gid, csv_text in tabs:
            zf.writestr(f"values/{safe_filename(title)}.csv", csv_text)

    # Append to local index (gitignored with other backups; easy human lookup)
    index_path = SNAPSHOT_DIR / "INDEX.txt"
    line = f"{short_sha}\t{full_sha}\t{now}\t{zip_path.name}\t{branch}\n"
    with index_path.open("a", encoding="utf-8") as f:
        f.write(line)


# ── Main ────────────────────────────────────────────────────────────────────

def main() -> int:
    ap = argparse.ArgumentParser(description="Toki Git Commit — fast by default + checkbox for sheet")
    ap.add_argument("-m", "--message", default="", help="Commit message")
    ap.add_argument("--no-commit", action="store_true", help="Skip commit even if dirty")
    ap.add_argument("--no-push", action="store_true", help="Skip git push")
    ap.add_argument("--sheet", action="store_true", help="Force full sheet snapshot (same as checking the box)")
    ap.add_argument("--no-sheet", action="store_true", help="Force skip sheet snapshot")
    ap.add_argument("--all", action="store_true", help="Stage everything (git add -A) — use if changing photos etc.")
    ap.add_argument("--no-ui", action="store_true", help="No macOS dialogs/notifications")
    ap.add_argument("--sheet-id", default=DEFAULT_SHEET_ID)
    ap.add_argument("--key", type=Path, default=None)
    args = ap.parse_args()
    ui = _use_ui(args)

    os.chdir(ROOT)
    if not (ROOT / ".git").exists():
        dialog("Not a git repository:\n" + str(ROOT), ui=ui, fatal=True)
        return 1

    branch = git_branch()
    if branch in ("HEAD", "restaurant", "testing", ""):
        dialog("Select a work branch before committing. Use Deployer for the TVs.", ui=ui, fatal=True)
        return 1
    ensure_git_identity()
    origin = git_remote_url()
    if origin:
        try:
            assert_olitoki_origin(origin)
        except RuntimeError as e:
            dialog(str(e), ui=ui, fatal=True)
            return 1

    notify("Toki Git Commit", "Starting…", ui)
    errors: list[str] = []
    notes = [f"Branch: {branch}. Deployer defaults to main."]

    # ── Sheet snapshot decision (default off, checkbox in UI) ───────────────
    sheet_future = None
    executor = ThreadPoolExecutor(max_workers=2)
    pull_func = None

    # Prepare the pull function (expensive Google work only happens if we decide yes)
    def _pull():
        from toki_credentials import resolve
        key_path, _ = resolve(ROOT, args.key)
        xlsx = fetch_xlsx_bytes(args.sheet_id, key_path)
        tabs = fetch_tabs_and_csvs(args.sheet_id, key_path)
        try:
            creds, *_ = _load_google(key_path)
            email = creds.service_account_email
        except Exception:
            email = ""
        return xlsx, tabs, email
    pull_func = _pull

    want_sheet = args.sheet and not args.no_sheet

    try:
        if want_sheet:
            # CLI forced --sheet: start the work early in parallel
            sheet_future = executor.submit(pull_func)

        # ── Commit ──────────────────────────────────────────────────────────
        committed = False
        if not args.no_commit and git_is_dirty():
            default_msg = args.message.strip() or (
                "checkpoint " + datetime.now().strftime("%Y-%m-%d %H:%M")
            )
            try:
                reviewed, skipped = stage_plan(args.all)
            except Exception as exc:
                dialog(str(exc), ui=ui, fatal=True)
                return 1
            preview = notes[0] + "\n" + str(len(reviewed)) + " files to commit:\n" + "\n".join(reviewed[:15])
            if len(reviewed) > 15:
                preview += f"\n… and {len(reviewed)-15} more"
            if skipped:
                warning = "Excluded: " + ", ".join(skipped[:10])
                notes.append(warning)
                preview += "\n" + warning
            if not ui:
                print(preview)
            cli_msg = args.message.strip()
            if cli_msg:
                msg = cli_msg
                do_sheet = args.sheet and not args.no_sheet
            else:
                msg, do_sheet = prompt_commit_options(default_msg, ui, preview)

            if msg is None:
                dialog("Cancelled — nothing committed or pushed.", ui=ui)
                if sheet_future:
                    sheet_future.cancel()
                return 0

            if do_sheet:
                want_sheet = True
                if pull_func is not None and sheet_future is None:
                    sheet_future = executor.submit(pull_func)

            try:
                committed = git_commit(msg, full=args.all, reviewed=reviewed)
                if committed:
                    notes.append(f"Committed: {msg}")
                    # Keep the stamped application commit reachable. Amending
                    # it would immediately invalidate the embedded hash.
                    if not write_build_info():
                        raise RuntimeError("Build stamp failed. Push skipped.")
                    run_git(["add", "--", "js/build-info.js", "js/live-stamp.js"])
                    run_git(["commit", "-m", "chore: update build-info.js", "--only",
                             "--", "js/build-info.js", "js/live-stamp.js"])
                    notes.append("Updated build stamp.")
                else:
                    leftover = run_git(["status", "--porcelain"], check=False)
                    extra = (leftover.stdout or "").strip()
                    if extra:
                        notes.append(
                            "Nothing new staged. Leftover untracked files were not "
                            "in the usual commit set:\n" + extra
                        )
                    else:
                        notes.append("Nothing to commit (clean after stage).")
            except Exception as e:
                errors.append(str(e))
        elif args.no_commit:
            notes.append("Skipped commit (--no-commit).")
        else:
            notes.append("Working tree clean — no new commit.")

        full_sha = git_head_full()
        short_sha = full_sha[:12]
        branch = git_branch()
        remote = git_remote_url()

        # ── Sheet zip ───────────────────────────────────────────────────────
        zip_path = None
        if sheet_future is not None:
            try:
                xlsx_bytes, tabs, sa_email = sheet_future.result()
                zip_path = SNAPSHOT_DIR / f"Menu-sheet-{short_sha}.zip"
                # If same short-sha zip exists (re-run), overwrite with fresher sheet
                build_snapshot_zip(
                    zip_path,
                    xlsx_bytes,
                    tabs,
                    full_sha=full_sha,
                    short_sha=short_sha,
                    branch=branch,
                    remote=remote,
                    sheet_id=args.sheet_id,
                    sa_email=sa_email,
                )
                # Ensure no loose Menu.xlsx left from this run (do not delete
                # user's older backups/ copies; only root temp if we wrote one)
                root_xlsx = ROOT / "Menu.xlsx"
                # User asked: delete copies outside the zip. Remove root Menu.xlsx
                # only if it is clearly a stale mirror (optional). We never wrote
                # loose CSVs to disk — only into the zip — so nothing else to clean.
                # If a previous pull left Menu.xlsx and user wants only zip archives:
                # leave Menu.xlsx alone if it predates this tool; document instead.
                notes.append(
                    f"Sheet snapshot: {zip_path.relative_to(ROOT)} "
                    f"({len(xlsx_bytes):,} byte xlsx + {len(tabs)} CSV tabs)"
                )
                notes.append(f"Linked to commit {short_sha}… ({full_sha})")
            except Exception as e:
                errors.append(f"Sheet snapshot failed:\n{e}")
                traceback.print_exc()
        else:
            # Normal fast path — no sheet snapshot performed.
            if want_sheet:
                notes.append("Sheet snapshot requested but did not run.")

        # ── Push ────────────────────────────────────────────────────────────
        if errors:
            notes.append("Push skipped because a previous step failed.")
        elif not args.no_push:
            try:
                push_out = git_push()
                last = (push_out.splitlines()[-1] if push_out else "Push OK").strip()
                if "up-to-date" not in last.lower():
                    notes.append("Push: " + last)
                else:
                    notes.append("Pushed (up to date).")
            except Exception as e:
                errors.append(str(e))
        else:
            notes.append("Skipped push (--no-push).")

    finally:
        executor.shutdown(wait=False, cancel_futures=True)

    # ── Summary ─────────────────────────────────────────────────────────────
    url = github_commit_url(git_head_full()) if (ROOT / ".git").exists() else ""
    summary_lines = notes + ([] if not errors else ["", "ERRORS:"] + errors)
    if url:
        summary_lines.append(f"GitHub: {url}")
    if zip_path and zip_path.exists():
        summary_lines.append(f"Zip: {zip_path}")
    summary = "\n".join(summary_lines)

    print("\n=== Toki Git Commit ===\n" + summary + "\n", flush=True)

    if errors:
        dialog(summary[:900], ui=ui, fatal=True)
        return 1

    notify("Toki Git Commit", "Done — " + (notes[0] if notes else "OK"), ui)
    dialog(summary[:900], ui=ui, fatal=False)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
