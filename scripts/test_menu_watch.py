import unittest

from menu_watch import catalog


class MenuWatchTests(unittest.TestCase):
    def setUp(self):
        self.doc = {
            "menus": [
                dict(guid="other", name="Hidden", menuItems=[dict(name="Ignore")]),
                dict(guid="main", name="Food", menuGroups=[
                    dict(guid="group", name="Beverages", menuItems=[
                        dict(guid="drink", name="Canned Soda", price=1.95, modifierGroupReferences=[3])])])],
            "modifierGroupReferences": {
                "3": dict(guid="soda", name="Canned Soda", modifierOptionReferences=[4]),
                "5": dict(guid="side", name="Extras", modifierOptionReferences=[6])},
            "modifierOptionReferences": {
                "4": dict(guid="cola", name="Cola", price=0, modifierGroupReferences=[5]),
                "6": dict(guid="ice", name="Ice", price=0.25, modifierGroupReferences=[3])}}

    def test_only_selected_reachable_choices_and_cycle_guard(self):
        rows = catalog(self.doc, ["main"])
        self.assertEqual([r["title"] for r in rows], ["Beverages · Items", "Canned Soda", "Extras"])
        self.assertEqual(rows[1]["choices"][0]["price"], 1.95)
        self.assertEqual(rows[2]["choices"][0]["role"], "option")
        self.assertEqual(rows[2]["paths"], ["Food / Beverages / Canned Soda / Cola"])

    def test_renumbered_references_and_renamed_options(self):
        first = catalog(self.doc, ["main"])[1]["choices"][0]
        self.doc["modifierGroupReferences"]["3"]["modifierOptionReferences"] = [42]
        option = self.doc["modifierOptionReferences"].pop("4")
        self.doc["modifierOptionReferences"]["42"] = dict(option, name="Cola Classic", price=None)
        second = catalog(self.doc, ["main"])[1]["choices"][0]
        self.assertEqual(first["id"], second["id"])
        self.assertIsNone(second["price"])

    def test_invalid_menu_selection(self):
        with self.assertRaises(ValueError):
            catalog(self.doc, ["main", "missing"])

    def test_only_verified_additive_size_groups_produce_prices(self):
        group = self.doc["modifierGroupReferences"]["3"]
        group.update(name="Tender Size", minSelections=1, maxSelections=1, modifierOptionReferences=[4, 6])
        self.doc["modifierOptionReferences"]["4"].update(name="Small (4 pc.)")
        self.doc["modifierOptionReferences"]["6"].update(name="Large", price=5.5)
        self.assertEqual(catalog(self.doc, ["main"])[0]["choices"][0]["sizes"], ["S $1.95", "L $7.45"])
        group.update(maxSelections=2)
        self.assertEqual(catalog(self.doc, ["main"])[0]["choices"][0]["sizes"], [])

    def test_local_upload(self):
        import base64, io, tempfile
        from pathlib import Path
        from unittest.mock import patch
        import toki_server as server
        from PIL import Image

        def photo(size):
            data = io.BytesIO()
            Image.new("RGBA",size,(12,42,110,200)).save(data,"PNG")
            return "data:image/png;base64," + base64.b64encode(data.getvalue()).decode()
        body = dict(name="../Item", menu="board1", display=photo((1500,1000)),
                    source=photo((350,400)), x=25, y=-7, scale=92)
        with tempfile.TemporaryDirectory() as tmp, patch.object(server,"ROOT",Path(tmp)):
            with self.assertRaises(ValueError):
                server._save_watch_image(dict(body,menu="../outside"))
            with self.assertRaises(ValueError):
                server._save_watch_image(dict(body,display=body["source"]))
            for menu in server.ITEM_MENUS:
                result=server._save_watch_image(dict(body,menu=menu["id"]))
                path=Path(tmp)/result["path"]
                self.assertEqual(path.parent.parent,Path(tmp)/menu["folder"])
                self.assertTrue((path.parent/"Source.webp").is_file())
                self.assertIn("X_1: 25",(path.parent/"config.txt").read_text())
                with Image.open(path) as display:
                    self.assertEqual(display.size,(1500,1000))
                self.assertTrue((path.parent.with_suffix(".webp")).is_file())
            a=server._save_watch_image(body)
            b=server._save_watch_image(body)
            self.assertNotEqual(a["filename"],b["filename"])
