"""Deployment failure paths without issuing a live GitHub request."""
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

import deploy_tracker as tracker
import toki_deploy as deploy

SHA = "a" * 40


class Tracker(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.patch(tracker, "DB", Path(folder.name) / "ledger.db")
        self.thread = self.patch(tracker.threading, "Thread", Mock())
        self.api = self.patch(deploy, "_gh_api", Mock())
        self.issue = self.patch(deploy, "file_deploy_issue", Mock(return_value={"issueUrl": "log"}))
        self.fetch = self.patch(tracker, "_fetch", Mock())
        self.patch(tracker.time, "sleep", Mock())
        self.notify = Mock()
        self.fields = dict(target="testing", requestId="test-request", source="codex/suite")

    def patch(self, obj, name, value):
        change = patch.object(obj, name, value)
        self.addCleanup(change.stop)
        return change.start()

    def execute(self, **opts):
        job = tracker.submit(dict(self.fields, **opts), self.notify)
        tracker._run(*self.thread.call_args.kwargs["args"])
        return tracker.status(job["id"])

    def completed(self, conclusion="success"):
        self.api.side_effect = [
            {"sha": SHA}, {"workflow_run_id": 42},
            {"id": 42, "status": "in_progress"},
            {"id": 42, "status": "completed", "conclusion": conclusion},
        ]

    def test_replay_and_cross_window_duplicate(self):
        first = tracker.submit(self.fields, self.notify)
        for key in ("test-request", "other-request"):
            self.assertEqual(first, tracker.submit(dict(self.fields, requestId=key), self.notify))
        self.thread.assert_called_once()
        with self.assertRaises(ValueError):
            tracker.submit(dict(self.fields, requestId="new-request", ship="api"), self.notify)

    def test_confirmation_before_dispatch(self):
        with self.assertRaises(ValueError):
            tracker.submit(dict(self.fields, target="restaurant"), self.notify)
        self.thread.assert_not_called()

    def test_missing_source(self):
        self.api.side_effect = RuntimeError()
        self.assertEqual(self.execute()["stage"], "Not submitted")
        self.api.assert_called_once()
        self.issue.assert_not_called()

    def test_uncertain_dispatch_never_files_fallback_issue(self):
        self.api.side_effect = [{"sha": SHA}, TimeoutError()]
        job = self.execute()
        self.assertEqual(job["stage"], "Unconfirmed")
        self.assertEqual(self.api.call_count, 2)
        self.issue.assert_not_called()
        self.assertEqual(tracker.submit(self.fields, self.notify), job)
        self.thread.assert_called_once()

    def test_missing_issue_and_exact_run(self):
        self.completed()
        self.issue.side_effect = RuntimeError()
        self.fetch.side_effect = ["window.TOKI_LIVE_STAMP = " + json.dumps({"hashFull": SHA}) + ";",
                                  json.dumps(dict(deploySha=SHA, env="testing", ok=True, sheetsApi=True))]
        job = self.execute()
        self.assertEqual(job["stage"], "Complete")
        self.assertIn("issue", job["warning"])
        self.assertTrue(job["runUrl"].endswith("/runs/42"))
        self.assertTrue(self.api.call_args_list[0].args[0].endswith("/commits/codex%2Fsuite"))
        self.assertEqual(self.api.call_args_list[1].kwargs["payload"]["inputs"]["source"], SHA)
        self.assertTrue(self.issue.call_args.args[0]["dispatched"])
        self.assertTrue(all(c.args[0].endswith("/actions/runs/42") for c in self.api.call_args_list[2:]))

    def test_wrong_version(self):
        self.completed()
        self.fetch.return_value = 'window.TOKI_LIVE_STAMP = {"hashFull":"old"};'
        self.assertEqual(self.execute(ship="website")["stage"], "Unconfirmed")

    def test_missing_api_version(self):
        self.completed()
        self.fetch.return_value = '{"ok":true,"sheetsApi":true}'
        self.assertEqual(self.execute(ship="api")["stage"], "Unconfirmed")

    def test_dry_run(self):
        self.completed()
        self.assertEqual(self.execute(dry=True)["stage"], "Complete")
        self.fetch.assert_not_called()

    def test_cancelled_run(self):
        self.completed("cancelled")
        self.assertEqual(self.execute()["stage"], "Stopped")
        self.fetch.assert_not_called()
