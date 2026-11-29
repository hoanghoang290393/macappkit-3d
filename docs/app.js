(function () {
  "use strict";
  const q = document.getElementById("q"), grid = document.getElementById("grid");
  if (q && q.dataset.go) { // model page: search jumps to the catalogue
    q.addEventListener("keydown", e => { if (e.key === "Enter" && q.value.trim()) location.href = q.dataset.go + "?q=" + encodeURIComponent(q.value.trim()) + "#all"; });
  }
  if (grid) {
    let k = "";
    const chips = document.querySelectorAll(".chips button"), empty = document.querySelector(".empty");
    const apply = () => {
      const s = (q.value || "").trim().toLowerCase(); let n = 0;
      grid.querySelectorAll(".card").forEach(c => { const ok = (!k || c.dataset.k === k) && (!s || s.split(/\s+/).every(w => c.dataset.s.includes(w))); c.hidden = !ok; n += ok; });
      empty.hidden = n > 0;
    };
    const pick = key => { k = key; chips.forEach(b => b.classList.toggle("on", b.dataset.k === k)); apply(); };
    chips.forEach(b => b.onclick = () => pick(b.dataset.k));
    q.addEventListener("input", () => { if (q.value && k) pick(""); apply(); if (q.value) document.getElementById("all").scrollIntoView({ block: "start" }); });
    const u = new URLSearchParams(location.search);
    if (u.get("q")) { q.value = u.get("q"); apply(); }
    if (u.get("k")) pick(u.get("k"));
  }
  document.querySelectorAll(".crumb [data-k]").forEach(a => a.href = a.getAttribute("href").replace("#all", "?k=" + a.dataset.k + "#all"));
  const thumbs = document.querySelectorAll(".thumbs button"), panes = document.querySelectorAll(".stage .pane");
  thumbs.forEach((t, i) => t.onclick = () => { thumbs.forEach(x => x.classList.toggle("on", x === t)); panes.forEach((p, j) => p.classList.toggle("on", i === j)); });
})();
