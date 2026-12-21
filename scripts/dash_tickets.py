"""Native app / Listener bridge. One local JSON request per subprocess, no HTTP route."""
from contextlib import redirect_stdout
import json
import sys
import os
from pathlib import Path

VAULT = Path.home() / "Library/Mobile Documents/iCloud~md~obsidian/Documents/OliToki Menu"
sys.path.insert(0, str(VAULT / "Listener"))
with redirect_stdout(sys.stderr):
    import listener as vault


def read(path, brief=False):
    t = vault.parse_ticket(path, for_list=brief)
    if not t:
        return None
    stage = "Closed" if t["closed"] else t["shown_stage"] or "Draft"
    paused = (stage in ("In queue", "In progress") and t["include"]
              and (vault.STATE_DIR / "tickets" / vault.ticket_slug(path.stem) / "credit-wait").exists())
    return dict(paused=paused, id=str(path.relative_to(vault.VAULT)), stem=path.stem, title=t["title"],
                stage=stage, surface=t["surface"], kind=t["kind"], included=t["include"],
                opened=t["opened"], version=t["version"], scope=t["scope"])


def details(path):
    t = vault.parse_ticket(path)
    text = t["text"]
    passes = []
    for n in sorted(vault.heading_nums(text, "Pass"), reverse=True):
        body = vault.section_body(text, f"Pass {n}")
        raw = vault.section_body(text, f"Feedback {n}")
        feedback = vault.feedback_editor_plain(raw)
        passes.append(dict(number=n, body=body, feedback=feedback, display=vault.feedback_plain(raw)))
    current = passes[0]["number"] if passes else 0
    slot = current if current in vault.heading_nums(text, "Feedback") else 0
    report = vault.callout_body(text, "the report", "the request")
    return dict(ticket=read(path, True), revision=str(path.stat().st_mtime_ns),
                report=report or ("" if t["stage"] == "" else text.split("## Loop")[0]),
                reminder=vault.callout_body(text, "reminder"), why=vault.heading2_body(text, "Why"),
                locked=bool(t["controls_locked"] or t["stage"] == "In progress"),
                slot=slot, history=passes, model=vault.ticket_choice(text), choices=vault.MODEL_CHOICES,
                attachments=[dict(name=a["display"], path=str(a["path"]))
                             for a in vault.list_ticket_attachments(path)])


def files(req):
    result = []
    for raw in req.get("files", []):
        p = Path(raw)
        if not p.is_file() or p.stat().st_size > 25000000:
            raise ValueError("Choose files up to 25 MB each.")
        result.append(dict(filename=p.name, data=p.read_bytes()))
    return result


def handle(req):
    action = req["action"]
    if action == "retryCodex":
        if vault.credit_retry_at() is not None:
            os.utime(vault._CREDIT_PAUSE, (0, 0))
        return dict(done=True)
    if action == "list":
        rows = [r for p in vault.all_ticket_paths() if (r := read(p, True))]
        rows.sort(key=lambda r: (r["included"], r["opened"], r["stem"]), reverse=True)
        return dict(rows=rows, disabled=vault.disabled_choices(), models=list(vault.MODEL_CHOICES), choices=vault.MODEL_CHOICES, surfaces=vault.SURFACES, retryAt=getattr(vault, "credit_retry_at", lambda: None)())
    model = req.get("model")
    if model is not None and model not in vault.MODEL_CHOICES:
        raise ValueError("Unknown model or reasoning effort.")
    if action == "create":
        fields = {k: req.get(k, "") for k in ("title","report","surface","type","why","scope","model")}
        fields.update(include="false", draft="true", reminder=req.get("reminder") or "Review the report before starting.")
        path, error = vault.create_ticket_from_form(fields, files(req))
        if not path:
            raise ValueError(error)
        return details(path)
    path = vault.VAULT / req["id"]
    if path not in vault.all_ticket_paths() or path.is_symlink():
        raise ValueError("This ticket moved. Refresh the list.")
    before = path.stat().st_mtime_ns
    d = details(path)
    if before != path.stat().st_mtime_ns:
        raise ValueError("Ticket changed while reading. Reload it.")
    if action == "open":
        return d
    if req.get("revision") != d["revision"]:
        raise ValueError("Ticket changed elsewhere. Copy your edits and reload before saving.")
    t = d["ticket"]
    if (t["stage"] == "Closed") != (action == "reopen") or d["locked"]:
        raise ValueError("Ticket is locked.")
    if not t["version"]:
        text = vault.read_text_retry(path)
        vault.write_text_retry(path, vault.set_frontmatter_key(text, "version", vault.current_version()))
    if action == "include":
        text = vault.read_text_retry(path)
        vault.write_text_retry(path, vault.set_frontmatter_key(text,"include in listener","false" if t["included"] else "true"))
        return details(path)
    if action == "reopen":
        error = vault.reopen_ticket(path)
    elif action == "close":
        error = vault.save_ticket_feedback(path, 0, "", close=True)
    elif action in ("save", "queue"):
        if action == "queue" and not t["included"]:
            raise ValueError("Enable Include in Listener before queueing.")
        if t["stage"] == "Draft":
            if not req.get("report","").strip():
                raise ValueError("Enter a report.")
            result = vault.update_draft_from_form(path, dict(report=req["report"],scope=t["scope"], model=model), files(req))
            if isinstance(result, str):
                raise ValueError(result)
            path = result[0]
            if action == "queue":
                vault.mark_ticket_queued(path, True)
        elif d["slot"]:
            error = vault.save_ticket_feedback(path, d["slot"], vault.feedback_for_store(req["feedback"]),
                                               queue=action=="queue", model=model, attachments=files(req))
            if error != "ok":
                raise ValueError(error)
        else:
            raise ValueError("There is no open feedback slot.")
        return details(path)
    else:
        raise ValueError("Unknown action")
    if error != "ok":
        raise ValueError(error)
    return {"done": True}


def main():
    # Listener logs during saves and archival. Swift expects exactly one JSON value.
    with redirect_stdout(sys.stderr):
        try:
            result = handle(json.load(sys.stdin))
        except Exception as exc:
            result = {"error": str(exc)}
    print(json.dumps(result))


if __name__ == "__main__":
    main()
