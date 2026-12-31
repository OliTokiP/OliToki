"""Integration checks using the installed Listener library and an isolated vault."""
import io
import subprocess
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import dash_tickets as bridge


class TicketFlow(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        (self.root / "QA/Menu Manager").mkdir(parents=True)
        for key, value in dict(VAULT=self.root, STATE_DIR=self.root/"state", _CREDIT_PAUSE=self.root/"pause",
                               disabled_choices=lambda: {"Codex-ultra":"Requires Pro"}, notify=lambda *a, **k: None, log=lambda *_: None, clerk_once=lambda: None,
                               kill_ticket_session=lambda *_: None, current_version=lambda: "abc1234",
                               launch_reminder_grok=lambda *_: None).items():
            mock = patch.object(bridge.vault, key, value)
            mock.start()
            self.addCleanup(mock.stop)
        self.doc = bridge.handle(dict(action="create",surface="Menu Manager",title="Native test",
                                      report="One report",scope=["Suite"],type="ticket"))

    def change(self, action, **extra):
        return bridge.handle(dict(action=action,id=self.doc["ticket"]["id"],
                                  revision=self.doc["revision"],**extra))

    def test_menu_watch_surface(self):
        self.assertIn("Menu Watch", bridge.handle({"action":"list"})["surfaces"])
        for kind in ("ticket", "feature"):
            data = bridge.handle(dict(action="create", surface="Menu Watch", title="Draft "+kind,
                                      report="Check preview", type=kind, scope=["Menu Manager"]))
            self.assertEqual(data["ticket"]["surface"], "Menu Watch")
            self.assertFalse(data["ticket"]["included"])
            self.assertEqual(data["ticket"]["scope"], ["Menu Manager"])

    def test_background_reconnect(self):
        path = self.root / self.doc["ticket"]["id"]
        folder = self.root / "state/tickets" / bridge.vault.ticket_slug(path.stem)
        folder.mkdir(parents=True, exist_ok=True)
        prompt = f"Ticket file (absolute): {path}"
        (folder / "prompt.md").write_text(prompt)
        (folder / "started").write_text("1797872273")
        day = self.root / bridge.datetime.fromtimestamp(1797872273).strftime("%Y/%m/%d")
        day.mkdir(parents=True)
        def message(role, text, phase=None):
            return dict(type="response_item", payload=dict(type="message", role=role, phase=phase,
                        content=[dict(type="output_text", text=text)]))
        rows = [dict(payload=dict(source="exec", timestamp="2026-12-21T16:57:54Z")),
                message("user", prompt), message("developer", "ignored"),
                message("assistant", "Working", "commentary")]
        (day / "rollout-test.jsonl").write_text("".join(json.dumps(r)+"\n" for r in rows)+"{")
        self.assertEqual(bridge.background_messages(path, self.root), ["Working"])
        (folder / "prompt.md").write_text(prompt+"\nNew pass")
        self.assertEqual(bridge.background_messages(path, self.root), [])

    def test_listener_chat(self):
        data = dict(session=True, lines=["Working"])
        with patch.object(bridge.vault, "terminal_readout", return_value=data):
            self.assertIsNone(self.change("readout")["revision"])
            data["terminal"] = dict(screen="Question", revision="r1")
            self.assertEqual(self.change("readout")["output"], "Question")
        with patch.object(bridge.vault, "terminal_input", return_value="ok") as send:
            self.change("reply", message="Hello", terminalRevision="r1")
            send.assert_called_once_with(dict(stem=self.doc["ticket"]["stem"], key="Send",
                                              prompt="Hello", revision="r1"))
            send.return_value = "Terminal changed"
            with self.assertRaisesRegex(ValueError, "Terminal changed"):
                self.change("reply", message="Hello", terminalRevision="r1")

    def test_close_output(self):
        req = dict(action="close",id=self.doc["ticket"]["id"],revision=self.doc["revision"])
        with patch.object(bridge.vault,"log",print), patch("sys.stdin",io.StringIO(json.dumps(req))), \
                patch("sys.stdout",io.StringIO()) as out, patch("sys.stderr",io.StringIO()) as logs:
            bridge.main()
        self.assertEqual(json.loads(out.getvalue()), {"done": True})
        self.assertIn("panel closed",logs.getvalue())

    def test_create_and_reset_effort(self):
        self.doc = bridge.handle(dict(action="create", surface="Menu Manager", title="Effort",
                                      report="Test", type="ticket", model="Codex-max"))
        self.assertEqual(self.doc["model"], "Codex-max")
        self.doc = self.change("save", report="Test", model="grok-auto")
        self.assertEqual(self.doc["model"], "grok-auto")
        self.doc = self.change("save", report="Test", model="Codex")
        path = self.root / self.doc["ticket"]["id"]
        self.assertNotIn("model_reasoning_effort", bridge.vault.codex_script(self.root, self.root, path, False))

    def test_plus_limits(self):
        self.assertIn('value="Codex-ultra" disabled', bridge.vault.model_switcher_html())
        self.assertEqual(bridge.handle({"action":"list"})["disabled"], {"Codex-ultra":"Requires Pro"})
        with self.assertRaisesRegex(ValueError, "Requires Pro"):
            self.change("save", report="Test", model="Codex-ultra")

    def test_effort(self):
        v = bridge.vault
        self.assertEqual(self.doc["model"], "Codex")
        self.doc = self.change("save", report="Still stuck", model="Codex-xhigh")
        self.doc = self.change("include")
        self.doc = self.change("queue", report="Still stuck")
        path = self.root / self.doc["ticket"]["id"]
        v.set_ticket_stage(path, v.STAGE_PROGRESS)
        self.assertEqual(v.ticket_choice(path.read_text()), "Codex-xhigh")
        self.assertEqual(v.pick_model({}, path.read_text()), "Codex")
        for interactive in (True, False):
            cmd = v.codex_script(self.root, self.root, path, interactive)
            self.assertIn('model_reasoning_effort="xhigh"', cmd)
        with self.assertRaises(ValueError):
            self.change("save", model="Codex-invalid")

    def test_explicit_queue(self):
        created = bridge.handle(dict(action="createQueue", title="Queue now", report="Example",
                                     surface="Menu Manager", type="ticket", model="Codex-high"))
        edited = self.change("includeAndQueue", report="Changed", model="Codex-high")
        self.assertEqual(edited["report"], "Changed")
        for doc in (created, edited):
            self.assertTrue(doc["ticket"]["included"])
            self.assertEqual(doc["ticket"]["stage"], "In queue")
            self.assertEqual(doc["model"], "Codex-high")

    def test_draft(self):
        self.assertFalse(self.doc["ticket"]["included"])
        self.assertEqual(self.doc["ticket"]["stage"], "Draft")
        self.assertEqual(self.doc["ticket"]["version"], "abc1234")
        with self.assertRaises(ValueError):
            self.change("queue",report="One")
        self.doc = self.change("save", report="Two")
        self.assertEqual(self.doc["report"],"Two")
        self.assertEqual(self.doc["ticket"]["scope"], ["Suite"])
        self.doc = self.change("include")
        self.assertTrue(self.doc["ticket"]["included"])
        self.doc = self.change("queue",report="Two")
        self.assertEqual(self.doc["ticket"]["stage"],"In queue")

    def test_kick(self):
        v = bridge.vault
        self.doc = self.change("includeAndQueue", report="Keep this")
        path = self.root / self.doc["ticket"]["id"]
        v.set_ticket_stage(path, v.STAGE_PROGRESS)
        folder = v.ticket_dir(path.stem)
        for name, value in {"background":"", "provider":"codex", "started":"100",
                            "want.json":'{"pass":1}', "prompt.md":f"Ticket file (absolute): {path}",
                            "credit-error":"2", "grok.exit":"1"}.items():
            (folder/name).write_text(value)
            bridge.os.utime(folder/name, (100,100))
        with patch.object(v,"ticket_session_live",return_value=True) as live, patch.object(
                v,"HARVEST_QUIET_SEC",0), patch.object(v,"notify_ready_from_path") as notify:
            self.assertTrue(self.change("kick")["locked"])
            live.return_value = False
            self.assertTrue(self.change("sync")["locked"])
            bridge.handle({"action":"kickList"})
            self.assertEqual(self.change("kick")["ticket"]["stage"], "In queue")
            v.set_ticket_stage(path, v.STAGE_PROGRESS)
            path.write_text(path.read_text().split("## Loop")[0]+"## Loop\n### Pass 1\nPass-back with details.\n")
            self.assertEqual(self.change("kick")["ticket"]["stage"], "Ready for review")
            self.assertEqual(self.change("kick")["slot"],1)
            notify.assert_called_once()

    def test_review_handoff(self):
        v = bridge.vault
        self.doc = self.change("includeAndQueue", report="Check the handoff")
        path = self.root / self.doc["ticket"]["id"]
        v.set_ticket_stage(path, v.STAGE_PROGRESS)
        folder = v.ticket_dir(path.stem)
        (folder/"background").touch()
        (folder/"prompt.md").write_text(f"Ticket file (absolute): {path}")
        (folder/"started").touch()
        bridge.os.utime(folder/"started", (100, 100))
        path.write_text(path.read_text().split("## Loop")[0]+"## Loop\n### Pass 1\nReviewed.\n")
        with patch.object(v, "ticket_session_live", return_value=False), patch.object(
                v, "notify_ready_from_path") as notify, patch.object(v, "HARVEST_QUIET_SEC", 0):
            for code, want in [(1,1),(0,2),(0,1)]:
                (folder/"want.json").write_text(json.dumps({"pass":want}))
                (folder/"grok.exit").write_text(str(code))
                bridge.os.utime(folder/"grok.exit", (200,200))
                bridge.handle({"action":"syncList"})
                doc = self.change("sync")
                if code or want != 1:
                    self.assertTrue(doc["locked"])
                    notify.assert_not_called()
            self.assertEqual(doc["ticket"]["stage"], "Ready for review")
            self.assertFalse(doc["locked"])
            self.assertEqual(doc["slot"], 1)
            self.change("sync")
            notify.assert_called_once()
            self.assertEqual(path.read_text().count("### Feedback 1"), 1)

    def test_credit_pause(self):
        v = bridge.vault
        self.doc = self.change("include")
        self.doc = self.change("queue",report="Keep this report")
        path = self.root / self.doc["ticket"]["id"]
        v.set_ticket_stage(path, v.STAGE_PROGRESS)
        folder = v.ticket_dir(path.stem)
        (folder/"background").touch()
        (folder/"prompt.md").write_text("sample")
        fake = self.root/"fake"
        with patch.object(v, "codex_bin", return_value=str(fake)):
            script = v.codex_script(folder, self.root, path, False)
        for message, limited in [("network timeout",False),("You’ve hit your usage limit",True)]:
            fake.write_text(f"#!/bin/bash\necho 'ERROR: {message}' >&2\nexit 1\n")
            fake.chmod(0o700)
            self.assertEqual(subprocess.run(["bash","-c",script]).returncode,1)
            self.assertEqual(v.background_status(path.stem),1)
            self.assertEqual(v.hold_codex(v.parse_ticket(path), ""), limited)
        card = self.change("open")["ticket"]
        self.assertEqual(card["stage"], "In queue")
        self.assertTrue(card["paused"])
        self.assertIn("Keep this report", path.read_text())
        with patch.object(v, "launch_agent") as launch:
            v.continue_ticket_session(v.parse_ticket(path), {})
            launch.assert_not_called()
            bridge.handle(dict(action="retryCodex"))
            v.continue_ticket_session(v.parse_ticket(path), {})
            launch.assert_called_once()
            self.assertFalse(self.change("open")["ticket"]["paused"])
            self.assertTrue(v.credit_retry_at())
            (folder/"grok.exit").write_text("0")
            (folder/"provider").write_text("codex")
            ticket = v.parse_ticket(path)
            with patch.multiple(v, LISTENER_DOC=path, parse_listener_doc=lambda _: {"on": True},
                                crawl=lambda: [ticket], enabled_queue_jobs=lambda _: [(ticket["kind"],ticket["surface"])],
                                pass_has_work=lambda *_: True, harvest_ticket_if_done=lambda _: True,
                                notify_ready_from_path=lambda *a, **k: None, check_terminal_alert=lambda *_: None):
                v.pump_queue_workers()
            self.assertIsNone(v.credit_retry_at())

    def test_stale(self):
        with (self.root / self.doc["ticket"]["id"]).open("a") as file:
            file.write("\nChanged elsewhere\n")
        with self.assertRaisesRegex(ValueError,"changed elsewhere"):
            self.change("save",report="Replaced")

    def test_feedback(self):
        v = bridge.vault
        p = self.root / self.doc["ticket"]["id"]
        text = v.apply_stage_to_text(p.read_text(),v.STAGE_REVIEW)
        text = text.split("## Loop")[0]+"## Loop\n### Pass 1\nReviewed.\n### Feedback 1\n\n"
        p.write_text(text)
        self.doc = self.change("open")
        self.assertEqual(self.doc["slot"],1)
        self.doc = self.change("save",feedback="Try again.",model="Codex-high")
        self.assertEqual(self.doc["model"], "Codex-high")
        self.assertEqual(self.doc["history"][0]["feedback"],"Try again.")
        self.assertEqual(len(self.doc["history"]),1)
        markdown = "**Bold** and *italic* [preview](https://example.org)\n> Quote\n- [ ] task"
        file = self.root / "screenshot.png"
        file.write_bytes(b"attachment test")
        self.doc = self.change("save",feedback=markdown,files=[str(file)])
        self.assertEqual(self.doc["history"][0]["feedback"],markdown)
        self.assertIn("![[",self.doc["history"][0]["display"])
        self.doc = self.change("save",feedback=markdown+" again")
        self.assertEqual(self.doc["history"][0]["display"].count("![["),
                         1)
        self.doc = self.change("includeAndQueue", feedback="One more pass")
        self.assertEqual(self.doc["ticket"]["stage"], "In queue")
        self.assertTrue(self.doc["ticket"]["included"])
        self.assertEqual(self.doc["history"][0]["feedback"], "One more pass")
        self.change("close")
        self.doc = self.change("open")
        self.assertEqual(self.doc["ticket"]["stage"],"Closed")
        self.change("reopen")
        self.assertNotEqual(self.change("open")["ticket"]["stage"],"Closed")


if __name__ == "__main__":
    unittest.main()
