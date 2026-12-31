"""Workbook selection and cache behavior. All Google calls are simulated."""
import threading
import unittest
from concurrent.futures import ThreadPoolExecutor
from unittest.mock import MagicMock, Mock, patch

import toki_server as server


LIVE = "r" * 40
BETA = "b" * 40
ALPHA = "a" * 40


class WorkbookTests(unittest.TestCase):
    def setUp(self):
        server._flush_data_caches()
        self.addCleanup(server._flush_data_caches)
        b = self.backend = object.__new__(server.SheetsBackend)
        b.sheet_id = LIVE
        b.fallback_sheet_id = ALPHA
        b._api_lock = threading.Lock()
        b.sheets = MagicMock()
        b.drive = None
        self.settings = {"sheetId": LIVE, "catalog": [
            {"name": "Restaurant", "sheetId": LIVE},
            {"name": "Beta", "url": f"https://docs.google.com/spreadsheets/d/{BETA}/edit"},
        ]}
        b.refresh_settings = Mock(return_value=self.settings)
        self.api = b.sheets.spreadsheets()
        self.values = self.api.values()
        self.titles = {1: "Chef's specials", 2: "Sides"}
        self.api.get.side_effect = self.metadata
        self.values.batchGet.side_effect = self.batch
        self.values.get.side_effect = lambda **kw: self.reply(values=[[kw["spreadsheetId"]]])

    @staticmethod
    def reply(**data):
        result = Mock()
        result.execute.return_value = data
        return result

    def metadata(self, **kw):
        return self.reply(sheets=[{"properties": dict(sheetId=g, title=t)}
                                  for g, t in self.titles.items()])

    def batch(self, **kw):
        return self.reply(valueRanges=[{"values": [[kw["spreadsheetId"], r]]} for r in kw["ranges"]])

    def test_same_gid_across_books_and_both_read_paths(self):
        b = self.backend
        self.assertEqual(b.csv_for_gid_one("1", sheet_id=BETA), BETA + "\n")
        self.assertEqual(self.values.get.call_args.kwargs["range"], "'Chef''s specials'")
        self.assertIn(LIVE, b.csv_for_gid(1))
        self.assertIn(BETA, b.csv_for_gid(2, sheet_id=BETA))
        self.assertIn(LIVE, b.csv_for_gid_one(2))
        self.assertEqual(b.sheet_id, LIVE)
        self.assertEqual(self.values.get.call_count, 1)
        self.assertEqual(self.api.get.call_count, 2)

    def test_wrong_source_never_falls_back_to_live(self):
        for sid in ("invalid", "x" * 40):
            with self.assertRaises(ValueError):
                self.backend.csv_for_gid(1, sheet_id=sid)
            with self.assertRaises(ValueError):
                self.backend.write_style({"theme": "Test"}, sid)
        self.api.get.assert_not_called()
        self.values.batchUpdate.assert_not_called()

    def test_parallel_refresh_and_partial_cache(self):
        self.backend.csv_for_gid_one(1, force=True)
        barrier = threading.Barrier(8)

        def load(i):
            barrier.wait(timeout=5)
            return self.backend.csv_for_gid(i % 2 + 1, force=True)

        with ThreadPoolExecutor(max_workers=8) as pool:
            results = list(pool.map(load, range(8)))
        self.assertTrue(all(LIVE in text for text in results))
        self.values.batchGet.assert_called_once()
        self.assertEqual(len(self.values.batchGet.call_args.kwargs["ranges"]), 2)
        self.api.get.assert_called_once()

    def test_write_expires_only_edited_workbook(self):
        b = self.backend
        b.csv_for_gid(1)
        b.csv_for_gid(1, sheet_id=BETA)
        self.values.batchUpdate.return_value.execute.side_effect = TimeoutError()
        with self.assertRaises(TimeoutError):
            b._write_values(BETA, [{"range": "Sides!B2", "values": [["12"]]}])
        b.csv_for_gid(1)
        self.assertEqual(self.values.batchGet.call_count, 2)
        b.csv_for_gid(1, sheet_id=BETA)
        self.assertEqual(self.values.batchGet.call_count, 3)

    def test_old_inflight_response_cannot_refill_invalidated_cache(self):
        old = server._workbook(LIVE)
        self.values.batchGet.side_effect = lambda **kw: (
            server._flush_data_caches(LIVE) or self.batch(**kw))
        old.warm(self.backend)
        self.assertTrue(old.tabs)
        self.assertFalse(server._workbook(LIVE).tabs)

    def test_partial_batch_does_not_replace_known_good_rows(self):
        b = self.backend
        original = b.csv_for_gid(1)
        self.values.batchGet.side_effect = lambda **kw: self.reply(valueRanges=[{"values": [["bad"]]}])
        with patch.object(server, "CSV_FORCE_COALESCE_S", 0), self.assertRaises(ValueError):
            b.csv_for_gid(1, force=True)
        self.assertEqual(b.csv_for_gid(1), original)

    def test_validation_rules_belong_to_selected_workbook(self):
        def get(**kw):
            self.assertEqual(kw["spreadsheetId"], BETA)
            if "ranges" not in kw:
                return self.metadata(**kw)
            rows = [{"values": [{"formattedValue": "Settings"}]},
                    {"values": [{"formattedValue": "BG Scroll Speed"}]},
                    {"values": [{"dataValidation": {"condition": {
                        "type": "NUMBER_BETWEEN", "values": [{"userEnteredValue": "5"}]}}}]}]
            return self.reply(sheets=[{"data": [{"rowData": rows}]}])
        self.api.get.side_effect = get
        result = self.backend.validations_for_settings_row(1, sheet_id=BETA)
        self.assertEqual(result["sheetId"], BETA)
        self.assertEqual(result["fields"]["BG Scroll Speed"]["values"], ["5"])
        self.assertEqual(self.backend.sheet_id, LIVE)

    def test_dashboard_uses_one_workbook_and_shared_inventory_layout(self):
        self.titles = {int(m["gid"]): m["id"] for m in server.ITEM_MENUS}
        def batch(**kw):
            self.settings["sheetId"] = BETA
            self.assertEqual(kw["spreadsheetId"], LIVE)
            return self.reply(valueRanges=[{"values": [
                ["Inventory"], ["Item", "Item Price", "Include"],
                [name, "$5", "yes"], ["Hidden", "$3", "no"], ["Settings"],
                ["Skip", "$7", "yes"]]} for name in kw["ranges"]])
        self.values.batchGet.side_effect = batch
        rows = self.backend.dashboard_inventory()
        self.assertEqual([r[0] for r in rows], ["'board1'", "'board2'", "'board3'", "'drinks'"])
        self.backend.refresh_settings.assert_called_once()
        self.assertIn(BETA, self.backend.csv_for_gid_one("1058015863"))

    def test_repeated_tab_lookup_refreshes_renamed_target_for_writes(self):
        self.assertEqual(self.backend.title_for_gid("2"), "Sides")
        self.titles[2] = "Updated sides"
        self.assertEqual(self.backend._tab_title_for_gid(LIVE, "2"), "Updated sides")
