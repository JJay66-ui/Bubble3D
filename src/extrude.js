// Extrude, the Shapr3D way, on the real CAD engine (OpenCascade).
// Pick Extrude, tap a sketch shape or any flat face. A blue arrow appears on it.
// Drag the arrow (it follows your cursor exactly) or just type a distance.
//  - Pull a body's face out: it grows (Union, green preview).
//  - Push it in: material is removed (Subtract, red preview).
//  - A sketch on another body's face: pulling out joins that body, pushing in cuts a pocket.
//  - A sketch on its own: makes a New body.
// Enter or tapping empty space finishes. Esc cancels. The result is an exact solid,
// so curves stay true and later cuts, fillets and chamfers use it directly.
// Load after pushpull.js and select-tools.js.
(function () {
  const V3 = THREE.Vector3;
  const el = renderer.domElement;
  const K = () => (window.cadKernelReady ? window.occtKernel : null);
  const toast = (t, ok) => (window.cadToast ? window.cadToast(t, ok) : (hint.textContent = t));
  // App space (y up) <-> OCCT space (z up), the same mapping pushpull.js uses.
  const toO = (v) => ({ x: v.x, y: -v.z, z: v.y });
  const toA = (p) => new V3(p.x, p.z, -p.y);
  const STEP = 0.1; // 1 mm

  // ---------- exact solid -> mesh ----------
  function meshFromSolid(k, s, color) {
    const t = k.meshShape(s, { linearDeflection: 0.004, angularDeflection: 0.12 });
    const n = t.vertexCount,
      P = new Float32Array(n * 3),
      N = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const j = 3 * i;
      P[j] = t.positions[j];
      P[j + 1] = t.positions[j + 2];
      P[j + 2] = -t.positions[j + 1];
      N[j] = t.normals[j];
      N[j + 1] = t.normals[j + 2];
      N[j + 2] = -t.normals[j + 1];
    }
    let g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(P, 3));
    g.setAttribute("normal", new THREE.BufferAttribute(N, 3));
    g.setIndex(new THREE.BufferAttribute(t.indices, 1));
    // shade cleanly: flat faces stay perfectly flat, curves (fillets, holes) stay smooth,
    // sharp edges stay crisp (the engine's shared corner normals caused streaks on flat faces)
    g = g.toNonIndexed();
    g.deleteAttribute("normal");
    g.computeVertexNormals();
    g.computeBoundingBox();
    g.computeBoundingSphere();
    const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color, metalness: 0.1, roughness: 0.55, side: THREE.DoubleSide }));
    // real edges of the solid, not triangle creases
    let eg;
    try {
      const w = k.wireframe(s, 0.004);
      const pts = [];
      const gr = w.edgeGroups;
      let total = 0;
      for (let i = 0; i < gr.length; i += 3) total += gr[i + 1];
      const inFloats = total === w.points.length && total * 3 !== w.points.length; // groups counted in floats, not points
      for (let i = 0; i < gr.length; i += 3) {
        let st = gr[i],
          ct = gr[i + 1];
        if (inFloats) {
          st /= 3;
          ct /= 3;
        }
        for (let q = 0; q < ct - 1; q++) {
          const a = 3 * (st + q),
            b = a + 3;
          pts.push(w.points[a], w.points[a + 2], -w.points[a + 1], w.points[b], w.points[b + 2], -w.points[b + 1]);
        }
      }
      const lg = new THREE.BufferGeometry();
      lg.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3));
      eg = new THREE.LineSegments(lg, new THREE.LineBasicMaterial({ color: 0xffffff }));
    } catch (e) {
      eg = new THREE.LineSegments(new THREE.EdgesGeometry(g, 30), new THREE.LineBasicMaterial({ color: 0xffffff }));
    }
    m.add(eg);
    const bb = g.boundingBox;
    m.userData.edges = eg;
    m.userData.imported = true;
    m.userData.cutResult = true;
    m.userData.height = 0;
    m.userData.exact = true;
    m.userData.occtG = { geo: g, s, ax: "y", lo: 0, H: bb.max.y - bb.min.y };
    return m;
  }
  window.cadMeshFromSolid = meshFromSolid;
  function clean(k, s) {
    try {
      const u = k.unifySameDomain(s);
      return u || s;
    } catch (e) {
      return s;
    }
  }

  const isSheet = (m) => {
    if (m.userData.sheet) return true;
    if (m.userData.height === 0 && !m.userData.exact && !m.userData.imported) return true;
    const s = new THREE.Box3().setFromObject(m).getSize(new V3());
    return Math.min(s.x, s.y, s.z) < 0.06;
  };
  const solidOf = (k, m) => window.cadKit.absSolid(k, m);

  // The flat OCCT face under the cursor
  function faceAt(k, s, p, n) {
    const v = k.makeVertex(...Object.values(toO(p)));
    let best = null;
    k.getSubShapes(s, "face").forEach((f) => {
      if (k.surfaceType(f) !== "plane") return;
      const d = k.distanceBetween(v, f);
      if (d > 0.003 || (best && d >= best.d)) return;
      const fm = k.meshShape(f, { linearDeflection: 0.05 });
      if (!fm.vertexCount) return;
      const fn = new V3(fm.normals[0], fm.normals[2], -fm.normals[1]);
      if (Math.abs(fn.dot(n)) < 0.995) return;
      best = { f, d };
    });
    return best && best.f;
  }
  function center(k, f) {
    return toA(k.getSurfaceCenterOfMass(f));
  }

  // ---------- arrow + distance box ----------
  const arrow = new THREE.Group();
  // same clean arrow as the Move handles: thin shaft, small head, wide invisible grab area
  const amat = new THREE.MeshBasicMaterial({ color: 0x3b8bff, depthTest: false, transparent: true, toneMapped: false });
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 1.5, 12), amat);
  shaft.position.y = 0.75;
  const head = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.34, 24), amat);
  head.position.y = 1.67;
  const agrab = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 2, 8), new THREE.MeshBasicMaterial({ visible: false }));
  agrab.position.y = 1;
  arrow.add(shaft, head, agrab);
  arrow.renderOrder = 20;
  shaft.renderOrder = head.renderOrder = 20;
  arrow.visible = false;
  scene.add(arrow);
  const box = document.createElement("div");
  box.style.cssText =
    "position:fixed;z-index:33;display:none;align-items:center;gap:6px;padding:5px 8px;border-radius:12px;background:rgba(28,31,38,.95);border:1px solid rgba(47,140,255,.7);color:#fff;font:12px -apple-system,sans-serif;transform:translate(14px,-50%)";
  const inp = document.createElement("input");
  inp.inputMode = "decimal";
  inp.style.cssText = "width:70px;padding:4px 6px;border-radius:8px;border:1px solid rgba(255,255,255,.25);background:#14171d;color:#fff;font-size:14px;text-align:center";
  const unitL = document.createElement("span");
  const badge = document.createElement("span");
  badge.style.cssText = "padding:3px 8px;border-radius:8px;font-weight:600";
  // Shapr3D options: Sides (One-Sided / Symmetric) and Draft angle
  const symB = document.createElement("button");
  symB.style.cssText = "padding:4px 8px;border:none;border-radius:8px;background:rgba(255,255,255,.14);color:#fff;font-size:12px";
  const draftI = document.createElement("input");
  draftI.inputMode = "decimal";
  draftI.placeholder = "0";
  draftI.title = "Draft angle (degrees)";
  draftI.style.cssText = "width:38px;padding:4px 5px;border-radius:8px;border:1px solid rgba(255,255,255,.25);background:#14171d;color:#fff;font-size:12px;text-align:center";
  const draftL = document.createElement("span");
  draftL.textContent = "° draft";
  // Extent: Through All (cuts all the way through), like Shapr3D
  const thruB = document.createElement("button");
  thruB.textContent = "Through all";
  thruB.style.cssText = "padding:4px 8px;border:none;border-radius:8px;background:rgba(255,255,255,.14);color:#fff;font-size:12px";
  thruB.addEventListener("pointerdown", (e) => e.stopPropagation());
  thruB.onclick = (e) => {
    e.stopPropagation();
    if (!S) return;
    const body = S.sheet ? S.host : S.m;
    if (!body) return toast("Through all needs a body to cut through.");
    const b = new THREE.Box3().setFromObject(body);
    const c = [b.min, b.max];
    let span = 0;
    for (const x of [0, 1]) for (const y of [0, 1]) for (const z of [0, 1]) span = Math.max(span, Math.abs(S.n.dot(new V3(c[x].x, c[y].y, c[z].z)) - S.n.dot(S.o)));
    setT(-(span + 0.1), false, true);
    inp.focus();
  };
  // Extent: To Object - tap any face or point, the extrude ends level with it
  const toB = document.createElement("button");
  toB.textContent = "To object";
  toB.style.cssText = thruB.style.cssText;
  toB.addEventListener("pointerdown", (e) => e.stopPropagation());
  toB.onclick = (e) => {
    e.stopPropagation();
    if (!S) return;
    S.pickTo = true;
    toB.style.background = "#2f8cff";
    hint.textContent = "Tap the face or point the extrude should reach.";
  };
  // tap the badge to change the result by hand, like Shapr3D's Boolean badge
  badge.style.cursor = "pointer";
  badge.addEventListener("pointerdown", (e) => e.stopPropagation());
  badge.addEventListener("click", (e) => {
    e.stopPropagation();
    if (!S) return;
    const order = S.sheet && !S.host ? ["new"] : ["union", "subtract", "intersect", "new"];
    S.mode = order[(order.indexOf(kind(S.t)) + 1) % order.length];
    setT(S.t, false, true);
  });
  box.append(inp, unitL, badge);
  const opts = document.createElement("div");
  opts.style.cssText =
    "position:fixed;left:50%;bottom:150px;transform:translateX(-50%);z-index:33;display:none;align-items:center;gap:6px;padding:6px 8px;border-radius:12px;background:rgba(28,31,38,.95);border:1px solid rgba(255,255,255,.18);color:#fff;font:12px -apple-system,sans-serif";
  // Start: Offset - begin the extrude this far from the profile
  const offI = document.createElement("input");
  offI.inputMode = "decimal";
  offI.placeholder = "0";
  offI.title = "Start offset";
  offI.style.cssText = draftI.style.cssText;
  const offL = document.createElement("span");
  offL.textContent = "start offset";
  ["pointerdown", "click", "keyup"].forEach((ev) => offI.addEventListener(ev, (e) => e.stopPropagation()));
  offI.addEventListener("input", () => {
    if (!S) return;
    const v = parseFloat(offI.value);
    S.off = isNaN(v) ? 0 : toScene(v);
    want = true;
  });
  offI.addEventListener("keydown", (e) => {
    e.stopPropagation();
    if (e.key === "Enter") commit();
    else if (e.key === "Escape") close();
  });
  // Start: From Plane / object - tap a face, the extrude starts level with it
  const fromB = document.createElement("button");
  fromB.textContent = "Start from";
  fromB.style.cssText = thruB.style.cssText;
  fromB.addEventListener("pointerdown", (e) => e.stopPropagation());
  fromB.onclick = (e) => {
    e.stopPropagation();
    if (!S) return;
    S.pickFrom = true;
    fromB.style.background = "#2f8cff";
    hint.textContent = "Tap the face or plane the extrude should start from.";
  };
  // ---- Shapr3D-style parameter card (left side): Profile, Sides, Extent, Distance, Draft, Start, Result
  opts.style.cssText =
    "position:fixed;left:96px;bottom:70px;z-index:33;display:none;flex-direction:column;gap:2px;width:250px;padding:8px 10px 10px;border-radius:14px;background:rgba(28,31,38,.96);border:1px solid rgba(255,255,255,.14);color:#fff;font:13px -apple-system,sans-serif;box-shadow:0 8px 30px rgba(0,0,0,.4)";
  const row = (label, ...kids) => {
    const r = document.createElement("div");
    r.style.cssText = "display:flex;align-items:center;justify-content:space-between;gap:8px;padding:6px 2px;border-top:1px solid rgba(255,255,255,.07)";
    const l = document.createElement("span");
    l.textContent = label;
    l.style.opacity = ".85";
    const w = document.createElement("div");
    w.style.cssText = "display:flex;align-items:center;gap:4px";
    w.append(...kids);
    r.append(l, w);
    return r;
  };
  const pill = (txt) => {
    const b = document.createElement("button");
    b.textContent = txt;
    b.style.cssText = "padding:4px 9px;border:none;border-radius:8px;background:rgba(255,255,255,.12);color:#fff;font-size:12px";
    ["pointerdown", "click"].forEach((ev) => b.addEventListener(ev, (e) => e.stopPropagation()));
    return b;
  };
  const sel = (opts2) => {
    const s2 = document.createElement("select");
    s2.style.cssText = "padding:4px 6px;border-radius:8px;border:1px solid rgba(255,255,255,.2);background:#14171d;color:#fff;font-size:12px";
    opts2.forEach(([v, t]) => {
      const o = document.createElement("option");
      o.value = v;
      o.textContent = t;
      s2.appendChild(o);
    });
    ["pointerdown", "click", "keydown"].forEach((ev) => s2.addEventListener(ev, (e) => e.stopPropagation()));
    return s2;
  };
  const title = document.createElement("div");
  title.innerHTML = "<b>Extrude</b>";
  title.style.cssText = "padding:2px 2px 6px;font-size:14px";
  const profL = document.createElement("span");
  const oneB = pill("One-Sided"),
    symB2 = pill("Symmetric");
  const extS = sel([["d", "Distance"], ["to", "To Object"], ["thru", "Through All"]]);
  const dMinus = pill("−"),
    dPlus = pill("+"),
    dVal = document.createElement("span");
  dVal.style.cssText = "min-width:64px;text-align:center";
  const aMinus = pill("−"),
    aPlus = pill("+"),
    aVal = document.createElement("span");
  aVal.style.cssText = "min-width:40px;text-align:center";
  const startS = sel([["p", "From Profile"], ["off", "Offset"], ["face", "From Face"]]);
  const resB = { new: pill("New"), union: pill("Union"), subtract: pill("Sub"), intersect: pill("Int") };
  resB.new.title = "New Body";
  resB.subtract.title = "Subtract";
  resB.intersect.title = "Intersect";
  draftI.style.display = draftL.style.display = "none";
  offI.style.width = "54px";
  offI.style.display = offL.style.display = "none";
  [thruB, toB, symB, fromB].forEach((b) => (b.style.display = "none"));
  opts.append(
    title,
    row("Profile", profL),
    row("Sides", oneB, symB2),
    row("Extent", extS),
    row("Distance", dMinus, dVal, dPlus),
    row("Draft Angle", aMinus, aVal, aPlus),
    row("Start", startS, offI),
    row("Result", resB.new, resB.union, resB.subtract, resB.intersect),
    thruB,
    toB,
    symB,
    fromB,
    draftI
  );
  opts.className = "cadcard wide";
  document.body.appendChild(opts);
  const on = (b, yes) => (b.style.background = yes ? "#2f8cff" : "rgba(255,255,255,.12)");
  function cardSync() {
    if (!S) return;
    profL.textContent = 1 + (S.extra ? S.extra.length : 0) + (S.sheet ? " profile" : " face") + (S.extra && S.extra.length ? "s" : "");
    on(oneB, !S.sym);
    on(symB2, !!S.sym);
    dVal.textContent = fmt(Math.abs(S.t));
    aVal.textContent = (S.draft || 0) + "°";
    const kd = kind(S.t);
    Object.keys(resB).forEach((k2) => on(resB[k2], k2 === kd));
  }
  oneB.onclick = () => S && S.sym && (symB.onclick(new Event("click")), cardSync());
  symB2.onclick = () => S && !S.sym && (symB.onclick(new Event("click")), cardSync());
  extS.onchange = () => {
    if (!S) return;
    if (extS.value === "thru") thruB.onclick(new Event("click"));
    if (extS.value === "to") toB.onclick(new Event("click"));
    extS.value = "d";
  };
  dMinus.onclick = () => S && setT(S.t - 0.1, false, true);
  dPlus.onclick = () => S && setT(S.t + 0.1, false, true);
  const setDraft = (v) => {
    draftI.value = v;
    draftI.dispatchEvent(new Event("input"));
    cardSync();
  };
  aMinus.onclick = () => S && setDraft((S.draft || 0) - 1);
  aPlus.onclick = () => S && setDraft((S.draft || 0) + 1);
  startS.onchange = () => {
    if (!S) return;
    offI.style.display = startS.value === "off" ? "" : "none";
    if (startS.value === "p") {
      offI.value = "";
      offI.dispatchEvent(new Event("input"));
    }
    if (startS.value === "off") offI.focus();
    if (startS.value === "face") fromB.onclick(new Event("click"));
  };
  Object.keys(resB).forEach((k2) => {
    resB[k2].onclick = () => {
      if (!S) return;
      if (S.sheet && !S.host && k2 !== "new") return toast("Nothing to join or cut here: this makes a new body.");
      S.mode = k2;
      setT(S.t, false, true);
    };
  });
  ["pointerdown", "click", "keyup"].forEach((ev) => draftI.addEventListener(ev, (e) => e.stopPropagation()));
  symB.addEventListener("pointerdown", (e) => e.stopPropagation());
  const symText = () => (symB.textContent = S && S.sym ? "Both sides" : "One side");
  symB.onclick = (e) => {
    e.stopPropagation();
    if (!S) return;
    S.sym = !S.sym;
    symText();
    want = true;
    inp.focus();
  };
  draftI.addEventListener("input", () => {
    if (!S) return;
    const v = parseFloat(draftI.value);
    S.draft = isNaN(v) ? 0 : Math.max(-60, Math.min(60, v));
    want = true;
  });
  draftI.addEventListener("keydown", (e) => {
    e.stopPropagation();
    if (e.key === "Enter") commit();
    else if (e.key === "Escape") close();
  });
  box.className = "cadcard";
  document.body.appendChild(box);
  ["pointerdown", "click", "keyup"].forEach((ev) => inp.addEventListener(ev, (e) => e.stopPropagation()));

  let S = null; // the open extrude
  let preview = null,
    want = false;

  function close() {
    if (S && S.extra) S.extra.forEach((x) => x.m.material && x.m.material.emissive && x.m.material.emissive.setHex(0));
    S = null;
    arrow.visible = false;
    box.style.display = opts.style.display = "none";
    if (preview) {
      scene.remove(preview);
      preview = null;
    }
  }
  function kind(t) {
    if (!S) return "new";
    if (S.mode) return S.mode; // chosen by hand on the badge
    if (S.sym) return S.sheet && !S.host ? "new" : "union";
    if (!S.sheet) return t >= 0 ? "union" : "subtract";
    return S.host ? (S.intoHost(t) ? "subtract" : "union") : "new";
  }
  const BADGE = { union: ["Union", "#1f9d55"], subtract: ["Subtract", "#c0392b"], intersect: ["Intersect", "#8e44ad"], new: ["New body", "#2f8cff"] };
  function setT(t, fromBox, exact) {
    S.t = exact || fromBox ? t : Math.round(t / STEP) * STEP;
    arrow.position.copy(S.o).addScaledVector(S.n, S.t);
    const kd = kind(S.t);
    badge.textContent = BADGE[kd][0];
    badge.style.background = BADGE[kd][1];
    unitL.textContent = UNITS[unitIndex].name;
    if (!fromBox) inp.value = Math.round(toDisplay(S.t) * 100) / 100;
    want = true;
    cardSync();
  }
  // The solid that this extrude adds or removes, in OCCT space
  function prism(k, t) {
    let F, startC, plane;
    if (!S.sheet) {
      F = S.face;
      startC = plane = S.n.dot(S.o);
    } else {
      F = t >= 0 ? S.back : S.front; // start from the side behind the motion
      startC = S.n.dot(center(k, F));
      plane = S.base;
    }
    let lo = startC,
      len = plane + t - startC;
    if (S.sym) {
      // both sides: from plane - |t| to plane + |t|
      lo = plane - Math.abs(t);
      len = 2 * Math.abs(t);
      F = k.translate(F, ...Object.values(toO(S.n.clone().multiplyScalar(lo - startC))));
    }
    if (S.off) F = k.translate(F, ...Object.values(toO(S.n.clone().multiplyScalar(S.off)))); // Start: Offset
    const v = Object.values(toO(S.n.clone().multiplyScalar(len)));
    if (S.draft) {
      try {
        // rebuild the face from its outline so its facing doesn't flip the taper
        const F2 = k.makeFace(k.getSubShapes(F, "wire")[0]);
        const d = k.draftPrism(F2, ...v, S.draft);
        if (Math.abs(k.getVolume(d)) > 1e-6) return d;
      } catch (e) {}
    }
    return k.extrude(F, ...v);
  }
  function allPrism(k, t) {
    let p = prism(k, t);
    (S.extra || []).forEach((x) => {
      const keep = S;
      Object.assign(x, { sym: keep.sym, draft: keep.draft, off: keep.off });
      S = x;
      try {
        p = k.fuse(p, prism(k, t));
      } finally {
        S = keep;
      }
    });
    return p;
  }
  function showPreview() {
    want = false;
    const k = K();
    if (!S || !k || Math.abs(S.t) < STEP / 2) {
      if (preview) scene.remove(preview), (preview = null);
      return;
    }
    try {
      const pm = meshFromSolid(k, allPrism(k, S.t), 0xffffff);
      const kd = kind(S.t);
      pm.material =
        kd === "subtract" || kd === "intersect"
          ? new THREE.MeshBasicMaterial({ color: kd === "subtract" ? 0xff5a5a : 0xb07cff, transparent: true, opacity: 0.45, depthWrite: false })
          : new THREE.MeshStandardMaterial({ color: 0xc3c8d0, metalness: 0.1, roughness: 0.55 });
      pm.renderOrder = 6;
      if (preview) scene.remove(preview);
      preview = pm;
      scene.add(pm);
    } catch (e) {}
  }

  function open(hit, add) {
    const k = K();
    if (!k) return toast("The shape engine is still loading. Try again in a moment.");
    const m = hit.object;
    const n = hit.face.normal.clone().transformDirection(m.matrixWorld).normalize();
    let s;
    try {
      s = solidOf(k, m);
    } catch (e) {
      return toast("Couldn't read that shape as a solid: " + (e.message || e));
    }
    const f = faceAt(k, s, hit.point, n);
    if (!f) return toast("Extrude works on flat faces and sketch shapes. That face is curved.");
    const st = { m, s, n, face: f, sheet: isSheet(m), t: 0 };
    st.o = center(k, f);
    if (st.sheet) {
      // both sides of the thin sketch sheet, and the plane it really sits on
      st.front = f;
      const back = null;
      let bf = null,
        bd = 1e9;
      k.getSubShapes(s, "face").forEach((q) => {
        if (k.surfaceType(q) !== "plane" || k.isSame(q, f)) return;
        const qm = k.meshShape(q, { linearDeflection: 0.05 });
        if (!qm.vertexCount || new V3(qm.normals[0], qm.normals[2], -qm.normals[1]).dot(n) > -0.99) return; // must face the other way
        const c = center(k, q),
          dd = Math.abs(c.clone().sub(st.o).dot(n));
        if (dd < 0.1 && dd > 1e-6 && c.clone().sub(st.o).dot(n) < 0 && dd < bd) {
          bd = dd;
          bf = q;
        }
      });
      st.back = back || bf || f;
      const cf = n.dot(st.o),
        cb = n.dot(center(k, st.back));
      // a host body this sketch sits on
      const sb = new THREE.Box3().setFromObject(m).expandByScalar(0.05);
      st.host = shapes.find((o) => o !== m && o.visible !== false && !o.userData.screw && !isSheet(o) && new THREE.Box3().setFromObject(o).intersectsBox(sb));
      st.base = cb;
      if (st.host) {
        const hb = new THREE.Box3().setFromObject(st.host);
        const ax = ["x", "y", "z"].find((a) => Math.abs(n[a]) > 0.99);
        if (ax) {
          const faces = [hb.min[ax], hb.max[ax]].map((v) => v * Math.sign(n[ax]));
          st.base = [cf, cb].sort((a, b) => Math.min(...faces.map((q) => Math.abs(q - a))) - Math.min(...faces.map((q) => Math.abs(q - b))))[0];
        }
        try {
          st.hs = solidOf(k, st.host);
        } catch (e) {
          st.host = null;
        }
      } else if (Math.abs(n.y) > 0.99 && Math.abs(Math.min(cf, cb)) < 0.03) st.base = 0; // on the plate
      st.o = st.o.clone().addScaledVector(n, st.base - cf);
      st.intoHost = (t) => {
        if (!st.hs) return false;
        const q = st.o.clone().addScaledVector(n, Math.sign(t || 1) * 0.05);
        try {
          return k.containsPoint(st.hs, toO(q), 1e-4);
        } catch (e) {
          return false;
        }
      };
    }
    if (add) {
      // Shift-tap more sketch profiles facing the same way: they extrude together
      if (!S || !st.sheet || !S.sheet || st.n.dot(S.n) < 0.999) return toast("Only sketch shapes facing the same way can be added.");
      (S.extra = S.extra || []).push(st);
      if (st.m.material && st.m.material.emissive) st.m.material.emissive.setHex(0x1d4f91);
      hint.textContent = 1 + S.extra.length + " profiles picked. They extrude together.";
      want = true;
      return;
    }
    st.sym = false;
    st.draft = 0;
    st.off = 0;
    offI.value = "";
    draftI.value = "";
    S = st;
    symText();
    arrow.quaternion.setFromUnitVectors(new V3(0, 1, 0), n);
    const sc = Math.max(0.6, camera.position.distanceTo(st.o) / 14);
    arrow.scale.setScalar(sc);
    arrow.visible = true;
    box.style.display = "flex";
    opts.style.display = "flex";
    startS.value = "p";
    extS.value = "d";
    offI.style.display = "none";
    setT(0);
    hint.textContent = "Drag the blue arrow or type a distance. Enter or tap empty space to finish, Esc to cancel.";
    setTimeout(() => inp.focus(), 0);
  }

  function commit() {
    const k = K();
    if (!S || !k) return close();
    const st = S,
      t = st.t;
    if (Math.abs(t) < STEP / 2) return close();
    let made = [],
      gone = [];
    try {
      const p = allPrism(k, t),
        kd = kind(t);
      const col = (o) => (o.material && o.material.color ? o.material.color.getHex() : 0xb4b9c2);
      const op = (a, b) => (kd === "union" ? k.fuse(a, b) : kd === "subtract" ? k.cut(a, b) : k.common(a, b));
      if (kd === "new" && !(st.sheet && !st.host)) {
        made = [meshFromSolid(k, p, 0xb4b9c2)];
        gone = st.sheet ? [st.m] : [];
      } else if (!st.sheet) {
        const r = clean(k, op(st.s, p));
        if (!(k.getVolume(r) > 1e-6)) throw new Error("nothing would be left");
        made = [meshFromSolid(k, r, col(st.m))];
        gone = [st.m];
      } else if (kd === "new") {
        made = [meshFromSolid(k, p, 0xb4b9c2)];
        gone = [st.m];
      } else {
        const r = clean(k, op(st.hs, p));
        made = [meshFromSolid(k, r, col(st.host))];
        gone = [st.m, st.host];
      }
    } catch (e) {
      toast("Extrude didn't work: " + (e.message || e));
      return close();
    }
    (st.extra || []).forEach((x) => {
      if (x.m.material && x.m.material.emissive) x.m.material.emissive.setHex(0);
      if (!gone.includes(x.m)) gone.push(x.m);
    });
    const keep = gone.includes(st.host) ? st.host : gone.includes(st.m) && !st.sheet ? st.m : null;
    if (made[0] && keep) made[0].userData.name = keep.userData.name;
    close();
    perform({
      redo() {
        gone.forEach(removeFromScene);
        made.forEach(addToScene);
      },
      undo() {
        made.forEach(removeFromScene);
        gone.forEach(addToScene);
      }
    });
    toast("Extruded " + fmt(Math.abs(t)) + ".", true);
  }

  // ---------- input ----------
  const shown = () => shapes.filter((s) => s.visible !== false && !s.userData.screw);
  let drag = null;
  function along(e) {
    setRay(e);
    const r = raycaster.ray,
      w = S.o.clone().sub(r.origin);
    const b = S.n.dot(r.direction),
      den = 1 - b * b;
    if (den < 1e-6) return null;
    return (b * r.direction.dot(w) - S.n.dot(w)) / den;
  }
  addEventListener(
    "pointerdown",
    (e) => {
      if (tool !== "extrude" || e.target !== el || e.button !== 0) return;
      e.stopImmediatePropagation();
      e.preventDefault();
      setRay(e);
      if (S && S.pickFrom) {
        const h = raycaster.intersectObjects(shown(), false).find((q) => q.face);
        S.pickFrom = false;
        fromB.style.background = "rgba(255,255,255,.14)";
        if (h) {
          S.off = S.n.dot(h.point) - S.n.dot(S.o);
          offI.value = Math.round(toDisplay(S.off) * 100) / 100;
          want = true;
        }
        return;
      }
      if (S && S.pickTo) {
        const h = raycaster.intersectObjects(shown(), false).find((q) => q.face);
        S.pickTo = false;
        toB.style.background = "rgba(255,255,255,.14)";
        if (h) setT(S.n.dot(h.point) - S.n.dot(S.o), false, true);
        return;
      }
      if (S && raycaster.intersectObject(arrow, true)[0]) {
        const a = along(e);
        if (a !== null) drag = { id: e.pointerId, a0: a, t0: S.t };
        return;
      }
      const hits = raycaster.intersectObjects(shown(), false).filter((h) => h.face);
      // a sketch lying on a face wins over the face under it
      const hit = hits.length ? hits.find((h) => h.distance - hits[0].distance < 0.05 && isSheet(h.object)) || hits[0] : null;
      if (S && hit && e.shiftKey && isSheet(hit.object) && hit.object !== S.m) return open(hit, true);
      if (S && hit && hit.object === S.m) {
        const a = along(e);
        if (a !== null) drag = { id: e.pointerId, a0: a, t0: S.t };
        return;
      }
      if (S) {
        if (!hit) return commit();
        commit();
      }
      if (hit) open(hit);
    },
    true
  );
  addEventListener(
    "pointermove",
    (e) => {
      if (!drag || e.pointerId !== drag.id || !S) return;
      const a = along(e);
      if (a !== null) setT(drag.t0 + a - drag.a0);
      e.stopImmediatePropagation();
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
    if (S && !isNaN(v)) setT(toScene(v), true);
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
    if (S && tool !== "extrude") close();
    if (want) showPreview();
    if (S) {
      const v = arrow.position.clone().addScaledVector(S.n, 1.9 * arrow.scale.x).project(camera);
      box.style.left = ((v.x + 1) / 2) * innerWidth + "px";
      box.style.top = ((1 - v.y) / 2) * innerHeight + "px";
    }
  })();
  window.cadExtrude = { open, commit, close, state: () => S };
})();
