// Distance between two lines, like Shapr3D: tap one line, then another. A bar at the bottom
// shows the distance between them; type a number and the second line moves to that exact distance.
// ✕ or Enter closes it (one undo step). Load after app.js.
(function () {
  const V3 = THREE.Vector3;
  const bar = document.createElement("div");
  bar.className = "cadcard";
  bar.style.cssText = "position:fixed;left:50%;bottom:44px;transform:translateX(-50%);z-index:33;display:none;align-items:center;gap:8px;padding:7px 10px;font:13px -apple-system,sans-serif";
  const lab = document.createElement("span");
  lab.textContent = "Distance";
  lab.style.fontWeight = "600";
  const inp = document.createElement("input");
  inp.inputMode = "decimal";
  inp.style.cssText = "width:80px;padding:5px 7px;font-size:15px;text-align:center";
  const unitL = document.createElement("span");
  const xB = document.createElement("button");
  xB.textContent = "✕";
  xB.style.cssText = "width:30px;height:30px;border:none;border-radius:9px;background:rgba(255,255,255,.1);color:#fff;font-size:14px";
  bar.append(lab, inp, unitL, xB);
  document.body.appendChild(bar);
  [inp, xB].forEach((x) => ["pointerdown", "click", "keyup"].forEach((ev) => x.addEventListener(ev, (e) => e.stopPropagation())));
  // a dashed guide between the two lines
  const guide = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineDashedMaterial({ color: 0x3b8bff, dashSize: 0.15, gapSize: 0.1, depthTest: false, toneMapped: false }));
  guide.renderOrder = 25;
  guide.visible = false;
  guide.raycast = () => {};
  scene.add(guide);

  let prev = null,
    prevAt = 0,
    lastSel = null,
    G = null; // {A, B, a0, b0, dir}

  function closest(A, B) {
    // closest points between segments A (p1-q1) and B (p2-q2)
    const p1 = A.userData.a, q1 = A.userData.b, p2 = B.userData.a, q2 = B.userData.b;
    const d1 = q1.clone().sub(p1), d2 = q2.clone().sub(p2), r = p1.clone().sub(p2);
    const a = d1.dot(d1), e = d2.dot(d2), f = d2.dot(r);
    let s, t;
    const c = d1.dot(r), b = d1.dot(d2), den = a * e - b * b;
    s = den > 1e-9 ? Math.min(1, Math.max(0, (b * f - c * e) / den)) : 0;
    t = (b * s + f) / e;
    if (t < 0) { t = 0; s = Math.min(1, Math.max(0, -c / a)); }
    else if (t > 1) { t = 1; s = Math.min(1, Math.max(0, (b - c) / a)); }
    const P = p1.clone().addScaledVector(d1, s), Q = p2.clone().addScaledVector(d2, t);
    // parallel lines: measure straight across (perpendicular), not end to end
    const u = d1.clone().normalize(), w = d2.clone().normalize();
    if (Math.abs(u.dot(w)) > 0.9999) {
      const off = p2.clone().sub(p1);
      const perp = off.sub(u.clone().multiplyScalar(off.dot(u)));
      return { P: p1.clone(), Q: p1.clone().add(perp), d: perp.length() };
    }
    return { P, Q, d: P.distanceTo(Q) };
  }
  function show() {
    const c = closest(G.A, G.B);
    inp.value = Math.round(toDisplay(c.d) * 100) / 100;
    unitL.textContent = UNITS[unitIndex].name;
    guide.geometry.dispose();
    guide.geometry = new THREE.BufferGeometry().setFromPoints([c.P, c.Q]);
    guide.computeLineDistances();
    guide.visible = true;
    bar.style.display = "flex";
  }
  function open(A, B) {
    close();
    const c = closest(A, B);
    G = { A, B, a0: B.userData.a.clone(), b0: B.userData.b.clone(), dir: c.d > 1e-6 ? c.Q.clone().sub(c.P).normalize() : null, d0: c.d };
    show();
    hint.textContent = "Distance between the two lines. Type a number to set it exactly.";
  }
  function close() {
    if (!G) return;
    const g = G;
    G = null;
    bar.style.display = "none";
    guide.visible = false;
    const a1 = g.B.userData.a.clone(), b1 = g.B.userData.b.clone();
    if (a1.distanceToSquared(g.a0) > 1e-12 || b1.distanceToSquared(g.b0) > 1e-12)
      perform({
        redo() { setLineEnds(g.B, a1, b1); },
        undo() { setLineEnds(g.B, g.a0, g.b0); }
      });
  }
  inp.addEventListener("input", () => {
    if (!G || !G.dir) return;
    const v = parseFloat(inp.value);
    if (!(v >= 0)) return;
    const move = G.dir.clone().multiplyScalar(toScene(v) - G.d0);
    setLineEnds(G.B, G.a0.clone().add(move), G.b0.clone().add(move));
    const c = closest(G.A, G.B);
    guide.geometry.dispose();
    guide.geometry = new THREE.BufferGeometry().setFromPoints([c.P, c.Q]);
    guide.computeLineDistances();
  });
  inp.addEventListener("keydown", (e) => {
    e.stopPropagation();
    if (e.key === "Enter" || e.key === "Escape") close();
  });
  xB.onclick = close;

  // watch which line is picked: two different lines in a row = measure between them
  (function frame() {
    requestAnimationFrame(frame);
    const cur = typeof selLine !== "undefined" ? selLine : null;
    if (cur !== lastSel) {
      if (cur && prev && prev !== cur && prev.parent && performance.now() - prevAt < 15000 && tool === "select") open(prev, cur);
      if (cur) {
        prev = cur;
        prevAt = performance.now();
      }
      lastSel = cur;
    }
    if (G && (!G.A.parent || !G.B.parent || tool !== "select")) close();
  })();
})();

// Extra buttons on the picked-line card: remove the extra piece that sticks out (Trim), or delete the line.
(function () {
  const lp = document.getElementById("linepanel");
  const cons = document.getElementById("cons");
  if (!lp || !cons) return;
  const mk = (txt, fn) => {
    const b = document.createElement("button");
    b.textContent = txt;
    b.onclick = (e) => {
      e.stopPropagation();
      fn();
    };
    cons.appendChild(b);
    return b;
  };
  mk("Trim extra piece", () => {
    chooseTool("trim");
    hint.textContent = "Tap the piece that sticks out past the corner to remove it.";
  });
  mk("Delete line", () => {
    const l = typeof selLine !== "undefined" ? selLine : null;
    if (!l) return;
    perform({
      redo() {
        removeFromScene(l);
      },
      undo() {
        addToScene(l);
      }
    });
  });
})();
