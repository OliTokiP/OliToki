"""No live repository, credentials or GitHub access required."""
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import toki_git_commit as helper


class CommitHelper(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        base = Path(temp.name)
        self.root = base / "work"
        self.remote = base / "remote.git"
        for args in [["init", "--bare", str(self.remote)], ["init", str(base / "primary")]]:
            subprocess.run(["git", *args], check=True, capture_output=True)
        with patch.object(helper, "ROOT", base / "primary"):
            helper.run_git(["commit", "--allow-empty", "-m", "base"])
            helper.run_git(["worktree", "add", "-b", "codex/test", str(self.root)])
        root = patch.object(helper, "ROOT", self.root)
        root.start()
        self.addCleanup(root.stop)
        helper.run_git(["remote", "add", "origin", str(self.remote)])

    def test_sources_and_verified_push(self):
        sources = ["mac/Manager.swift", "manager-model.html", "assets/dash-icon.png",
                   "scripts/new.py", "Start Toki-Dash.command"]
        for path in sources + ["secrets/key.json", ".env", "large.png"]:
            file = self.root / path
            file.parent.mkdir(exist_ok=True)
            file.write_text("sample")
        self.assertTrue((self.root / ".git").is_file())
        self.assertEqual(helper.stage_plan()[0], sorted(sources))
        self.assertNotIn("secrets/key.json", helper.stage_plan(True)[0])
        self.assertTrue(helper.git_commit("test"))
        self.assertEqual(helper.run_git(["ls-files"]).stdout.splitlines(), sorted(sources))
        with patch.object(helper, "assert_olitoki_origin"):
            self.assertIn("Verified origin/codex/test", helper.git_push())
        self.assertEqual(helper.run_git(["ls-remote", "origin", "refs/heads/main"]).stdout, "")

    def test_staged_secret_blocks_commit(self):
        (self.root / ".env").write_text("fake")
        helper.run_git(["add", ".env"])
        with self.assertRaises(RuntimeError):
            helper.git_commit("blocked", full=True)

    def test_unapproved_destination(self):
        with self.assertRaises(RuntimeError):
            helper.git_push()

    def test_full_worktree_command_stamps_and_leaves_clean_tree(self):
        (self.root / "js").mkdir()
        (self.root / "js" / "app.js").write_text("test")
        cwd = Path.cwd()
        try:
            with patch.object(helper, "assert_olitoki_origin"), patch.object(
                sys, "argv", ["toki_git_commit", "--no-ui", "-m", "example"]
            ):
                self.assertEqual(helper.main(), 0)
        finally:
            os.chdir(cwd)
        self.assertFalse(helper.git_is_dirty())
        parent = helper.run_git(["rev-parse", "HEAD^"]).stdout.strip()
        self.assertIn(parent, (self.root / "js/build-info.js").read_text())
        self.assertEqual(helper.run_git(["ls-remote", "origin", "refs/heads/codex/test"]).stdout.split()[0],
                         helper.git_head_full())

    def test_publish_branch_blocked(self):
        helper.run_git(["checkout", "-b", "restaurant"])
        with patch.object(helper, "assert_olitoki_origin"), self.assertRaisesRegex(RuntimeError, "Deployer"):
            helper.git_push()
