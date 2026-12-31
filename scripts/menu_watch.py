"""Read-only projection for the local Menu Watch editor."""
import csv
import io
import json
from pathlib import Path

import toki_dash


def catalog(doc, selected):
    """Resolve this response's references. Only durable IDs cross into drafts."""
    groups = doc.get("modifierGroupReferences") or {}
    options = doc.get("modifierOptionReferences") or {}
    sections = {}
    found = set()

    def section(key, title, path):
        block = sections.setdefault(key, dict(title=title, paths=[], choices=[]))
        if path not in block["paths"]:
            block["paths"].append(path)
        return block

    def choice(block, ids, obj, role, price, **extra):
        uid = json.dumps(ids, separators=(",", ":"))
        if not any(x["id"] == uid for x in block["choices"]):
            block["choices"].append(dict(id=uid, name=obj["name"], role=role, price=price, **extra))

    def sizes(item):
        # Only confirmed additive, single-choice sizes. Other groups need review.
        for ref in item.get("modifierGroupReferences") or []:
            group = groups[str(ref)]
            if (group["name"] not in ("Tender Size", "Tofu Wing Size", "Boneless Wings Size")
                    or group.get("minSelections") != 1 or group.get("maxSelections") != 1
                    or item.get("price") is None):
                continue
            result = {}
            for r in group.get("modifierOptionReferences") or []:
                opt = options[str(r)]
                label = opt["name"].split()[0]
                if label not in ("Small", "Medium", "Large") or opt.get("price") is None:
                    return []
                result[label[0]] = item["price"] + opt["price"]
            return [f"{k} ${result[k]:.2f}" for k in "SML" if k in result]
        return []

    def modifiers(parent, path, stack):
        for ref in parent.get("modifierGroupReferences") or []:
            group = groups[str(ref)]
            gid = group["guid"]
            if gid in stack:
                continue
            title = group["name"]
            # A drink's selling price includes its parent. Other choices
            # retain the option amount, even if also sold as a main dish.
            drink = title in ("Canned Soda", "Asian / Other Drinks")
            key = (gid, parent["guid"] if drink else None)
            block = section(key, title, path)
            for r in group.get("modifierOptionReferences") or []:
                opt = options[str(r)]
                price = opt.get("price")
                if drink:
                    base = parent.get("price")
                    price = None if base is None or price is None else round(base + price, 2)
                choice(block, [*key, opt["guid"]], opt, "total" if drink else "option", price)
                modifiers(opt, path + " / " + opt["name"], stack | {gid})

    def visit(node, path):
        for item in node.get("menuItems") or []:
            block = section(("items", node["guid"]), node["name"] + " · Items", path)
            choice(block, ["item", item["guid"]], item, "base", item.get("price"),
                   description=item.get("description") or "", sizes=sizes(item))
            modifiers(item, path + " / " + item["name"], set())
        for group in node.get("menuGroups") or []:
            visit(group, path + " / " + group["name"])

    for menu in doc["menus"]:
        if menu["guid"] in selected:
            found.add(menu["guid"])
            visit(menu, menu["name"])
    if found != set(selected) or not sections:
        raise ValueError("Selected Toast menus unavailable")
    return list(sections.values())


def snapshot(backend, menus):
    cfg = json.loads((toki_dash.HOME / "config.json").read_text())
    selected = cfg["menuGuids"]
    sections = catalog(toki_dash.fetch_menus(cfg), selected)
    book = backend._read_book()
    tabs = {}
    with book.lock:
        for menu in menus:
            rows = list(csv.reader(io.StringIO(book.csv(backend, menu["gid"]))))
            _, start, headers = backend._inventory_layout(rows)
            if menu["kind"] == "box" and headers[:6] != [
                    "Item", "Item Subtitle", "Item Price", "New", "Image", "Include"]:
                raise ValueError("Unexpected box columns")
            if menu["kind"] == "board" and headers[:9] != [
                    "Item", "Price 1", "Price 2", "Price 3", "Subtitle", "Description",
                    "New", "Image", "Include"]:
                raise ValueError("Unexpected board columns")
            folder = Path(__file__).resolve().parents[1] / menu["folder"]
            images = sorted(p.name for p in folder.glob("*")
                            if p.suffix.lower() in (".jpg", ".jpeg", ".png", ".webp", ".menuimg")
                            and not p.stem.endswith("-sm")
                            and not (p.suffix.lower()==".webp" and p.with_suffix(".menuimg").is_dir()))
            tabs[menu["id"]] = dict(gid=menu["gid"], rows=rows, start=start, images=images, folder=menu["folder"])
        rows = list(csv.reader(io.StringIO(book.csv(backend, "149404218"))))
        start = next(i+1 for i, row in enumerate(rows) if row[2:3] == ["Announcement Text"])
        tabs["announcements"] = dict(gid="149404218", rows=rows, start=start)
    return dict(sections=sections, tabs=tabs,
                scope=[book.sid, cfg["restaurantGuid"], sorted(selected)])
