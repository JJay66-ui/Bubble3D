// Sketch on tilted faces (Shapr3D lets you sketch on any flat face, at any angle).
// With Square or Circle, press on a flat face that is tilted and drag: the shape is drawn
// right on that face, then Extrude it like any other sketch (pull out to join, push in to cut).
// Faces that point straight up/down/front/back/sideways keep using the normal sketch tools.
// Load after extrude.js and planes.js.
(function () {
  const V3 = THREE.Vector3;
  const el = renderer.domElement;
  const K = () => (window.cadKernelReady ? window.occtKernel : null);
  const toO = (v) => ({ x: v.x, y: -v.z, z: v.y });
  const TOOLS = new Set(["rect", "circle"]);
  const r2 = (v) => Math.round(v * 20) / 20; // 0.5 mm steps
  let sk = null;
  const prev = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0xffd23f, depthTest: false }));
  prev.renderOrder = 22;
  prev.raycast = () => {};
  prev.visible = false;
  scene.add(prev);

  function tilted(e) {
    setRay(e);
    const list = shapes.filter((s) => s.visible !== false && !s.userData.screw && !s.userData.isLine);
    const h = raycaster.intersectObjects(list, false).find((q) => q.face);
    if (!h) return null;
    const n = h.face.normal.clone().transformDirection(h.object.matrixWorld).normalize();
    if (["x", "y", "z"].some((a) => Math.abs(n[a]) > 0.995)) return null; // straight faces: normal tools
    if (n.dot(raycaster.ray.direction) > 0) n.negate();
    // a frame on the face: u level (horizontal if possible), v up the slope
    let u = new V3(0, 1, 0).cross(n);
    if (u.lengthSq() < 1e-6) u = new V3(1, 0, 0).cross(n);
    u.normalize();
    const v = n.clone().cross(u).normalize();
    return { h, n, u, v, o: h.point.clone() };
  }
  function onPlane(e) {
    setRay(e);
    const t = raycaster.ray.intersectPlane(new THREE.Plane().setFromNormalAndCoplanarPoint(sk.n, sk.o), new V3());
    if (!t) return null;
    const d = t.sub(sk.o);
    return [r2(d.dot(sk.u)), r2(d.dot(sk.v))];
  }
  const at = (uv) => sk.o.clone().addScaledVector(sk.u, uv[0]).addScaledVector(sk.v, uv[1]);
  function outline(a, b) {
    if (sk.tool === "circle") {
      const r = Math.hypot(b[0] - a[0], b[1] - a[1]),
        pts = [];
      for (let i = 0; i <= 64; i++) pts.push(at([a[0] + Math.cos((i / 64) * Math.PI * 2) * r, a[1] + Math.sin((i / 64) * Math.PI * 2) * r]));
      return { pts, r };
    }
    const c = [a, [b[0], a[1]], b, [a[0], b[1]]];
    return { pts: c.concat([a]).map(at), c };
  }
  addEventListener(
    "pointerdown",
    (e) => {
      if (!TOOLS.has(tool) || e.target !== el || e.button !== 0 || !K()) return;
      const v = window.cadSketchHost && window.cadSketchHost.view();
      if (v && !v.free) return;
      const f = tilted(e);
      if (!f) return;
      e.stopImmediatePropagation();
      e.preventDefault();
      sk = Object.assign(f, { id: e.pointerId, tool });
      sk.a = [0, 0];
      el.setPointerCapture(e.pointerId);
    },
    true
  );
  addEventListener(
    "pointermove",
    (e) => {
      if (!sk || e.pointerId !== sk.id) return;
      e.stopImmediatePropagation();
      const b = onPlane(e);
      if (!b) return;
      sk.b = b;
      const o = outline(sk.a, b);
      prev.geometry.dispose();
      prev.geometry = new THREE.BufferGeometry().setFromPoints(o.pts);
      prev.visible = true;
      showMeasure(sk.tool === "circle" ? "Radius: " + fmt(o.r) : "Width: " + fmt(Math.abs(b[0])) + "   Height: " + fmt(Math.abs(b[1])));
    },
    true
  );
  const finish = (e) => {
    if (!sk || e.pointerId !== sk.id) return;
    e.stopImmediatePropagation();
    const s = sk;
    prev.visible = false;
    hideMeasure();
    const b = s.b;
    if (!b || Math.hypot(b[0], b[1]) < 0.1) return (sk = null);
    const k = K();
    try {
      let face;
      if (s.tool === "circle") {
        const r = Math.hypot(b[0], b[1]);
        face = k.makeFace(k.makeWire([k.makeCircleEdge(toO(s.o), toO(s.n), r)]));
      } else {
        if (Math.abs(b[0]) < 0.1 || Math.abs(b[1]) < 0.1) return (sk = null);
        const c = outline(s.a, b).c.map(at);
        const vs = c.map((p) => {
          const q = toO(p);
          return k.makeVertex(q.x, q.y, q.z);
        });
        face = k.makeFace(k.makeWire(vs.map((v, i) => k.makeEdge(v, vs[(i + 1) % vs.length]))));
      }
      // a thin sheet sitting on the face, like the other sketch shapes
      const sheet = k.extrude(face, ...Object.values(toO(s.n.clone().multiplyScalar(0.02))));
      const m = window.cadMeshFromSolid(k, sheet, 0xffd23f);
      m.userData.sheet = true;
      m.userData.exact = true;
      perform({
        redo() {
          addToScene(m);
        },
        undo() {
          removeFromScene(m);
        }
      });
      hint.textContent = "Drawn on the tilted face. Use Extrude to pull it out or push it in.";
    } catch (err) {
      if (window.cadToast) window.cadToast("Couldn't draw there: " + (err.message || err), false);
    }
    sk = null;
  };
  // ---------- Line on a tilted face: tap points, tap the first point again to close ----------
  let poly = null;
  const scr = (p) => {
    const v = p.clone().project(camera);
    return [((v.x + 1) / 2) * innerWidth, ((1 - v.y) / 2) * innerHeight];
  };
  function polyPreview(cur) {
    const pts = poly.pts.map((uv) => atF(poly, uv));
    if (cur) pts.push(atF(poly, cur));
    prev.geometry.dispose();
    prev.geometry = new THREE.BufferGeometry().setFromPoints(pts);
    prev.visible = true;
  }
  const atF = (f, uv) => f.o.clone().addScaledVector(f.u, uv[0]).addScaledVector(f.v, uv[1]);
  function uvOn(f, e) {
    setRay(e);
    const t = raycaster.ray.intersectPlane(new THREE.Plane().setFromNormalAndCoplanarPoint(f.n, f.o), new V3());
    if (!t) return null;
    const d = t.sub(f.o);
    return [r2(d.dot(f.u)), r2(d.dot(f.v))];
  }
  function polyEnd() {
    poly = null;
    prev.visible = false;
  }
  function polyBuild() {
    const k = K(),
      f = poly;
    polyEnd();
    if (!k || f.pts.length < 3) return;
    try {
      const vs = f.pts.map((uv) => {
        const q = toO(atF(f, uv));
        return k.makeVertex(q.x, q.y, q.z);
      });
      const face = k.makeFace(k.makeWire(vs.map((v, i) => k.makeEdge(v, vs[(i + 1) % vs.length]))));
      const sheet = k.extrude(face, ...Object.values(toO(f.n.clone().multiplyScalar(0.02))));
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
      hint.textContent = "Shape closed on the tilted face. Use Extrude to pull it out or cut it in.";
    } catch (err) {
      if (window.cadToast) window.cadToast("Couldn't make that shape: " + (err.message || err), false);
    }
  }
  addEventListener(
    "pointerdown",
    (e) => {
      if (tool !== "line" || e.target !== el || e.button !== 0 || !K()) return;
      if (e.pointerType === "touch" && window.cadPencil && window.cadPencil.on()) return;
      if (!poly) {
        const f = tilted(e);
        if (!f) return;
        poly = Object.assign(f, { pts: [[0, 0]] });
      } else {
        const uv = uvOn(poly, e);
        if (!uv) return;
        const first = scr(atF(poly, poly.pts[0]));
        if (poly.pts.length >= 3 && Math.hypot(first[0] - e.clientX, first[1] - e.clientY) < 16) {
          e.stopImmediatePropagation();
          e.preventDefault();
          return polyBuild();
        }
        poly.pts.push(uv);
      }
      e.stopImmediatePropagation();
      e.preventDefault();
      polyPreview(null);
      hint.textContent = "Tap the next corner. Tap the first corner to close. Esc cancels.";
    },
    true
  );
  addEventListener(
    "pointermove",
    (e) => {
      if (!poly) return;
      const uv = uvOn(poly, e);
      if (uv) polyPreview(uv);
      e.stopImmediatePropagation();
    },
    true
  );
  addEventListener(
    "pointerup",
    (e) => {
      if (poly) e.stopImmediatePropagation();
    },
    true
  );
  addEventListener("keydown", (e) => {
    if (e.key === "Escape" && poly) polyEnd();
  });
  (function polyFrame() {
    requestAnimationFrame(polyFrame);
    if (poly && tool !== "line") polyEnd();
  })();
  window.cadTilt = { tilted, state: () => sk };
  addEventListener("pointerup", finish, true);
  addEventListener("pointercancel", (e) => {
    if (sk && e.pointerId === sk.id) {
      sk = null;
      prev.visible = false;
      hideMeasure();
    }
  }, true);
})();
