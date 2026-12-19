// Apple Pencil mode, the Shapr3D iPad way.
// As soon as the Pencil touches the screen: the Pencil draws and picks, fingers only move the view.
//   one finger drag  = spin (orbit)
//   two fingers      = pinch to zoom, slide to pan
//   two-finger tap   = undo
// In Select, a finger tap still picks things, like in Shapr3D.
// Load right after app.js so it runs before the drawing tools.
(function () {
  // Bigger buttons and boxes on the cards for fingers and the Pencil (iPad)
  const css = document.createElement("style");
  css.textContent =
    "@media (pointer: coarse){.cadcard{font-size:15px!important}.cadcard button,.cadcard select{min-height:40px!important;min-width:44px!important;font-size:15px!important;padding:6px 12px!important}.cadcard input{min-height:40px!important;font-size:17px!important}.cadcard.wide{width:320px!important}}";
  document.head.appendChild(css);
  const el = renderer.domElement;
  let penSeen = false;
  try {
    penSeen = localStorage.getItem("cadPencil") === "1";
  } catch (e) {}
  const fingers = new Map();
  let nav = null,
    tap2 = null,
    tap1 = null;

  function pair() {
    const [a, b] = [...fingers.values()];
    return { cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2, d: Math.hypot(a.x - b.x, a.y - b.y) || 1 };
  }
  function panBy(dx, dy) {
    // move the view target with the fingers, scaled to how far away we are
    const T = window.camTarget;
    if (!T) return;
    const k = (dist * 1.0) / innerHeight;
    const right = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0),
      up = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 1);
    T.addScaledVector(right, -dx * k).addScaledVector(up, dy * k);
    updateCamera();
  }

  addEventListener(
    "pointerdown",
    (e) => {
      if (e.pointerType === "pen" && !penSeen) {
        penSeen = true;
        try {
          localStorage.setItem("cadPencil", "1");
        } catch (err) {}
        if (window.cadToast) window.cadToast("Pencil mode: the Pencil draws, fingers move the view.", true);
      }
      if (e.pointerType !== "touch" || e.target !== el) return;
      // In Select (Pencil or not): a finger drag always spins the view, a quick tap still picks
      const selectTap = tool === "select" || tool === "move" || tool === "rotate";
      if (!penSeen && !selectTap) return; // no Pencil yet: fingers draw like before
      fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (fingers.size === 2) tap2 = { t: performance.now(), moved: false };
      if (selectTap && fingers.size === 1) tap1 = { x: e.clientX, y: e.clientY, t: performance.now(), moved: false };
      e.stopImmediatePropagation();
      e.preventDefault();
      try {
        el.setPointerCapture(e.pointerId);
      } catch (err) {}
      nav = fingers.size >= 2 ? Object.assign({ two: true }, pair()) : { two: false, x: e.clientX, y: e.clientY };
    },
    true
  );
  addEventListener(
    "pointermove",
    (e) => {
      if (e.pointerType !== "touch" || !fingers.has(e.pointerId)) return;
      const f = fingers.get(e.pointerId);
      if (Math.hypot(e.clientX - f.x, e.clientY - f.y) > 6 && tap2) tap2.moved = true;
      if (tap1 && Math.hypot(e.clientX - tap1.x, e.clientY - tap1.y) > 8) tap1.moved = true;
      fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (!nav) return;
      e.stopImmediatePropagation();
      if (nav.two && fingers.size >= 2) {
        const p = pair();
        if (window.cadZoomAbout) window.cadZoomAbout(Math.min(60, Math.max(2, (dist * nav.d) / p.d)), p.cx, p.cy);
        panBy(p.cx - nav.cx, p.cy - nav.cy);
        nav = Object.assign({ two: true }, p);
      } else if (!nav.two) {
        yaw -= (e.clientX - nav.x) * 0.008;
        pitch = Math.min(1.5, Math.max(-1.5, pitch + (e.clientY - nav.y) * 0.008));
        nav.x = e.clientX;
        nav.y = e.clientY;
        updateCamera();
      }
    },
    true
  );
  const up = (e) => {
    if (!fingers.has(e.pointerId)) return;
    fingers.delete(e.pointerId);
    // a quick still tap in Select / Move: pass it on as a normal tap so it picks things
    if (tap1 && fingers.size === 0 && !tap2) {
      const t = tap1;
      tap1 = null;
      if (!t.moved && performance.now() - t.t < 400) {
        e.stopImmediatePropagation();
        nav = null;
        const ev = (type, b) => el.dispatchEvent(new PointerEvent(type, { pointerId: 7777, pointerType: "mouse", clientX: t.x, clientY: t.y, bubbles: true, cancelable: true, isPrimary: true, button: 0, buttons: b }));
        ev("pointerdown", 1);
        ev("pointerup", 0);
        el.dispatchEvent(new MouseEvent("click", { clientX: t.x, clientY: t.y, bubbles: true }));
        return;
      }
    }
    if (fingers.size === 0) tap1 = null;
    if (tap2 && fingers.size === 0) {
      if (!tap2.moved && performance.now() - tap2.t < 300 && typeof undo === "function") {
        undo();
        if (window.cadToast) window.cadToast("Undo (two-finger tap)", true);
      }
      tap2 = null;
    }
    if (nav) e.stopImmediatePropagation();
    if (fingers.size === 0) nav = null;
    else if (fingers.size === 1) {
      const [p] = [...fingers.values()];
      nav = { two: false, x: p.x, y: p.y };
    }
  };
  addEventListener("pointerup", up, true);
  addEventListener("pointercancel", up, true);
  window.cadPencil = { on: () => penSeen, off: () => ((penSeen = false), localStorage.removeItem("cadPencil")) };
})();
