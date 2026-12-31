"""Local Toki-Dash integrations. No credentials or write operations in browser."""
import csv
import fcntl
import hashlib
import os
import tempfile
import uuid
import io
import json
import re
import threading
import time
from pathlib import Path
from urllib.request import Request, urlopen

HOME = Path.home() / ".toki-dash"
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


def notification_inventory(doc, selected):
    """One observation per stable item or option, independent of board labels."""
    from menu_watch import catalog
    items = {}
    for group in catalog(doc, selected):
        for choice in group["choices"]:
            if choice["name"].strip().lower() in ("none", "no protein"):
                continue
            # Sizes are already part of the dish's effective prices.
            if group["title"] in ("Tender Size", "Tofu Wing Size", "Boneless Wings Size"):
                continue
            uid = choice["id"]
            if uid in items:
                continue
            price = choice["price"]
            if choice.get("sizes"):
                price = " / ".join(choice["sizes"])
            elif price is not None:
                prefix = "+" if choice["role"] == "option" else ""
                price = f"{prefix}${price:.2f}"
            items[uid] = dict(name=choice["name"], group=group["title"], price=price)
    return items


def events_since(previous, current, stamp):
    if previous is None:
        return []
    events = []
    for uid, entry in current.items():
        before = previous.get(uid)
        if before and before["price"] == entry["price"]:
            continue
        events.append(dict(entry, source=uid, id=uuid.uuid4().hex, at=stamp, read=False,
                           kind="price" if before else "new",
                           old=before["price"] if before else None))
    return events


class Watch:
    def __init__(self):
        self.lock = threading.Lock()
        self.status = {"message": "Connecting to Toast"}
        self.wake = threading.Event()

    def _file(self, cfg):
        scope = json.dumps([cfg["restaurantGuid"], sorted(cfg["menuGuids"])])
        return HOME / ("watch-" + hashlib.sha256(scope.encode()).hexdigest()[:24] + ".json")

    def _publish(self, state, cfg):
        events = state.get("events", [])
        self.status = dict(events=events, unread=sum(not e["read"] for e in events),
                           checked=state.get("checked"), mac=state.get("mac", bool(cfg.get("notify"))),
                           phone=bool(cfg.get("ntfyTopic")))

    def update(self, action, ids=()):
        """Serialize updates with other local Dash servers sharing this account."""
        with self.lock:
            path = HOME / "config.json"
            if not path.exists():
                self.status = {"message": "Connect Toast in Toki-Dash to start monitoring."}
                return []
            cfg = json.loads(path.read_text())
            target = self._file(cfg)
            with (HOME / "watch.lock").open("a") as guard:
                fcntl.flock(guard, fcntl.LOCK_EX)
                state = json.loads(target.read_text()) if target.exists() else {}
                events = state.setdefault("events", [])
                fresh = []
                if action == "poll":
                    self._publish(state, cfg)
                    current = notification_inventory(fetch_menus(cfg), cfg["menuGuids"])
                    if not current:
                        raise ValueError("Empty menu")
                    stamp = time.time()
                    fresh = events_since(state.get("items"), current, stamp)
                    state.update(checked=stamp, items=current, events=(fresh + events)[:500])
                elif action == "read":
                    for event in events:
                        if event["id"] in ids:
                            event["read"] = True
                elif action in ("mac-on", "mac-off"):
                    state["mac"] = action == "mac-on"
                else:
                    raise ValueError("Unknown action")
                with tempfile.NamedTemporaryFile(dir=HOME, mode="w", delete=False) as tmp:
                    json.dump(state, tmp)
                os.replace(tmp.name, target)
                self._publish(state, cfg)
            return fresh

    def poll(self, backend, notify, port):
        fresh = self.update("poll")
        if not fresh:
            return
        added = sum(event["kind"] == "new" for event in fresh)
        message = f"{added} new items or options · {len(fresh)-added} price changes"
        if self.status.get("mac"):
            notify("Menu Watch", message, open_url=f"http://127.0.0.1:{port}/menu-watch.html#notifications")
        if self.status.get("phone"):
            topic = json.loads((HOME / "config.json").read_text()).get("ntfyTopic", "")
            if not re.fullmatch(r'[A-Za-z0-9_-]{24,64}', topic):
                raise ValueError("Invalid push topic")
            request("https://ntfy.sh/" + topic, message.encode(), {"Title": "Menu Watch"})

    def refresh(self):
        try:
            self.poll(None, self.notify, self.port)
        except Exception as exc:
            self.status = {**self.status, "message":
                f"Check failed ({type(exc).__name__}). Showing the last saved notifications."}
        return self.status

    def start(self, api, notify, port):
        self.notify, self.port = notify, port
        def run():
            while True:
                status = self.refresh()
                self.wake.wait(60 if status.get("message") else 900)
                self.wake.clear()
        threading.Thread(target=run, daemon=True, name="toki-dash").start()


def preview(backend, body):
    rows = csv.DictReader(io.StringIO(body["csv"].lstrip("\ufeff")))
    items = [[r["Item"], [r["Price"]]] for r in rows if r["Item"].strip()]
    if not items:
        raise ValueError("No items")
    return {"changes": compare(index(backend.dashboard_inventory()), items)}


if __name__ == "__main__":
    config = json.loads((HOME / "config.json").read_text())
    for entry in fetch_menus(config)["menus"]:
        print(entry["name"], entry["guid"])
