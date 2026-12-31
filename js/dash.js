(() => {
  const el = id => document.getElementById(id);
  const destinations = [...el("start").querySelectorAll("a")];
  document.addEventListener("keydown", event => {
    if (!["ArrowDown", "ArrowUp"].includes(event.key)) return;
    const i = destinations.indexOf(document.activeElement);
    if (i < 0 && document.activeElement !== document.body) return;
    event.preventDefault();
    const step = event.key === "ArrowDown" ? 1 : -1;
    destinations[(i < 0 ? (step > 0 ? 0 : destinations.length - 1) : (i + step + destinations.length) % destinations.length)].focus();
  });
  async function refresh() {
    try {
      const response = await fetch("/api/dash/menu", {headers:{"X-Toki-Dash":"1"},cache:"no-store"});
      if (!response.ok) throw Error();
      const {unread,message} = await response.json();
      el("summary").textContent = unread ? unread+" unread · Notifications ›" :
        message || "Build & preview ›";
      el("watch").classList.toggle("warning", !!unread);
    } catch {
      el("summary").textContent = "Open in local Dash";
    }
  }
  el("watch").onclick = () => location.assign("menu-watch.html" + (el("watch").classList.contains("warning") ? "#notifications" : ""));
  if (location.hash==="#review") location.replace("menu-watch.html#notifications");
  refresh();
  setInterval(refresh,60000);
})();
