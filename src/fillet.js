// Fillet and Chamfer, the Shapr3D way, on the real CAD engine (OpenCascade).
// Pick Fillet or Chamfer, move over a shape: the edge under the cursor lights up.
// Tap edges to pick them (tap again to drop one). A blue arrow appears: drag it away
// from the edge, or type the size. The rounded / beveled result shows live.
// Enter or tapping empty space finishes; Esc cancels. Works on any edge of any solid.
// Load after extrude.js.
(function () {
  const V3 = THREE.Vector3;
  const el = renderer.domElement;
  const K = () => (window.cadKernelReady ? window.occtKernel : null);
  const toast = (t, ok) => (window.cadToast ? window.cadToast(t, ok) : (hint.textContent = t));
  const toO = (v) => ({ x: v.x, y: -v.z, z: v.y });
  const toA = (p) => new V3(p.x, p.z, -p.y);
  const ON = (t) => t === "fillet" || t === "chamfer";
  const STEP = 0.05; // 0.5 mm

  // ---------- the edges of a shape, as screen-pickable polylines ----------
  const cache = new WeakMap();
  function edgesOf(k, m) {
    const c = cache.get(m);
    if (c && c.matrix.equals(m.matrixWorld)) return c;
    const s = window.cadKit.absSolid(k, m);
    const list = k.getSubShapes(s, "edge").map((e) => {
      const w = k.wireframe(e, 0.004);
      const pts = [];
      for (let i = 0; i + 2 < w.points.length; i += 3) pts.push(new V3(w.points[i], w.points[i + 2], -w.points[i + 1]));
      return { e, pts };
    }).filter((q) => q.pts.length > 1);
    const out = { s, list, matrix: m.matrixWorld.clone() };
    cache.set(m, out);
    return out;
  }
  const scr = (p) => {
    const v = p.clone().project(camera);
    return { x: ((v.x + 1) / 2) * innerWidth, y: ((1 - v.y) / 2) * innerHeight, z: v.z };
  };
  function segDist(px, py, a, b) {
    const dx = b.x - a.x,
      dy = b.y - a.y,
      L = dx * dx + dy * dy;
    const t = L ? Math.max(0, Math.min(1, ((px - a.x) * dx + (py - a.y) * dy) / L)) : 0;
    return Math.hypot(a.x + dx * t - px, a.y + dy * t - py);
  }
  // nearest edge under the cursor on the shape the cursor is over (or near)
  function edgeAt(k, e) {
    setRay(e);
    const list = shapes.filter((s) => s.visible !== false && !s.userData.screw && !s.userData.isLine);
    const hit = raycaster.intersectObjects(list, false).find((h) => h.face);
    const cand = hit ? [hit.object] : list;
    const R = e.pointerType === "touch" ? 22 : 11;
    let best = null;
    cand.forEach((m) => {
      let E;
      try {
        E = edgesOf(k, m);
      } catch (err) {
        return;
      }
      E.list.forEach((q) => {
        const ss = q.pts.map(scr);
        for (let i = 0; i < ss.length - 1; i++) {
          if (ss[i].z > 1 || ss[i + 1].z > 1) continue;
          const d = segDist(e.clientX, e.clientY, ss[i], ss[i + 1]);
          if (d < R && (!best || d < best.d)) best = { d, m, q, E };
        }
      });
    });
    return best;
  }

  // ---------- drawing helpers ----------
  function lineOf(pts, color) {
    const g = new THREE.BufferGeometry().setFromPoints(pts);
    const l = new THREE.Line(g, new THREE.LineBasicMaterial({ color, depthTest: false, transparent: true }));
    l.renderOrder = 21;
    l.raycast = () => {};
    return l;
  }
  const hov = new THREE.Group();
  const picked = new THREE.Group();
  scene.add(hov, picked);
  const arrow = new THREE.Group();
  const amat = new THREE.MeshBasicMaterial({ color: 0x3b8bff, depthTest: false, transparent: true, toneMapped: false });
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 1.3, 12), amat);
  shaft.position.y = 0.65;
  const headM = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.34, 24), amat);
  headM.position.y = 1.47;
  const fgrab = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 1.8, 8), new THREE.MeshBasicMaterial({ visible: false }));
  fgrab.position.y = 0.9;
  arrow.add(shaft, headM, fgrab);
  shaft.renderOrder = headM.renderOrder = 22;
  arrow.visible = false;
  scene.add(arrow);

  const box = document.createElement("div");
  box.style.cssText =
    "position:fixed;z-index:33;display:none;align-items:center;gap:6px;padding:5px 8px;border-radius:12px;background:rgba(28,31,38,.95);border:1px solid rgba(47,140,255,.7);color:#fff;font:12px -apple-system,sans-serif;transform:translate(14px,-50%)";
  const lab = document.createElement("span");
  const inp = document.createElement("input");
  inp.inputMode = "decimal";
  inp.style.cssText = "width:64px;padding:4px 6px;border-radius:8px;border:1px solid rgba(255,255,255,.25);background:#14171d;color:#fff;font-size:14px;text-align:center";
  const unitL = document.createElement("span");
  const warn = document.createElement("span");
  warn.style.cssText = "color:#ff8a80";
  // Chamfer type: Equal distance, or Two distances (second box), like Shapr3D
  const d2 = document.createElement("input");
  d2.inputMode = "decimal";
  d2.placeholder = "same";
  d2.title = "Second distance (leave blank for equal)";
  d2.style.cssText = "width:54px;padding:4px 6px;border-radius:8px;border:1px solid rgba(255,255,255,.25);background:#14171d;color:#fff;font-size:13px;text-align:center";
  const d2L = document.createElement("span");
  d2L.textContent = "2nd";
  box.append(lab, inp, unitL, d2L, d2, warn);
  ["pointerdown", "click", "keyup"].forEach((ev) => d2.addEventListener(ev, (e) => e.stopPropagation()));
  d2.addEventListener("input", () => {
    if (!S) return;
    const v = parseFloat(d2.value);
    S.r2 = isNaN(v) || v <= 0 ? 0 : toScene(v);
    want = true;
  });
  d2.addEventListener("keydown", (e) => {
    e.stopPropagation();
    if (e.key === "Enter") commit();
    else if (e.key === "Escape") close();
  });
  box.className = "cadcard";
  document.body.appendChild(box);
  ["pointerdown", "click", "keyup"].forEach((ev) => inp.addEventListener(ev, (e) => e.stopPropagation()));

  // ---------- session ----------
  let S = null,
    want = false,
    drag = null;
  function clearPicked() {
    while (picked.children.length) picked.remove(picked.children[0]);
  }
  function close(keepShape) {
    if (S && S.prev) scene.remove(S.prev);
    if (S && !keepShape) S.m.visible = true;
    S = null;
    clearPicked();
    arrow.visible = false;
    box.style.display = "none";
  }
  function placeArrow() {
    const q = S.sel[0].q,
      mid = q.pts[Math.floor(q.pts.length / 2)].clone();
    const tan = q.pts[q.pts.length - 1].clone().sub(q.pts[0]).normalize();
    const ctr = new THREE.Box3().setFromObject(S.m).getCenter(new V3());
    let out = mid.clone().sub(ctr);
    out.addScaledVector(tan, -out.dot(tan));
    if (out.lengthSq() < 1e-8) out.set(0, 1, 0);
    out.normalize();
    S.mid = mid;
    S.dir = out;
    arrow.quaternion.setFromUnitVectors(new V3(0, 1, 0), out);
    arrow.scale.setScalar(Math.max(0.5, camera.position.distanceTo(mid) / 16));
    arrow.position.copy(mid).addScaledVector(out, S.r);
    arrow.visible = true;
    box.style.display = "flex";
  }
  function setR(r, fromBox) {
    S.r = Math.max(0, Math.round(r / STEP) * STEP);
    if (fromBox) S.r = Math.max(0, r);
    arrow.position.copy(S.mid).addScaledVector(S.dir, S.r);
    unitL.textContent = UNITS[unitIndex].name;
    if (!fromBox) inp.value = Math.round(toDisplay(S.r) * 100) / 100;
    want = true;
  }
  function build(k) {
    const edges = S.sel.map((x) => x.q.e);
    const dist = S.r2 ? { distance1: S.r, distance2: S.r2 } : S.r;
    const rad = S.r2 ? { start: S.r, end: S.r2 } : S.r; // variable radius: start -> end along the edge
    const r = S.kind === "fillet" ? k.fillet(S.s, edges, rad) : k.chamfer(S.s, edges, dist);
    if (!r || !(k.getVolume(r) > 1e-7)) throw new Error("no result");
    return r;
  }
  function refresh() {
    want = false;
    const k = K();
    if (!S || !k) return;
    if (S.prev) scene.remove(S.prev), (S.prev = null);
    if (S.r < 1e-4) {
      S.m.visible = true;
      warn.textContent = "";
      return;
    }
    try {
      const col = S.m.material && S.m.material.color ? S.m.material.color.getHex() : 0xb4b9c2;
      S.prev = window.cadMeshFromSolid(k, build(k), col);
      S.prev.raycast = () => {};
      S.prev.children.forEach((c) => (c.raycast = () => {}));
      scene.add(S.prev);
      S.m.visible = false;
      warn.textContent = "";
    } catch (e) {
      S.m.visible = true;
      warn.textContent = "too big";
    }
  }
  function commit() {
    const k = K();
    if (!S || !k) return close();
    if (S.r < 1e-4) return close();
    let res;
    try {
      res = build(k);
    } catch (e) {
      toast((S.kind === "fillet" ? "Fillet" : "Chamfer") + " is too big for these edges. Try a smaller size.");
      return;
    }
    const m = S.m,
      kind = S.kind,
      r = S.r;
    const col = m.material && m.material.color ? m.material.color.getHex() : 0xb4b9c2;
    const nm = window.cadMeshFromSolid(k, res, col);
    nm.userData.name = m.userData.name;
    close(true);
    m.visible = true;
    perform({
      redo() {
        removeFromScene(m);
        addToScene(nm);
      },
      undo() {
        removeFromScene(nm);
        addToScene(m);
      }
    });
    toast((kind === "fillet" ? "Fillet " : "Chamfer ") + fmt(r) + ".", true);
  }
  function toggle(b) {
    if (S && S.m !== b.m) {
      if (S.r > 1e-4) commit();
      else close();
    }
    if (!S) {
      S = { m: b.m, s: b.E.s, sel: [], r: 0, kind: tool };
      lab.textContent = tool === "fillet" ? "Radius" : "Distance";
      d2.value = "";
      d2L.textContent = tool === "chamfer" ? "2nd" : "End";
      d2.title = tool === "chamfer" ? "Second distance (leave blank for equal)" : "End radius (leave blank for the same all along)";
      S.r2 = 0;
    }
    const i = S.sel.findIndex((x) => x.q === b.q);
    if (i >= 0) S.sel.splice(i, 1);
    else S.sel.push({ q: b.q });
    clearPicked();
    S.sel.forEach((x) => picked.add(lineOf(x.q.pts, 0x2f8cff)));
    if (!S.sel.length) return close();
    placeArrow();
    setR(S.r);
    hint.textContent = S.sel.length + " edge" + (S.sel.length > 1 ? "s" : "") + " picked. Drag the arrow or type a size. Tap more edges to add them.";
    setTimeout(() => {
      inp.focus();
      inp.select();
    }, 0);
  }

  // ---------- input ----------
  function along(e) {
    setRay(e);
    const r = raycaster.ray,
      w = S.mid.clone().sub(r.origin);
    const b = S.dir.dot(r.direction),
      den = 1 - b * b;
    if (den < 1e-6) return null;
    return (b * r.direction.dot(w) - S.dir.dot(w)) / den;
  }
  addEventListener(
    "pointerdown",
    (e) => {
      if (!ON(tool) || e.target !== el || e.button !== 0) return;
      const k = K();
      if (!k) return;
      e.stopImmediatePropagation();
      e.preventDefault();
      setRay(e);
      if (S && raycaster.intersectObject(arrow, true)[0]) {
        const a = along(e);
        if (a !== null) drag = { id: e.pointerId, a0: a, r0: S.r };
        return;
      }
      const b = edgeAt(k, e);
      if (b) return toggle(b);
      if (S) commit();
    },
    true
  );
  addEventListener(
    "pointermove",
    (e) => {
      if (!ON(tool)) return;
      if (drag && S && e.pointerId === drag.id) {
        const a = along(e);
        if (a !== null) setR(drag.r0 + a - drag.a0);
        e.stopImmediatePropagation();
        return;
      }
      if (e.buttons || e.target !== el) return;
      const k = K();
      while (hov.children.length) hov.remove(hov.children[0]);
      if (!k) return;
      const b = edgeAt(k, e);
      if (b && !(S && S.sel.some((x) => x.q === b.q))) hov.add(lineOf(b.q.pts, 0xffd23f));
    },
    true
  );
  addEventListener(
    "pointerup",
    (e) => {
      if (drag && e.pointerId === drag.id) {
        drag = null;
        e.stopImmediatePropagation();
        inp.focus();
        inp.select();
      }
    },
    true
  );
  inp.addEventListener("input", () => {
    const v = parseFloat(inp.value);
    if (S && !isNaN(v)) setR(toScene(v), true);
  });
  inp.addEventListener("keydown", (e) => {
    e.stopPropagation();
    if (e.key === "Enter") commit();
    else if (e.key === "Escape") close();
  });
  addEventListener("keydown", (e) => {
    if (!S) return;
    if (e.key === "Escape") close();
    else if (e.key === "Enter") commit();
  });

  (function frame() {
    requestAnimationFrame(frame);
    if (!ON(tool)) {
      if (S) close();
      if (hov.children.length) while (hov.children.length) hov.remove(hov.children[0]);
      return;
    }
    if (S && S.kind !== tool) close();
    if (want) refresh();
    if (S && arrow.visible) {
      const v = arrow.position.clone().addScaledVector(S.dir, 1.6 * arrow.scale.x).project(camera);
      box.style.left = ((v.x + 1) / 2) * innerWidth + "px";
      box.style.top = ((1 - v.y) / 2) * innerHeight + "px";
    }
  })();
  window.cadFillet = { state: () => S };
})();
