// Move / Rotate, the Shapr3D way.
// Pick Move (or Rotate) and tap a body. Handles appear OUTSIDE the body:
//  - three arrows (red X, green Y, blue Z): drag to slide along that direction
//  - three curved handles: drag to turn freely around that direction (a light pull at 90° and 180°)
//  - the small box in the middle: drag to move the whole thing freely
// While dragging, the distance or angle shows; after letting go you can type an exact value.
// Tap empty space or press Enter when done, Esc puts it back. Exact solids stay exact.
// Also gives the other tools one clean arrow style (window.cadArrow).
(function () {
  const V3 = THREE.Vector3;
  const el = renderer.domElement;
  const K = () => (window.cadKernelReady ? window.occtKernel : null);
  const COL = { x: 0xff5a5a, y: 0x46d17a, z: 0x3b8bff };
  const AX = { x: new V3(1, 0, 0), y: new V3(0, 1, 0), z: new V3(0, 0, 1) };
  const STEP = 0.1, // 1 mm
    ASTEP = Math.PI / 12; // 15°

  // ---------- one clean arrow for every tool ----------
  function cadArrow(color, len) {
    const g = new THREE.Group();
    const mat = new THREE.MeshBasicMaterial({ color, depthTest: false, transparent: true, toneMapped: false });
    const L = len || 1.4;
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, L, 12), mat);
    shaft.position.y = L / 2;
    const head = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.34, 24), mat);
    head.position.y = L + 0.17;
    // a wider invisible grab area so it's easy to hit with a finger or the Pencil
    const grab = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, L + 0.5, 8), new THREE.MeshBasicMaterial({ visible: false }));
    grab.position.y = (L + 0.5) / 2;
    g.add(shaft, head, grab);
    g.traverse((o) => (o.renderOrder = 30));
    g.userData.mat = mat;
    return g;
  }
  window.cadArrow = cadArrow;

  // ---------- the handles ----------
  const giz = new THREE.Group();
  giz.visible = false;
  scene.add(giz);
  const handles = [];
  const arrows = {};
  ["x", "y", "z"].forEach((a) => {
    const ar = cadArrow(COL[a]);
    ar.quaternion.setFromUnitVectors(new V3(0, 1, 0), AX[a]);
    ar.userData.h = { kind: "move", axis: a };
    arrows[a] = ar;
    giz.add(ar);
    handles.push(ar);
  });
  const rings = {};
  // a short arc in the middle of the quarter, away from the arrows (like Shapr3D); its tube stays
  // thin whatever the size, so the geometry is rebuilt for the current radius
  function arcGeo(R, tube) {
    const g = new THREE.TorusGeometry(R, tube, 8, 40, Math.PI / 4);
    g.rotateZ(Math.PI / 8);
    return g;
  }
  ["x", "y", "z"].forEach((a) => {
    const mat = new THREE.MeshBasicMaterial({ color: COL[a], depthTest: false, transparent: true, opacity: 0.95, toneMapped: false });
    const arc = new THREE.Mesh(arcGeo(1, 0.03), mat);
    const grab = new THREE.Mesh(arcGeo(1, 0.15), new THREE.MeshBasicMaterial({ visible: false }));
    const tipA = new THREE.Mesh(new THREE.ConeGeometry(1, 1, 18), mat);
    const tipB = new THREE.Mesh(new THREE.ConeGeometry(1, 1, 18), mat);
    const r = new THREE.Group();
    r.add(arc, grab, tipA, tipB);
    // the torus lies in XY (turns about Z); point it at each axis
    if (a === "x") r.rotation.y = Math.PI / 2;
    if (a === "y") r.rotation.x = -Math.PI / 2;
    r.userData.h = { kind: "rot", axis: a };
    r.userData.mat = mat;
    r.traverse((o) => (o.renderOrder = 30));
    rings[a] = r;
    giz.add(r);
    handles.push(r);
  });
  const cube = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.28, 0.28), new THREE.MeshBasicMaterial({ color: 0xf2f4f7, depthTest: false, transparent: true, toneMapped: false }));
  const cubeGrab = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.55, 0.55), new THREE.MeshBasicMaterial({ visible: false }));
  cube.add(cubeGrab);
  cube.renderOrder = 31;
  cube.userData.h = { kind: "free" };
  giz.add(cube);
  handles.push(cube);
  const outline = new THREE.Box3Helper(new THREE.Box3(), 0x3b8bff);
  outline.material.depthTest = false;
  outline.material.transparent = true;
  outline.material.opacity = 0.6;
  outline.visible = false;
  scene.add(outline);

  // value box (distance or angle)
  const box = document.createElement("div");
  box.className = "cadcard";
  box.style.cssText = "position:fixed;left:50%;bottom:44px;transform:translateX(-50%);z-index:33;display:none;align-items:center;gap:6px;padding:6px 8px;font:13px -apple-system,sans-serif";
  const inp = document.createElement("input");
  inp.inputMode = "decimal";
  inp.style.cssText = "width:70px;padding:4px 6px;font-size:14px;text-align:center";
  const unitL = document.createElement("span");
  const xB = document.createElement("button");
  xB.textContent = "✕";
  xB.title = "Done";
  xB.style.cssText = "width:30px;height:30px;border:none;border-radius:9px;background:rgba(255,255,255,.1);color:#fff;font-size:14px";
  ["pointerdown", "click"].forEach((ev) => xB.addEventListener(ev, (e) => e.stopPropagation()));
  xB.onclick = () => finish();
  const lab = document.createElement("span");
  lab.textContent = "Move";
  lab.style.cssText = "font-weight:600;padding:0 4px";
  const cB = document.createElement("button");
  cB.textContent = "Center";
  cB.title = "Move it to the middle of the plate";
  cB.style.cssText = "height:30px;padding:0 10px;border:none;border-radius:9px;background:rgba(255,255,255,.12);color:#fff;font-size:13px";
  ["pointerdown", "click"].forEach((ev) => cB.addEventListener(ev, (e) => e.stopPropagation()));
  cB.onclick = () => {
    if (!S) return;
    const b = bboxOf(S.m),
      c = b.getCenter(new V3());
    // middle of the plate, sitting on the floor
    S.m.position.add(new V3(-c.x, -b.min.y, -c.z));
    S.m.updateMatrixWorld(true);
    place();
    hint.textContent = "Centered on the plate.";
  };
  box.append(lab, inp, unitL, cB, xB);
  document.body.appendChild(box);
  ["pointerdown", "click", "keyup"].forEach((ev) => inp.addEventListener(ev, (e) => e.stopPropagation()));

  let S = null, // selected body + its starting place
    drag = null,
    last = null; // last drag, so the typed value can redo it

  const bboxOf = (m) => new THREE.Box3().setFromObject(m);
  function place() {
    if (!S) return;
    const b = bboxOf(S.m),
      c = b.getCenter(new V3()),
      h = b.getSize(new V3()).multiplyScalar(0.5);
    const sc = Math.max(0.5, camera.position.distanceTo(c) / 14);
    giz.position.copy(c);
    // arrows start just outside the body on each side
    ["x", "y", "z"].forEach((a) => {
      arrows[a].position.copy(AX[a]).multiplyScalar(h[a] + 0.25 * sc);
      arrows[a].scale.setScalar(sc);
    });
    const R = Math.max(Math.max(h.x, h.y, h.z) * 1.15 + 0.3 * sc, 1.1 * sc);
    if (!S.R || Math.abs(S.R - R) / R > 0.04 || Math.abs((S.sc || 0) - sc) / sc > 0.04) {
      S.R = R;
      S.sc = sc;
      ["x", "y", "z"].forEach((a) => {
        const [arc, grab, tipA, tipB] = rings[a].children;
        arc.geometry.dispose();
        grab.geometry.dispose();
        arc.geometry = arcGeo(R, 0.03 * sc);
        grab.geometry = arcGeo(R, 0.16 * sc);
        // little arrowheads on both ends, pointing along the turn (shows it spins both ways)
        [
          [tipA, Math.PI / 8, -1],
          [tipB, (3 * Math.PI) / 8, 1]
        ].forEach(([t, th, dir]) => {
          t.scale.set(0.1 * sc, 0.26 * sc, 0.1 * sc);
          t.position.set(Math.cos(th) * R, Math.sin(th) * R, 0);
          const tangent = new V3(-Math.sin(th), Math.cos(th), 0).multiplyScalar(dir);
          t.quaternion.setFromUnitVectors(new V3(0, 1, 0), tangent);
          t.position.addScaledVector(tangent, 0.1 * sc);
        });
      });
    }
    const view = camera.position.clone().sub(c).normalize();
    ["x", "y", "z"].forEach((a) => {
      const d = Math.abs(view.dot(AX[a]));
      arrows[a].visible = d < 0.97; // pointing at you: can't drag it, so hide it
      rings[a].visible = d > 0.25; // seen edge-on: it would just be a stray line
    });
    cube.scale.setScalar(sc);
    outline.box.copy(b);
    giz.visible = outline.visible = true;
    S.c = c;
  }
  function pick(m) {
    finish();
    if (window.cadClearSel) window.cadClearSel(); // no leftover face selection or see-through body
    if (typeof hideArrow === "function") hideArrow();
    S = { m, p0: m.position.clone(), q0: m.quaternion.clone() };
    place();
    box.style.display = "flex";
    inp.value = "";
    unitL.textContent = "";
    hint.textContent = "Drag an arrow to slide, a curve to turn, or the middle box to move freely. Tap empty space when done.";
  }
  function setMat(h, hot) {
    const mat = h.userData.mat || h.material;
    if (mat) mat.opacity = hot ? 1 : 0.95;
    h.scale.multiplyScalar(1);
  }

  // ---------- drag math ----------
  function axisParam(e, c, dir) {
    setRay(e);
    const r = raycaster.ray,
      w = c.clone().sub(r.origin);
    const b = dir.dot(r.direction),
      den = 1 - b * b;
    if (den < 1e-6) return null;
    return (b * r.direction.dot(w) - dir.dot(w)) / den;
  }
  function planeHit(e, c, n) {
    setRay(e);
    return raycaster.ray.intersectPlane(new THREE.Plane().setFromNormalAndCoplanarPoint(n, c), new V3());
  }
  function angleOn(p, c, n) {
    const u = Math.abs(n.y) > 0.9 ? new V3(1, 0, 0) : new V3(0, 1, 0);
    const a = u.clone().sub(n.clone().multiplyScalar(u.dot(n))).normalize(),
      b = n.clone().cross(a);
    const d = p.clone().sub(c);
    return Math.atan2(d.dot(b), d.dot(a));
  }
  // put the body at its start place, then apply the move or turn
  function apply(k) {
    const m = S.m;
    m.position.copy(drag.p0);
    m.quaternion.copy(drag.q0);
    if (k.kind === "move" || k.kind === "free") m.position.add(k.d);
    if (k.kind === "rot") {
      const q = new THREE.Quaternion().setFromAxisAngle(AX[k.axis], k.ang);
      m.quaternion.premultiply(q);
      m.position.sub(drag.c).applyQuaternion(q).add(drag.c);
    }
    m.updateMatrixWorld(true);
  }
  function showVal(k, e) {
    box.style.display = "flex";
    if (k.kind === "rot") {
      inp.value = Math.round((k.ang * 180) / Math.PI);
      unitL.textContent = "°";
    } else {
      inp.value = Math.round(toDisplay(k.kind === "move" ? k.d.dot(AX[k.axis]) : k.d.length()) * 100) / 100;
      unitL.textContent = UNITS[unitIndex].name;
    }

  }

  addEventListener(
    "pointerdown",
    (e) => {
      if ((tool !== "move" && tool !== "rotate") || e.target !== el || e.button !== 0) return;
      if (e.pointerType === "touch" && window.cadPencil && window.cadPencil.on()) return; // fingers move the view
      e.stopImmediatePropagation();
      e.preventDefault();
      setRay(e);
      if (S) {
        const h = raycaster.intersectObjects(handles, true)[0];
        if (h) {
          let o = h.object;
          while (o && !o.userData.h) o = o.parent;
          const H = o.userData.h;
          drag = { H, id: e.pointerId, p0: S.m.position.clone(), q0: S.m.quaternion.clone(), c: S.c.clone(), before: { p: S.m.position.clone(), q: S.m.quaternion.clone() } };
          if (H.kind === "move") drag.t0 = axisParam(e, drag.c, AX[H.axis]);
          if (H.kind === "rot") {
            const p = planeHit(e, drag.c, AX[H.axis]);
            drag.a0 = p ? angleOn(p, drag.c, AX[H.axis]) : 0;
          }
          if (H.kind === "free") {
            drag.n = camera.getWorldDirection(new V3()).negate();
            drag.h0 = planeHit(e, drag.c, drag.n);
          }
          try {
            el.setPointerCapture(e.pointerId);
          } catch (err) {}
          return;
        }
      }
      const list = shapes.filter((s) => s.visible !== false && !s.userData.isLine);
      const hit = raycaster.intersectObjects(list, false)[0];
      if (hit) pick(hit.object);
      else finish();
    },
    true
  );
  addEventListener(
    "pointermove",
    (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      e.stopImmediatePropagation();
      const H = drag.H;
      let k = null;
      if (H.kind === "move") {
        const t = axisParam(e, drag.c, AX[H.axis]);
        if (t === null || drag.t0 === null) return;
        k = { kind: "move", axis: H.axis, d: AX[H.axis].clone().multiplyScalar(Math.round((t - drag.t0) / STEP) * STEP) };
      } else if (H.kind === "rot") {
        const p = planeHit(e, drag.c, AX[H.axis]);
        if (!p) return;
        let a = angleOn(p, drag.c, AX[H.axis]) - drag.a0;
        a = Math.atan2(Math.sin(a), Math.cos(a));
        // free turn (whole degrees), with a light pull to 0, 90 and 180 so square turns are still easy
        let deg = Math.round((a * 180) / Math.PI);
        const near = Math.round(deg / 90) * 90;
        if (Math.abs(deg - near) <= 3) deg = near;
        k = { kind: "rot", axis: H.axis, ang: (deg * Math.PI) / 180 };
      } else {
        const p = planeHit(e, drag.c, drag.n);
        if (!p || !drag.h0) return;
        const d = p.sub(drag.h0);
        d.set(Math.round(d.x / STEP) * STEP, Math.round(d.y / STEP) * STEP, Math.round(d.z / STEP) * STEP);
        k = { kind: "free", d };
      }
      drag.k = k;
      apply(k);
      showVal(k, e);
      place();
    },
    true
  );
  addEventListener(
    "pointerup",
    (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      e.stopImmediatePropagation();
      const d = drag;
      drag = null;
      if (!d.k) return;
      last = d; // typing a value redoes this drag exactly
      setTimeout(() => {
        inp.focus();
        inp.select();
      }, 0);
    },
    true
  );
  inp.addEventListener("input", () => {
    if (!last || !S) return;
    const v = parseFloat(inp.value);
    if (isNaN(v)) return;
    const k = Object.assign({}, last.k);
    if (k.kind === "rot") k.ang = (v * Math.PI) / 180;
    else if (k.kind === "move") k.d = AX[k.axis].clone().multiplyScalar(toScene(v));
    else if (k.d.length() > 1e-9) k.d = k.d.clone().setLength(toScene(v));
    const keep = drag;
    drag = last;
    apply(k);
    drag = keep;
    last.k = k;
    place();
  });
  inp.addEventListener("keydown", (e) => {
    e.stopPropagation();
    if (e.key === "Enter") finish();
    if (e.key === "Escape") cancel();
  });
  addEventListener("keydown", (e) => {
    if (!S || /INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return;
    if (e.key === "Enter") finish();
    if (e.key === "Escape") cancel();
  });

  // ---------- finishing: keep exact solids exact, and make it undoable ----------
  function bake(m) {
    // turn the body's move/turn into its exact solid, so cuts and fillets stay exact
    const k = K(),
      og = m.userData.occtG;
    if (!k || !og || !og.s || !m.userData.exact) return null;
    m.updateMatrixWorld(true);
    const M = m.matrixWorld.elements; // column-major
    // app (x,y,z) -> OCCT (x,-z,y): D_o = C * M * C^-1
    const C = new THREE.Matrix4().set(1, 0, 0, 0, 0, 0, -1, 0, 0, 1, 0, 0, 0, 0, 0, 1);
    const D = C.clone().multiply(new THREE.Matrix4().fromArray(M)).multiply(C.clone().invert());
    const e = D.elements;
    const row = [e[0], e[4], e[8], e[12], e[1], e[5], e[9], e[13], e[2], e[6], e[10], e[14]];
    try {
      const s = k.transform(og.s, row);
      const col = m.material && m.material.color ? m.material.color.getHex() : 0xb4b9c2;
      const nm = window.cadMeshFromSolid(k, s, col);
      nm.userData.name = m.userData.name;
      return nm;
    } catch (err) {
      return null;
    }
  }
  function finish() {
    box.style.display = "none";
    if (!S) return;
    const m = S.m,
      p0 = S.p0,
      q0 = S.q0,
      p1 = m.position.clone(),
      q1 = m.quaternion.clone();
    S = null;
    last = null;
    giz.visible = outline.visible = false;
    const moved = p1.distanceToSquared(p0) > 1e-12 || Math.abs(q1.dot(q0)) < 1 - 1e-9;
    if (!moved) return;
    const nm = bake(m);
    if (nm) {
      m.position.copy(p0);
      m.quaternion.copy(q0);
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
    } else {
      perform({
        redo() {
          m.position.copy(p1);
          m.quaternion.copy(q1);
        },
        undo() {
          m.position.copy(p0);
          m.quaternion.copy(q0);
        }
      });
    }
  }
  function cancel() {
    if (S) {
      S.m.position.copy(S.p0);
      S.m.quaternion.copy(S.q0);
    }
    S = null;
    last = null;
    box.style.display = "none";
    giz.visible = outline.visible = false;
  }

  (function frame() {
    requestAnimationFrame(frame);
    if (S && tool !== "move" && tool !== "rotate") finish();
    if (S && !drag) place(); // keep a steady size on screen as the view changes
  })();
  window.cadGizmo = { pick, finish, cancel, state: () => S };
})();
