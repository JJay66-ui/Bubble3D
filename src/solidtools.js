// Solid tools: Revolve, Loft, Sweep, Fill, Emboss (Create group); Shell, Offset Face, Replace Face,
// Split Body, Thread (Modify group). They use the shape engine (OCCT) through window.cadKit.
// Load after sketchtools.js.
(function () {
  const NEW = new Set(["revolve", "loft", "sweep", "fill", "emboss", "shell", "offsetface", "replaceface", "splitbody", "thread", "union", "subtract", "intersect", "scale", "mirror", "pattern"]);
  window.cadSolidTools = NEW;
  const host = document.getElementById("view");
  const toast = (t) => (window.cadToast ? window.cadToast(t, false) : (hint.textContent = t));
  const ok = (t) => (window.cadToast ? window.cadToast(t, true) : (hint.textContent = t));
  const KIT = () => window.cadKit;
  const KR = () => {
    if (!window.cadKernelReady || !window.occtKernel || !KIT()) throw new Error("the shape engine isn't loaded yet. Wait a moment and try again.");
    return window.occtKernel;
  };
  const others = (a) => ["x", "y", "z"].filter((k) => k !== a);
  const kv = (v) => ({ x: v.x, y: -v.z, z: v.y }); // app (x, y up, z) -> kernel (x, y, z up)
  const back = (x, y, z) => new THREE.Vector3(x, z, -y);
  const PI = Math.PI;

  // ------------------------------------------------------------ bar
  const bar = document.createElement("div");
  bar.className = "cadcard";
  bar.style.cssText =
    "position:fixed;left:50%;bottom:90px;transform:translateX(-50%);z-index:30;display:none;gap:8px;align-items:center;flex-wrap:wrap;justify-content:center;max-width:94vw;padding:9px 12px;border-radius:16px;background:rgba(28,31,38,.95);border:1px solid rgba(255,255,255,.18);color:#fff;font:13px -apple-system,sans-serif";
  document.body.appendChild(bar);
  const btn = (label, fn, bg) => {
    const b = document.createElement("button");
    b.textContent = label;
    b.style.cssText = "padding:7px 12px;border:none;border-radius:12px;color:#fff;font-size:13px;background:" + (bg || "rgba(255,255,255,.16)");
    b.addEventListener("click", (ev) => {
      ev.stopPropagation();
      Promise.resolve()
        .then(() => fn(b))
        .catch((e) => toast(label + " failed: " + (e && e.message ? e.message : e)));
    });
    return b;
  };
  const lab = (t) => {
    const s = document.createElement("span");
    s.textContent = t;
    return s;
  };
  const inp = (val, w) => {
    const i = document.createElement("input");
    i.type = "number";
    i.step = "any";
    i.value = val;
    i.style.cssText = "width:" + w + "px;padding:6px 8px;border-radius:10px;border:1px solid rgba(255,255,255,.25);background:rgba(0,0,0,.35);color:#fff;font-size:14px";
    ["pointerdown", "keydown", "keyup"].forEach((ev) => i.addEventListener(ev, (e) => e.stopPropagation()));
    return i;
  };
  const opt = { sx: 1, sy: 1, sz: 1, uniform: true, keep: true, keepCut: false, count: 3, space: 20, circular: false, total: 360, axis: "x", angle: 360, ruled: false, dome: 0, height: 2, raise: true, thick: 2, dist: 2, pitch: 1.5, depth: 0.9, internal: false };
  let status = null;
  const say = (t) => {
    if (status) status.textContent = t;
    hint.textContent = t;
  };

  // ------------------------------------------------------------ state
  let prof = null; // picked profile (sheet)
  let list = []; // loft sections
  let target = null; // split body target
  let matchMode = false; // replace face waiting for second tap
  const marked = new Set();
  function mark(m, on) {
    try {
      if (!m.material || !m.material.emissive) return;
      if (on) {
        m.userData._em = m.material.emissive.getHex();
        m.material.emissive.setHex(0x2a7a3a);
        marked.add(m);
      } else {
        m.material.emissive.setHex(m.userData._em || 0);
        marked.delete(m);
      }
    } catch (e) {}
  }
  function reset() {
    marked.forEach((m) => mark(m, false));
    prof = null;
    list = [];
    target = null;
    matchMode = false;
  }

  // ------------------------------------------------------------ geometry helpers
  const bodies = () => shapes.filter((s) => s.visible !== false && !s.userData.screw && !s.userData.isLine && s.parent === scene);
  function flatAxis(m) {
    const b = new THREE.Box3().setFromObject(m),
      sz = b.getSize(new THREE.Vector3());
    for (const a of ["y", "x", "z"]) if (sz[a] < 0.06 && others(a).every((o) => sz[o] > 0.1)) return { axis: a, box: b };
    return null;
  }
  const arcPoly = (c, r, n) => {
    const out = [];
    for (let i = 0; i < n; i++) out.push([c[0] + Math.cos((i / n) * 2 * PI) * r, c[1] + Math.sin((i / n) * 2 * PI) * r]);
    return out;
  };
  // the flat outline of a sketch shape: {poly:[[u,v]], P:{axis,d,sign}}
  function outlineOf(m) {
    const fa = flatAxis(m);
    if (!fa) return null;
    const u = m.userData;
    const [A, B] = others(fa.axis);
    const bc = fa.box.getCenter(new THREE.Vector3());
    const sign = u.outline ? u.outline.P.sign : 1;
    const d = u.outline ? (sign > 0 ? fa.box.max[fa.axis] : fa.box.min[fa.axis]) : fa.axis === "y" ? 0 : bc[fa.axis];
    const P = { axis: fa.axis, d, sign };
    if (u.outline && u.outline.P.axis === fa.axis) {
      const q = u.outline.poly;
      const mn = [Math.min(...q.map((p) => p[0])), Math.min(...q.map((p) => p[1]))],
        mx = [Math.max(...q.map((p) => p[0])), Math.max(...q.map((p) => p[1]))];
      const dx = bc[A] - (mn[0] + mx[0]) / 2,
        dy = bc[B] - (mn[1] + mx[1]) / 2; // it may have been moved
      return { poly: q.map((p) => [p[0] + dx, p[1] + dy]), P };
    }
    if (u.curve && u.curve.kind === "circle") {
      const c = [bc[A], bc[B]];
      return { poly: arcPoly(c, u.curve.r, 64), P };
    }
    if (u.loopPts && fa.axis === "y") return { poly: u.loopPts.map((q) => [q.x * m.scale.x + m.position.x, q.z * m.scale.z + m.position.z]), P };
    if (m.geometry && m.geometry.type === "CylinderGeometry" && fa.axis === "y") return { poly: arcPoly([bc.x, bc.z], (fa.box.max.x - fa.box.min.x) / 2, 64), P };
    if (m.geometry && m.geometry.type === "BoxGeometry" && Math.abs(m.rotation.y) < 1e-6)
      return {
        poly: [
          [fa.box.min[A], fa.box.min[B]],
          [fa.box.max[A], fa.box.min[B]],
          [fa.box.max[A], fa.box.max[B]],
          [fa.box.min[A], fa.box.max[B]]
        ],
        P
      };
    return null;
  }
  window.cadOutlineOf = outlineOf;
  function pts3(o) {
    const [A, B] = others(o.P.axis);
    let q = o.poly.filter((p, i, a) => i === 0 || Math.hypot(p[0] - a[i - 1][0], p[1] - a[i - 1][1]) > 1e-6);
    if (q.length > 1 && Math.hypot(q[0][0] - q[q.length - 1][0], q[0][1] - q[q.length - 1][1]) < 1e-6) q = q.slice(0, -1);
    return q.map((p) => {
      const v = new THREE.Vector3();
      v[A] = p[0];
      v[B] = p[1];
      v[o.P.axis] = o.P.d;
      return v;
    });
  }
  function wireK(k, P3) {
    const vs = P3.map((p) => {
      const q = kv(p);
      return k.makeVertex(q.x, q.y, q.z);
    });
    return k.makeWire(vs.map((v, i) => k.makeEdge(v, vs[(i + 1) % vs.length])));
  }
  const faceK = (k, P3) => k.makeFace(wireK(k, P3));
  const centroid3 = (P3) => P3.reduce((a, p) => a.add(p), new THREE.Vector3()).divideScalar(P3.length);

  function meshFrom(k, shape, solidMesh) {
    // exact solid with clean merged faces (same as Extrude / Fillet), when it's a single solid
    if (solidMesh && window.cadMeshFromSolid && !window.cadNoExactMesh) {
      try {
        let u = shape;
        try {
          u = k.unifySameDomain(shape) || shape;
        } catch (e) {}
        const em = window.cadMeshFromSolid(k, u, nextColor());
        em.userData.cutResult = false;
        return em;
      } catch (e) {}
    }
    const t = k.tessellate(shape, 0.05, 0.3);
    if (!t || !t.indices || !t.indices.length) throw new Error("the result has no surface to show");
    const P = new Float32Array(t.indices.length * 3);
    for (let i = 0; i < t.indices.length; i++) {
      const j = t.indices[i] * 3,
        v = back(t.positions[j], t.positions[j + 1], t.positions[j + 2]);
      P[3 * i] = v.x;
      P[3 * i + 1] = v.y;
      P[3 * i + 2] = v.z;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(P, 3));
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: nextColor(), metalness: 0.1, roughness: 0.6, side: THREE.DoubleSide }));
    m.userData.imported = true;
    m.userData.height = 0;
    m.userData.edges = new THREE.LineSegments(new THREE.EdgesGeometry(g, 30), new THREE.LineBasicMaterial({ color: 0xffffff }));
    m.add(m.userData.edges);
    if (solidMesh) m.userData.occtG = { geo: g, s: shape, ax: "y", lo: 0, H: 1 };
    return m;
  }
  function swap(remove, add) {
    perform({
      redo() {
        remove.forEach(removeFromScene);
        add.forEach(addToScene);
      },
      undo() {
        add.forEach(removeFromScene);
        remove.forEach(addToScene);
      }
    });
  }
  const solidOnly = (k, s) => KIT().asSolid(k, s);

  // ------------------------------------------------------------ line picking (for axes and paths)
  function pickLine(e) {
    setRay(e);
    const old = raycaster.params.Line ? raycaster.params.Line.threshold : 1;
    raycaster.params.Line = { threshold: 0.4 };
    const hit = raycaster.intersectObjects(
      lines.filter((o) => o.visible !== false && o.parent === scene && o.userData.a && o.userData.b),
      false
    )[0];
    raycaster.params.Line = { threshold: old };
    return hit ? hit.object : null;
  }
  function pickBody(e) {
    setRay(e);
    const hit = raycaster.intersectObjects(bodies(), false)[0];
    return hit ? hit : null;
  }
  // follow connected lines (any plane) into one ordered run of points
  function chain3(line) {
    const pool = lines.filter((o) => o.visible !== false && o.parent === scene && o.userData.a && o.userData.b);
    const near = (p, q) => p.distanceTo(q) < 0.03;
    const used = new Set([line]);
    const pts = [line.userData.a.clone(), line.userData.b.clone()];
    let closed = false;
    const extend = (atEnd) => {
      for (let g = 0; g < 4000; g++) {
        const tip = atEnd ? pts[pts.length - 1] : pts[0];
        if (pts.length > 2 && near(tip, atEnd ? pts[0] : pts[pts.length - 1])) {
          closed = true;
          return;
        }
        const nb = pool.filter((o) => !used.has(o) && (near(o.userData.a, tip) || near(o.userData.b, tip)));
        if (nb.length !== 1) return;
        const o = nb[0];
        used.add(o);
        const nx = near(o.userData.a, tip) ? o.userData.b.clone() : o.userData.a.clone();
        atEnd ? pts.push(nx) : pts.unshift(nx);
      }
    };
    extend(true);
    if (!closed) extend(false);
    if (closed) pts.pop();
    return { pts, closed, lines: Array.from(used) };
  }

  // ------------------------------------------------------------ live preview (Shapr3D style)
  // The result shows see-through first. Change the value and it updates live.
  // Enter or Done keeps it, Esc or Cancel drops it.
  let pend = null;
  const pv = document.createElement("div");
  pv.style.cssText =
    "position:fixed;left:50%;bottom:150px;transform:translateX(-50%);z-index:34;display:none;gap:8px;align-items:center;padding:8px 10px;border-radius:14px;background:rgba(28,31,38,.95);border:1px solid rgba(47,140,255,.7);color:#fff;font:13px -apple-system,sans-serif";
  const pvLab = document.createElement("span");
  const pvIn = document.createElement("input");
  pvIn.inputMode = "decimal";
  pvIn.style.cssText = "width:64px;padding:4px 6px;border-radius:8px;border:1px solid rgba(255,255,255,.25);background:#14171d;color:#fff;font-size:14px;text-align:center";
  const pvUnit = document.createElement("span");
  const pvBoth = document.createElement("button");
  const pvOk = document.createElement("button");
  const pvNo = document.createElement("button");
  [pvBoth, pvOk, pvNo].forEach((b) => (b.style.cssText = "padding:5px 10px;border:none;border-radius:9px;color:#fff;font-size:13px;background:rgba(255,255,255,.16)"));
  pvOk.style.background = "#2f8cff";
  pvOk.textContent = "Done";
  pvNo.textContent = "Cancel";
  // angle slider (drag to spin) and the result badge (New body / Union / Subtract), like Shapr3D
  const pvSlide = document.createElement("input");
  pvSlide.type = "range";
  pvSlide.min = 1;
  pvSlide.max = 360;
  pvSlide.style.cssText = "width:140px";
  const pvMode = document.createElement("button");
  pvMode.style.cssText = "padding:5px 10px;border:none;border-radius:9px;color:#fff;font-size:13px;font-weight:600";
  const MODES = { new: ["New body", "#2f8cff"], union: ["Union", "#1f9d55"], subtract: ["Subtract", "#c0392b"] };
  function modeText() {
    if (!pend) return;
    pvMode.textContent = MODES[pend.mode][0];
    pvMode.style.background = MODES[pend.mode][1];
    pvMode.style.display = pend.hosts && pend.hosts.length ? "" : "none";
  }
  pvMode.onclick = () => {
    if (!pend) return;
    const order = ["union", "subtract", "new"];
    pend.mode = order[(order.indexOf(pend.mode) + 1) % 3];
    modeText();
  };
  pvSlide.addEventListener("input", () => {
    if (!pend) return;
    pend.val = +pvSlide.value;
    pvIn.value = pvSlide.value;
    clearTimeout(pvT);
    pvT = setTimeout(pvShow, 60);
  });
  pv.append(pvLab, pvIn, pvUnit, pvSlide, pvBoth, pvMode, pvOk, pvNo);
  [pvSlide, pvMode].forEach((x) => ["pointerdown", "click", "keyup"].forEach((ev) => x.addEventListener(ev, (e) => e.stopPropagation())));
  // bodies the new solid touches or overlaps
  function hostsOf(m, old) {
    const k = KR(),
      kit = KIT();
    const bb = new THREE.Box3().setFromObject(m).expandByScalar(0.01);
    const out = [];
    bodies().forEach((b) => {
      if (old.includes(b) || b === m || flatAxis(b) || !new THREE.Box3().setFromObject(b).intersectsBox(bb)) return;
      try {
        const hs = solidOnly(k, kit.absSolid(k, b));
        const s = m.userData.occtG.s;
        const touch = Math.abs(k.getVolume(k.common(hs, s))) > 1e-6 || k.distanceBetween(hs, s) < 1e-3;
        if (touch) out.push({ b, hs });
      } catch (e) {}
    });
    return out;
  }
  pv.className = "cadcard";
  document.body.appendChild(pv);
  [pvIn, pvBoth, pvOk, pvNo].forEach((x) => ["pointerdown", "click", "keyup"].forEach((ev) => x.addEventListener(ev, (e) => e.stopPropagation())));
  function pvShow() {
    if (!pend) return;
    if (pend.mesh) scene.remove(pend.mesh);
    pend.mesh = null;
    try {
      const m = pend.build(pend.val, pend.both);
      m.userData._mat = m.material;
      m.material = new THREE.MeshStandardMaterial({ color: 0x6fb3ff, transparent: true, opacity: 0.55, depthWrite: false, side: THREE.DoubleSide });
      m.raycast = () => {};
      scene.add(m);
      pend.mesh = m;
      pvLab.style.color = "";
      if (!pend.hosts) {
        pend.hosts = hostsOf(m, pend.old);
        pend.mode = pend.hosts.length ? "union" : "new";
      }
      modeText();
    } catch (e) {
      pvLab.style.color = "#ff8a80";
      hint.textContent = "Can't make that: " + (e.message || e);
    }
  }
  function offer(o) {
    pvCancel();
    pend = Object.assign({ both: false }, o);
    pvLab.textContent = o.label || "";
    pvLab.style.display = o.label ? "" : "none";
    pvIn.style.display = pvUnit.style.display = o.label ? "" : "none";
    pvIn.value = o.val !== undefined ? o.val : "";
    pvUnit.textContent = o.unit || "";
    pvBoth.style.display = o.canBoth ? "" : "none";
    pvSlide.style.display = o.unit === "°" ? "" : "none";
    if (o.val !== undefined) pvSlide.value = o.val;
    pvBoth.textContent = "One side";
    pv.style.display = "flex";
    pvShow();
    if (o.label) setTimeout(() => (pvIn.focus(), pvIn.select()), 0);
  }
  function pvCancel() {
    if (!pend) return;
    if (pend.mesh) scene.remove(pend.mesh);
    pend = null;
    pv.style.display = "none";
  }
  function pvDone() {
    if (!pend) return;
    const p = pend;
    if (!p.mesh) return toast("Fix the value first: the preview isn't valid.");
    scene.remove(p.mesh);
    p.mesh.material = p.mesh.userData._mat;
    delete p.mesh.raycast;
    pend = null;
    pv.style.display = "none";
    if (p.mode !== "new" && p.hosts && p.hosts.length) {
      try {
        const k = KR();
        let tool = p.mesh.userData.occtG.s;
        if (p.mode === "union") {
          let r = tool;
          p.hosts.forEach((h) => (r = k.fuse(h.hs, r)));
          swap(p.old.concat(p.hosts.map((h) => h.b)), [meshFrom(k, solidOnly(k, r), true)]);
        } else {
          const outs = p.hosts.map((h) => meshFrom(k, solidOnly(k, k.cut(h.hs, tool)), true));
          swap(p.old.concat(p.hosts.map((h) => h.b)), outs);
        }
        ok((p.mode === "union" ? "Joined into " : "Cut from ") + p.hosts.length + " bod" + (p.hosts.length > 1 ? "ies." : "y."));
        if (p.after) p.after();
        return;
      } catch (e) {
        toast("Couldn't " + p.mode + ": " + (e.message || e) + ". Kept it as a new body.");
      }
    }
    swap(p.old, [p.mesh]);
    ok(p.msg ? p.msg(p.val) : "Done.");
    if (p.after) p.after();
  }
  let pvT = 0;
  pvIn.addEventListener("input", () => {
    const v = parseFloat(pvIn.value);
    if (!pend || isNaN(v)) return;
    pend.val = v;
    pvSlide.value = v;
    clearTimeout(pvT);
    pvT = setTimeout(pvShow, 120);
  });
  pvIn.addEventListener("keydown", (e) => {
    e.stopPropagation();
    if (e.key === "Enter") pvDone();
    if (e.key === "Escape") pvCancel();
  });
  pvBoth.onclick = () => {
    if (!pend) return;
    pend.both = !pend.both;
    pvBoth.textContent = pend.both ? "Both sides" : "One side";
    pvShow();
  };
  pvOk.onclick = pvDone;
  pvNo.onclick = pvCancel;
  addEventListener("keydown", (e) => {
    if (!pend || /INPUT|TEXTAREA/.test(e.target.tagName)) return;
    if (e.key === "Enter") pvDone();
    if (e.key === "Escape") pvCancel();
  });
  setInterval(() => {
    if (pend && tool !== pend.tool) pvCancel();
  }, 200);

  // ------------------------------------------------------------ Revolve
  function doRevolve(axisLine) {
    const first = prof;
    offer({
      tool: "revolve",
      label: "Angle",
      unit: "°",
      val: Math.max(1, Math.min(360, opt.angle)),
      canBoth: true,
      old: [first],
      build: (ang, both) => revolveMesh(first, axisLine, ang, both),
      msg: (ang) => "Revolved " + ang + "°. Undo brings the flat shape back.",
      after: reset
    });
    say("Type the angle (or keep 360) and press Enter. Both sides spins half each way.");
  }
  function revolveMesh(prof, axisLine, angIn, both) {
    const k = KR(),
      o = outlineOf(prof);
    if (!o) throw new Error("the profile must be a flat sketch shape");
    const P3 = pts3(o),
      face = faceK(k, P3);
    const a = kv(axisLine.userData.a),
      b = kv(axisLine.userData.b);
    const d = { x: b.x - a.x, y: b.y - a.y, z: b.z - a.z },
      L = Math.hypot(d.x, d.y, d.z);
    if (L < 1e-6) throw new Error("that axis line has no length");
    const ax = { point: a, direction: { x: d.x / L, y: d.y / L, z: d.z / L } };
    const ang = Math.max(1, Math.min(360, angIn));
    opt.angle = ang;
    let sol;
    if (both && ang < 359.9) {
      sol = k.fuse(k.revolve(face, ax, (ang * PI) / 360), k.revolve(face, ax, (-ang * PI) / 360));
      try {
        sol = k.unifySameDomain(sol);
      } catch (e) {}
    } else if (ang >= 359.9) {
      // a single full turn can stall the engine, so turn two halves and join them
      sol = k.fuse(k.revolve(face, ax, PI), k.revolve(face, ax, -PI));
      try {
        sol = k.unifySameDomain(sol);
      } catch (e) {}
    } else sol = k.revolve(face, ax, (ang * PI) / 180);
    sol = solidOnly(k, sol);
    if (Math.abs(k.getVolume(sol)) < 1e-6) throw new Error("nothing to spin. The profile may lie on the axis.");
    return meshFrom(k, sol, true);
  }

  // ------------------------------------------------------------ Loft
  function resample(P3, N) {
    const q = P3.map((p) => p.clone());
    while (q.length < N) {
      let bi = 0,
        bl = -1;
      for (let i = 0; i < q.length; i++) {
        const l = q[i].distanceTo(q[(i + 1) % q.length]);
        if (l > bl) {
          bl = l;
          bi = i;
        }
      }
      q.splice(bi + 1, 0, q[bi].clone().add(q[(bi + 1) % q.length]).multiplyScalar(0.5));
    }
    return q;
  }
  function align(prevP, P) {
    const n = P.length;
    let best = P,
      bs = Infinity;
    for (const rev of [false, true]) {
      const base = rev ? P.slice().reverse() : P;
      for (let sh = 0; sh < n; sh++) {
        let s = 0;
        for (let i = 0; i < n; i++) s += prevP[i].distanceToSquared(base[(i + sh) % n]);
        if (s < bs) {
          bs = s;
          best = base.map((_, i) => base[(i + sh) % n]);
        }
      }
    }
    return best;
  }
  function doLoft() {
    if (list.length < 2) return toast("Tap at least two flat sketch shapes first.");
    const secs = list.slice();
    offer({
      tool: "loft",
      old: secs,
      build: () => loftMesh(secs),
      msg: () => "Lofted " + secs.length + " shapes.",
      after: () => {
        reset();
        setBar("loft");
      }
    });
  }
  function loftMesh(list) {
    const k = KR();
    let polys = list.map((m) => {
      const o = outlineOf(m);
      if (!o) throw new Error("every section must be a flat sketch shape");
      return pts3(o);
    });
    const N = Math.max(...polys.map((p) => p.length));
    polys = polys.map((p) => resample(p, N));
    for (let i = 1; i < polys.length; i++) polys[i] = align(polys[i - 1], polys[i]);
    const wires = polys.map((p) => wireK(k, p));
    let sol = k.loft(wires, true, !!opt.ruled);
    sol = solidOnly(k, sol);
    return meshFrom(k, sol, true);
  }

  // ------------------------------------------------------------ Sweep
  function doSweep(line) {
    const first = prof;
    offer({
      tool: "sweep",
      old: [first],
      build: () => sweepMesh(first, line),
      msg: () => "Swept along the path. Undo brings the flat shape back.",
      after: reset
    });
    say("Check the preview, then press Enter or Done.");
  }
  function sweepMesh(prof, line) {
    const k = KR(),
      o = outlineOf(prof);
    if (!o) throw new Error("the profile must be a flat sketch shape");
    const ch = chain3(line);
    let pts = ch.pts;
    if (pts.length < 2) throw new Error("that path is too short");
    let P3 = pts3(o);
    const c = centroid3(P3);
    if (c.distanceTo(pts[pts.length - 1]) < c.distanceTo(pts[0])) pts = pts.slice().reverse();
    // start the profile at the beginning of the path
    const mv = pts[0].clone().sub(c);
    P3 = P3.map((p) => p.clone().add(mv));
    const wire = wireK(k, P3);
    const curved = line.userData.curve && pts.length > 3;
    let spine;
    if (curved) spine = k.makeWire([k.interpolatePoints(pts.map(kv), false)]);
    else {
      const vs = pts.map((p) => {
        const q = kv(p);
        return k.makeVertex(q.x, q.y, q.z);
      });
      const es = [];
      for (let i = 0; i + 1 < vs.length; i++) es.push(k.makeEdge(vs[i], vs[i + 1]));
      spine = k.makeWire(es);
    }
    let sol = k.sweepFull(wire, spine, {});
    sol = solidOnly(k, sol);
    if (Math.abs(k.getVolume(sol)) < 1e-6) throw new Error("the sweep came out empty. Try a profile that sits square to the path.");
    return meshFrom(k, sol, true);
  }

  // ------------------------------------------------------------ Fill
  function doFill(h) {
    const k = KR();
    let P3,
      nrm = null;
    if (h.mesh) {
      const o = outlineOf(h.mesh);
      if (!o) throw new Error("tap a closed sketch shape or a closed loop of lines");
      P3 = pts3(o);
      nrm = new THREE.Vector3();
      nrm[o.P.axis] = o.P.sign;
    } else {
      const ch = chain3(h.line);
      if (!ch.closed) throw new Error("that line chain isn't closed. Fill needs a closed outline.");
      P3 = ch.pts;
      if (h.line.userData.plane) {
        nrm = new THREE.Vector3();
        nrm[h.line.userData.plane.axis] = h.line.userData.plane.sign;
      }
    }
    const vs = P3.map((p) => {
      const q = kv(p);
      return k.makeVertex(q.x, q.y, q.z);
    });
    const es = vs.map((v, i) => k.makeEdge(v, vs[(i + 1) % vs.length]));
    const dome = (opt.dome || 0) / 10;
    const o2 = {};
    if (Math.abs(dome) > 1e-6 && nrm) {
      const c = centroid3(P3).addScaledVector(nrm, dome);
      o2.points = [kv(c)];
    }
    const f = k.fillSurface(es, o2);
    const m = meshFrom(k, f, false);
    perform({
      redo() {
        addToScene(m);
      },
      undo() {
        removeFromScene(m);
      }
    });
    ok("Surface filled across the outline" + (o2.points ? " with a " + opt.dome + " mm dome." : ". Add a dome height to bulge it."));
  }

  // ------------------------------------------------------------ Emboss / Deboss
  function doEmboss(raise) {
    if (!prof) return toast("Tap a flat sketch shape or text first.");
    const k = KR(),
      kit = KIT();
    const o = outlineOf(prof);
    let faceShape;
    if (o) faceShape = faceK(k, pts3(o));
    else if (prof.userData.isText) throw new Error("text emboss uses the text's own extrude: tap the text face and drag its arrow");
    else throw new Error("tap a flat sketch shape");
    const n = new THREE.Vector3();
    n[o.P.axis] = o.P.sign;
    const h = Math.max(0.01, opt.height / 10) * (raise ? 1 : -1);
    const nk = kv(n);
    const tool = k.extrude(faceShape, nk.x * h, nk.y * h, nk.z * h);
    const box = new THREE.Box3().setFromObject(prof).expandByScalar(0.05);
    const hosts = bodies().filter((b) => b !== prof && !flatAxis(b) && new THREE.Box3().setFromObject(b).intersectsBox(box));
    const out = [],
      gone = [prof];
    if (!hosts.length) {
      if (!raise) throw new Error("there's no solid under that shape to cut into");
      out.push(meshFrom(k, solidOnly(k, tool), true));
    } else
      hosts.forEach((hm) => {
        const hs = kit.absSolid(k, hm);
        let r = raise ? k.fuse(hs, tool) : k.cut(hs, tool);
        r = solidOnly(k, r);
        out.push(meshFrom(k, r, true));
        gone.push(hm);
      });
    swap(gone, out);
    ok((raise ? "Raised " : "Recessed ") + opt.height + " mm into " + (hosts.length || "no") + " object(s). It goes straight out, it doesn't bend around curves.");
    reset();
  }

  // ------------------------------------------------------------ Shell
  function kernelFaceFor(k, f) {
    const faces = k.getSubShapes(k.__shellSolid, "face");
    let best = null,
      bd = Infinity;
    faces.forEach((kf) => {
      const b = KIT().bbox(k, kf);
      const c = back((b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, (b.min[2] + b.max[2]) / 2);
      const inside = [0, 1, 2].every((i) => true);
      const lo = back(b.min[0], b.min[1], b.min[2]),
        hi = back(b.max[0], b.max[1], b.max[2]);
      const mn = new THREE.Vector3(Math.min(lo.x, hi.x), Math.min(lo.y, hi.y), Math.min(lo.z, hi.z)),
        mx = new THREE.Vector3(Math.max(lo.x, hi.x), Math.max(lo.y, hi.y), Math.max(lo.z, hi.z));
      const cl = f.c.clone().clamp(mn, mx);
      const d = cl.distanceTo(f.c) + c.distanceTo(f.c) * 0.01;
      if (d < bd) {
        bd = d;
        best = kf;
      }
    });
    return { best, bd };
  }
  function doShell() {
    const sel = window.cadSelFaces ? window.cadSelFaces() : [];
    if (!sel.length) return toast("Pick a face with the Select tool first. That face becomes the open side.");
    const k = KR(),
      m = sel[0].mesh;
    const s = solidOnly(k, KIT().absSolid(k, m));
    k.__shellSolid = s;
    const kfs = [];
    sel.filter((f) => f.mesh === m).forEach((f) => {
      const r = kernelFaceFor(k, f);
      if (r.best !== null && r.bd < 1) kfs.push(r.best);
    });
    delete k.__shellSolid;
    if (!kfs.length) throw new Error("couldn't find the selected face on the solid");
    const t = Math.max(0.01, opt.thick / 10);
    let r = null,
      used = t,
      err = null;
    for (let i = 0; i < 4 && !r; i++) {
      try {
        r = k.shell(s, kfs, -used, 1e-3);
      } catch (e) {
        err = e;
        used /= 2;
      }
    }
    if (!r) throw new Error((err && err.message) || "the wall is too thick for this shape. Try a thinner wall.");
    r = solidOnly(k, r);
    const nm = meshFrom(k, r, true);
    swap([m], [nm]);
    ok("Shelled with " + (used * 10).toFixed(1) + " mm walls" + (used < t ? " (thinner than asked: the shape was too small)." : "."));
  }

  // ------------------------------------------------------------ Offset face / Replace face
  function faceNear(m, pt) {
    const T = window.cadTopo(m);
    let best = null,
      bd = Infinity;
    T.faces.forEach((f) => {
      if (!f.planar) return;
      const d = Math.abs(f.n.dot(pt.clone().sub(f.c)));
      const dd = d * 3 + f.c.distanceTo(pt) * 0.05;
      if (d < 0.15 && dd < bd) {
        bd = dd;
        best = f;
      }
    });
    return best;
  }
  function doOffsetFace(sign) {
    const sel = window.cadSelFaces ? window.cadSelFaces() : [];
    if (!sel.length) return toast("Pick a flat face with the Select tool first.");
    if (!window.cadFaceExtrude) return toast("Face moving isn't available.");
    window.cadFaceExtrude(sign * (opt.dist / 10));
  }
  function doReplaceTap(e) {
    const sel = window.cadSelFaces ? window.cadSelFaces() : [];
    const f1 = sel[0];
    if (!f1) return toast("Pick the face to move with the Select tool first.");
    const hit = pickBody(e);
    if (!hit) return toast("Tap the face it should line up with.");
    const f2 = faceNear(hit.object, hit.point);
    if (!f2) return toast("Tap a flat face to match.");
    if (Math.abs(f1.n.dot(f2.n)) < 0.99) return toast("The two faces must be parallel.");
    const d = f2.c.clone().sub(f1.c).dot(f1.n);
    if (Math.abs(d) < 1e-3) return ok("Those faces are already flush.");
    matchMode = false;
    window.cadFaceExtrude(d);
    setBar("replaceface");
  }

  // ------------------------------------------------------------ Split body
  function planeFaceK(k, c, n, size) {
    let u = Math.abs(n.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
    u = u.clone().cross(n).normalize();
    const v = n.clone().cross(u).normalize();
    const P3 = [
      c.clone().addScaledVector(u, size).addScaledVector(v, size),
      c.clone().addScaledVector(u, -size).addScaledVector(v, size),
      c.clone().addScaledVector(u, -size).addScaledVector(v, -size),
      c.clone().addScaledVector(u, size).addScaledVector(v, -size)
    ];
    return faceK(k, P3);
  }
  function doSplit(kind) {
    let m = target;
    let c, n;
    if (kind === "face") {
      const sel = window.cadSelFaces ? window.cadSelFaces() : [];
      if (!sel.length || !sel[0].planar) return toast("Pick a flat face with the Select tool first.");
      m = m || sel[0].mesh;
      c = sel[0].c.clone();
      n = sel[0].n.clone();
    } else {
      if (!m) return toast("Tap the body you want to split first.");
      c = new THREE.Box3().setFromObject(m).getCenter(new THREE.Vector3());
      n = new THREE.Vector3();
      n[kind] = 1;
    }
    if (!m) return toast("Tap the body you want to split first.");
    const k = KR();
    const s = solidOnly(k, KIT().absSolid(k, m));
    const tool = planeFaceK(k, c, n, 5000);
    const r = k.split(s, [tool]);
    const sol = k.getSubShapes(r, "solid");
    if (sol.length < 2) throw new Error("the cutting plane doesn't pass through the body");
    const out = sol.map((x) => meshFrom(k, x, true));
    swap([m], out);
    ok("Split into " + out.length + " bodies. Use Move to pull them apart.");
    reset();
    setBar("splitbody");
  }

  // ------------------------------------------------------------ Thread
  function cylInfo(m) {
    if (!m.geometry || m.geometry.type !== "CylinderGeometry" || m.userData.imported) return null;
    if (Math.abs(m.rotation.x) + Math.abs(m.rotation.z) > 1e-6) return null;
    const b = new THREE.Box3().setFromObject(m);
    return { r: (b.max.x - b.min.x) / 2, cx: (b.max.x + b.min.x) / 2, cz: (b.max.z + b.min.z) / 2, y0: b.min.y, H: b.max.y - b.min.y };
  }
  function doThread(m) {
    const ci = cylInfo(m);
    if (!ci || ci.H < 0.2) throw new Error("tap a round rod or cylinder (extrude a circle first)");
    const k = KR();
    const pitch = Math.max(0.02, opt.pitch / 10),
      depth = Math.min(Math.max(0.01, opt.depth / 10), ci.r * 0.6);
    const cyl = k.makeCylinder(ci.r, ci.H);
    const gr = k.threadGroove({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 }, {
      pitch,
      length: ci.H,
      coverRadius: ci.r,
      rootRadius: ci.r - depth,
      coverHalfWidth: pitch * 0.45,
      rootHalfWidth: pitch * 0.15
    });
    let rod = solidOnly(k, k.cut(cyl, gr));
    rod = k.translate(rod, ci.cx, -ci.cz, ci.y0);
    if (!opt.internal) {
      const nm = meshFrom(k, rod, true);
      swap([m], [nm]);
      ok("External thread cut: pitch " + opt.pitch + " mm, depth " + opt.depth + " mm.");
      return;
    }
    // internal: the tapped cylinder is the hole-maker. Cut the threaded shape out of whatever it overlaps.
    const box = new THREE.Box3().setFromObject(m).expandByScalar(0.02);
    const hosts = bodies().filter((b) => b !== m && new THREE.Box3().setFromObject(b).intersectsBox(box));
    if (!hosts.length) throw new Error("push the cylinder into a body first, then tap it to thread the hole");
    const out = [];
    hosts.forEach((hm) => {
      const r = solidOnly(k, k.cut(KIT().absSolid(k, hm), rod));
      out.push(meshFrom(k, r, true));
    });
    swap([m].concat(hosts), out);
    ok("Threaded hole cut in " + out.length + " object(s). The cylinder was used up.");
  }


  // ------------------------------------------------------------ Union / Subtract / Intersect
  const solidsOf = (k, r) => {
    const so = k.getSubShapes(r, "solid");
    return so.length ? so : [solidOnly(k, r)];
  };
  // Flat shapes in one plane: a union is a 2D merge into ONE flat shape (no thin slabs, no leftovers).
  const flatInfo = (m) => {
    if (m.userData.kface) return m.userData.kface.P;
    const o = outlineOf(m);
    return o ? o.P : null;
  };
  window.cadFlatInfo = (m) => flatInfo(m);
  const flatShape = (k, m) => (m.userData.kface ? m.userData.kface.s : k.makeFace(wireK(k, pts3(outlineOf(m)))));
  function flatUnion(list) {
    const Ps = list.map(flatInfo);
    if (Ps.some((q) => !q) || Ps.some((q) => q.axis !== Ps[0].axis || Math.abs(q.d - Ps[0].d) > 0.03)) return null;
    const k = KR();
    const onPlane = (m, P) => {
      let fc = flatShape(k, m);
      const dd = Ps[0].d - P.d; // drawn at a slightly different height: line it up exactly
      if (Math.abs(dd) > 1e-9) {
        const v = new THREE.Vector3();
        v[Ps[0].axis] = dd;
        const o = kv(v);
        fc = k.translate(fc, o.x, o.y, o.z);
      }
      return fc;
    };
    let f = onPlane(list[0], Ps[0]);
    for (let i = 1; i < list.length; i++) f = k.fuse(f, onPlane(list[i], Ps[i]));
    try {
      f = k.unifySameDomain(f);
    } catch (e) {}
    const mesh = meshFrom(k, f, false);
    mesh.userData.kface = { s: f, P: Ps[0] };
    swap(list, [mesh]);
    ok("United " + list.length + " flat shapes into one. Tap it to extrude.");
    return [mesh];
  }
  // Extrude a flat sketch into a clean closed solid straight from its outline (no triangle patching).
  window.cadFlatExtrude = function (m, n, signed) {
    const P = flatInfo(m);
    if (!P) return false;
    const k = KR();
    const shape = flatShape(k, m);
    const d = kv(n.clone().multiplyScalar(signed));
    let sol = k.extrude(shape, d.x, d.y, d.z);
    try {
      sol = k.unifySameDomain(sol);
    } catch (e) {}
    const mesh = meshFrom(k, sol, true);
    swap([m], [mesh]);
    return true;
  };
  function doBool(kind, A, B) {
    if (kind === "union" && !A.userData.height && !B.userData.height) {
      const fu = flatUnion([A, B]);
      if (fu) return fu;
    }
    const k = KR(),
      kit = KIT();
    const a = solidOnly(k, kit.absSolid(k, A)),
      b = solidOnly(k, kit.absSolid(k, B));
    const va = Math.abs(k.getVolume(a));
    let r;
    if (kind === "union") r = k.fuse(a, b);
    else if (kind === "subtract") r = k.cut(a, b);
    else r = k.common(a, b);
    const sols = solidsOf(k, r).filter((x) => Math.abs(k.getVolume(x)) > 1e-6);
    if (!sols.length) throw new Error(kind === "intersect" ? "those two bodies don't overlap" : "nothing was left");
    if (kind === "union" && sols.length > 1) {
      // they only meet at an edge or point, or sit apart: keep them together as one object instead of failing
      const one = meshFrom(k, r, false);
      swap([A, B], [one]);
      ok("Joined into one object. They only touch at an edge or a point (or have a small gap), so they could not melt into a single solid. Push them into each other to fully merge.");
      return [one];
    }
    if (kind === "subtract" && sols.length === 1 && Math.abs(Math.abs(k.getVolume(sols[0])) - va) < 1e-5) throw new Error("the second body doesn't overlap the first, so nothing was cut");
    const out = sols.map((x) => meshFrom(k, x, true));
    if (kind === "subtract" && !opt.keepCut) swap([A, B], out);
    else if (kind === "subtract") swap([A], out);
    else swap([A, B], out);
    ok((kind === "union" ? "United" : kind === "subtract" ? "Subtracted" : "Kept the overlap of") + " the two bodies" + (out.length > 1 ? " into " + out.length + " pieces." : "."));
    return out;
  }
  // Highlighted bodies + tapping Union / Subtract / Intersect = it just happens.
  // several bodies at once (Union / Intersect)
  let many = [],
    manyBtn = document.createElement("button");
  function runMany() {
    if (many.length < 2) return;
    const list = many.slice(),
      kind = tool;
    list.forEach((m) => mark(m, false));
    many = [];
    manyBtn.style.display = "none";
    try {
      if (kind === "union" && flatUnion(list)) return;
      let cur = list[0];
      for (let i = 1; i < list.length; i++) cur = doBool(kind, cur, list[i])[0];
      ok((kind === "union" ? "Joined " : "Kept the overlap of ") + list.length + " bodies into one.");
    } catch (err) {
      toast((kind === "union" ? "Union" : "Intersect") + " failed: " + (err && err.message ? err.message : err));
    }
  }
  addEventListener("keydown", (e) => {
    if (e.key === "Enter" && many.length >= 2 && (tool === "union" || tool === "intersect") && !/INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) runMany();
  });
  function autoBool(kind) {
    const sel = (window.cadSelObjs ? window.cadSelObjs() : []).filter((m) => bodies().includes(m));
    if (typeof selected !== "undefined" && selected && bodies().includes(selected) && !sel.includes(selected)) sel.push(selected);
    if (sel.length === 1) {
      prof = sel[0];
      mark(prof, true);
      if (status) status.textContent = "The highlighted body is the first one. Now tap the second.";
      say("First body is the highlighted one. Now tap the second.");
      return;
    }
    if (sel.length < 2) return;
    if (kind === "union") {
      try {
        if (flatUnion(sel)) {
          bar.style.display = "none";
          return;
        }
      } catch (err) {
        toast("Union failed: " + (err && err.message ? err.message : err));
        return;
      }
    }
    bar.style.display = "none"; // already highlighted: no "tap the first body" prompt needed
    let cur = sel[0];
    try {
      for (let i = 1; i < sel.length; i++) {
        const out = doBool(kind, cur, sel[i]);
        if (kind === "subtract" && opt.keepCut) {
          /* base stays the first result */
        }
        cur = out[0];
      }
      if (sel.length > 2) ok((kind === "union" ? "United " : kind === "subtract" ? "Subtracted from " : "Kept the overlap of ") + sel.length + " highlighted bodies.");
    } catch (err) {
      toast((kind === "union" ? "Union" : kind === "subtract" ? "Subtract" : "Intersect") + " failed: " + (err && err.message ? err.message : err));
    }
  }

  // ------------------------------------------------------------ baking copies (Scale / Mirror / Pattern)
  function bake(m, fn, flip) {
    m.updateMatrixWorld(true);
    let g = m.geometry;
    if (g.index) g = g.toNonIndexed();
    const pos = g.attributes.position,
      P = new Float32Array(pos.count * 3);
    const v = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld);
      fn(v);
      P[3 * i] = v.x;
      P[3 * i + 1] = v.y;
      P[3 * i + 2] = v.z;
    }
    if (flip)
      for (let i = 0; i < pos.count; i += 3)
        for (let c = 0; c < 3; c++) {
          const t = P[3 * (i + 1) + c];
          P[3 * (i + 1) + c] = P[3 * (i + 2) + c];
          P[3 * (i + 2) + c] = t;
        }
    const ng = new THREE.BufferGeometry();
    ng.setAttribute("position", new THREE.BufferAttribute(P, 3));
    ng.computeVertexNormals();
    const mat = m.material.clone();
    mat.side = THREE.DoubleSide;
    const nm = new THREE.Mesh(ng, mat);
    nm.userData.imported = true;
    nm.userData.height = 0;
    nm.userData.edges = new THREE.LineSegments(new THREE.EdgesGeometry(ng, 30), new THREE.LineBasicMaterial({ color: 0xffffff }));
    nm.add(nm.userData.edges);
    return nm;
  }
  const centerOf = (m) => new THREE.Box3().setFromObject(m).getCenter(new THREE.Vector3());
  function copyLine(l, fn) {
    const a = fn(l.userData.a.clone()),
      b = fn(l.userData.b.clone());
    const nl = new THREE.Line(new THREE.BufferGeometry().setFromPoints([a, b]), l.material.clone());
    nl.renderOrder = l.renderOrder;
    nl.userData.isLine = true;
    nl.userData.used = l.userData.used;
    nl.userData.a = a;
    nl.userData.b = b;
    if (l.userData.plane) nl.userData.plane = { axis: l.userData.plane.axis, d: a[l.userData.plane.axis], sign: l.userData.plane.sign };
    return nl;
  }
  function doScale() {
    if (!target) return toast("Tap the body you want to resize first.");
    const m = target,
      c = centerOf(m),
      f = opt.uniform ? [opt.sx, opt.sx, opt.sx] : [opt.sx, opt.sy, opt.sz];
    if (f.some((x) => !(x > 0.001))) return toast("Scale factors must be above zero.");
    const nm = bake(m, (v) => v.sub(c).multiply(new THREE.Vector3(f[0], f[1], f[2])).add(c));
    // keep it sitting on the plate if it started there
    const b0 = new THREE.Box3().setFromObject(m).min.y,
      b1 = new THREE.Box3().setFromObject(nm).min.y;
    if (Math.abs(b0) < 0.02) nm.position.y -= b1;
    swap([m], [nm]);
    ok("Scaled by " + f.map((x) => Math.round(x * 1000) / 1000).join(" × ") + ". Undo puts it back.");
    reset();
    setBar("scale");
  }
  function mirrorFn(n, p) {
    // reflect across the plane through p with unit normal n
    return (v) => v.sub(n.clone().multiplyScalar(2 * v.clone().sub(p).dot(n)));
  }
  function doMirror(kind, lineObj) {
    if (!target) return toast("Tap the body or line to mirror first.");
    let n = new THREE.Vector3(),
      p = new THREE.Vector3();
    if (kind === "x" || kind === "z") n[kind] = 1;
    else if (kind === "y") {
      n.set(0, 1, 0);
      p = centerOf(target).clone();
      p.y = new THREE.Box3().setFromObject(target).max.y; // flip over its top face
    } else if (kind === "face") {
      const sel = window.cadSelFaces ? window.cadSelFaces() : [];
      if (!sel.length || !sel[0].planar) return toast("Pick a flat face with the Select tool first.");
      n = sel[0].n.clone();
      p = sel[0].c.clone();
    } else if (kind === "line") {
      const a = lineObj.userData.a,
        b = lineObj.userData.b,
        d = b.clone().sub(a).normalize();
      const ax = lineObj.userData.plane ? lineObj.userData.plane.axis : "y";
      const an = new THREE.Vector3();
      an[ax] = 1;
      n = d.clone().cross(an);
      if (n.length() < 1e-6) return toast("That line is square to its own plane.");
      n.normalize();
      p = a.clone();
    }
    const fn = mirrorFn(n, p);
    if (target.userData.isLine) {
      const nl = copyLine(target, fn);
      swap([], [nl]);
    } else {
      const nm = bake(target, fn, true);
      swap(opt.keep ? [] : [target], [nm]);
    }
    ok("Mirrored. " + (opt.keep ? "The original stays." : "The original was replaced."));
    reset();
    setBar("mirror");
  }
  function doPattern(center) {
    if (!target) return toast("Tap the body or line to repeat first.");
    const n = Math.max(2, Math.min(60, Math.round(opt.count)));
    const copies = [];
    const sp = opt.space / 10;
    for (let i = 1; i < n; i++) {
      let fn;
      if (!opt.circular) {
        const off = new THREE.Vector3();
        off[opt.axis] = sp * i;
        fn = (v) => v.add(off);
      } else {
        const c = center || new THREE.Vector3(0, 0, 0);
        const ang = ((opt.total >= 360 ? (i * 360) / n : (i * opt.total) / (n - 1)) * PI) / 180;
        const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), ang);
        fn = (v) => v.sub(c).applyQuaternion(q).add(c);
      }
      copies.push(target.userData.isLine ? copyLine(target, fn) : bake(target, fn, false));
    }
    swap([], copies);
    ok("Made " + copies.length + " copies" + (opt.circular ? " around the center." : " every " + opt.space + " mm along " + opt.axis.toUpperCase() + "."));
    reset();
    setBar("pattern");
  }

  // ------------------------------------------------------------ bar per tool
  function setBar(t) {
    bar.innerHTML = "";
    status = null;
    bar.style.display = "flex";
    const stat = (txt) => {
      status = lab(txt);
      status.style.cssText = "flex-basis:100%;text-align:center;opacity:.85";
      bar.appendChild(status);
    };
    const toggle = (labels, get, set) => {
      const b = btn(labels[get() ? 1 : 0], () => {
        set(!get());
        b.textContent = labels[get() ? 1 : 0];
      });
      return b;
    };
    const num = (key, w, unit, label) => {
      const i = inp(opt[key], w);
      i.addEventListener("input", () => (opt[key] = parseFloat(i.value) || 0));
      bar.append(lab(label), i, lab(unit));
    };
    if (t === "revolve") {
      num("angle", 56, "°", "Angle");
      stat("Tap a flat sketch shape, then tap the line to spin it around.");
    } else if (t === "loft") {
      bar.append(
        toggle(["Smooth", "Straight"], () => opt.ruled, (v) => (opt.ruled = v)),
        btn("Loft", doLoft, "#2f8cff"),
        btn("Clear", () => {
          reset();
          setBar("loft");
        })
      );
      stat("Tap each flat shape in order (" + list.length + " picked), then press Loft.");
    } else if (t === "sweep") stat("Tap a flat profile, then tap the path line (or curve) to follow.");
    else if (t === "fill") {
      num("dome", 56, "mm", "Dome");
      stat("Tap a closed sketch shape or a closed loop of lines to fill it with a surface.");
    } else if (t === "emboss") {
      num("height", 56, "mm", "Height");
      bar.append(btn("Raise", () => doEmboss(true), "#2f8cff"), btn("Recess", () => doEmboss(false), "#1f9d63"));
      stat("Tap a flat shape or sketch lying on a solid, then Raise or Recess it.");
    } else if (t === "shell") {
      num("thick", 56, "mm", "Wall");
      bar.append(btn("Shell", doShell, "#2f8cff"));
      stat("Pick a face with the Select tool (it becomes the open side), then press Shell.");
    } else if (t === "offsetface") {
      num("dist", 56, "mm", "Distance");
      bar.append(btn("Push out", () => doOffsetFace(1), "#2f8cff"), btn("Pull in", () => doOffsetFace(-1), "#1f9d63"));
      stat("Pick a flat face with the Select tool, then move it.");
    } else if (t === "replaceface") {
      bar.append(
        btn("Line up with…", () => {
          matchMode = true;
          say("Now tap the face it should line up with.");
        }, "#2f8cff")
      );
      stat("Pick the face to move with the Select tool, press the button, then tap the face to match.");
    } else if (t === "splitbody") {
      bar.append(
        btn("Selected face plane", () => doSplit("face"), "#2f8cff"),
        btn("X plane", () => doSplit("x")),
        btn("Y plane", () => doSplit("y")),
        btn("Z plane", () => doSplit("z"))
      );
      stat("Tap the body, then choose the plane to cut through its center (or use a selected face).");
    } else if (t === "thread") {
      num("pitch", 52, "mm", "Pitch");
      num("depth", 52, "mm", "Depth");
      bar.append(toggle(["External", "Internal"], () => opt.internal, (v) => (opt.internal = v)));
      stat("Tap a rod. For Internal, push a cylinder into a body first, then tap that cylinder.");
    } else if (t === "union" || t === "subtract" || t === "intersect") {
      if (t === "subtract") bar.append(toggle(["Keep the cutter", "Use up the cutter"], () => !opt.keepCut, (v) => (opt.keepCut = !v)));
      if (t !== "subtract") {
        many.forEach((m) => mark(m, false));
        many = [];
        manyBtn = btn(t === "union" ? "Join" : "Keep overlap", runMany);
        manyBtn.style.display = "none";
        manyBtn.style.background = "#2f8cff";
        bar.append(manyBtn);
      }
      stat(t === "subtract" ? "Tap the body to cut into, then tap the body that cuts." : "Tap every shape to join (they can overlap or touch), then press Join.");
    } else if (t === "scale") {
      const sx = inp(opt.sx, 56),
        sy = inp(opt.sy, 56),
        sz = inp(opt.sz, 56);
      sx.addEventListener("input", () => (opt.sx = parseFloat(sx.value) || 1));
      sy.addEventListener("input", () => (opt.sy = parseFloat(sy.value) || 1));
      sz.addEventListener("input", () => (opt.sz = parseFloat(sz.value) || 1));
      const un = toggle(["Same all ways", "Each way"], () => !opt.uniform, (v) => {
        opt.uniform = !v;
        sy.style.display = sz.style.display = opt.uniform ? "none" : "";
        lx.textContent = opt.uniform ? "Factor" : "X";
      });
      const lx = lab(opt.uniform ? "Factor" : "X");
      sy.style.display = sz.style.display = opt.uniform ? "none" : "";
      bar.append(un, lx, sx, sy, sz, btn("Scale", doScale, "#2f8cff"));
      stat("Tap a body, type the factor (2 = double, 0.5 = half), then press Scale.");
    } else if (t === "mirror") {
      bar.append(
        toggle(["Keep original", "Replace original"], () => !opt.keep, (v) => (opt.keep = !v)),
        btn("Across X=0", () => doMirror("x")),
        btn("Across Z=0", () => doMirror("z")),
        btn("Over its top", () => doMirror("y")),
        btn("Selected face", () => doMirror("face"))
      );
      stat("Tap a body or line, then choose a plane, or tap a sketch line to mirror across it.");
    } else if (t === "pattern") {
      num("count", 44, "", "Count");
      const ax = btn("Along " + opt.axis.toUpperCase(), () => {
        opt.axis = opt.axis === "x" ? "z" : opt.axis === "z" ? "y" : "x";
        ax.textContent = "Along " + opt.axis.toUpperCase();
      });
      const sp = inp(opt.space, 56);
      sp.addEventListener("input", () => (opt.space = parseFloat(sp.value) || 0));
      const cm = toggle(["Straight row", "Circle"], () => opt.circular, (v) => {
        opt.circular = v;
        stat2.textContent = v ? "Tap the body, then tap the ground for the circle's center (or press Go for the origin)." : "Tap the body, set the spacing, then press Go.";
      });
      bar.append(cm, ax, lab("Spacing"), sp, lab("mm"), btn("Go", () => doPattern(null), "#2f8cff"));
      const stat2 = lab("Tap the body, set the spacing, then press Go.");
      stat2.style.cssText = "flex-basis:100%;text-align:center;opacity:.85";
      bar.appendChild(stat2);
      status = stat2;
    } else bar.style.display = "none";
    hint.textContent = status ? status.textContent : "";
  }

  // ------------------------------------------------------------ taps
  let dn = null;
  const pointers = new Set();
  host.addEventListener(
    "pointerdown",
    (e) => {
      if (e.button !== 0) return;
      pointers.add(e.pointerId);
      dn = pointers.size > 1 ? null : { id: e.pointerId, x: e.clientX, y: e.clientY, t: Date.now() };
    },
    true
  );
  const up = (go) => (e) => {
    pointers.delete(e.pointerId);
    if (!NEW.has(tool) || !go || !dn || dn.id !== e.pointerId) return;
    const moved = Math.hypot(e.clientX - dn.x, e.clientY - dn.y),
      quick = Date.now() - dn.t < 700;
    dn = null;
    if (moved > 10 || !quick) return;
    Promise.resolve()
      .then(() => onTap(e))
      .catch((er) => toast("Tool error: " + (er && er.message ? er.message : er)));
  };
  host.addEventListener("pointerup", up(true), true);
  host.addEventListener("pointercancel", up(false), true);

  function onTap(e) {
    if (tool === "revolve") {
      if (!prof) {
        const h = pickBody(e);
        if (!h || !outlineOf(h.object)) return toast("Tap a flat sketch shape (the profile).");
        prof = h.object;
        mark(prof, true);
        return say("Profile picked. Now tap the line to spin it around (draw one with Line first if needed).");
      }
      const ln = pickLine(e);
      if (!ln) return toast("Tap the axis line.");
      return doRevolve(ln);
    }
    if (tool === "loft") {
      const h = pickBody(e);
      if (!h || !outlineOf(h.object)) return toast("Tap a flat sketch shape.");
      const m = h.object,
        i = list.indexOf(m);
      if (i >= 0) {
        list.splice(i, 1);
        mark(m, false);
      } else {
        list.push(m);
        mark(m, true);
      }
      if (list.length >= 2) doLoft();
      else pvCancel();
      return say("Tap each flat shape in order (" + list.length + " picked). The preview updates; press Enter or Done to keep it.");
    }
    if (tool === "sweep") {
      if (!prof) {
        const h = pickBody(e);
        if (!h || !outlineOf(h.object)) return toast("Tap a flat sketch shape (the profile).");
        prof = h.object;
        mark(prof, true);
        return say("Profile picked. Now tap the path line or curve.");
      }
      const ln = pickLine(e);
      if (!ln) return toast("Tap the path line.");
      return doSweep(ln);
    }
    if (tool === "fill") {
      const ln = pickLine(e);
      if (ln) return doFill({ line: ln });
      const h = pickBody(e);
      if (h) return doFill({ mesh: h.object });
      return toast("Tap a closed sketch shape or line loop.");
    }
    if (tool === "emboss") {
      const h = pickBody(e);
      if (!h || !(outlineOf(h.object) || h.object.userData.isText)) return toast("Tap a flat sketch shape.");
      if (prof) mark(prof, false);
      prof = h.object;
      mark(prof, true);
      return say("Picked. Set the height, then Raise or Recess.");
    }
    if (tool === "replaceface" && matchMode) return doReplaceTap(e);
    if (tool === "splitbody") {
      const h = pickBody(e);
      if (!h) return;
      if (target) mark(target, false);
      target = h.object;
      mark(target, true);
      return say("Body picked. Choose the plane to split it with.");
    }
    if (tool === "union" || tool === "intersect") {
      const h = pickBody(e);
      if (!h) return;
      const i = many.indexOf(h.object);
      if (i >= 0) {
        many.splice(i, 1);
        mark(h.object, false);
      } else {
        many.push(h.object);
        mark(h.object, true);
      }
      manyBtn.textContent = (tool === "union" ? "Join " : "Keep overlap of ") + many.length;
      manyBtn.style.display = many.length >= 2 ? "" : "none";
      return say(many.length + " picked. Tap more, or press " + (tool === "union" ? "Join" : "Keep overlap") + " (or Enter). Tap one again to drop it.");
    }
    if (tool === "subtract") {
      const h = pickBody(e);
      if (!h) return;
      if (!prof) {
        prof = h.object;
        mark(prof, true);
        return say("First body picked. Now tap the second one.");
      }
      if (h.object === prof) return toast("Pick a different body.");
      const A = prof,
        B = h.object;
      reset();
      doBool(tool, A, B);
      return;
    }
    if (tool === "scale") {
      const h = pickBody(e);
      if (!h) return;
      if (target) mark(target, false);
      target = h.object;
      mark(target, true);
      return say("Body picked. Type the factor and press Scale.");
    }
    if (tool === "mirror") {
      const ln = pickLine(e);
      if (target && ln && ln !== target) return doMirror("line", ln);
      const h = ln ? { object: ln } : pickBody(e);
      if (!h) return;
      if (target) mark(target, false);
      target = h.object;
      if (!target.userData.isLine) mark(target, true);
      return say("Picked. Choose a plane in the bar, or tap a sketch line to mirror across it.");
    }
    if (tool === "pattern") {
      if (target && opt.circular) {
        const gp = typeof groundPoint === "function" ? groundPoint(e) : null;
        if (gp) return doPattern(gp);
      }
      const ln = pickLine(e);
      const h = ln ? { object: ln } : pickBody(e);
      if (!h) return;
      if (target) mark(target, false);
      target = h.object;
      if (!target.userData.isLine) mark(target, true);
      return say(opt.circular ? "Picked. Tap the ground for the circle's center, or press Go to use the origin." : "Picked. Set the count and spacing, then press Go.");
    }
    if (tool === "thread") {
      const h = pickBody(e);
      if (!h) return toast("Tap a rod.");
      return doThread(h.object);
    }
  }

  // ------------------------------------------------------------ housekeeping
  let lastTool = null;
  setInterval(() => {
    if (tool === "extrude" && !window.cadExtrude) {
      chooseTool("select");
      hint.textContent = "Extrude: tap a flat face or sketch shape, then drag the arrow (or type a distance) to push or pull it.";
      return;
    }
    if (tool !== lastTool) {
      lastTool = tool;
      reset();
      if (NEW.has(tool)) setBar(tool);
      if (tool === "union" || tool === "subtract" || tool === "intersect") autoBool(tool);
      else if (NEW.has(tool)) {
      } else if (!(window.cadSketchTools && window.cadSketchTools.has(tool))) bar.style.display = "none";
    }
  }, 150);
  addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      reset();
      if (NEW.has(tool)) setBar(tool);
    }
  });
})();
