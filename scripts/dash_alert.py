"""Spool a Listener event for the native Mac app. No Suite notification fallback."""
import json
import os
import subprocess
import sys
import time
import uuid
from pathlib import Path

APP = Path(__file__).resolve().parents[1] / "Toki-Dash.app"
INBOX = Path.home() / "Library/Application Support/Toki-Dash/Alerts"


def enqueue(stem, subtitle, tag):
    if not stem or not (APP / "Contents/MacOS/Toki-Dash").is_file():
        raise ValueError("Missing ticket or Toki-Dash application")
    INBOX.mkdir(parents=True, exist_ok=True, mode=0o700)
    name = uuid.uuid4().hex
    pending = INBOX / ("." + name)
    event = dict(stem=stem, subtitle=subtitle, identifier="dash." + (tag or name),
                 created=time.time())
    with pending.open("x") as f:
        json.dump(event, f)
    pending.replace(INBOX / (name + ".json"))
    # Don't reactivate a running app or bring it in front of other work.
    if subprocess.run(["/usr/bin/pgrep", "-u", str(os.getuid()), "-x", "Toki-Dash"],
                      stdout=subprocess.DEVNULL).returncode:
        subprocess.run(["/usr/bin/open", "-gj", str(APP)], check=True, timeout=8)


if __name__ == "__main__":
    enqueue(**json.load(sys.stdin))
