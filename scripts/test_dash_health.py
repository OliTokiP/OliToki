"""Local integration checks with fake files, credentials and service responses."""
import json
import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import MagicMock, Mock, patch

import dash_health as health
import toki_credentials as keys
import toki_server as server


class KeyDiscovery(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name) / "moved" / "Suite"
        self.root.mkdir(parents=True)
        env = patch.dict(os.environ, {"TOKI_SA_KEY": ""})
        env.start()
        self.addCleanup(env.stop)

    def add_key(self, folder):
        path = self.root.parent / folder / keys.KEY
        path.parent.mkdir(parents=True, exist_ok=True)
        path.touch()
        return path

    def test_project_then_live_then_legacy(self):
        legacy = self.add_key("TokiMenu")
        self.assertEqual(keys.resolve(self.root)[0], legacy)
        live = self.add_key("TokiMenuLive")
        self.assertEqual(keys.resolve(self.root)[0], live)
        self.assertEqual(keys.resolve(self.root, allow_siblings=False)[0], self.root / keys.KEY)
        own = self.add_key("Suite")
        self.assertEqual(keys.resolve(self.root)[0], own)

    def test_missing_override_never_switches_account(self):
        self.add_key("Suite")
        os.environ["TOKI_SA_KEY"] = "configured"
        self.assertEqual(keys.resolve(self.root)[0], Path("configured"))
        self.assertEqual(keys.resolve(self.root, Path("chosen"))[0], Path("chosen"))

    def test_private_static_files_are_blocked(self):
        custom = self.root / "other.json"
        custom.touch()
        handler = server.make_handler({"key_path": custom}, self.root)
        req = object.__new__(handler)
        req.directory = str(self.root)
        req.send_error = Mock()
        with patch.object(server.SimpleHTTPRequestHandler, "send_head") as original:
            for path in ["/secrets/test", "/%73ecrets/test", "/.git/config", "/other.json"]:
                req.path = path
                self.assertIsNone(req.send_head())
                req.send_error.assert_called_with(404, "Not found")
            original.assert_not_called()
            req.path = "/index.html"
            req.send_head()
            original.assert_called_once()


class HealthTests(unittest.TestCase):
    def test_sheet_roles_and_read_failure_are_independent(self):
        backend = MagicMock()
        backend.refresh_settings.return_value = {"sheetId": "fake", "sourceName": "Beta"}
        backend.refresh_meta_for.return_value = {"title_by_gid": {"1": "Board 1"}}
        backend._read_values.side_effect = RuntimeError("private details")
        backend.drive.files().get().execute.return_value = {"capabilities": {"canEdit": False}}
        rows = health.google(backend, "Project key", 1)
        self.assertEqual([r["value"] for r in rows], ["Project key", "Beta", "Unconfirmed", "Read only"])
        self.assertNotIn("private details", json.dumps(rows))
        backend._write_values.assert_not_called()

    def test_github_failure_keeps_local_version(self):
        with patch.object(health, "git", side_effect=["main","b"*40,""]), \
             patch.object(health.deploy, "_gh_api", side_effect=TimeoutError("private")):
            result = health.github()
        self.assertEqual(result[0]["value"], "bbbbbbb")
        self.assertEqual(result[1]["level"], "warn")
        self.assertNotIn("private", json.dumps(result))

    def test_version_and_api_are_checked_individually(self):
        with patch.object(health, "read_url", side_effect=[
                'window.TOKI_LIVE_STAMP = {"hash":"abc1234"};', TimeoutError()]):
            site, api = health.destination("Testing", "site", "api")
        self.assertEqual(site["value"], "abc1234")
        self.assertEqual(api["level"], "warn")

    def test_missing_receipts_are_read_only(self):
        with tempfile.TemporaryDirectory() as folder:
            db = Path(folder) / "missing.db"
            with patch.object(health.deploy_tracker, "DB", db):
                self.assertEqual(health.history()[0]["value"], "No local records")
            self.assertFalse(db.exists())

    def test_dry_run_is_not_a_verified_release(self):
        with tempfile.TemporaryDirectory() as folder, patch.object(
                health.deploy_tracker, "DB", Path(folder) / "test.db"):
            tracker = health.deploy_tracker
            with patch.object(tracker.threading, "Thread"):
                job = tracker.submit({"target":"testing","dry":True}, Mock())
            tracker._save(job, "Complete", "dry run", True)
            self.assertEqual(health.history()[0]["value"], "No recent record")

    def test_remote_clients_cannot_request_diagnostics(self):
        monitor = Mock()
        handler = server.make_handler({"monitor": monitor}, Path.cwd())
        req = object.__new__(handler)
        req.path = "/api/dash/health"
        req.headers = {"X-Toki-Dash":"1", "Host":"127.0.0.1:8794"}
        req.client_address = ("192.0.2.1", 1234)
        req._json = Mock()
        with patch.object(server, "_hosted", return_value=False):
            req.do_GET()
            req._json.assert_called_with(403, {})
            req.client_address = ("127.0.0.1", 1234)
            req.headers["Origin"] = "https://example.invalid"
            req.do_GET()
            req._json.assert_called_with(403, {})
        monitor.snapshot.assert_not_called()

    def test_repeated_refresh_does_not_spawn_duplicate_probes(self):
        monitor = health.Monitor("1", server._sheets_no_retry)
        with patch.object(health.threading, "Thread") as threads:
            snap = monitor.snapshot(None, "Missing")
            monitor.snapshot(None, "Missing", force=True)
        self.assertTrue(snap["refreshing"])
        self.assertEqual(threads.call_count, len(snap["groups"]))
