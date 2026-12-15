// Dimensions: every side of a flat sketch shows its length. Tap a number, type a new one, press Enter:
// the shape adjusts, that side locks (turns orange, its number goes away). Unlocked sketch is green.
// Load after viewtools.js.
(function () {
  const ORANGE = 0xff9f1a,
    GREEN = 0x3ddc84,
    CYAN = 0x35d6ff;
  const others = (a) => ["x", "y", "z"].filter((k) => k !== a);
  const toast = (t) => (window.cadToast ? window.cadToast(t, false) : (hint.textContent = t));
  const ok = (t) => (window.cadToast ? window.cadToast(t, true) : (hint.textContent = t));
  const DRAWING = new Set(["line", "arc", "rect", "circle", "polygon", "ellipse", "spline", "text", "trim", "offset", "project", "constrain"]);
  let on = true;
  let targets = [];
  let entries = []; // {key,t,i}
  let editing = null; // {key, input}
  let preview = null;

  // ------------------------------------------------------------ overlay
  const root = document.createElement("div");
  root.style.cssText = "position:fixed;left:0;top:0;width:100%;height:100%;pointer-events:none;z-index:7;overflow:hidden";
  const NS = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("width", "100%");
  svg.setAttribute("height", "100%");
  svg.style.cssText = "position:absolute;left:0;top:0";
  root.appendChild(svg);
  document.body.appendChild(root);
  const pills = new Map();

  // little switch at the bottom left
  const chip = document.createElement("div");
  chip.style.cssText = "position:fixed;left:96px;top:14px;z-index:20;display:flex;gap:6px";
  chip.className = "cad-chips";
  const mkChip = (txt, fn) => {
    const b = document.createElement("button");
    b.textContent = txt;
    b.style.cssText = "padding:6px 11px;border:none;border-radius:12px;background:rgba(28,31,38,.92);color:#fff;font-size:12px;border:1px solid rgba(255,255,255,.2)";
    b.addEventListener("click", (e) => {
      e.stopPropagation();
      fn(b);
    });
    ["pointerdown"].forEach((ev) => b.addEventListener(ev, (e) => e.stopPropagation()));
    return b;
  };
  const dimBtn = mkChip("Dimensions: on", () => {
    on = !on;
    dimBtn.textContent = "Dimensions: " + (on ? "on" : "off");
  });
  const unlockBtn = mkChip("Unlock all", () => unlockAll());
  unlockBtn.style.display = "none";
  chip.append(dimBtn, unlockBtn);
  document.body.appendChild(chip);

  // ------------------------------------------------------------ gathering what can be dimensioned
  const near2 = (p, q, e) => Math.hypot(p[0] - q[0], p[1] - q[1]) < (e || 0.03);
  const planeOf = (l) => (l.userData.plane ? l.userData.plane : { axis: "y", d: 0, sign: 1 });
  const dd = (pts) => {
    let q = pts.filter((p, i, a) => i === 0 || Math.hypot(p[0] - a[i - 1][0], p[1] - a[i - 1][1]) > 1e-6);
    if (q.length > 1 && near2(q[0], q[q.length - 1], 1e-6)) q = q.slice(0, -1);
    return q;
  };
  function lineOK(l) {
    const u = l.userData;
    return l.parent === scene && l.visible !== false && u.a && u.b && !u.construction && !u.curve && u.a.distanceTo(u.b) > 0.05;
  }
  function gather() {
    const out = [];
    // chains of straight lines
    const pool = lines.filter(lineOK);
    const done = new Set();
    pool.forEach((l0) => {
      if (done.has(l0)) return;
      const P = planeOf(l0),
        [A, B] = others(P.axis);
      const same = pool.filter((o) => {
        const q = planeOf(o);
        return q.axis === P.axis && Math.abs(q.d - P.d) < 1e-3;
      });
      const E = (o) => [
        [o.userData.a[A], o.userData.a[B]],
        [o.userData.b[A], o.userData.b[B]]
      ];
      const used = new Set([l0]);
      const e0 = E(l0);
      const pts = [e0[0], e0[1]],
        ls = [l0];
      let closed = false;
      const extend = (atEnd) => {
        for (let g = 0; g < 300; g++) {
          const tip = atEnd ? pts[pts.length - 1] : pts[0];
          if (pts.length > 2 && near2(tip, atEnd ? pts[0] : pts[pts.length - 1])) {
            closed = true;
            return;
          }
          const nb = same.filter((o) => !used.has(o) && (near2(E(o)[0], tip) || near2(E(o)[1], tip)));
          if (nb.length !== 1) return;
          const o = nb[0];
          used.add(o);
          const e = E(o),
            nx = near2(e[0], tip) ? e[1] : e[0];
          if (atEnd) {
            pts.push(nx);
            ls.push(o);
          } else {
            pts.unshift(nx);
            ls.unshift(o);
          }
        }
      };
      extend(true);
      if (!closed) extend(false);
      used.forEach((o) => done.add(o));
      const poly = closed ? pts.slice(0, -1) : pts;
      if (ls.length > 24) return;
      out.push({ kind: "chain", id: l0.uuid, lines: ls, pts: poly, closed, P });
    });
    // flat sketch shapes
    shapes.forEach((m) => {
      if (m.visible === false || m.parent !== scene || m.userData.screw || m.userData.isText || !window.cadOutlineOf) return;
      let o = null;
      try {
        o = window.cadOutlineOf(m);
      } catch (e) {}
      if (!o) return;
      const cu = m.userData.curve;
      const g0 = m.geometry;
      if (!cu && g0 && g0.type === "CylinderGeometry" && !(m.userData.height > 0)) {
        const r0 = g0.parameters.radiusTop * m.scale.x;
        if (r0 > 0.05) {
          out.push({ kind: "circle", ground: true, id: m.uuid, mesh: m, c: [m.position.x, m.position.z], r: r0, pts: [[m.position.x, m.position.z]], closed: true, P: { axis: "y", d: 0.03, sign: 1 } });
          return;
        }
      }
      if (cu && cu.kind === "circle" && cu.r > 0.05) {
        const cc = [0, 0];
        o.poly.forEach((q) => {
          cc[0] += q[0] / o.poly.length;
          cc[1] += q[1] / o.poly.length;
        });
        out.push({ kind: "circle", id: m.uuid, mesh: m, c: cc, r: cu.r, pts: [cc], closed: true, P: o.P });
        return;
      }
      const pts = dd(o.poly);
      if (pts.length < 3 || pts.length > 24) return;
      let minE = Infinity;
      for (let i = 0; i < pts.length; i++) minE = Math.min(minE, Math.hypot(pts[i][0] - pts[(i + 1) % pts.length][0], pts[i][1] - pts[(i + 1) % pts.length][1]));
      if (minE < 0.04) return;
      out.push({ kind: "sheet", id: m.uuid, mesh: m, pts, closed: true, P: o.P });
    });
    out.forEach((t) => {
      const n = t.kind === "circle" ? 1 : t.closed ? t.pts.length : t.pts.length - 1;
      t.n = n;
      t.locks = [];
      for (let i = 0; i < n; i++) t.locks.push(t.kind === "chain" ? !!t.lines[i].userData.locked : !!(t.mesh.userData.dimLocks && t.mesh.userData.dimLocks[i]));
    });
    return out;
  }
  const edgeLen = (pts, i, closed) => {
    const a = pts[i],
      b = pts[(i + 1) % pts.length];
    return Math.hypot(b[0] - a[0], b[1] - a[1]);
  };
  const dimOf = (t, i) => (t.kind === "circle" ? t.r * 2 : edgeLen(t.pts, i, t.closed));
  const circPts = (c, r, n) => {
    const o = [];
    for (let i = 0; i < n; i++) o.push([c[0] + Math.cos((i / n) * 2 * Math.PI) * r, c[1] + Math.sin((i / n) * 2 * Math.PI) * r]);
    return o;
  };
  const to3 = (p, P, ground) => {
    const [A, B] = others(P.axis);
    const v = new THREE.Vector3();
    v[A] = p[0];
    v[B] = p[1];
    v[P.axis] = ground ? 0.02 : P.d;
    return v;
  };
  const isGround = (t) => t.kind === "chain" && !t.lines[0].userData.plane;

  // ------------------------------------------------------------ colors
  function tint() {
    targets.forEach((t) => {
      if (t.kind === "chain") {
        t.lines.forEach((l) => {
          const u = l.userData;
          const c = u.locked ? ORANGE : u.nCons > 0 ? CYAN : GREEN;
          if (l.material && l.material.color && l.material.color.getHex() !== c && !(selLine === l && !u.locked && false)) l.material.color.setHex(c);
        });
      } else {
        const m = t.mesh;
        const all = t.locks.every((x) => x);
        if (m.userData._dimOrig === undefined && m.material && m.material.color) m.userData._dimOrig = m.material.color.getHex();
        if (m.material && m.material.color) {
          m.material.color.setHex(all ? ORANGE : GREEN);
          m.userData._dimTinted = true;
        }
      }
    });
    // shapes that were extruded (no longer flat sketches) go back to their own color
    const flat = new Set(targets.filter((t) => t.kind === "sheet").map((t) => t.mesh));
    shapes.forEach((m) => {
      if (m.userData._dimTinted && !flat.has(m)) {
        if (m.userData._dimOrig !== undefined && m.material && m.material.color) m.material.color.setHex(m.userData._dimOrig);
        m.userData._dimTinted = false;
      }
    });
    const any = targets.some((t) => t.locks.some((x) => x));
    unlockBtn.style.display = any ? "" : "none";
  }

  // ------------------------------------------------------------ solving an edit
  function solve(t, i, L) {
    if (!(L > 0.001)) return { err: "A side has to be longer than zero." };
    if (t.kind === "circle") return { r: L / 2 };
    const pts = t.pts.map((p) => p.slice()),
      n = pts.length;
    const j = (i + 1) % n;
    const a = pts[i],
      b = pts[j];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len < 1e-9) return { err: "That side has no direction." };
    const dir = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
    const dl = L - len;
    const shift = (k) => {
      pts[k][0] += dir[0] * dl;
      pts[k][1] += dir[1] * dl;
    };
    shift(j);
    // a side at a right angle comes along, so rectangles stay rectangles
    const k = (j + 1) % n;
    const hasNext = t.closed ? true : j + 1 < n;
    if (hasNext && k !== i) {
      const c = pts[k],
        o = t.pts[j],
        oc = t.pts[k];
      const el = Math.hypot(oc[0] - o[0], oc[1] - o[1]) || 1;
      const dot = ((oc[0] - o[0]) / el) * dir[0] + ((oc[1] - o[1]) / el) * dir[1];
      if (Math.abs(dot) < 0.02) shift(k);
    }
    for (let e = 0; e < t.n; e++) {
      if (e === i || !t.locks[e]) continue;
      const before = edgeLen(t.pts, e, t.closed),
        after = edgeLen(pts, e, t.closed);
      if (Math.abs(before - after) > 1e-3) return { err: "That would change a locked side. Tap Unlock all first." };
    }
    return { pts };
  }

  // ------------------------------------------------------------ writing the result
  function sheetFor(old, poly, P) {
    const A = others(P.axis)[0],
      B = others(P.axis)[1];
    let m;
    if (!old.userData.outline && P.axis === "y" && typeof loopToShape === "function") {
      m = loopToShape({ pts: poly.map((p) => new THREE.Vector3(p[0], 0, p[1])), path: [] });
    } else {
      const arr = poly.map((p) => {
        const q = {};
        q[A] = p[0];
        q[B] = p[1];
        return q;
      });
      m = window.cadSketchHost.sheet(arr, A, B, P.axis, P.d, P.sign);
      m.userData.outline = { poly: poly.map((p) => p.slice()), P: { axis: P.axis, d: P.d, sign: P.sign } };
    }
    return m;
  }
  function commit(key, value) {
    const en = entries.find((e) => e.key === key);
    if (!en) return;
    const t = en.t,
      i = en.i;
    const L = toScene(value);
    const r = solve(t, i, L);
    if (r.err) return toast(r.err);
    if (t.kind === "circle" && t.ground) {
      const m = t.mesh,
        og = m.geometry,
        oe = m.userData.edges,
        oscale = m.scale.x,
        r1 = r.r;
      const ng = new THREE.CylinderGeometry(r1, r1, 1, 48);
      const ne = new THREE.LineSegments(new THREE.EdgesGeometry(ng), new THREE.LineBasicMaterial({ color: 0xffffff }));
      const swap = (g, e, sc) => {
        m.geometry = g;
        if (m.userData.edges) m.remove(m.userData.edges);
        m.userData.edges = e;
        m.add(e);
        m.scale.x = sc;
        m.scale.z = sc;
      };
      perform({
        redo() {
          swap(ng, ne, 1);
          m.userData.dimLocks = [true];
        },
        undo() {
          swap(og, oe, oscale);
          m.userData.dimLocks = [];
        }
      });
      ok("Circle set to " + fmt(L) + " across and locked. Tap it to extrude.");
      stopEdit();
      refresh();
      return;
    }
    if (t.kind === "circle") {
      const old = t.mesh,
        cu = old.userData.curve;
      const poly = circPts(t.c, r.r, 64);
      const [A, B] = others(t.P.axis);
      const arr = poly.map((q) => {
        const o = {};
        o[A] = q[0];
        o[B] = q[1];
        return o;
      });
      const nm = window.cadSketchHost.sheet(arr, A, B, t.P.axis, t.P.d, t.P.sign);
      nm.userData.curve = { kind: "circle", c: t.c.slice(), r: r.r, axis: cu.axis, d: cu.d, sign: cu.sign };
      nm.userData.dimLocks = [true];
      if (old.userData._dimOrig !== undefined) nm.userData._dimOrig = old.userData._dimOrig;
      perform({
        redo() {
          removeFromScene(old);
          addToScene(nm);
        },
        undo() {
          removeFromScene(nm);
          addToScene(old);
        }
      });
      setTimeout(() => {
        const dir = new THREE.Vector3();
        dir[t.P.axis] = t.P.sign;
        if (window.cadSelectFaceToward) window.cadSelectFaceToward(nm, dir);
      }, 0);
      ok("Circle set to " + fmt(L) + " across and locked. Drag the arrow to extrude.");
      stopEdit();
      refresh();
      return;
    }
    if (t.kind === "chain") {
      const old = t.lines.map((l) => ({ a: l.userData.a.clone(), b: l.userData.b.clone(), lk: !!l.userData.locked }));
      const [A, B] = others(t.P.axis);
      const nw = t.lines.map((l, e) => {
        const p0 = r.pts[e],
          p1 = r.pts[(e + 1) % r.pts.length];
        const o0 = t.pts[e];
        const la = [l.userData.a[A], l.userData.a[B]];
        const fwd = Math.hypot(la[0] - o0[0], la[1] - o0[1]) < 0.05;
        const ground = !l.userData.plane;
        return fwd ? [to3(p0, t.P, ground), to3(p1, t.P, ground)] : [to3(p1, t.P, ground), to3(p0, t.P, ground)];
      });
      const set = (l, a, b) => {
        l.userData.a = a.clone();
        l.userData.b = b.clone();
        l.geometry.setFromPoints([a, b]);
        l.geometry.computeBoundingSphere();
      };
      perform({
        redo() {
          t.lines.forEach((l, e) => set(l, nw[e][0], nw[e][1]));
          t.lines[i].userData.locked = true;
        },
        undo() {
          t.lines.forEach((l, e) => {
            set(l, old[e].a, old[e].b);
            l.userData.locked = old[e].lk;
          });
        }
      });
      ok("Side set to " + fmt(L) + " and locked.");
    } else {
      const old = t.mesh;
      const nm = sheetFor(old, r.pts, t.P);
      nm.userData.dimLocks = t.locks.slice();
      nm.userData.dimLocks[i] = true;
      if (old.userData._dimOrig !== undefined) nm.userData._dimOrig = old.userData._dimOrig;
      perform({
        redo() {
          removeFromScene(old);
          addToScene(nm);
        },
        undo() {
          removeFromScene(nm);
          addToScene(old);
        }
      });
      setTimeout(() => {
        const dir = new THREE.Vector3();
        dir[t.P.axis] = t.P.sign;
        if (window.cadSelectFaceToward) window.cadSelectFaceToward(nm, dir);
      }, 0);
      ok("Side set to " + fmt(L) + " and locked." + (nm.userData.dimLocks.every((x) => x) ? " All sides locked. Drag the arrow to extrude." : ""));
    }
    stopEdit();
    refresh();
  }
  function unlockAll() {
    const sheets = targets.filter((t) => t.kind === "sheet" && t.locks.some((x) => x));
    const lines0 = targets.filter((t) => t.kind === "chain").flatMap((t) => t.lines.filter((l) => l.userData.locked));
    const olds = sheets.map((t) => (t.mesh.userData.dimLocks || []).slice());
    perform({
      redo() {
        lines0.forEach((l) => (l.userData.locked = false));
        sheets.forEach((t) => (t.mesh.userData.dimLocks = []));
      },
      undo() {
        lines0.forEach((l) => (l.userData.locked = true));
        sheets.forEach((t, k) => (t.mesh.userData.dimLocks = olds[k]));
      }
    });
    refresh();
    ok("All sides unlocked. Tap a number to change it again.");
  }

  // ------------------------------------------------------------ editing UI
  function stopEdit() {
    editing = null;
    preview = null;
  }
  function startEdit(key) {
    const en = entries.find((e) => e.key === key);
    if (!en) return;
    editing = { key, input: null };
    const p = pills.get(key);
    if (!p) return;
    p.el.innerHTML = "";
    const inp = document.createElement("input");
    inp.type = "number";
    inp.step = "any";
    inp.inputMode = "decimal";
    inp.dataset.autopad = "1"; // on iPad the number keypad opens right away
    inp.value = Math.round(toDisplay(dimOf(en.t, en.i)) * 100) / 100;
    inp.style.cssText = "width:78px;padding:5px 7px;border-radius:10px;border:2px solid #ff9f1a;background:#14171d;color:#fff;font-size:15px;text-align:center";
    ["pointerdown", "pointerup", "click", "keyup"].forEach((ev) => inp.addEventListener(ev, (e) => e.stopPropagation()));
    inp.addEventListener("keydown", (e) => {
      e.stopPropagation();
      if (e.key === "Enter" || e.key === "Tab") {
        e.preventDefault();
        const v = parseFloat(inp.value);
        if (!(v > 0)) return toast("Type a number above zero.");
        const t = en.t,
          tab = e.key === "Tab";
        commit(key, v);
        if (tab)
          setTimeout(() => {
            refresh();
            const nx = entries.find((q) => q.t.id === t.id && q.key !== key);
            if (nx) startEdit(nx.key);
          }, 30);
      } else if (e.key === "Escape") {
        stopEdit();
        refresh();
      }
    });
    inp.addEventListener("input", () => {
      const v = parseFloat(inp.value);
      const r = v > 0 ? solve(en.t, en.i, toScene(v)) : null;
      preview = r && r.pts ? { t: en.t, pts: r.pts } : r && r.r ? { t: en.t, pts: circPts(en.t.c, r.r, 48) } : null;
    });
    inp.addEventListener("blur", () => {
      setTimeout(() => {
        if (editing && editing.key === key) {
          stopEdit();
          refresh();
        }
      }, 120);
    });
    p.el.style.background = "rgba(28,31,38,.97)";
    p.el.style.boxShadow = "0 0 0 3px rgba(255,159,26,.45)";
    p.el.appendChild(inp);
    const hintEl = document.createElement("div");
    hintEl.textContent = "Enter to lock";
    hintEl.style.cssText = "font-size:10px;opacity:.7;text-align:center;margin-top:2px";
    p.el.appendChild(hintEl);
    editing.input = inp;
    setTimeout(() => {
      inp.focus();
      inp.select();
    }, 0);
  }

  // ------------------------------------------------------------ refresh + per-frame drawing
  function visibleNow() {
    if (!on) return false;
    if (DRAWING.has(tool)) return true;
    if (tool === "select") return !!(selLine || (typeof selected !== "undefined" && selected));
    return false;
  }
  // centre points: circles, and shapes that are the same turned halfway round (ellipse, hexagon...)
  let centers = [];
  function findCenters() {
    const out = [];
    shapes.forEach((m) => {
      if (m.visible === false || m.parent !== scene || m.userData.screw || !window.cadOutlineOf) return;
      let o = null;
      try {
        o = window.cadOutlineOf(m);
      } catch (e) {}
      if (!o) return;
      const q = dd(o.poly);
      if (q.length < 3) return;
      const c = [0, 0];
      q.forEach((p) => {
        c[0] += p[0] / q.length;
        c[1] += p[1] / q.length;
      });
      const cu = m.userData.curve;
      let ok2 = (cu && cu.kind === "circle") || (m.geometry && m.geometry.type === "CylinderGeometry");
      if (!ok2 && q.length >= 4) {
        const span = Math.max(...q.map((p) => Math.hypot(p[0] - c[0], p[1] - c[1])));
        ok2 = q.every((p) => q.some((r) => Math.hypot(r[0] - (2 * c[0] - p[0]), r[1] - (2 * c[1] - p[1])) < 0.02 * span + 1e-4));
      }
      if (ok2) out.push({ c, P: o.P });
    });
    return out;
  }
  function refresh() {
    centers = findCenters();
    targets = gather();
    tint();
    entries = [];
    targets.forEach((t) => {
      for (let i = 0; i < t.n; i++) if (!t.locks[i] && dimOf(t, i) >= 0.15) entries.push({ key: t.id + ":" + i, t, i });
    });
    const keep = new Set(entries.map((e) => e.key));
    pills.forEach((p, k) => {
      if (!keep.has(k) && !(editing && editing.key === k)) {
        p.el.remove();
        pills.delete(k);
      }
    });
    if (editing && !keep.has(editing.key)) {
      const p = pills.get(editing.key);
      if (p) p.el.remove();
      pills.delete(editing.key);
      stopEdit();
    }
    entries.forEach((e) => {
      let p = pills.get(e.key);
      if (!p) {
        const el = document.createElement("div");
        el.style.cssText =
          "position:absolute;transform:translate(-50%,-50%);padding:3px 9px;border-radius:12px;background:rgba(28,31,38,.92);color:#fff;font:12px -apple-system,sans-serif;white-space:nowrap;border:1px solid rgba(255,255,255,.25);pointer-events:auto;cursor:pointer;touch-action:none";
        el.addEventListener("pointerdown", (ev) => ev.stopPropagation());
        el.addEventListener("click", (ev) => {
          ev.stopPropagation();
          if (!editing || editing.key !== e.key) startEdit(e.key);
        });
        root.appendChild(el);
        p = { el, text: "" };
        pills.set(e.key, p);
      }
      p.en = e;
      if (!(editing && editing.key === e.key)) {
        const txt = (e.t.kind === "circle" ? "\u2300 " : "") + fmt(dimOf(e.t, e.i));
        if (p.text !== txt) {
          p.el.textContent = txt;
          p.text = txt;
        }
      }
    });
  }
  // Flat shapes drawn inside each other sit on the same plane and their colors bleed through.
  // Give each one its own tiny depth push: the smaller the shape, the closer to you it is drawn.
  const box = new THREE.Box3(),
    sz = new THREE.Vector3();
  function layerFlat() {
    const flat = [];
    shapes.forEach((m) => {
      if (m.visible === false || !m.material || m.userData.screw) return;
      box.setFromObject(m);
      box.getSize(sz);
      const k = ["x", "y", "z"].filter((a) => sz[a] < 0.06);
      if (k.length !== 1) return;
      const o = others(k[0]);
      flat.push({ m, area: sz[o[0]] * sz[o[1]], key: k[0] + (Math.round(((box.min[k[0]] + box.max[k[0]]) / 2) * 20) / 20) });
    });
    const groups = {};
    flat.forEach((f) => (groups[f.key] = groups[f.key] || []).push(f));
    Object.values(groups).forEach((g) => {
      g.sort((p, q) => q.area - p.area);
      g.forEach((f, i) => {
        const mat = f.m.material;
        const fac = g.length > 1 ? -(i + 1) : 0,
          un = g.length > 1 ? -4 * (i + 1) : 0;
        // draw order does the real work: bigger first, smaller last, so overlaps never flicker
        const multi = g.length > 1;
        f.m.renderOrder = multi ? 1 + i : 0;
        if (mat.depthWrite === multi) {
          mat.depthWrite = !multi;
          mat.needsUpdate = true;
        }
        if (mat.polygonOffsetFactor !== fac || !mat.polygonOffset === (g.length > 1)) {
          mat.polygonOffset = g.length > 1;
          mat.polygonOffsetFactor = fac;
          mat.polygonOffsetUnits = un;
          mat.needsUpdate = true;
        }
      });
    });
  }
  setInterval(() => {
    try {
      layerFlat();
    } catch (e) {}
  }, 400);
  setInterval(() => {
    if (editing) return; // don't shuffle things under the box while typing
    try {
      refresh();
    } catch (e) {}
  }, 250);
  const scr = (v) => {
    const p = v.clone().project(camera);
    return { x: ((p.x + 1) / 2) * innerWidth, y: ((1 - p.y) / 2) * innerHeight, ok: p.z > -1 && p.z < 1 };
  };
  const col = (c) => "#" + c.toString(16).padStart(6, "0");
  (function frame() {
    requestAnimationFrame(frame);
    const show = visibleNow();
    let s = "";
    const placed = new Set();
    // outlines of flat shapes (green while loose, orange once a side is locked)
    targets.forEach((t) => {
      if (!show) return;
      if (t.kind === "circle") {
        const q = circPts(t.c, t.r, 64).map((x) => scr(to3(x, t.P)));
        if (q.every((z) => z.ok)) s += '<polygon points="' + q.map((z) => z.x.toFixed(1) + "," + z.y.toFixed(1)).join(" ") + '" fill="none" stroke="' + col(t.locks[0] ? ORANGE : GREEN) + '" stroke-width="3"/>';
        return;
      }
      if (t.kind !== "sheet") return;
      for (let i = 0; i < t.n; i++) {
        const a = scr(to3(t.pts[i], t.P)),
          b = scr(to3(t.pts[(i + 1) % t.pts.length], t.P));
        if (!a.ok || !b.ok) continue;
        s += '<line x1="' + a.x.toFixed(1) + '" y1="' + a.y.toFixed(1) + '" x2="' + b.x.toFixed(1) + '" y2="' + b.y.toFixed(1) + '" stroke="' + col(t.locks[i] ? ORANGE : GREEN) + '" stroke-width="3" stroke-linecap="round"/>';
      }
    });
    if (show)
      entries.forEach((e) => {
        const t = e.t,
          p = pills.get(e.key);
        if (!p) return;
        const g = isGround(t);
        let A, B;
        if (t.kind === "circle") {
          const [ua] = others(t.P.axis);
          const c0 = t.c.slice(),
            c1 = t.c.slice();
          c0[0] -= t.r;
          c1[0] += t.r;
          A = scr(to3(c0, t.P));
          B = scr(to3(c1, t.P));
        } else {
          A = scr(to3(t.pts[e.i], t.P, g));
          B = scr(to3(t.pts[(e.i + 1) % t.pts.length], t.P, g));
        }
        const len = Math.hypot(B.x - A.x, B.y - A.y);
        if (!A.ok || !B.ok || len < 36) {
          p.el.style.display = "none";
          return;
        }
        // centre of the shape on screen so the measurement sits outside it
        let cx = 0,
          cy = 0;
        t.pts.forEach((q) => {
          const c = scr(to3(q, t.P, g));
          cx += c.x;
          cy += c.y;
        });
        cx /= t.pts.length;
        cy /= t.pts.length;
        const dx = (B.x - A.x) / len,
          dy = (B.y - A.y) / len;
        let px = -dy,
          py = dx;
        const mx = (A.x + B.x) / 2,
          my = (A.y + B.y) / 2;
        if ((mx - cx) * px + (my - cy) * py < 0) {
          px = -px;
          py = -py;
        }
        const off = t.kind === "circle" ? len / 2 + 30 : 30;
        const a2 = { x: A.x + px * off, y: A.y + py * off },
          b2 = { x: B.x + px * off, y: B.y + py * off };
        const c = "#9aa4b5";
        s += '<g stroke="' + c + '" stroke-width="1" fill="' + c + '">';
        s += '<line x1="' + (A.x + px * 4).toFixed(1) + '" y1="' + (A.y + py * 4).toFixed(1) + '" x2="' + (A.x + px * (off + 6)).toFixed(1) + '" y2="' + (A.y + py * (off + 6)).toFixed(1) + '"/>';
        s += '<line x1="' + (B.x + px * 4).toFixed(1) + '" y1="' + (B.y + py * 4).toFixed(1) + '" x2="' + (B.x + px * (off + 6)).toFixed(1) + '" y2="' + (B.y + py * (off + 6)).toFixed(1) + '"/>';
        s += '<line x1="' + a2.x.toFixed(1) + '" y1="' + a2.y.toFixed(1) + '" x2="' + b2.x.toFixed(1) + '" y2="' + b2.y.toFixed(1) + '"/>';
        const ah = (P0, sg) =>
          '<polygon stroke="none" points="' +
          [
            [P0.x, P0.y],
            [P0.x - sg * dx * 9 + px * 3.5, P0.y - sg * dy * 9 + py * 3.5],
            [P0.x - sg * dx * 9 - px * 3.5, P0.y - sg * dy * 9 - py * 3.5]
          ]
            .map((q) => q[0].toFixed(1) + "," + q[1].toFixed(1))
            .join(" ") +
          '"/>';
        s += ah(a2, -1) + ah(b2, 1) + "</g>";
        p.el.style.display = "";
        p.el.style.left = (mx + px * off).toFixed(1) + "px";
        p.el.style.top = (my + py * off).toFixed(1) + "px";
        placed.add(e.key);
      });
    pills.forEach((p, k) => {
      if (!show || (!placed.has(k) && !(editing && editing.key === k))) p.el.style.display = "none";
    });
    if (preview && show) {
      const t = preview.t,
        g = isGround(t);
      const pts = preview.pts.map((q) => scr(to3(q, t.P, g)));
      const list = pts.map((q) => q.x.toFixed(1) + "," + q.y.toFixed(1)).join(" ");
      s += '<' + (t.closed ? "polygon" : "polyline") + ' points="' + list + '" fill="none" stroke="#35d6ff" stroke-width="2" stroke-dasharray="6 4"/>';
    }
    if (true)
      centers.forEach((z) => {
        const p = scr(to3(z.c, z.P, false));
        if (p.ok) s += '<circle cx="' + p.x.toFixed(1) + '" cy="' + p.y.toFixed(1) + '" r="4" fill="#ffffff" stroke="#1c1f26" stroke-width="1.5"/>';
      });
    if (svg._last !== s) {
      svg._last = s; // only touch the page when the drawing changed
      svg.innerHTML = s;
    }
  })();
  // Shapr3D-style: just start typing a number right after drawing, and it goes into the first size.
  // Tab locks it and moves to the next side; Enter locks it and finishes.
  addEventListener("keydown", (e) => {
    if (editing || !on || !/^[0-9.]$/.test(e.key) || e.ctrlKey || e.metaKey || e.altKey) return;
    if (/INPUT|SELECT|TEXTAREA/.test((e.target && e.target.tagName) || "")) return;
    if (!entries.length) return;
    const t = entries[entries.length - 1].t;
    const first = entries.find((q) => q.t.id === t.id);
    if (!first) return;
    e.preventDefault();
    startEdit(first.key);
    const inp = editing && editing.input;
    const box = inp || (pills.get(first.key) && pills.get(first.key).el.querySelector("input"));
    if (box) {
      box.value = e.key;
      box.focus();
      box.dispatchEvent(new Event("input"));
    }
  });
  window.cadDims = { refresh, gather };
})();
