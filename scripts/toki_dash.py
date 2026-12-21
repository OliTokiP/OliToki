"""Local Toki-Dash integrations. No credentials or write operations in browser."""
import csv
import io
import json
import re
import threading
import time
from pathlib import Path
from urllib.request import Request, urlopen

HOME = Path.home() / ".toki-dash"
GIDS = ("1058015863", "314919644", "1684494006", "1145721787")
TOAST = "https://ws-api.toasttab.com"


def request(url, data=None, headers=None):
    with urlopen(Request(url, data, headers or {}), timeout=15) as r:
        return json.load(r)


def tickets():
    state = request("http://127.0.0.1:18765/api/state")
    return {"running": state["serve"], "tickets": [
        dict(surface=q["surface"], kind=q["kind"], stem=t["stem"],
             stage=t.get("stage") or "Unstaged", need=t.get("need"))
        for q in state["queues"] for t in q["tickets"]
    ]}


def boards(backend):
    result = []
    for gid in GIDS:
        rows = iter(csv.reader(io.StringIO(backend.csv_for_gid(gid))))
        next(r for r in rows if r and r[0].strip() == "Inventory")
        keys = next(rows)
        if not {"Item", "Include"} <= set(keys) or not any("Price" in k for k in keys):
            raise ValueError("Inventory headers")
        for row in rows:
            item = dict(zip(keys, row))
            if item.get("Include", "").lower().strip() in ("1", "true", "yes") and item.get("Item"):
                result.append([item["Item"], [v for k, v in item.items() if "Price" in k and v]])
    if not result:
        raise ValueError("Empty inventory")
    return result


def fetch_menus(cfg):
    auth = dict(clientId=cfg["clientId"], clientSecret=cfg["clientSecret"],
                userAccessType="TOAST_MACHINE_CLIENT")
    token = request(TOAST + "/authentication/v1/authentication/login",
                    json.dumps(auth).encode(), {"Content-Type": "application/json"})["token"]
    doc = request(TOAST + "/menus/v2/menus", headers={
        "Authorization": "Bearer " + token["accessToken"],
        "Toast-Restaurant-External-ID": cfg["restaurantGuid"]})
    return doc


def online(cfg):
    doc = fetch_menus(cfg)
    if not cfg.get("menuGuids"):
        raise ValueError("Select online menus")
    return extract(doc, cfg["menuGuids"])


def extract(doc, guids):
    result = []
    def walk(parent):
        for item in parent.get("menuItems") or []:
            value = item.get("price")
            result.append([item["name"], [] if value is None else [str(value)]])
        for group in parent.get("menuGroups") or []:
            walk(group)
    found = set()
    for menu in doc["menus"]:
        if menu["guid"] in guids:
            found.add(menu["guid"])
            walk(menu)
    if found != set(guids) or not result:
        raise ValueError("Check menu GUIDs")
    return result


def index(rows):
    out = {}
    for name, prices in rows:
        key = re.sub(r'[^a-z0-9]', '', name.lower().replace('&', 'and'))
        if not key:
            raise ValueError("Missing item")
        values = out.setdefault(key, {"name": name, "prices": []})["prices"]
        for price in prices:
            match = re.search(r'\$(\d+(?:\.\d+)?)|^(\d+(?:\.\d+)?)$', price.strip())
            if match:
                values.append(round(float(match[1] or match[2]) * 100))
        values[:] = sorted(set(values))
    return out


def compare(board, source):
    changes = []
    for key, item in index(source).items():
        previous = board.get(key)
        old = previous["prices"] if previous else []
        new = item["prices"]
        if not previous:
            kind = "New to boards"
        elif not old or not new:
            kind = "Verify price"
        elif old == new:
            continue
        else:
            kind = "Price difference"
        changes.append(dict(name=item["name"], kind=kind, old=old, new=new))
    return sorted(changes, key=lambda x: x["name"])


class Watch:
    def __init__(self):
        self.status = {"message": "Waiting for board data"}

    def poll(self, backend, notify, port):
        cfg_path = HOME / "config.json"
        if not cfg_path.exists():
            self.status = {"message": "Connect Toast or import a menu"}
            return
        cfg = json.loads(cfg_path.read_text())
        changes = compare(index(boards(backend)), online(cfg))
        self.status = dict(changes=changes, checked=time.time(),
                           push=bool(cfg.get("notify") or cfg.get("ntfyTopic")))
        state = HOME / "last.json"
        prior = json.loads(state.read_text()) if state.exists() else []
        count = sum(row not in prior for row in changes)
        if count:
            msg = f"{count} menu differences to review"
            if cfg.get("notify"):
                notify("Toki-Dash", msg, open_url=f"http://localhost:{port}/suite.html#review")
            if cfg.get("ntfyTopic"):
                topic = cfg["ntfyTopic"]
                if not re.fullmatch(r'[A-Za-z0-9_-]{24,64}', topic):
                    raise ValueError("Invalid push topic")
                request("https://ntfy.sh/" + topic, msg.encode(), {"Title": "Toki-Dash"})
        if changes != prior:
            tmp = state.with_suffix(".tmp")
            tmp.write_text(json.dumps(changes))
            tmp.replace(state)

    def start(self, api, notify, port):
        def run():
            while True:
                backend = api.get("backend")
                if backend:
                    try:
                        self.poll(backend, notify, port)
                    except Exception as exc:
                        self.status = {**self.status, "message":
                            f"Check failed ({type(exc).__name__}). Previous results may be stale."}
                time.sleep(3 if not backend else 900 if self.status.get("checked") and not self.status.get("message") else 60)
        threading.Thread(target=run, daemon=True, name="toki-dash").start()


def preview(backend, body):
    rows = csv.DictReader(io.StringIO(body["csv"].lstrip("\ufeff")))
    items = [[r["Item"], [r["Price"]]] for r in rows if r["Item"].strip()]
    if not items:
        raise ValueError("No items")
    return {"changes": compare(index(boards(backend)), items)}


if __name__ == "__main__":
    config = json.loads((HOME / "config.json").read_text())
    for entry in fetch_menus(config)["menus"]:
        print(entry["name"], entry["guid"])
