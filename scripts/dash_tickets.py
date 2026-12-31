"""Native app / Listener bridge. One local JSON request per subprocess, no HTTP route."""
from contextlib import redirect_stdout
import json
import sys
import os
from pathlib import Path
from datetime import datetime

VAULT = Path.home() / "Library/Mobile Documents/iCloud~md~obsidian/Documents/OliToki Menu"
sys.path.insert(0, str(VAULT / "Listener"))
with redirect_stdout(sys.stderr):
    import listener as vault

# Listener may point to an older deployment. Resolve Dash forms, scope
# validation and ticket paths against this app's own surface registry.
_registry = vault.load_suite_registry(Path(__file__).resolve().parents[1])
if _registry:
    vault.SURFACES = vault.surfaces_from_registry(_registry)
    vault.PAGE_FILES = vault.page_files_from_registry(_registry)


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


def background_messages(path, sessions=None):
    """Recover only public replies from the exec run matching this launch."""
    folder = vault.STATE_DIR / "tickets" / vault.ticket_slug(path.stem)
    sessions = sessions or Path.home() / ".codex" / "sessions"
    try:
        started = float((folder / "started").read_text())
        prompt = (folder / "prompt.md").read_text().strip()
        if f"Ticket file (absolute): {path}" not in prompt.splitlines():
            return []
        days = {datetime.fromtimestamp(started + offset).strftime("%Y/%m/%d")
                for offset in (-5, 120)}
        for day in sorted(days, reverse=True):
            for file in sorted((sessions / day).glob("rollout-*.jsonl"), reverse=True):
                with file.open() as stream:
                    meta = json.loads(stream.readline())["payload"]
                    if meta.get("source") != "exec":
                        continue
                    launch = datetime.fromisoformat(meta["timestamp"].replace("Z", "+00:00"))
                    if not -5 <= launch.timestamp() - started <= 120:
                        continue
                    matched = False
                    messages = []
                    for line in stream:
                        if not line.endswith("\n"):
                            break
                        row = json.loads(line)
                        item = row.get("payload", {})
                        if row["type"] != "response_item" or item.get("type") != "message":
                            continue
                        if item.get("role") == "user":
                            matched = matched or any(part.get("text", "").strip() == prompt
                                                     for part in item["content"])
                        elif item.get("role") == "assistant":
                            if not matched:
                                break
                            if item.get("phase") in ("commentary", "final_answer"):
                                messages.extend(part["text"] for part in item["content"]
                                                if part.get("type") == "output_text")
                    if matched:
                        return messages[-12:]
    except (OSError, ValueError, KeyError, TypeError):
        pass
    return []


def recover_finished_pass(path, kick=False):
    try:
        _recover_finished_pass(path, kick)
    except FileNotFoundError:
        # A missing launch marker is never proof of completion.
        return


def _recover_finished_pass(path, kick=False):
    """Give Listener first chance, then use its own quiet-body and feedback checks."""
    stem = path.stem
    revision = path.stat().st_mtime_ns
    ticket = vault.parse_ticket(path)
    if (not ticket or ticket["closed"] or not ticket["include"]
            or ticket["stage"] != vault.STAGE_PROGRESS or not vault.background_run(stem)):
        return
    folder = vault.STATE_DIR / "tickets" / vault.ticket_slug(stem)
    started = (folder / "started").stat().st_mtime
    code = vault.background_status(stem)
    if code is None and (not kick or (folder / "grok.exit").exists()):
        return
    ended = (folder / "grok.exit").stat().st_mtime if code is not None else started
    if (started > ended or datetime.now().timestamp() - ended < (30 if code is not None else 120)
            or vault.ticket_session_live(stem)
            or f"Ticket file (absolute): {path}" not in (folder / "prompt.md").read_text().splitlines()):
        return
    want = vault.read_ticket_want(stem)
    if not want or max(vault.heading_nums(ticket["text"], "Pass"), default=0) > want:
        return
    if not vault.pass_has_work(ticket["text"], want):
        if (kick and ticket["next_pass"] == want and vault.is_codex_session(stem)
                and vault.ticket_body_quiet(stem, path, ticket["text"])
                and path.stat().st_mtime_ns == revision and not vault.ticket_session_live(stem)
                and (folder / "started").stat().st_mtime == started):
            vault.set_ticket_stage(path, vault.STAGE_QUEUE)
        return
    if vault.latest_completed_pass(ticket["text"]) != want:
        return
    if vault.harvest_ticket_if_done(ticket):
        vault.notify_ready_from_path(path, harvested=True)


