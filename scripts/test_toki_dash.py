import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

import toki_dash as dash


class DashboardTests(unittest.TestCase):
    def setUp(self):
        self.backend = Mock()
        self.backend.csv_for_gid.return_value = (
            "Inventory\nItem,Price 1,Price 2,Include\n"
            "Bowl,S $5.00,L $8.95,1\nTea,$1,,0\n")
        self.items = [["BOWL", ["5", "8.95"]], ["Tea", ["2.50"]]]

    def test_price_and_missing_item(self):
        rows = dash.index(dash.boards(self.backend))
        self.assertEqual(dash.compare(rows, self.items), [
            dict(name="Tea", old=[], new=[250], kind="New to boards")])
        change = dash.preview(self.backend, {"csv": "Item,Price\nBowl,$9.50"})["changes"][0]
        self.assertEqual((change["old"], change["new"]), ([500, 895], [950]))

    def test_nested_menu_selection(self):
        doc = {"menus": [{"guid": "online", "menuGroups": [{"menuGroups": [
            {"menuItems": [{"name": "Tea", "price": 2.5}]}]}]}]}
        self.assertEqual(dash.extract(doc, ["online"]), [["Tea", ["2.5"]]])
        with self.assertRaises(ValueError):
            dash.extract(doc, ["missing"])

    def test_alerts(self):
        notify = Mock()
        with tempfile.TemporaryDirectory() as directory, patch.object(dash, "HOME", Path(directory)), \
                patch.object(dash, "online", return_value=self.items), patch.object(dash, "request") as push:
            (dash.HOME / "config.json").write_text(json.dumps({"notify": True, "ntfyTopic": "x"*30}))
            for _ in range(2):
                dash.Watch().poll(self.backend, notify, 8794)
            self.assertEqual(push.call_count, 1)
            self.assertEqual(notify.call_count, 1)
            self.items[1][1] = ["3.50"]
            dash.Watch().poll(self.backend, notify, 8794)
            self.assertEqual(push.call_count, 2)


if __name__ == "__main__":
    unittest.main()
