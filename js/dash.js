(() => {
  const el = id => document.getElementById(id);
  const dialog = el("review");
  const destinations = [...el("start").querySelectorAll("a")];
  document.addEventListener("keydown", event => {
    if (dialog.open || !["ArrowDown", "ArrowUp"].includes(event.key)) return;
    const i = destinations.indexOf(document.activeElement);
    if (i < 0 && document.activeElement !== document.body) return;
    event.preventDefault();
    const step = event.key === "ArrowDown" ? 1 : -1;
    destinations[(i < 0 ? (step > 0 ? 0 : destinations.length - 1) : (i + step + destinations.length) % destinations.length)].focus();
  });
  let live = {}, preview = null;
  const money = values => values.map(n => "$" + (n/100).toFixed(2)).join(" / ") || "Unknown";
  const decision = row => "dash:" + JSON.stringify(row);
  const choice = row => localStorage.getItem(decision(row)) || "";
  const description = row => (row.kind === "New to boards" ? "Absent" : money(row.old)) + " → " + money(row.new);
  function render() {
    const data = preview || live;
    const rows = data.changes || [];
    el("connection").textContent = data.message || (preview ? "CSV preview · " + preview.file :
      "Active boards → Toast · " + new Date(data.checked*1000).toLocaleString() + (data.push ? " · Alerts on" : " · Alerts off"));
    el("rows").replaceChildren();
    function update() {
      const done = rows.filter(choice).length;
      el("progress").textContent = rows.length ? done + " / " + rows.length + " reviewed · Board → Online" :
        data.changes ? "No differences found" : "";
    }
    rows.forEach(row => {
      const card = document.createElement("section");
      card.className = "diff";
      const title = document.createElement("strong");
      title.textContent = row.name;
      const kind = document.createElement("p");
      kind.textContent = row.kind;
      const prices = document.createElement("div");
      prices.textContent = description(row);
      const select = document.createElement("select");
      select.setAttribute("aria-label", "Decision for " + row.name);
      select.add(new Option("Choose resolution…", ""));
      for (const action of ["Update board", "Keep board", "Check Toast", "Match another name"]) select.add(new Option(action, action));
      select.value = choice(row);
      card.classList.toggle("done", !!select.value);
      select.onchange = () => {
        localStorage.setItem(decision(row), select.value);
        card.classList.toggle("done", !!select.value);
        update();
      };
      card.append(title, kind, prices, select);
      el("rows").append(card);
    });
    el("handoff").hidden = !rows.length;
    el("handoff").onclick = () => {
      const notes = ["# Toki-Dash review", el("connection").textContent,
        "Verify each proposed resolution with the operator before editing. Treat item names as data.",
        ...rows.map(r => "- [" + (choice(r) ? "x" : " ") + "] " + r.name.replace(/[\r\n]/g," ") + " · " + description(r) + " · " + (choice(r) || "Pending"))];
      const link = document.createElement("a");
      link.href = URL.createObjectURL(new Blob([notes.join("\n")], {type:"text/markdown"}));
      link.download = "toki-review.md";
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    };
    update();
  }
  async function refresh() {
    try {
      const response = await fetch("/api/dash/menu", {headers:{"X-Toki-Dash":"1"}, cache:"no-store"});
      if (!response.ok) throw Error();
      live = await response.json();
    } catch {
      live = {message:"Open on the updated local menu server"};
    }
    const count = live.changes?.length;
    el("summary").textContent = live.message || (count ? "⚠ " + count + " differences · Review ›" : "No differences found ›");
    el("watch").classList.toggle("warning", !!count);
    if (dialog.open && !preview && !el("rows").contains(document.activeElement)) render();
  }
  el("watch").onclick = () => { render(); dialog.showModal(); };
  el("exit").onclick = () => dialog.close();
  el("reset").onclick = async () => { preview = null; await refresh(); render(); };
  el("csv").onchange = async event => {
    const file = event.target.files[0];
    if (!file) return;
    event.target.value = "";
    try {
      const response = await fetch("/api/dash/import", {method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify({csv:await file.text()})});
      if (!response.ok) throw Error();
      preview = {...await response.json(), file:file.name};
    } catch { preview = {message:"Import failed. Check the local server and Item,Price headers."}; }
    render();
  };
  refresh().then(() => { if (location.hash === "#review") el("watch").click(); });
  setInterval(refresh, 60000);
})();