def handle(req):
    action = req["action"]
    if action == "retryCodex":
        if vault.credit_retry_at() is not None:
            os.utime(vault._CREDIT_PAUSE, (0, 0))
        return dict(done=True)
    if action in ("list", "syncList", "kickList"):
        rows = []
        for path in vault.all_ticket_paths():
            row = read(path, True)
            if action != "list" and row and row["stage"] in ("In progress", "Stalled"):
                recover_finished_pass(path, kick=action == "kickList")
                row = read(path, True)
            if row:
                rows.append(row)
        rows.sort(key=lambda r: (r["included"], r["opened"], r["stem"]), reverse=True)
        return dict(rows=rows, disabled=vault.disabled_choices(), models=list(vault.MODEL_CHOICES), choices=vault.MODEL_CHOICES, surfaces=vault.SURFACES, retryAt=getattr(vault, "credit_retry_at", lambda: None)())
    model = req.get("model")
    if model is not None and model not in vault.MODEL_CHOICES:
        raise ValueError("Unknown model or reasoning effort.")
    if action in ("create", "createQueue"):
        fields = {k: req.get(k, "") for k in ("title","report","surface","type","why","scope","model")}
        fields.update(include="true" if action == "createQueue" else "false",
                      draft="false" if action == "createQueue" else "true", reminder=req.get("reminder") or "Review the report before starting.")
        path, error = vault.create_ticket_from_form(fields, files(req))
        if not path:
            raise ValueError(error)
        return details(path)
    path = vault.VAULT / req["id"]
    if path not in vault.all_ticket_paths() or path.is_symlink():
        raise ValueError("This ticket moved. Refresh the list.")
    if action in ("readout", "reply"):
        if vault.find_ticket_by_stem(path.stem) != path:
            raise ValueError("Listener could not match this ticket.")
        if action == "reply":
            result = vault.terminal_input(dict(stem=path.stem, key="Send",
                                               prompt=req["message"], revision=req["terminalRevision"]))
            if result != "ok":
                raise ValueError(result)
            return {"done": True}
        data = vault.terminal_readout(path.stem)
        if vault.background_run(path.stem):
            messages = background_messages(path)
            if messages or data["session"]:
                state = "Running" if data["session"] else "Last update"
                output = "\n\n".join(messages) or "Waiting for the first update…"
                return dict(live=data["session"], output=f"Codex · {state}\n\n{output}",
                            revision=None, need=None)
        terminal = data.get("terminal") or {}
        return dict(live=data["session"], output=terminal.get("screen") or "\n".join(data["lines"]),
                    revision=terminal.get("revision"), need=terminal.get("need"))
    if action in ("sync", "kick"):
        recover_finished_pass(path, kick=action == "kick")
    before = path.stat().st_mtime_ns
    d = details(path)
    if before != path.stat().st_mtime_ns:
        raise ValueError("Ticket changed while reading. Reload it.")
    if action in ("open", "sync", "kick"):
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
    elif action in ("save", "queue", "includeAndQueue"):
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
        if action == "includeAndQueue":
            text = vault.read_text_retry(path)
            text = vault.set_frontmatter_key(text, "include in listener", "true")
            vault.write_text_retry(path, vault.apply_stage_to_text(text, vault.STAGE_QUEUE))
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
