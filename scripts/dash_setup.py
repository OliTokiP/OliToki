"""Native Menu Watch setup. Credentials travel over stdin only."""
import json
import os
import sys
import tempfile
from pathlib import Path

import toki_dash as dash


def setup(body):
    path = dash.HOME / "config.json"
    cfg = json.loads(path.read_text()) if path.exists() else {}
    fields = ("clientId", "restaurantGuid")
    if body["action"] == "read":
        return {**{k: cfg.get(k, "") for k in fields},
                "saved": bool(cfg.get("clientSecret")), "selected": cfg.get("menuGuids", [])}
    for key in fields:
        cfg[key] = body[key].strip()
    if body["clientSecret"].strip():
        cfg["clientSecret"] = body["clientSecret"].strip()
    if not all(cfg.get(k) for k in (*fields, "clientSecret")):
        raise ValueError()
    if body["action"] == "test":
        return {"menus": [{"name": m["name"], "guid": m["guid"]}
                          for m in dash.fetch_menus(cfg)["menus"]]}
    if body["action"] != "save" or not body["selected"]:
        raise ValueError()
    cfg["menuGuids"] = body["selected"]
    path.parent.mkdir(mode=0o700, exist_ok=True)
    path.parent.chmod(0o700)
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False, mode="w") as tmp:
        try:
            json.dump(cfg, tmp)
            tmp.flush()
            os.replace(tmp.name, path)
        finally:
            Path(tmp.name).unlink(missing_ok=True)
    return {}


if __name__ == "__main__":
    try:
        print(json.dumps(setup(json.load(sys.stdin))))
    except Exception:
        sys.exit(1)
