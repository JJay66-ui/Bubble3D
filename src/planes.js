// Planes: sketch on any flat face, or on the front and side planes, in the normal 3D view
// (like Shapr3D). Pick Line, Square or Circle, move over a shape: the flat face under the
// cursor lights up blue. Press there and draw: the drawing sits on that face.
// Empty space with the front (blue) or side (red) plane behind it draws on that plane;
// anywhere else draws on the plate as before. Done, Esc, or another tool goes back to the plate.
// Load after viewcube.js.
(function () {
  const FP = window.cadFacePlane;
  if (!FP) return;
  const V3 = THREE.Vector3;
  const el = renderer.domElement;
  const r3 = (v) => Math.round(v * 1e3) / 1e3;
  const SKETCH = (t) => t === "line" || t === "rect" || t === "circle";
  const DRAWS = (t) => SKETCH(t) || t === "slot" || t === "polygon" || t === "arc" || t === "ellipse" || t === "spline";
  const noPick = () => {};
  const inStandardView = () => {
    const v = window.cadSketchHost && window.cadSketchHost.view();
    return v && !v.free;
  };

  // ---------- Front and side planes ----------
  const S = 24;
  function originPlane(axis, color) {
    const g = new THREE.Group();
    const face = new THREE.Mesh(
      new THREE.PlaneGeometry(S, S),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.035, side: THREE.DoubleSide, depthWrite: false })
    );
    const rim = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.PlaneGeometry(S, S)),
      new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.25 })
    );
    face.raycast = rim.raycast = noPick; // never in the way of other picking
    g.add(face, rim);
    if (axis === "x") g.rotation.y = Math.PI / 2;
    g.position.set(0, 0, 0); // reaches above and below the plate
    g.visible = false;
    g.userData.planeAxis = axis;
    g.userData.face = face;
    scene.add(g);
    return g;
  }
  const origin = [originPlane("z", 0x4da3ff), originPlane("x", 0xff6b6b)];

  // ---------- Blue highlight on the face you would draw on ----------
  const glow = new THREE.Mesh(
    new THREE.PlaneGeometry(1, 1),
    new THREE.MeshBasicMaterial({ color: 0x2f8cff, transparent: true, opacity: 0.28, side: THREE.DoubleSide, depthWrite: false })
  );
  glow.raycast = noPick;
  glow.visible = false;
  glow.renderOrder = 4;
  scene.add(glow);
  const AXV = { x: new V3(1, 0, 0), y: new V3(0, 1, 0), z: new V3(0, 0, 1) };
  const ZV = new V3(0, 0, 1);

  const NAMES = {
    y: ["Top", "Bottom"],
    z: ["Front", "Back"],
    x: ["Right", "Left"]
  };
  // What is under the cursor: a flat face, a front or side plane, or nothing (the plate).
  function pick(e) {
    setRay(e);
    const list = shapes.filter((s) => s.visible !== false && !s.userData.screw);
    const h = raycaster.intersectObjects(list, true).find((q) => q.face);
    if (h) {
      // a flat sketch counts as the plane it lies on (never its paper-thin edge)
      const fb = new THREE.Box3().setFromObject(h.object),
        fs = fb.getSize(new V3());
      const thin = ["y", "x", "z"].find((a) => fs[a] < 0.06);
      if (thin) {
        const top = raycaster.ray.direction[thin] < 0 ? fb.max[thin] : fb.min[thin];
        const sign = raycaster.ray.direction[thin] < 0 ? 1 : -1;
        if (thin === "y" && Math.abs(top) < 0.03) return null; // on the plate: the normal floor drawing
        const at = h.point.clone();
        at[thin] = top;
        return { axis: thin, sign, d: r3(top), at, size: 4, label: NAMES[thin][sign > 0 ? 0 : 1] + " face" };
      }
      const n = h.face.normal.clone().transformDirection(h.object.matrixWorld);
      for (const a of ["x", "y", "z"])
        if (Math.abs(n[a]) > 0.995) {
          const sign = n[a] > 0 ? 1 : -1;
          return { axis: a, sign, d: r3(h.point[a]), at: h.point.clone(), size: faceSize(h.object, a), label: NAMES[a][sign > 0 ? 0 : 1] + " face" };
        }
      return { slanted: true };
    }
    // the floor in front of a plane wins: only pick a plane that is nearer than the floor
    const fl = raycaster.ray.intersectPlane(new THREE.Plane(new V3(0, 1, 0), 0), new V3());
    let floorD = fl ? fl.distanceTo(raycaster.ray.origin) : Infinity;
    // looking down on the plate: the floor is the sketch plane (like Shapr3D's Top plane)
    const lowView = Math.abs(raycaster.ray.direction.y) < 0.35;
    if (!lowView && fl && Math.abs(fl.x) < 20 && Math.abs(fl.z) < 20) floorD = 0;
    let best = null;
    origin.forEach((g) => {
      if (!g.visible) return;
      const a = g.userData.planeAxis;
      const t = raycaster.ray.intersectPlane(new THREE.Plane(AXV[a].clone(), 0), new V3());
      if (!t || t.y < -S / 2 || t.y > S / 2 || Math.abs(a === "x" ? t.z : t.x) > S / 2) return;
      const dd = t.distanceTo(raycaster.ray.origin);
      if (dd < floorD - 0.05 && (!best || dd < best.dd)) {
        const sign = camera.position[a] >= 0 ? 1 : -1;
        best = { dd, axis: a, sign, d: 0, at: t, size: 6, label: (a === "z" ? "Front" : "Side") + " plane" };
      }
    });
    return best;
  }
  window.cadPlaneUnder = (e) => {
    const c = pick(e);
    return c && !c.slanted ? c : null;
  };
  function faceSize(obj, a) {
    const b = new THREE.Box3().setFromObject(obj).getSize(new V3());
    const o = ["x", "y", "z"].filter((k) => k !== a);
    return Math.max(1.5, Math.min(12, Math.max(b[o[0]], b[o[1]]) * 0.9));
  }
  function showGlow(c) {
    if (!c || c.slanted) return (glow.visible = false);
    glow.visible = true;
    glow.scale.setScalar(c.size);
    glow.quaternion.setFromUnitVectors(ZV, AXV[c.axis].clone().multiplyScalar(c.sign));
    glow.position.copy(c.at);
    glow.position[c.axis] = c.d + 0.012 * c.sign;
  }

  // ---------- "Sketching on…" chip ----------
  const chip = document.createElement("div");
  chip.style.cssText =
    "position:fixed;left:50%;top:92px;transform:translateX(-50%);z-index:32;display:none;gap:10px;align-items:center;padding:7px 8px 7px 14px;border-radius:14px;background:rgba(28,31,38,.92);border:1px solid rgba(47,140,255,.6);color:#fff;font:13px -apple-system,sans-serif;backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px)";
  const chipText = document.createElement("span");
  const done = document.createElement("button");
  done.textContent = "Done";
  done.style.cssText = "padding:5px 12px;border:none;border-radius:10px;background:#2f8cff;color:#fff;font-size:13px";
  chip.append(chipText, done);
  chip.className = "cadcard";
  document.body.appendChild(chip);
  function leave() {
    FP.clear();
    chip.style.display = "none";
    hint.textContent = "Back to drawing on the plate.";
  }
  done.onclick = leave;

  // Decide the drawing plane before the drawing code sees the press.
  addEventListener(
    "pointerdown",
    (e) => {
      if (e.target !== el || e.button !== 0 || !SKETCH(tool) || inStandardView()) return;
      const c = pick(e),
        cur = FP.get();
      if (c && !c.slanted) {
        if (!cur || cur.axis !== c.axis || cur.sign !== c.sign || Math.abs(cur.d - c.d) > 1e-3) {
          FP.set(c.axis, c.sign, c.d, c.label);
          chipText.textContent = "Sketching on the " + c.label.toLowerCase();
          chip.style.display = "flex";
        }
        glow.visible = false;
      }
      // nothing under the cursor while on a face: keep drawing on that face's plane
    },
    true
  );
  addEventListener("keydown", (e) => {
    if (e.key === "Escape" && FP.get()) leave();
  });
  el.addEventListener("pointermove", (e) => {
    if (e.buttons || !SKETCH(tool) || inStandardView()) return (glow.visible = false);
    showGlow(pick(e));
  });
  el.addEventListener("pointerleave", () => (glow.visible = false));

  // Select a face, then pick a drawing tool: you sketch straight on that face, and the view
  // turns to look at it (like Shapr3D's "Normal to Sketch").
  let lastTool = null;
  function sketchOnSelectedFace() {
    const fs = window.cadSelFaces ? window.cadSelFaces() : [];
    if (fs.length !== 1 || !fs[0].planar) return;
    const f = fs[0];
    const n = f.n.clone().normalize();
    const c = f.c.clone();
    const a = ["x", "y", "z"].find((k) => Math.abs(n[k]) > 0.995);
    if (a) {
      const sign = n[a] > 0 ? 1 : -1;
      const label = NAMES[a][sign > 0 ? 0 : 1] + " face";
      FP.set(a, sign, r3(c[a]), label);
      chipText.textContent = "Sketching on the " + label.toLowerCase();
      chip.style.display = "flex";
    } else hint.textContent = "Draw on the tilted face: tap its corners (Line), or use Square / Circle on it.";
    if (window.cadClearSel) window.cadClearSel(); // the face is now the sketch plane
    // look straight at the face
    if (window.camTarget) window.camTarget.copy(c);
    pitch = Math.max(-1.5, Math.min(1.5, Math.asin(Math.max(-1, Math.min(1, n.y)))));
    if (Math.abs(n.y) < 0.995) yaw = Math.atan2(n.x, n.z);
    updateCamera();
  }
  (function frame() {
    requestAnimationFrame(frame);
    if (tool !== lastTool) {
      const was = lastTool;
      lastTool = tool;
      if (DRAWS(tool) && !DRAWS(was)) sketchOnSelectedFace();
    }
    const on = SKETCH(tool) && !inStandardView();
    origin.forEach((g) => (g.visible = on && !FP.get())); // sketching on a face: no big plane squares in the way
    if (!on) glow.visible = false;
    if (FP.get() && !SKETCH(tool)) {
      FP.clear();
      chip.style.display = "none";
    }
  })();
})();
