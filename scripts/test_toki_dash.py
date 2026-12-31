import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

import toki_dash as dash


class DashboardTests(unittest.TestCase):
    def setUp(self):
        self.backend = Mock()
        self.backend.dashboard_inventory.return_value = [["Bowl", ["S $5.00", "L $8.95"]]]
        self.items = [["BOWL", ["5", "8.95"]], ["Tea", ["2.50"]]]

    def test_price_and_missing_item(self):
        rows = dash.index(self.backend.dashboard_inventory())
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
        items = [dict(guid="1",name="Tea",price=2.5)]
        doc = {"menus":[dict(guid="a", name="Food", menuItems=items)]}
        cfg = dict(notify=True, ntfyTopic="x"*30, restaurantGuid="r", menuGuids=["a"])
        with tempfile.TemporaryDirectory() as directory, patch.object(dash, "HOME", Path(directory)), \
                patch.object(dash, "fetch_menus", return_value=doc), patch.object(dash, "request") as push:
            (dash.HOME / "config.json").write_text(json.dumps(cfg))
            watch=dash.Watch()
            watch.poll(self.backend, notify, 8794)
            self.assertEqual(watch.status["unread"],0)
            items[0]["name"]="Iced tea"
            watch.poll(self.backend, notify, 8794)
            notify.assert_not_called()
            items[0]["price"]=3
            items.append(dict(guid="2",name="Coffee",price=4))
            watch.poll(self.backend, notify, 8794)
            self.assertEqual(push.call_count, 1)
            self.assertEqual(notify.call_count, 1)
            self.assertEqual(watch.status["unread"],2)
            price, new = watch.status["events"]
            self.assertEqual((price["old"],price["price"],new["kind"]),("$2.50","$3.00","new"))
            watch.update("read",[price["id"]])
            watch=dash.Watch()
            watch.poll(self.backend, notify, 8794)
            self.assertEqual(watch.status["unread"],1)
            self.assertEqual(push.call_count,1)
            self.backend.dashboard_inventory.assert_not_called()
            with patch.object(dash, "fetch_menus", side_effect=ValueError):
                with self.assertRaises(ValueError):
                    watch.poll(self.backend, notify, 8794)
            self.assertEqual(watch.status["unread"],1)
            watch.update("mac-off")
            items[1]["price"]=4.75
            watch.poll(self.backend, notify, 8794)
            self.assertEqual(push.call_count,2)
            self.assertEqual(notify.call_count,1)
            (dash.HOME / "config.json").write_text(json.dumps(dict(cfg,restaurantGuid="another")))
            watch.poll(self.backend, notify, 8794)
            self.assertEqual(watch.status["unread"],0)


if __name__ == "__main__":
    unittest.main()
