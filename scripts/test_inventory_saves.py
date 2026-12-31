"""Exercise the real inventory writer with an in-memory Sheets service."""
import json
import threading
import unittest
from unittest.mock import MagicMock

import toki_server as server


class InventorySaves(unittest.TestCase):
    def setUp(self):
        self.backend = object.__new__(server.SheetsBackend)
        self.backend.resolve_catalog_sheet_id = lambda _: ("fake", "test")
        self.backend._tab_title_for_gid = lambda *_: "Board 1"
        self.backend._api_lock = threading.Lock()
        self.backend.sheets = MagicMock()
        self.api = self.backend.sheets.spreadsheets().values()
        self.headers = ["Item", "Price 1", "Price 2", "Price 3", "Subtitle",
                        "Description", "New", "Image", "Include", "Computed"]
        self.row = ["A", "$12", "", "", "", "Original", "FALSE", "A.jpg", "TRUE", "$24"]
        self.rows = [["Inventory"], self.headers, self.row]
        self.body = dict(menu="board1", item="A", price1="$13", row=3,
                         snapshot=json.dumps([self.headers, self.row]))
        self.api.get.return_value.execute.return_value = {"values": self.rows}

    def test_stale_or_invalid_never_appends_or_writes(self):
        for row, snapshot in [(3, None), (2, self.body["snapshot"]),
                              (30, self.body["snapshot"]), ("bad", self.body["snapshot"])]:
            with self.assertRaises(ValueError):
                self.backend.write_item(dict(self.body, row=row, snapshot=snapshot))
        for column, value in [(0, "B"), (1, "$16"), (7, "Other.jpg")]:
            prior = self.row[column]
            self.row[column] = value
            with self.assertRaisesRegex(ValueError, "Reload"):
                self.backend.write_item(self.body)
            self.row[column] = prior
        self.api.batchUpdate.assert_not_called()
        self.api.update.assert_not_called()
        self.api.append.assert_not_called()

    def test_price_only_preserves_formula_flags_and_photo(self):
        saved = self.row.copy()
        saved[1] = "$13"
        self.api.get.return_value.execute.side_effect = [{"values": self.rows}, {"values": [saved]}]
        self.api.batchUpdate.return_value.execute.return_value = {"totalUpdatedCells": 1}
        result = self.backend.write_item(dict(self.body, include="yes", isNew="no"))
        self.assertEqual(self.api.batchUpdate.call_args.kwargs["body"]["data"],
                         [{"range": "'Board 1'!B3", "values": [["$13"]]}])
        self.assertEqual(json.loads(result["snapshot"]), [self.headers, saved])

    def test_rename_and_readback(self):
        saved = ["Renamed"] + self.row[1:]
        self.api.get.return_value.execute.side_effect = [{"values": self.rows}, {"values": [saved]}]
        self.api.batchUpdate.return_value.execute.return_value = {"totalUpdatedCells": 1}
        self.backend.write_item(dict(self.body, item="Renamed", price1="$12"))
        self.assertEqual(self.api.batchUpdate.call_args.kwargs["body"]["data"],
                         [{"range": "'Board 1'!A3", "values": [["Renamed"]]}])

    def test_append_returns_snapshot(self):
        self.api.append.return_value.execute.return_value = {"updates": {"updatedRange": "Sheet!A4:I4"}}
        self.api.get.return_value.execute.side_effect = [{"values": self.rows}, {"values": [["B"]]}]
        result = self.backend.write_item({"menu": "board1", "item": "B"})
        self.assertEqual(result["row"], 4)
        self.assertEqual(json.loads(result["snapshot"])[1], ["B"])

    def test_uncertain_append_is_not_replayed(self):
        def timeout():
            self.assertTrue(server._SHEETS_NO_RETRY.on)
            raise TimeoutError()
        self.api.append.return_value.execute.side_effect = timeout
        before = server._workbook("fake")
        with self.assertRaisesRegex(ValueError, "Reload"):
            self.backend.write_item({"menu": "board1", "item": "B"})
        self.api.append.assert_called_once()
        self.assertFalse(server._SHEETS_NO_RETRY.on)
        self.assertIsNot(server._workbook("fake"), before)

    def test_board_rejects_stale_removal(self):
        self.backend._settings_layout = lambda _: (0, 1, {})
        self.row[0] = "B"
        with self.assertRaisesRegex(ValueError, "Reload"):
            self.backend.write_board({"gid": "1", "items": [], "pruneItems": True,
                                      "expectedInventory": [self.body]})
        self.api.batchUpdate.assert_not_called()
