// Snap: Shapr3D-style locking while you draw. The cursor grabs line ends, midpoints, centers,
// box corners and the origin, and lines up with them (a dashed guide shows it).
// A small marker tells you what it grabbed. Works on the plate and on any sketch plane.
// Load after viewcube.js and planes.js.
(function () {
  const V3 = THREE.Vector3;
  const DRAWING = new Set(["line", "arc", "rect", "circle", "polygon", "ellipse", "spline", "cpoint", "caxis"]);
  const others = (a) => ["x", "y", "z"].filter((k) => k !== a);
  const near = (a, b) => Math.abs(a - b) < 1e-3;

  // ---------- marker overlay ----------
  const NS = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("width", "100%");
  svg.setAttribute("height", "100%");
  svg.style.cssText = "position:fixed;left:0;top:0;width:100%;height:100%;pointer-events:none;z-index:8";
  document.body.appendChild(svg);
  let shownAt = 0,
    lastSvg = "";
  function draw(s) {
    shownAt = performance.now();
    if (s !== lastSvg) svg.innerHTML = lastSvg = s;
  }

  function scr(p) {
    const v = p.clone().project(camera);
    return { x: ((v.x + 1) / 2) * innerWidth, y: ((1 - v.y) / 2) * innerHeight, ok: v.z > -1 && v.z < 1 };
  }

  // Everything on this plane you can snap to.
  function candidates(axis, d) {
    const out = [];
    const onPlane = (P) => (P ? P.axis === axis && near(P.d, d) : axis === "y" && near(d, 0));
    scene.children.forEach((o) => {
      const u = o.userData;
      if (!u || o.visible === false || u._dragging) return;
      if (u.isLine && u.a && u.b && onPlane(u.plane)) {
        const a = new V3().copy(u.a),
          b = new V3().copy(u.b);
        if (!u.plane) a.y = b.y = 0;
        out.push({ p: a, k: "Endpoint" }, { p: b, k: "Endpoint" }, { p: a.clone().lerp(b, 0.5), k: "Midpoint" });
      }
      const c = u.curve;
      if (c && c.c && c.axis === axis && near(c.d, d)) {
        const [A, B] = others(axis),
          q = new V3();
        q[A] = c.c[0];
        q[B] = c.c[1];
        q[axis] = d;
        out.push({ p: q, k: "Center" });
      }
    });
    shapes.forEach((m) => {
      if (m.visible === false || m.userData.screw) return;
      const b = new THREE.Box3().setFromObject(m);
      if (b.isEmpty()) return;
      const hit = near(b.min[axis], d) || near(b.max[axis], d) || (b.max[axis] - b.min[axis] < 0.05 && d >= b.min[axis] - 1e-3 && d <= b.max[axis] + 1e-3);
      if (!hit) return;
      const [A, B] = others(axis);
      const us = [b.min[A], (b.min[A] + b.max[A]) / 2, b.max[A]],
        vs = [b.min[B], (b.min[B] + b.max[B]) / 2, b.max[B]];
      us.forEach((uu, i) =>
        vs.forEach((vv, j) => {
          const q = new V3();
          q[A] = uu;
          q[B] = vv;
          q[axis] = d;
          out.push({ p: q, k: i === 1 && j === 1 ? "Center" : i === 1 || j === 1 ? "Midpoint" : "Corner" });
        })
      );
    });
    const o = new V3();
    o[axis] = d;
    out.push({ p: o, k: "Origin" });
    return out;
  }

  // Snap a point under the cursor on the plane (axis = d). Returns null when nothing is close.
  function snapAt(e, raw, axis, d, anchor) {
    if (!raw) {
      draw("");
      return null;
    }
    const R = e.pointerType === "touch" ? 24 : 14,
      AL = e.pointerType === "touch" ? 12 : 8;
    const mx = e.clientX,
      my = e.clientY;
    const list = candidates(axis, d);
    if (anchor) list.push({ p: anchor.clone(), k: "Start", anchor: true });
    let best = null;
    list.forEach((c) => {
      if (c.anchor) return;
      const s = scr(c.p);
      if (!s.ok) return;
      const dd = Math.hypot(s.x - mx, s.y - my);
      if (dd < R && (!best || dd < best.dd)) best = { dd, c, s };
    });
    if (best) {
      draw(
        '<circle cx="' + best.s.x + '" cy="' + best.s.y + '" r="7" fill="none" stroke="#ffd23f" stroke-width="2.5"/>' +
          '<circle cx="' + best.s.x + '" cy="' + best.s.y + '" r="2.5" fill="#ffd23f"/>' +
          label(best.s, best.c.k)
      );
      return best.c.p.clone();
    }
    // Line up with something (Shapr3D's dashed guides)
    const [A, B] = others(axis);
    const out = raw.clone();
    out[axis] = d;
    let gA = null,
      gB = null;
    list.forEach((c) => {
      [
        [A, "a"],
        [B, "b"]
      ].forEach(([k, w]) => {
        const q = out.clone();
        q[k] = c.p[k];
        const s1 = scr(q),
          s0 = scr(out);
        const dd = Math.hypot(s1.x - s0.x, s1.y - s0.y);
        const cur = w === "a" ? gA : gB;
        if (dd < AL && (!cur || dd < cur.dd)) {
          const g = { dd, k, v: c.p[k], from: c.p };
          if (w === "a") gA = g;
          else gB = g;
        }
      });
    });
    if (!gA && !gB) {
      draw("");
      return null;
    }
    if (gA) out[A] = gA.v;
    else out[A] = Math.round(out[A] * 2) / 2;
    if (gB) out[B] = gB.v;
    else out[B] = Math.round(out[B] * 2) / 2;
    const so = scr(out);
    let s = "";
    [gA, gB].forEach((g) => {
      if (!g) return;
      const f = scr(g.from);
      s += '<line x1="' + f.x + '" y1="' + f.y + '" x2="' + so.x + '" y2="' + so.y + '" stroke="#35d6ff" stroke-width="1.5" stroke-dasharray="5 4"/>';
    });
    s += '<circle cx="' + so.x + '" cy="' + so.y + '" r="4" fill="#35d6ff"/>' + label(so, gA && gB ? "Lined up" : "In line");
    draw(s);
    return out;
  }
  function label(s, t) {
    return (
      '<rect x="' + (s.x + 10) + '" y="' + (s.y - 26) + '" rx="7" width="' + (t.length * 6.6 + 14) + '" height="18" fill="rgba(28,31,38,.92)"/>' +
      '<text x="' + (s.x + 17) + '" y="' + (s.y - 13) + '" fill="#fff" font-size="11" font-family="-apple-system,sans-serif">' + t + "</text>"
    );
  }

  let anchor = null; // where the current stroke started
  addEventListener("pointerdown", () => (anchor = null), true);
  const busy = () => typeof tool !== "undefined" && DRAWING.has(tool);
  window.cadSnapAt = function (e, raw, axis, d, force) {
    if (!busy() && !force) return null;
    const p = snapAt(e, raw, axis, d, e.buttons ? anchor : null);
    if (e.type === "pointerdown") anchor = (p || raw).clone();
    return p;
  };

  // Drawing on the plate goes through groundPoint: snap it too.
  if (typeof groundPoint === "function") {
    const plain = groundPoint;
    const G = new THREE.Plane(new V3(0, 1, 0), 0);
    groundPoint = function (e) {
      const p = plain(e);
      if (!p || !busy() || !e || e.clientX === undefined) return p;
      const raw = raycaster.ray.intersectPlane(G, new V3());
      return window.cadSnapAt(e, raw, "y", 0) || p;
    };
  }

  // Show what it would grab before you press, too.
  renderer.domElement.addEventListener("pointermove", (e) => {
    if (e.buttons || !busy()) return;
    const v = window.cadSketchHost && window.cadSketchHost.view();
    const fp = (window.cadFacePlane && window.cadFacePlane.get()) || (!v && window.cadPlaneUnder && window.cadPlaneUnder(e));
    const axis = fp ? fp.axis : v ? v.axis : "y";
    const d = fp ? fp.d : v ? (v.d !== undefined ? v.d : null) : 0;
    if (d === null) return;
    setRay(e);
    const n = new V3();
    n[axis] = 1;
    const raw = raycaster.ray.intersectPlane(new THREE.Plane(n, -d), new V3());
    snapAt(e, raw, axis, d, null);
  });
  (function frame() {
    requestAnimationFrame(frame);
    if (lastSvg && !busy()) {
      svg.innerHTML = lastSvg = "";
    }
  })();
})();
