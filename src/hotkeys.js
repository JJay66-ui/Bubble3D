// Shapr3D keyboard shortcuts (checked in the real app):
// L line, A arc, I spline, R rectangle, C circle, G polygon, T trim,
// E extrude, F fillet, H shell, V revolve, W sweep, M move, S scale,
// Ctrl+U union, Ctrl+B subtract, Ctrl+I intersect. Esc goes back to Select.
(function () {
  const KEY = { l: "line", a: "arc", i: "spline", r: "rect", c: "circle", g: "polygon", t: "trim", e: "extrude", f: "fillet", h: "shell", v: "revolve", w: "sweep", m: "move", s: "scale" };
  const CTRL = { u: "union", b: "subtract", i: "intersect" };
  const typing = (e) => /INPUT|SELECT|TEXTAREA/.test((e.target && e.target.tagName) || "") || (e.target && e.target.isContentEditable);
  addEventListener("keydown", (e) => {
    if (typing(e) || e.altKey || e.repeat) return;
    const k = e.key.toLowerCase();
    let t = null;
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey) t = CTRL[k];
    else if (!e.ctrlKey && !e.metaKey && !e.shiftKey) t = KEY[k];
    if (!t || typeof chooseTool !== "function") return;
    if (window.cadExtrude && window.cadExtrude.state()) return; // typing a distance
    e.preventDefault();
    chooseTool(t);
    if (typeof hint !== "undefined" && hint) hint.textContent = (t[0].toUpperCase() + t.slice(1)) + " (" + (e.ctrlKey || e.metaKey ? "Ctrl+" : "") + k.toUpperCase() + ")";
  });
})();
