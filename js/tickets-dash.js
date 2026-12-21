(() => {
  const el = id => document.getElementById(id);
  const base = window.tokiListenerPanelUrl();
  let tickets = [], stage = "";
  function open(path) {
    location.assign(base + path);
  }
  el("new").onclick = () => open("new");
  el("closed").onclick = () => open("closed");
  el("listener").onclick = () => open("");
  function render() {
    const list = el("list");
    list.replaceChildren();
    el("filters").replaceChildren();
    const visible = tickets.filter(t => (t.stem+" "+t.surface).toLowerCase().includes(el("search").value.toLowerCase()));
    for (const label of new Set(["", "In queue", "In progress", "Ready for review", ...tickets.map(t=>t.stage)])) {
      const button = document.createElement("button");
      button.textContent = (label || "All") + " · " + visible.filter(t=>!label || t.stage===label).length;
      button.setAttribute("aria-pressed", label===stage);
      button.onclick = () => { stage = label; render(); };
      el("filters").append(button);
    }
    for (const t of visible.filter(t=>!stage || t.stage===stage)) {
      const card = document.createElement("button");
      card.className = "ticket";
      const title = document.createElement("span");
      title.textContent = t.stem.replace(/^\d{4}-\d\d-\d\d /,"");
      const meta = document.createElement("span");
      meta.className = "meta";
      meta.textContent = [t.surface,t.kind,t.need].filter(Boolean).join(" · ");
      const badge = document.createElement("span");
      badge.className = "badge";
      badge.dataset.stage = badge.textContent = t.stage;
      title.append(meta);
      card.append(title,badge);
      card.onclick = () => open((t.stage==="Draft"?"draft/":"ticket/")+encodeURIComponent(t.stem));
      list.append(card);
    }
    if (!list.childElementCount) list.textContent = "No queued tickets here. Open Listener to search the full vault.";
  }
  async function refresh() {
    try {
      const response = await fetch("/api/dash/tickets",{headers:{"X-Toki-Dash":"1"}, cache:"no-store"});
      if (!response.ok) throw Error();
      const state = await response.json();
      el("mode").textContent = state.running ? "● Running" : "Paused";
      tickets = state.tickets;
      render();
    } catch {
      el("mode").textContent = "Unavailable";
      el("filters").replaceChildren();
      el("list").textContent = "Queue unavailable. Open Listener on the local Mac.";
    }
  }
  if (!base) {
    document.querySelector(".actions").hidden = true;
    el("queue").textContent = "Tickets are available on the Mac running Toki-Dash and Listener.";
    return;
  }
  el("search").oninput = render;
  refresh();
  setInterval(() => { if (!document.hidden) refresh(); },30000);
})();
