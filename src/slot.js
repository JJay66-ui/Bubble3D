// Slot (center to center), like Shapr3D's Sketch > Slot.
// Press (or tap) the first center, drag or move to the second center, then move to set the width
// and tap to finish. Works on the plate and on any flat face (tilted too). Then Extrude it.
// Load after extrude.js (uses its exact-solid helper).
(function () {
  const V3 = THREE.Vector3;
  const el = renderer.domElement;
  const K = () => (window.cadKernelReady ? window.occtKernel : null);
  const toO = (v) => ({ x: v.x, y: -v.z, z: v.y });
  const r2 = (v) => Math.round(v * 20) / 20;
  let S = null; // {n,o,a,b,w,stage}
  const line = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0xffd23f, depthTest: false }));
  line.renderOrder = 22;
  line.raycast = () => {};
  line.visible = false;
  scene.add(line);

  function planeAt(e) {
    setRay(e);
    const list = shapes.filter((s) => s.visible !== false && !s.userData.screw && !s.userData.isLine);
    const h = raycaster.intersectObjects(list, false).find((q) => q.face);
    if (h) {
      const n = h.face.normal.clone().transformDirection(h.object.matrixWorld).normalize();
      if (n.dot(raycaster.ray.direction) > 0) n.negate();
      return { n, o: h.point.clone() };
    }
    const g = raycaster.ray.intersectPlane(new THREE.Plane(new V3(0, 1, 0), 0), new V3());
    return g ? { n: new V3(0, 1, 0), o: g } : null;
  }
  function onPlane(e) {
    setRay(e);
    const t = raycaster.ray.intersectPlane(new THREE.Plane().setFromNormalAndCoplanarPoint(S.n, S.o), new V3());
    if (!t) return null;
    // snap to 0.5 mm in the plane
    const d = t.clone().sub(S.o);
    const u = Math.abs(S.n.y) > 0.99 ? new V3(1, 0, 0) : new V3(0, 1, 0).cross(S.n).normalize();
    const v = S.n.clone().cross(u).normalize();
    return S.o.clone().addScaledVector(u, r2(d.dot(u))).addScaledVector(v, r2(d.dot(v)));
  }
  function outline(a, b, w) {
    const ax = b.clone().sub(a);
    const L = ax.length();
    if (L < 1e-6) return null;
    const u = ax.normalize(),
      side = S.n.clone().cross(u).normalize(),
      r = w / 2,
      pts = [];
    for (let i = 0; i <= 24; i++) {
      const t = -Math.PI / 2 + (i / 24) * Math.PI;
      pts.push(b.clone().addScaledVector(u, Math.cos(t) * r).addScaledVector(side, Math.sin(t) * r));
    }
    for (let i = 0; i <= 24; i++) {
      const t = Math.PI / 2 + (i / 24) * Math.PI;
      pts.push(a.clone().addScaledVector(u, Math.cos(t) * r).addScaledVector(side, Math.sin(t) * r));
    }
    pts.push(pts[0].clone());
    return { pts, u, side, r };
  }
  function preview() {
    let pts;
    if (S.stage === 1) pts = [S.a, S.b];
    else {
      const o = outline(S.a, S.b, S.w);
      pts = o ? o.pts : [S.a, S.b];
    }
    line.geometry.dispose();
    line.geometry = new THREE.BufferGeometry().setFromPoints(pts);
    line.visible = true;
    showMeasure("Length: " + fmt(S.a.distanceTo(S.b)) + (S.stage === 2 ? "   Width: " + fmt(S.w) : ""));
  }
  function build() {
    const k = K(),
      o = outline(S.a, S.b, S.w);
    if (!k || !o || S.w < 0.05) return;
    const P = (p) => toO(p);
    const a1 = S.a.clone().addScaledVector(o.side, o.r),
      a2 = S.a.clone().addScaledVector(o.side, -o.r),
      b1 = S.b.clone().addScaledVector(o.side, o.r),
      b2 = S.b.clone().addScaledVector(o.side, -o.r);
    const bm = S.b.clone().addScaledVector(o.u, o.r),
      am = S.a.clone().addScaledVector(o.u, -o.r);
    try {
      const wire = k.makeWire([k.makeLineEdge(P(a2), P(b2)), k.makeArcEdge(P(b2), P(bm), P(b1)), k.makeLineEdge(P(b1), P(a1)), k.makeArcEdge(P(a1), P(am), P(a2))]);
      const face = k.makeFace(wire);
      const sheet = k.extrude(face, ...Object.values(toO(S.n.clone().multiplyScalar(0.02))));
      const m = window.cadMeshFromSolid(k, sheet, 0xffd23f);
      m.userData.sheet = true;
      perform({
        redo() {
          addToScene(m);
        },
        undo() {
          removeFromScene(m);
        }
      });
      hint.textContent = "Slot drawn. Use Extrude to pull it out or cut it in.";
    } catch (e) {
      if (window.cadToast) window.cadToast("Couldn't make that slot: " + (e.message || e), false);
    }
  }
  function end() {
    S = null;
    line.visible = false;
    hideMeasure();
  }

  addEventListener(
    "pointerdown",
    (e) => {
      if (tool !== "slot" || e.target !== el || e.button !== 0) return;
      if (e.pointerType === "touch" && window.cadPencil && window.cadPencil.on()) return; // fingers move the view
      e.stopImmediatePropagation();
      e.preventDefault();
      if (!S) {
        const p = planeAt(e);
        if (!p) return;
        S = { n: p.n, o: p.o, stage: 1, w: 1, id: e.pointerId };
        S.a = onPlane(e);
        S.b = S.a.clone();
        S.downAt = performance.now();
        return;
      }
      if (S.stage === 1) {
        S.b = onPlane(e) || S.b;
        S.stage = 2;
        return;
      }
      if (S.stage === 2) {
        build();
        end();
      }
    },
    true
  );
  addEventListener(
    "pointermove",
    (e) => {
      if (!S || tool !== "slot") return;
      const p = onPlane(e);
      if (!p) return;
      if (S.stage === 1) S.b = p;
      else {
        const o = outline(S.a, S.b, 1);
        if (o) S.w = Math.max(0.1, r2(2 * Math.abs(p.clone().sub(S.a).dot(o.side))));
      }
      preview();
      e.stopImmediatePropagation();
    },
    true
  );
  addEventListener(
    "pointerup",
    (e) => {
      if (!S || tool !== "slot" || e.target !== el) return;
      e.stopImmediatePropagation();
      // a drag set both centers: go straight to width
      if (S.stage === 1 && S.a.distanceTo(S.b) > 0.1 && performance.now() - S.downAt > 120) S.stage = 2;
    },
    true
  );
  addEventListener("keydown", (e) => {
    if (e.key === "Escape" && S) end();
  });
  (function frame() {
    requestAnimationFrame(frame);
    if (S && tool !== "slot") end();
  })();
})();
