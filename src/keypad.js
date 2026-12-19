// Number entry like Shapr3D: type math and units into any size box ("10+5", "2*3", "1in", "2cm").
// On iPad (finger / Pencil) a keypad pops up instead of the iPad keyboard, with + − × ÷, brackets and units.
// Every key updates the shape live; ✓ finishes (same as Enter).
(function () {
  const MM = { mm: 1, cm: 10, m: 1000, in: 25.4, '"': 25.4 };
  // turn "10+2cm" into a number in the current display unit
  function calc(str) {
    if (str == null) return null;
    let s = String(str).trim().toLowerCase().replace(/×/g, "*").replace(/÷/g, "/").replace(/−/g, "-").replace(/,/g, ".");
    if (!s) return null;
    s = s.replace(/(\d*\.?\d+)\s*(mm|cm|m|in|")/g, (all, n, u) => "(" + n + "*" + toDisplay(MM[u] / 10) + ")");
    s = s.replace(/°/g, "");
    if (!/^[0-9.+\-*/() ]+$/.test(s)) return null;
    try {
      const v = Function('"use strict";return (' + s + ")")();
      return typeof v === "number" && isFinite(v) ? Math.round(v * 1e6) / 1e6 : null;
    } catch (e) {
      return null;
    }
  }
  window.cadCalc = calc;
  const isNum = (el) => el && el.tagName === "INPUT" && el.inputMode === "decimal";
  const plain = (v) => /^-?\d*\.?\d+$/.test(String(v).trim());

  // Keyboard: Enter on a box holding math works it out first
  document.addEventListener(
    "keydown",
    (e) => {
      if (e.key !== "Enter" || !isNum(e.target) || plain(e.target.value)) return;
      const v = calc(e.target.value);
      if (v === null) return;
      e.target.value = v;
      e.target.dispatchEvent(new Event("input"));
    },
    true
  );

  // ---------- iPad keypad ----------
  const coarse = () => matchMedia("(pointer: coarse)").matches;
  const pad = document.createElement("div");
  pad.className = "cadcard";
  pad.style.cssText =
    "position:fixed;z-index:40;display:none;flex-direction:column;gap:6px;padding:8px;border-radius:14px;background:rgba(28,31,38,.97);border:1px solid rgba(255,255,255,.18);box-shadow:0 10px 30px rgba(0,0,0,.45);color:#fff;font:16px -apple-system,sans-serif;touch-action:none";
  const disp = document.createElement("div");
  disp.style.cssText = "padding:8px 10px;border-radius:9px;background:#14171d;min-height:22px;text-align:right;font-size:18px";
  const grid = document.createElement("div");
  grid.style.cssText = "display:grid;grid-template-columns:repeat(5,52px);gap:6px";
  const KEYS = ["7", "8", "9", "÷", "⌫", "4", "5", "6", "×", "C", "1", "2", "3", "−", "(", "0", ".", "±", "+", ")", "mm", "cm", "in", "°", "✓"];
  let target = null,
    expr = "",
    writing = false;
  // typing on a keyboard shows in the calculator too; Enter / Esc closes it
  document.addEventListener("input", (e) => {
    if (writing || !target || e.target !== target) return;
    expr = target.value;
    disp.textContent = expr || "0";
  });
  document.addEventListener("keydown", (e) => {
    if (target && e.target === target && (e.key === "Enter" || e.key === "Escape" || e.key === "Tab")) setTimeout(close, 0);
  }, true);
  KEYS.forEach((k) => {
    const b = document.createElement("button");
    b.textContent = k;
    b.style.cssText =
      "height:48px;border:none;border-radius:10px;font-size:18px;color:#fff;background:" + (k === "✓" ? "#2f8cff" : /[0-9.]/.test(k) ? "rgba(255,255,255,.16)" : "rgba(255,255,255,.08)");
    b.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      e.stopPropagation();
      press(k);
    });
    grid.appendChild(b);
  });
  pad.append(disp, grid);
  document.body.appendChild(pad);
  function show() {
    disp.textContent = expr || "0";
    const v = calc(expr);
    disp.style.color = expr && v === null ? "#ff8a80" : "#fff";
    if (v !== null && target) {
      writing = true;
      target.value = v;
      target.dispatchEvent(new Event("input"));
      writing = false;
    }
  }
  function press(k) {
    if (!target) return;
    if (k === "✓") {
      const t = target;
      close();
      t.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
      return;
    }
    if (k === "⌫") expr = expr.slice(0, -1);
    else if (k === "C") expr = "";
    else if (k === "±") expr = expr.startsWith("-") ? expr.slice(1) : "-" + expr;
    else expr += k;
    show();
  }
  function open(inp, keepKeyboard) {
    target = inp;
    if (!keepKeyboard) inp.readOnly = true; // keep the iPad keyboard away (a computer keeps typing)
    expr = "";
    disp.textContent = inp.value || "0";
    pad.style.display = "flex";
    if (keepKeyboard) setTimeout(() => (inp.focus(), inp.select()), 0);
    const r = inp.getBoundingClientRect(),
      w = 5 * 52 + 4 * 6 + 16,
      h = 5 * 54 + 60;
    let x = r.left,
      y = r.bottom + 8;
    if (y + h > innerHeight) y = Math.max(8, r.top - h - 8);
    if (x + w > innerWidth) x = innerWidth - w - 8;
    pad.style.left = Math.max(8, x) + "px";
    pad.style.top = y + "px";
  }
  function close() {
    if (target) target.readOnly = false;
    target = null;
    pad.style.display = "none";
  }
  document.addEventListener(
    "pointerdown",
    (e) => {
      if (pad.contains(e.target)) return;
      if (isNum(e.target)) {
        if (e.pointerType !== "mouse" || coarse()) e.preventDefault();
        open(e.target, e.pointerType === "mouse" && !coarse());
        return;
      }
      if (target) close();
    },
    true
  );
    // on iPad, a box the app focuses by itself stays quiet (no iPad keyboard); tap it for the keypad
  document.addEventListener("focusin", (e) => {
    if (!coarse() || !isNum(e.target) || target === e.target) return;
    if (e.target.dataset.autopad) open(e.target); // boxes you tapped to edit (dimension numbers) get the keypad
    else e.target.readOnly = true;
  });
  window.cadKeypad = { close, open: (i) => open(i) };
})();
