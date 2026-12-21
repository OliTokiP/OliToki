import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from dash_setup import dash, setup


class SetupTests(unittest.TestCase):
    def test_connection(self):
        with tempfile.TemporaryDirectory() as folder, patch.object(dash, "HOME", Path(folder)):
            path = dash.HOME / "config.json"
            path.write_text(json.dumps(dict(notify=True, clientSecret="fixture")))
            body = dict(action="test", clientId="client", restaurantGuid="restaurant",
                        clientSecret="", selected=[])
            with patch.object(dash, "fetch_menus", return_value={
                    "menus": [dict(name="Lunch", guid="abc", menuGroups=[])]}) as fetch:
                self.assertEqual(setup(body), {"menus": [dict(name="Lunch", guid="abc")]})
                self.assertEqual(fetch.call_args[0][0]["clientSecret"], "fixture")
            body["action"] = "save"
            with self.assertRaises(ValueError):
                setup(body)
            body["selected"] = ["abc"]
            setup(body)
            self.assertEqual(path.stat().st_mode & 0o777, 0o600)
            self.assertTrue(json.loads(path.read_text())["notify"])
            self.assertEqual(setup({"action": "read"}), dict(
                saved=True, selected=["abc"], restaurantGuid="restaurant", clientId="client"))
