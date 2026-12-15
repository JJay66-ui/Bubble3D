// Click-click drawing, like Shapr3D: with Rectangle, Circle or Line you can tap the first point,
// move (the shape follows the Pencil hover or the mouse), then tap the second point.
// Dragging still works too. Esc cancels.
// Load after the drawing tools (viewcube.js, planes.js, snap.js, tiltsketch.js).
(function () {
  const el = renderer.domElement;
  const TOOLS = new Set(["rect", "circle", "line"]);
  const FAKE = 9999;
  // capturing a pointer that the browser no longer tracks would throw; make it harmless
  const cap = Element.prototype.setPointerCapture,
    rel = Element.prototype.releasePointerCapture;
  Element.prototype.setPointerCapture = function (id) {
    try {
      cap.call(this, id);
    } catch (e) {}
  };
  Element.prototype.releasePointerCapture = function (id) {
    try {
      rel.call(this, id);
    } catch (e) {}
  };
  let down = null,
    pend = null,
    swallow = null;
  const send = (type, x, y, kind, buttons) =>
    el.dispatchEvent(new PointerEvent(type, { pointerId: FAKE, pointerType: kind, clientX: x, clientY: y, bubbles: true, cancelable: true, isPrimary: true, button: 0, buttons }));

  addEventListener(
    "pointerdown",
    (e) => {
      if (e.pointerId === FAKE) return;
      if (pend) {
        // second tap: finish the shape here
        if (e.target !== el) return;
        e.stopImmediatePropagation();
        e.preventDefault();
        swallow = e.pointerId;
        return;
      }
      if (!TOOLS.has(tool) || e.target !== el || e.button !== 0 || e.pointerType === "touch") return;
      down = { x: e.clientX, y: e.clientY, t: performance.now(), id: e.pointerId, kind: e.pointerType };
    },
    true
  );
  addEventListener(
    "pointermove",
    (e) => {
      if (e.pointerId === FAKE || !pend || e.pointerType === "touch") return;
      e.stopImmediatePropagation();
      pend.x = e.clientX;
      pend.y = e.clientY;
      send("pointermove", e.clientX, e.clientY, pend.kind, 1);
    },
    true
  );
  addEventListener(
    "pointerup",
    (e) => {
      if (e.pointerId === FAKE) return;
      if (swallow === e.pointerId) {
        swallow = null;
        e.stopImmediatePropagation();
        const p = pend;
        pend = null;
        send("pointermove", e.clientX, e.clientY, p.kind, 1);
        send("pointerup", e.clientX, e.clientY, p.kind, 0);
        return;
      }
      const d = down;
      down = null;
      if (!d || e.pointerId !== d.id || !TOOLS.has(tool)) return;
      const tap = Math.hypot(e.clientX - d.x, e.clientY - d.y) < 5 && performance.now() - d.t < 350;
      if (!tap) return; // a drag drew the shape the normal way
      // a tap: start a click-click shape that follows the cursor until the next tap
      setTimeout(() => {
        if (!TOOLS.has(tool)) return;
        pend = { x: d.x, y: d.y, kind: d.kind === "pen" ? "pen" : "mouse" };
        send("pointerdown", d.x, d.y, pend.kind, 1);
        if (typeof hint !== "undefined" && hint) hint.textContent = "Tap the second point. Esc cancels.";
      }, 0);
    },
    true
  );
  addEventListener("keydown", (e) => {
    if (e.key === "Escape" && pend) {
      send("pointercancel", pend.x, pend.y, pend.kind, 0);
      pend = null;
    }
  });
  (function frame() {
    requestAnimationFrame(frame);
    if (pend && !TOOLS.has(tool)) {
      send("pointercancel", pend.x, pend.y, pend.kind, 0);
      pend = null;
    }
  })();
})();
