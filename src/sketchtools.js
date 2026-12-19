// Sketch tools: Arc, Polygon, Ellipse, Spline, Text, Trim, Offset, Project and Constraints.
// They draw on the plate (Top view) or on the surface you are looking at in the side views.
// Load after viewcube.js.
(function () {
  const NEW = new Set(["arc", "polygon", "ellipse", "spline", "text", "trim", "offset", "project", "constrain"]);
  window.cadSketchTools = NEW;
  const host = document.getElementById("view");
  const HOST = () => window.cadSketchHost;
  const others = (a) => ["x", "y", "z"].filter((k) => k !== a);
  const r3 = (v) => Math.round(v * 1e3) / 1e3;
  const toast = (t) => (window.cadToast ? window.cadToast(t, false) : (hint.textContent = t));
  const ok = (t) => (window.cadToast ? window.cadToast(t, true) : (hint.textContent = t));
  const T = 0.02;
  const YELLOW = 0xffd23f,
    GREEN = 0x35d6ff;

  // ---------------------------------------------------------------- options bar
  const bar = document.createElement("div");
  bar.className = "cadcard";
  bar.style.cssText =
    "position:fixed;left:50%;bottom:90px;transform:translateX(-50%);z-index:30;display:none;gap:8px;align-items:center;flex-wrap:wrap;justify-content:center;max-width:94vw;padding:9px 12px;border-radius:16px;background:rgba(28,31,38,.95);border:1px solid rgba(255,255,255,.18);color:#fff;font:13px -apple-system,sans-serif";
  document.body.appendChild(bar);
  const btn = (label, fn, bg) => {
    const b = document.createElement("button");
    b.textContent = label;
    b.style.cssText =
      "padding:7px 12px;border:none;border-radius:12px;color:#fff;font-size:13px;background:" + (bg || "rgba(255,255,255,.16)");
    b.addEventListener("click", (ev) => {
      ev.stopPropagation();
      fn(b);
    });
    return b;
  };
  const lab = (t) => {
    const s = document.createElement("span");
    s.textContent = t;
    return s;
  };
  const inp = (val, w, type) => {
    const i = document.createElement("input");
    i.type = type || "text";
    i.value = val;
    i.style.cssText =
      "width:" + w + "px;padding:6px 8px;border-radius:10px;border:1px solid rgba(255,255,255,.25);background:rgba(0,0,0,.35);color:#fff;font-size:14px";
    ["pointerdown", "keydown", "keyup"].forEach((ev) => i.addEventListener(ev, (e) => e.stopPropagation()));
    return i;
  };
  const opt = { sides: 6, text: "Text", size: 10, off: 2, outward: true, faces: true, con: "parallel" };
  let status = null;
  const BAR_CSS = bar.style.cssText;
  // Shapr3D docks the sketch rules on the right as a column
  const RULES_CSS =
    "position:fixed;right:12px;top:50%;transform:translateY(-50%);z-index:30;display:flex;flex-direction:column;align-items:stretch;gap:6px;width:190px;max-height:80vh;overflow:auto;padding:10px;border-radius:16px;background:rgba(28,31,38,.95);border:1px solid rgba(255,255,255,.18);color:#fff;font:13px -apple-system,sans-serif";
  function buildBar(t) {
    bar.innerHTML = "";
    status = null;
    bar.style.cssText = t === "constrain" ? RULES_CSS : BAR_CSS;
    bar.style.display = "flex";
    if (t === "constrain") {
      const h = lab("Sketch rules");
      h.style.cssText = "font-weight:600;font-size:14px;padding:2px 4px 4px";
      bar.appendChild(h);
    }
    if (t === "polygon") {
      const n = lab(String(opt.sides));
      n.style.cssText = "min-width:22px;text-align:center;font-weight:600";
      bar.append(
        lab("Sides"),
        btn("−", () => {
          opt.sides = Math.max(3, opt.sides - 1);
          n.textContent = opt.sides;
        }),
        n,
        btn("+", () => {
          opt.sides = Math.min(64, opt.sides + 1);
          n.textContent = opt.sides;
        })
      );
    } else if (t === "spline") {
      bar.append(
        btn("Finish", () => splineDone(false), "#2f8cff"),
        btn("Close shape", () => splineDone(true), "#1f9d63"),
        btn("Cancel", cancelAll)
      );
    } else if (t === "arc") {
      bar.append(lab("Tap start, end, then a point to bend through"), btn("Cancel", cancelAll));
    } else if (t === "text") {
      const ti = inp(opt.text, 150),
        si = inp(opt.size, 60, "number");
      ti.addEventListener("input", () => (opt.text = ti.value));
      si.addEventListener("input", () => (opt.size = parseFloat(si.value) || 10));
      bar.append(ti, lab("Height"), si, lab(UNITS[unitIndex].name), lab("then tap to place"));
    } else if (t === "offset") {
      const di = inp(opt.off, 60, "number");
      di.addEventListener("input", () => (opt.off = parseFloat(di.value) || 0));
      const sd = btn(opt.outward ? "Outside" : "Inside", () => {
        opt.outward = !opt.outward;
        sd.textContent = opt.outward ? "Outside" : "Inside";
      });
      bar.append(lab("Distance"), di, lab(UNITS[unitIndex].name), sd);
    } else if (t === "project") {
      const cb = btn(opt.faces ? "Make faces: on" : "Make faces: off", () => {
        opt.faces = !opt.faces;
        cb.textContent = opt.faces ? "Make faces: on" : "Make faces: off";
      });
      bar.append(cb);
    } else if (t === "constrain") {
      const names = [
        ["horizontal", "Horizontal"],
        ["vertical", "Vertical"],
        ["coincident", "Coincident"],
        ["midpoint", "Midpoint"],
        ["parallel", "Parallel"],
        ["perpendicular", "Perpendicular"],
        ["tangent", "Tangent"],
        ["concentric", "Concentric"],
        ["equal", "Equal"],
        ["symmetry", "Symmetry"]
      ];
      const bs = {};
      const sel = (k) => {
        opt.con = k;
        cpick = [];
        Object.keys(bs).forEach((x) => (bs[x].style.background = x === k ? "#2f8cff" : "rgba(255,255,255,.16)"));
        setStatus();
      };
      const KEYS = { parallel: "A", perpendicular: "P", tangent: "T", coincident: "N", midpoint: "M", concentric: "C", horizontal: "V", equal: "E", symmetry: "S" };
      names.forEach(([k, l]) => {
        bs[k] = btn(KEYS[k] ? l + " ⇧" + KEYS[k] : l, () => sel(k));
        bar.appendChild(bs[k]);
      });
      window.cadPickConstraint = sel;
      status = lab("");
      status.style.cssText = "flex-basis:100%;text-align:center;opacity:.85;font-size:12px;padding-top:4px";
      bar.appendChild(status);
      sel(opt.con);
    } else bar.style.display = "none";
  }
  const CNEED = { coincident: 2, midpoint: 2, horizontal: 1, vertical: 1, parallel: 2, perpendicular: 2, tangent: 2, concentric: 2, equal: 2, symmetry: 3 };
  const CWHAT = {
    coincident: ["line to join to", "line whose nearest end snaps onto it", "", ""],
    midpoint: ["line whose middle to use", "line whose nearest end goes to that middle", "", ""],
    horizontal: ["line to level", "", "", ""],
    vertical: ["line to stand upright", "", "", ""],
    parallel: ["line", "line to turn parallel", "", ""],
    perpendicular: ["line", "line to turn square to it", "", ""],
    tangent: ["circle or arc", "line (or circle) to make touch it", "", ""],
    concentric: ["circle or arc", "circle or arc to move onto it", "", ""],
    equal: ["line or circle", "one to resize to match", "", ""],
    symmetry: ["line or circle", "its mirror partner", "the mirror line", ""]
  };
  function setStatus() {
    if (!status) return;
    const w = CWHAT[opt.con],
      i = cpick.length;
    status.textContent = "Tap the " + (i === 0 ? "first " : "next ") + w[i] + (i === 0 ? " (stays fixed)" : "");
  }

  // ---------------------------------------------------------------- state
  let P = null; // plane {axis,sign,d}
  let pts = []; // points tapped so far (arc / spline)
  let cur = null; // last cursor point
  let cpick = []; // constraint picks
  // Shapr3D shortcuts: Shift+letter picks a sketch rule from any sketch tool
  const SKETCHY = new Set(["line", "arc", "rect", "circle", "polygon", "ellipse", "spline", "constrain", "trim", "offset", "select"]);
  const SHIFT_RULE = { A: "parallel", P: "perpendicular", T: "tangent", N: "coincident", M: "midpoint", C: "concentric", V: "horizontal", E: "equal", S: "symmetry" };
  addEventListener("keydown", (e) => {
    if (!e.shiftKey || e.ctrlKey || e.metaKey || e.altKey) return;
    if (/INPUT|SELECT|TEXTAREA/.test((e.target && e.target.tagName) || "")) return;
    const r = SHIFT_RULE[e.key.toUpperCase()];
    if (!r || !SKETCHY.has(tool)) return;
    e.preventDefault();
    if (tool !== "constrain") chooseTool("constrain");
    setTimeout(() => window.cadPickConstraint && window.cadPickConstraint(r), 0);
  });
  let drag = null; // polygon / ellipse drag {id,a}
  let prev = null;
  let dn = null;
  const pointers = new Set();
  let lastTool = null;
  window.cadSketchBusy = false;

  function setPrev(o) {
    if (prev) {
      scene.remove(prev);
      prev.traverse((c) => {
        if (c.geometry) c.geometry.dispose();
      });
      prev = null;
    }
    if (o) {
      o.renderOrder = 7;
      prev = o;
      scene.add(o);
    }
  }
  function cancelAll() {
    pts = [];
    cpick = [];
    drag = null;
    P = null;
    cur = null;
    setPrev(null);
    hideMeasure();
    window.cadSketchBusy = false;
    if (tool === "constrain") setStatus();
  }

  // ---------------------------------------------------------------- planes and points
  function planeFor(e) {
    const v = HOST().view();
    if (v && v.name !== "Top") {
      setRay(e);
      const hit = raycaster.intersectObjects(
        shapes.filter((s) => s.visible !== false && !s.userData.screw),
        false
      )[0];
      return { axis: v.axis, sign: v.sign, d: hit ? r3(hit.point[v.axis]) : HOST().depth(), name: v.name };
    }
    return { axis: "y", sign: 1, d: 0, name: "Top" };
  }
  const sameP = (p, q) => p.axis === q.axis && Math.abs(p.d - q.d) < 1e-3;
  function planeLines(Pl) {
    const out = [];
    scene.children.forEach((o) => {
      const u = o.userData;
      if (!u || !u.isLine || !o.isLine) return;
      if (u.plane) {
        if (sameP(u.plane, Pl)) out.push(o);
      } else if (Pl.axis === "y" && Math.abs(Pl.d) < 1e-3 && u.a && u.b && !u.used) out.push(o);
    });
    return out;
  }
  function planeOfLine(o) {
    return o.userData.plane ? o.userData.plane : { axis: "y", d: 0, sign: 1 };
  }
  function endNear(q, Pl) {
    const [A, B] = others(Pl.axis);
    let best = null,
      bd = 0.6;
    planeLines(Pl).forEach((o) => {
      [o.userData.a, o.userData.b].forEach((v) => {
        const dd = Math.hypot(v[A] - q[A], v[B] - q[B]);
        if (dd < bd) {
          bd = dd;
          best = v;
        }
      });
    });
    return best;
  }
  function ptOn(e, Pl) {
    setRay(e);
    const n = new THREE.Vector3();
    n[Pl.axis] = 1;
    const t = new THREE.Vector3();
    if (!raycaster.ray.intersectPlane(new THREE.Plane(n, -Pl.d), t)) return null;
    const [A, B] = others(Pl.axis);
    t[A] = Math.round(t[A] * 2) / 2;
    t[B] = Math.round(t[B] * 2) / 2;
    if (Pl.axis !== "y" && t.y < 0) t.y = 0;
    t[Pl.axis] = Pl.d;
    const nb = endNear(t, Pl);
    if (nb) {
      t[A] = nb[A];
      t[B] = nb[B];
    }
    return [t[A], t[B]];
  }
  function V(u, v, Pl, ground) {
    const q = new THREE.Vector3(),
      [A, B] = others(Pl.axis);
    q[A] = u;
    q[B] = v;
    q[Pl.axis] = ground ? 0.02 : Pl.d;
    return q;
  }
  const dist2 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

  // ---------------------------------------------------------------- making things
  function mkLine(a2, b2, Pl, curve) {
    const a = V(a2[0], a2[1], Pl),
      b = V(b2[0], b2[1], Pl);
    const l = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([a, b]),
      new THREE.LineBasicMaterial({ color: YELLOW, depthTest: false })
    );
    l.renderOrder = 5;
    l.userData.isLine = true;
    l.userData.used = true;
    l.userData.a = a.clone();
    l.userData.b = b.clone();
    l.userData.plane = { axis: Pl.axis, d: Pl.d, sign: Pl.sign };
    if (curve) l.userData.curve = curve;
    return l;
  }
  function polyLines(poly, Pl, curve) {
    const out = [];
    for (let i = 0; i + 1 < poly.length; i++) {
      if (dist2(poly[i], poly[i + 1]) < 1e-4) continue;
      out.push(mkLine(poly[i], poly[i + 1], Pl, curve ? Object.assign({}, curve, { ci: out.length }) : null));
    }
    return out;
  }
  const key2 = (p) => Math.round(p[0] * 100) + "," + Math.round(p[1] * 100);
  const ends2 = (o, Pl) => {
    const [A, B] = others(Pl.axis);
    return [
      [o.userData.a[A], o.userData.a[B]],
      [o.userData.b[A], o.userData.b[B]]
    ];
  };
  // find a closed loop of lines that contains `nl`
  function findLoop(nl, pool, Pl) {
    const ends = (l) => ends2(l, Pl).map(key2);
    const target = ends(nl)[0];
    const path = [],
      used = new Set([nl]);
    let guard = 0;
    function dfs(at) {
      if (guard++ > 20000) return false;
      if (at === target && path.length >= 2) return true;
      for (const l of pool) {
        if (used.has(l)) continue;
        const [x, y] = ends(l);
        if (x !== at && y !== at) continue;
        used.add(l);
        path.push({ l, from: x === at ? "a" : "b" });
        if (dfs(x === at ? y : x)) return true;
        path.pop();
        used.delete(l);
      }
      return false;
    }
    if (!dfs(ends(nl)[1])) return null;
    const e0 = ends2(nl, Pl);
    const poly = [e0[1]];
    path.forEach((st) => {
      const e = ends2(st.l, Pl);
      poly.push(st.from === "a" ? e[1] : e[0]);
    });
    return { lines: [nl].concat(path.map((s) => s.l)), poly };
  }
  function sheetFrom(poly, Pl) {
    const [A, B] = others(Pl.axis);
    const arr = poly.map((p) => {
      const q = {};
      q[A] = p[0];
      q[B] = p[1];
      return q;
    });
    const m = HOST().sheet(arr, A, B, Pl.axis, Pl.d, Pl.sign);
    m.userData.outline = { poly: poly.map((p) => p.slice()), P: { axis: Pl.axis, d: Pl.d, sign: Pl.sign } };
    return m;
  }
  function selectLater(m, Pl) {
    setTimeout(() => {
      const dir = new THREE.Vector3();
      dir[Pl.axis] = Pl.sign;
      if (window.cadSelectFaceToward) window.cadSelectFaceToward(m, dir);
    }, 0);
  }
  // add new lines/sheets, optionally turning any closed outline into a solid sheet
  function commit(add, remove, Pl, tryClose, label) {
    add = add.slice();
    remove = remove.slice();
    let sheet = null;
    if (tryClose) {
      let pool = planeLines(Pl).filter((l) => remove.indexOf(l) < 0).concat(add.filter((o) => o.userData.isLine));
      let again = true,
        n = 0;
      while (again && n++ < 20) {
        again = false;
        for (const nl of add) {
          if (!nl.userData.isLine) continue;
          let loop = null;
          try {
            loop = findLoop(nl, pool, Pl);
          } catch (e) {}
          if (loop && loop.poly.length >= 3) {
            const s = sheetFrom(loop.poly, Pl);
            loop.lines.forEach((l) => {
              const i = add.indexOf(l);
              if (i >= 0) add.splice(i, 1);
              else remove.push(l);
              const j = pool.indexOf(l);
              if (j >= 0) pool.splice(j, 1);
            });
            add.push(s);
            sheet = s;
            again = true;
            break;
          }
        }
      }
    }
    if (!add.length && !remove.length) return null;
    perform({
      redo() {
        remove.forEach((o) => {
          if (o.userData.isLine && !o.userData.plane) o.userData.used = true;
          removeFromScene(o);
        });
        add.forEach(addToScene);
      },
      undo() {
        add.forEach(removeFromScene);
        remove.forEach((o) => {
          if (o.userData.isLine && !o.userData.plane) o.userData.used = false;
          addToScene(o);
        });
      }
    });
    if (sheet) {
      ok((label || "Shape") + " closed into a solid face. Drag its arrow to extrude.");
      selectLater(sheet, Pl);
    }
    return sheet || add;
  }
  function addSheet(m, Pl, msg) {
    perform({
      redo() {
        addToScene(m);
      },
      undo() {
        removeFromScene(m);
      }
    });
    ok(msg);
    selectLater(m, Pl);
  }

  // ---------------------------------------------------------------- curves
  function arcFrom3(p0, p1, p2) {
    const ax = p0[0],
      ay = p0[1],
      bx = p1[0],
      by = p1[1],
      cx = p2[0],
      cy = p2[1];
    const dd = 2 * (ax * (by - cy) + bx * (cy - ay) + cx * (ay - by));
    if (Math.abs(dd) < 1e-6) return null;
    const ux = ((ax * ax + ay * ay) * (by - cy) + (bx * bx + by * by) * (cy - ay) + (cx * cx + cy * cy) * (ay - by)) / dd;
    const uy = ((ax * ax + ay * ay) * (cx - bx) + (bx * bx + by * by) * (ax - cx) + (cx * cx + cy * cy) * (bx - ax)) / dd;
    const r = Math.hypot(ax - ux, ay - uy);
    const a0 = Math.atan2(ay - uy, ax - ux),
      a1 = Math.atan2(by - uy, bx - ux),
      a2 = Math.atan2(cy - uy, cx - ux);
    const norm = (x) => ((x % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
    let sweep = norm(a2 - a0);
    const mid = norm(a1 - a0);
    if (mid > sweep) sweep -= 2 * Math.PI; // go the other way round so the arc passes through the middle point
    return { c: [ux, uy], r, a0, sweep };
  }
  function arcPoly(arc, n) {
    n = n || Math.max(6, Math.ceil(Math.abs(arc.sweep) / (Math.PI / 30)));
    const out = [];
    for (let i = 0; i <= n; i++) {
      const t = arc.a0 + (arc.sweep * i) / n;
      out.push([arc.c[0] + Math.cos(t) * arc.r, arc.c[1] + Math.sin(t) * arc.r]);
    }
    return out;
  }
  function catmull(p, closed, per) {
    per = per || 14;
    const n = p.length,
      out = [];
    const g = (i) => (closed ? p[((i % n) + n) % n] : p[Math.max(0, Math.min(n - 1, i))]);
    const segs = closed ? n : n - 1;
    for (let i = 0; i < segs; i++) {
      const p0 = g(i - 1),
        p1 = g(i),
        p2 = g(i + 1),
        p3 = g(i + 2);
      for (let k = 0; k < per; k++) {
        const t = k / per,
          t2 = t * t,
          t3 = t2 * t;
        out.push([
          0.5 * (2 * p1[0] + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
          0.5 * (2 * p1[1] + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3)
        ]);
      }
    }
    if (!closed) out.push(p[n - 1].slice());
    return out;
  }
  let curveId = 1;
  const markerPts = (list, Pl) => {
    const g = new THREE.BufferGeometry().setFromPoints(list.map((p) => V(p[0], p[1], Pl)));
    return new THREE.Points(g, new THREE.PointsMaterial({ color: 0xff5a5a, size: 9, sizeAttenuation: false, depthTest: false }));
  };
  const lineObj = (poly, Pl, closed) => {
    const l = (closed ? THREE.LineLoop : THREE.Line);
    return new l(
      new THREE.BufferGeometry().setFromPoints(poly.map((p) => V(p[0], p[1], Pl))),
      new THREE.LineBasicMaterial({ color: 0x00e5ff, depthTest: false })
    );
  };
  function showPrev(poly, Pl, closed, marks) {
    const g = new THREE.Group();
    if (poly && poly.length > 1) g.add(lineObj(poly, Pl, closed));
    if (marks && marks.length) g.add(markerPts(marks, Pl));
    setPrev(g);
  }

  // ---------------------------------------------------------------- arc / spline taps
  function arcTap(p, Pl) {
    pts.push(p);
    if (pts.length < 3) {
      window.cadSketchBusy = true;
      showPrev(null, Pl, false, pts);
      return;
    }
    const arc = arcFrom3(pts[0], pts[1], pts[2]);
    const Pp = P;
    let poly,
      curve = null;
    if (!arc) poly = [pts[0], pts[2]];
    else {
      poly = arcPoly(arc);
      curve = { id: curveId++, kind: "arc", c: arc.c, r: arc.r, a0: arc.a0, sweep: arc.sweep, n: poly.length - 1 };
    }
    cancelAll();
    const ls = polyLines(poly, Pp, curve);
    if (!ls.length) return;
    commit(ls, [], Pp, true, "Arc");
    hint.textContent = "Arc drawn. Tap three more points for another, or pick Trim / Constrain from Sketch.";
  }
  function splineTap(p, Pl) {
    if (pts.length >= 3 && dist2(p, pts[0]) < 0.6) return splineDone(true);
    if (pts.length && dist2(p, pts[pts.length - 1]) < 0.05) return;
    pts.push(p);
    window.cadSketchBusy = true;
    showPrev(pts.length > 1 ? catmull(pts, false) : null, Pl, false, pts);
  }
  function splineDone(close) {
    if (pts.length < 2) return toast("Tap at least two points first.");
    const Pp = P;
    const list = pts.slice();
    cancelAll();
    if (close) {
      if (list.length < 3) return toast("A closed spline needs at least three points.");
      const poly = catmull(list, true);
      addSheet(sheetFrom(poly, Pp), Pp, "Spline shape made. Drag its arrow to extrude.");
      return;
    }
    const poly = catmull(list, false);
    const ls = polyLines(poly, Pp, { id: curveId++, kind: "spline" });
    commit(ls, [], Pp, true, "Spline");
    hint.textContent = "Spline drawn. Tap near its first point to close a spline into a face.";
  }

  // ---------------------------------------------------------------- polygon / ellipse drags
  function dragPoly(a, p) {
    if (tool === "polygon") {
      const r = dist2(a, p),
        a0 = Math.atan2(p[1] - a[1], p[0] - a[0]),
        out = [];
      for (let i = 0; i < opt.sides; i++) {
        const t = a0 + (i / opt.sides) * Math.PI * 2;
        out.push([a[0] + Math.cos(t) * r, a[1] + Math.sin(t) * r]);
      }
      return out;
    }
    const cx = (a[0] + p[0]) / 2,
      cy = (a[1] + p[1]) / 2,
      rx = Math.abs(p[0] - a[0]) / 2,
      ry = Math.abs(p[1] - a[1]) / 2,
      out = [];
    for (let i = 0; i < 64; i++) {
      const t = (i / 64) * Math.PI * 2;
      out.push([cx + Math.cos(t) * rx, cy + Math.sin(t) * ry]);
    }
    return out;
  }

  // ---------------------------------------------------------------- text
  function traceText(str, px) {
    const font = "bold " + px + "px -apple-system, 'Segoe UI', Helvetica, Arial, sans-serif";
    const cv = document.createElement("canvas");
    let ctx = cv.getContext("2d");
    ctx.font = font;
    const rows = String(str).split("\n");
    const lh = Math.round(px * 1.25),
      pad = 10;
    let w = 0;
    rows.forEach((r) => (w = Math.max(w, ctx.measureText(r).width)));
    const W = Math.ceil(w) + pad * 2,
      Hh = lh * rows.length + pad * 2;
    cv.width = W;
    cv.height = Hh;
    ctx = cv.getContext("2d");
    ctx.font = font;
    ctx.fillStyle = "#000";
    ctx.textBaseline = "alphabetic";
    rows.forEach((r, i) => ctx.fillText(r, pad, pad + px * 0.95 + i * lh));
    const data = ctx.getImageData(0, 0, W, Hh).data;
    const inside = (x, y) => x >= 0 && y >= 0 && x < W && y < Hh && data[(y * W + x) * 4 + 3] > 127;
    const out = new Map(); // start key -> [edges]
    const add = (x0, y0, x1, y1) => {
      const k = x0 + "," + y0;
      if (!out.has(k)) out.set(k, []);
      out.get(k).push({ x0, y0, x1, y1, used: false });
    };
    for (let y = 0; y < Hh; y++)
      for (let x = 0; x < W; x++) {
        if (!inside(x, y)) continue;
        if (!inside(x, y - 1)) add(x, y, x + 1, y);
        if (!inside(x + 1, y)) add(x + 1, y, x + 1, y + 1);
        if (!inside(x, y + 1)) add(x + 1, y + 1, x, y + 1);
        if (!inside(x - 1, y)) add(x, y + 1, x, y);
      }
    const loops = [];
    out.forEach((list) => {
      list.forEach((e0) => {
        if (e0.used) return;
        const loop = [];
        let e = e0,
          guard = 0;
        while (e && !e.used && guard++ < 400000) {
          e.used = true;
          loop.push([e.x0, e.y0]);
          const cand = (out.get(e.x1 + "," + e.y1) || []).filter((c) => !c.used);
          if (!cand.length) break;
          if (cand.length === 1) e = cand[0];
          else {
            const dx = e.x1 - e.x0,
              dy = e.y1 - e.y0;
            // prefer the right-hand turn so touching corners stay separate
            e = cand.sort((p, q) => (dx * (p.y1 - p.y0) - dy * (p.x1 - p.x0)) - (dx * (q.y1 - q.y0) - dy * (q.x1 - q.x0)))[cand.length - 1];
          }
        }
        if (loop.length > 3) loops.push(loop);
      });
    });
    const simp = (lp) => {
      // drop collinear lattice points, then Douglas-Peucker on the closed loop
      let q = lp.filter((p, i) => {
        const a = lp[(i + lp.length - 1) % lp.length],
          b = lp[(i + 1) % lp.length];
        return (p[0] - a[0]) * (b[1] - p[1]) - (p[1] - a[1]) * (b[0] - p[0]) !== 0;
      });
      if (q.length < 4) return q;
      let far = 0,
        fd = 0;
      q.forEach((p, i) => {
        const d = dist2(p, q[0]);
        if (d > fd) {
          fd = d;
          far = i;
        }
      });
      const dp = (a, b) => {
        const A = q[a],
          B = q[b];
        let mi = -1,
          md = 0.8;
        const L = dist2(A, B) || 1;
        for (let i = a + 1; i < b; i++) {
          const d = Math.abs((B[0] - A[0]) * (A[1] - q[i][1]) - (A[0] - q[i][0]) * (B[1] - A[1])) / L;
          if (d > md) {
            md = d;
            mi = i;
          }
        }
        if (mi < 0) return [A];
        return dp(a, mi).concat(dp(mi, b));
      };
      const q2 = q.slice(0, far + 1),
        q3 = q.slice(far).concat([q[0]]);
      const sa = q;
      q = q2;
      const r1 = dp(0, q2.length - 1);
      q = q3;
      const r2 = dp(0, q3.length - 1);
      q = sa;
      return r1.concat(r2);
    };
    const area = (lp) => {
      let a = 0;
      for (let i = 0; i < lp.length; i++) {
        const p = lp[i],
          q = lp[(i + 1) % lp.length];
        a += p[0] * q[1] - q[0] * p[1];
      }
      return a / 2;
    };
    const L = loops.map(simp).filter((l) => l.length >= 3);
    if (!L.length) return null;
    let big = L[0];
    L.forEach((l) => {
      if (Math.abs(area(l)) > Math.abs(area(big))) big = l;
    });
    const outerSign = Math.sign(area(big));
    const conv = (l) => l.map((p) => [(p[0] - pad) / px, (pad + px * 0.95 - p[1]) / px]); // em units, y up, baseline at 0
    const outers = [],
      holes = [];
    L.forEach((l) => (Math.sign(area(l)) === outerSign ? outers : holes).push({ pts: conv(l), a: Math.abs(area(l)) }));
    const inPoly = (pt, poly) => {
      let c = false;
      for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
        if (poly[i][1] > pt[1] !== poly[j][1] > pt[1] && pt[0] < ((poly[j][0] - poly[i][0]) * (pt[1] - poly[i][1])) / (poly[j][1] - poly[i][1]) + poly[i][0]) c = !c;
      }
      return c;
    };
    outers.forEach((o) => (o.holes = []));
    holes.forEach((h) => {
      let best = null;
      outers.forEach((o) => {
        if (inPoly(h.pts[0], o.pts) && (!best || o.a < best.a)) best = o;
      });
      if (best) best.holes.push(h.pts);
    });
    return outers.map((o) => ({ outer: o.pts, holes: o.holes }));
  }
  // text goes right/up on screen; these tell which sketch directions that is for each plane
  function textBasis(Pl) {
    const k = Pl.axis + (Pl.sign > 0 ? "+" : "-");
    return (
      {
        "y+": { r: [1, 0], u: [0, -1] },
        "y-": { r: [1, 0], u: [0, 1] },
        "z+": { r: [1, 0], u: [0, 1] },
        "z-": { r: [-1, 0], u: [0, 1] },
        "x+": { r: [0, -1], u: [1, 0] },
        "x-": { r: [0, 1], u: [1, 0] }
      }[k] || { r: [1, 0], u: [0, 1] }
    );
  }
  function textSheet(str, at, sizeScene, Pl) {
    const glyphs = traceText(str, 160);
    if (!glyphs) return null;
    const bs = textBasis(Pl),
      [A, B] = others(Pl.axis);
    const map = (p) => [at[0] + (bs.r[0] * p[0] + bs.u[0] * p[1]) * sizeScene, at[1] + (bs.r[1] * p[0] + bs.u[1] * p[1]) * sizeScene];
    const shapesL = glyphs.map((g) => {
      const s = new THREE.Shape(g.outer.map((p) => new THREE.Vector2(...map(p))));
      g.holes.forEach((h) => s.holes.push(new THREE.Path(h.map((p) => new THREE.Vector2(...map(p))))));
      return s;
    });
    const geo = new THREE.ExtrudeGeometry(shapesL, { depth: T, bevelEnabled: false, curveSegments: 1 });
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const o = new THREE.Vector3();
      o[A] = pos.getX(i);
      o[B] = pos.getY(i);
      o[Pl.axis] = Pl.d - Pl.sign * pos.getZ(i);
      pos.setXYZ(i, o.x, o.y, o.z);
    }
    // make the triangles face outward (positive volume)
    let vol = 0;
    for (let i = 0; i < pos.count; i += 3) {
      const a = new THREE.Vector3().fromBufferAttribute(pos, i),
        b = new THREE.Vector3().fromBufferAttribute(pos, i + 1),
        c = new THREE.Vector3().fromBufferAttribute(pos, i + 2);
      vol += a.dot(b.clone().cross(c)) / 6;
    }
    if (vol < 0)
      for (let i = 0; i < pos.count; i += 3) {
        const x = pos.getX(i + 1),
          y = pos.getY(i + 1),
          z = pos.getZ(i + 1);
        pos.setXYZ(i + 1, pos.getX(i + 2), pos.getY(i + 2), pos.getZ(i + 2));
        pos.setXYZ(i + 2, x, y, z);
      }
    geo.clearGroups();
    geo.deleteAttribute("normal");
    geo.deleteAttribute("uv");
    geo.computeVertexNormals();
    const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: 0xb4b9c2, metalness: 0.1, roughness: 0.6, side: THREE.DoubleSide }));
    m.userData.imported = true;
    m.userData.height = 0;
    m.userData.isText = true;
    m.userData.edges = new THREE.LineSegments(new THREE.EdgesGeometry(geo, 20), new THREE.LineBasicMaterial({ color: 0xffffff }));
    m.add(m.userData.edges);
    return m;
  }

  // ---------------------------------------------------------------- picking
  function pickAny(e) {
    setRay(e);
    const old = raycaster.params.Line ? raycaster.params.Line.threshold : 1;
    raycaster.params.Line = { threshold: 0.4 };
    const cands = lines.filter((o) => o.visible !== false && o.parent === scene && o.userData.a && o.userData.b);
    let hit = raycaster.intersectObjects(cands, false)[0];
    raycaster.params.Line = { threshold: old };
    if (hit) return { line: hit.object, point: hit.point };
    const mh = raycaster.intersectObjects(
      shapes.filter((s) => s.visible !== false && !s.userData.screw && !s.userData.isLine),
      false
    )[0];
    if (mh) return { mesh: mh.object, point: mh.point };
    return null;
  }
  function entityOf(h) {
    if (h.line) {
      const o = h.line,
        c = o.userData.curve;
      if (c && c.kind === "arc") {
        const pcs = scene.children.filter((q) => q.userData.curve && q.userData.curve.id === c.id);
        return { t: "round", kind: "arc", id: c.id, pieces: pcs, c: c.c.slice(), r: c.r, P: planeOfLine(o), key: "arc:" + c.id };
      }
      if (c) return { t: "curve", pieces: scene.children.filter((q) => q.userData.curve && q.userData.curve.id === c.id), P: planeOfLine(o), o };
      return { t: "line", o, P: planeOfLine(o), key: o };
    }
    const m = h.mesh,
      cu = m.userData.curve;
    if (cu && cu.kind === "circle") return { t: "round", kind: "circle", mesh: m, c: cu.c.slice(), r: cu.r, P: { axis: cu.axis, d: cu.d, sign: cu.sign }, key: m };
    if (m.geometry && m.geometry.type === "CylinderGeometry" && !m.userData.imported && Math.abs(m.rotation.x) + Math.abs(m.rotation.z) < 1e-6)
      return {
        t: "round",
        kind: "cyl",
        mesh: m,
        c: [m.position.x, m.position.z],
        r: m.geometry.parameters.radiusTop * m.scale.x,
        P: { axis: "y", d: 0, sign: 1 },
        key: m
      };
    if (m.userData.outline) return { t: "sheet", mesh: m, P: m.userData.outline.P };
    return { t: "solid", mesh: m };
  }
  function resolveKey(k) {
    if (typeof k === "string") {
      const id = +k.slice(4);
      const pcs = scene.children.filter((q) => q.userData.curve && q.userData.curve.id === id && q.userData.curve.kind === "arc");
      if (!pcs.length) return null;
      const c = pcs[0].userData.curve;
      return { t: "round", kind: "arc", id, pieces: pcs, c: c.c.slice(), r: c.r, P: planeOfLine(pcs[0]), key: k };
    }
    if (!k.parent) return null;
    if (k.userData.isLine) return { t: "line", o: k, P: planeOfLine(k), key: k };
    return entityOf({ mesh: k });
  }

  // ---------------------------------------------------------------- editing helpers (each returns an undoable edit)
  function setLine3(o, a, b) {
    o.userData.a = a.clone();
    o.userData.b = b.clone();
    o.geometry.setFromPoints([a, b]);
    o.geometry.computeBoundingSphere();
  }
  function editLine(o, P2, a2, b2) {
    const ground = !o.userData.plane;
    const oa = o.userData.a.clone(),
      ob = o.userData.b.clone();
    const na = V(a2[0], a2[1], P2, ground),
      nb = V(b2[0], b2[1], P2, ground);
    return {
      redo() {
        setLine3(o, na, nb);
      },
      undo() {
        setLine3(o, oa, ob);
      }
    };
  }
  function editRound(en, c, r) {
    const P2 = en.P,
      [A, B] = others(P2.axis);
    if (en.kind === "arc") {
      const cu0 = en.pieces[0].userData.curve;
      const arc = { c, r, a0: cu0.a0, sweep: cu0.sweep };
      const poly = arcPoly(arc, cu0.n);
      const sorted = en.pieces.slice().sort((p, q) => p.userData.curve.ci - q.userData.curve.ci);
      const edits = sorted.map((o, i) => editLine(o, P2, poly[Math.min(i, poly.length - 2)], poly[Math.min(i + 1, poly.length - 1)]));
      const olds = sorted.map((o) => Object.assign({}, o.userData.curve));
      return {
        redo() {
          edits.forEach((x) => x.redo());
          sorted.forEach((o) => {
            o.userData.curve = Object.assign({}, o.userData.curve, { c: c.slice(), r });
          });
        },
        undo() {
          edits.forEach((x) => x.undo());
          sorted.forEach((o, i) => (o.userData.curve = olds[i]));
        }
      };
    }
    if (en.kind === "cyl") {
      const m = en.mesh,
        p0 = [m.position.x, m.position.z],
        s0 = [m.scale.x, m.scale.z],
        rr = m.geometry.parameters.radiusTop;
      return {
        redo() {
          m.position.x = c[0];
          m.position.z = c[1];
          m.scale.x = m.scale.z = r / rr;
        },
        undo() {
          m.position.x = p0[0];
          m.position.z = p0[1];
          m.scale.x = s0[0];
          m.scale.z = s0[1];
        }
      };
    }
    // flat circle sheet: move / scale its points in the sketch plane
    const m = en.mesh,
      cu = m.userData.curve,
      pos = m.geometry.attributes.position;
    const old = pos.array.slice(),
      oldCu = Object.assign({}, cu);
    const k = r / cu.r;
    const apply = (arr, from, to, f) => {
      for (let i = 0; i < pos.count; i++) {
        const w = [arr[i * 3], arr[i * 3 + 1], arr[i * 3 + 2]];
        const ia = "xyz".indexOf(A),
          ib = "xyz".indexOf(B);
        w[ia] = to[0] + (w[ia] - from[0]) * f;
        w[ib] = to[1] + (w[ib] - from[1]) * f;
        pos.setXYZ(i, w[0], w[1], w[2]);
      }
      pos.needsUpdate = true;
      m.geometry.computeBoundingSphere();
      m.geometry.computeBoundingBox();
      if (m.userData.edges) {
        m.userData.edges.geometry.dispose();
        m.userData.edges.geometry = new THREE.EdgesGeometry(m.geometry, 20);
      }
    };
    return {
      redo() {
        apply(old, cu.c, c, k);
        m.userData.curve = Object.assign({}, oldCu, { c: c.slice(), r });
      },
      undo() {
        pos.array.set(old);
        pos.needsUpdate = true;
        m.geometry.computeBoundingSphere();
        m.geometry.computeBoundingBox();
        if (m.userData.edges) {
          m.userData.edges.geometry.dispose();
          m.userData.edges.geometry = new THREE.EdgesGeometry(m.geometry, 20);
        }
        m.userData.curve = oldCu;
      }
    };
  }
  const roundOK = (en) => {
    if (en.kind === "circle" && (en.mesh.userData.height || 0) !== 0) return "Only flat circles can be locked. Draw the circle, set the rule, then extrude.";
    return null;
  };

  // ---------------------------------------------------------------- Trim
  function chainPoly(en) {
    if (en.t === "curve" || (en.t === "round" && en.kind === "arc")) {
      const pcs = en.pieces.slice().sort((p, q) => p.userData.curve.ci - q.userData.curve.ci);
      const [A, B] = others(en.P.axis);
      const poly = [[pcs[0].userData.a[A], pcs[0].userData.a[B]]];
      pcs.forEach((o) => poly.push([o.userData.b[A], o.userData.b[B]]));
      return { poly, pieces: pcs };
    }
    const e = ends2(en.o, en.P);
    return { poly: e, pieces: [en.o] };
  }
  function segInt(p, q, r, s) {
    const d1 = [q[0] - p[0], q[1] - p[1]],
      d2 = [s[0] - r[0], s[1] - r[1]];
    const den = d1[0] * d2[1] - d1[1] * d2[0];
    if (Math.abs(den) < 1e-9) return null;
    const t = ((r[0] - p[0]) * d2[1] - (r[1] - p[1]) * d2[0]) / den,
      u = ((r[0] - p[0]) * d1[1] - (r[1] - p[1]) * d1[0]) / den;
    const E = 1e-6;
    if (t < -E || t > 1 + E || u < -E || u > 1 + E) return null;
    return t;
  }
  function doTrim(h, e) {
    const en = entityOf(h);
    if (!(en.t === "line" || en.t === "curve" || en.kind === "arc")) return toast("Trim works on lines, arcs and splines.");
    const Pl = en.P,
      ch = chainPoly(en);
    const poly = ch.poly,
      [A, B] = others(Pl.axis);
    const tap = [h.point[A], h.point[B]];
    // arc-length of each vertex
    const cum = [0];
    for (let i = 1; i < poly.length; i++) cum.push(cum[i - 1] + dist2(poly[i - 1], poly[i]));
    const total = cum[cum.length - 1];
    // closest parameter to the tap
    let s0 = 0,
      bd = 1e9;
    for (let i = 0; i + 1 < poly.length; i++) {
      const a = poly[i],
        b = poly[i + 1],
        dx = b[0] - a[0],
        dy = b[1] - a[1],
        L2 = dx * dx + dy * dy || 1;
      const t = Math.max(0, Math.min(1, ((tap[0] - a[0]) * dx + (tap[1] - a[1]) * dy) / L2));
      const d = dist2(tap, [a[0] + dx * t, a[1] + dy * t]);
      if (d < bd) {
        bd = d;
        s0 = cum[i] + t * Math.sqrt(L2);
      }
    }
    const otherSegs = [];
    planeLines(Pl).forEach((o) => {
      if (ch.pieces.indexOf(o) >= 0) return;
      const q = ends2(o, Pl);
      otherSegs.push(q);
    });
    const hits = [];
    for (let i = 0; i + 1 < poly.length; i++)
      otherSegs.forEach((sg) => {
        const t = segInt(poly[i], poly[i + 1], sg[0], sg[1]);
        if (t !== null) hits.push(cum[i] + t * (cum[i + 1] - cum[i]));
      });
    let lo = 0,
      hi = total;
    hits.forEach((s) => {
      if (s <= s0 && s > lo) lo = s;
      if (s > s0 && s < hi) hi = s;
    });
    if (hi <= lo) hi = total;
    const at = (s) => {
      for (let i = 0; i + 1 < poly.length; i++)
        if (s <= cum[i + 1] + 1e-9) {
          const t = cum[i + 1] - cum[i] < 1e-9 ? 0 : (s - cum[i]) / (cum[i + 1] - cum[i]);
          return [poly[i][0] + (poly[i + 1][0] - poly[i][0]) * t, poly[i][1] + (poly[i + 1][1] - poly[i][1]) * t];
        }
      return poly[poly.length - 1].slice();
    };
    const sub = (s1, s2) => {
      const out = [at(s1)];
      for (let i = 1; i + 1 < poly.length; i++) if (cum[i] > s1 + 1e-6 && cum[i] < s2 - 1e-6) out.push(poly[i]);
      out.push(at(s2));
      return out;
    };
    const keeps = [];
    if (lo > 0.05) keeps.push(sub(0, lo));
    if (total - hi > 0.05) keeps.push(sub(hi, total));
    const c0 = ch.pieces[0].userData.curve;
    const add = [];
    keeps.forEach((pl) => {
      const cv = c0 ? Object.assign({}, c0, { id: curveId++, kind: c0.kind === "arc" ? "trimmed" : c0.kind }) : null;
      polyLines(pl, Pl, cv).forEach((l) => add.push(l));
    });
    const removed = (hi - lo) / (total || 1);
    commit(add, ch.pieces, Pl, false);
    ok(hits.length ? "Trimmed back to the crossing lines." : "No crossing lines found, so the whole line was removed. Undo brings it back.");
    return removed;
  }

  // ---------------------------------------------------------------- Offset
  function offsetPoly(pl, d, closed) {
    const n = pl.length;
    const norm = (a, b) => {
      const dx = b[0] - a[0],
        dy = b[1] - a[1],
        L = Math.hypot(dx, dy) || 1;
      return [-dy / L, dx / L];
    };
    const out = [];
    for (let i = 0; i < n; i++) {
      const hasPrev = closed || i > 0,
        hasNext = closed || i < n - 1;
      const pa = pl[(i + n - 1) % n],
        p = pl[i],
        pn = pl[(i + 1) % n];
      const n1 = hasPrev ? norm(pa, p) : null,
        n2 = hasNext ? norm(p, pn) : null;
      if (!n1) out.push([p[0] + n2[0] * d, p[1] + n2[1] * d]);
      else if (!n2) out.push([p[0] + n1[0] * d, p[1] + n1[1] * d]);
      else {
        let mx = n1[0] + n2[0],
          my = n1[1] + n2[1];
        const ml = Math.hypot(mx, my);
        if (ml < 1e-6) out.push([p[0] + n1[0] * d, p[1] + n1[1] * d]);
        else {
          mx /= ml;
          my /= ml;
          const cos = mx * n1[0] + my * n1[1];
          const kk = Math.abs(d / Math.max(cos, 0.3)) > Math.abs(d) * 3 ? Math.sign(d) * Math.abs(d) * 3 : d / Math.max(cos, 0.3);
          out.push([p[0] + mx * kk, p[1] + my * kk]);
        }
      }
    }
    return out;
  }
  const polyArea = (pl) => {
    let a = 0;
    for (let i = 0; i < pl.length; i++) {
      const p = pl[i],
        q = pl[(i + 1) % pl.length];
      a += p[0] * q[1] - q[0] * p[1];
    }
    return a / 2;
  };
  function chainFrom(line, Pl) {
    const pool = planeLines(Pl);
    const [A, B] = others(Pl.axis);
    const E = (o) => ends2(o, Pl);
    const near = (p, q) => dist2(p, q) < 0.02;
    const used = new Set([line]);
    const e0 = E(line);
    let poly = [e0[0], e0[1]],
      closed = false;
    const extend = (atEnd) => {
      for (let g = 0; g < 2000; g++) {
        const tip = atEnd ? poly[poly.length - 1] : poly[0];
        if (poly.length > 2 && near(tip, atEnd ? poly[0] : poly[poly.length - 1])) {
          closed = true;
          return;
        }
        const nb = pool.filter((o) => !used.has(o) && (near(E(o)[0], tip) || near(E(o)[1], tip)));
        if (nb.length !== 1) return;
        const o = nb[0];
        used.add(o);
        const e = E(o),
          nxt = near(e[0], tip) ? e[1] : e[0];
        if (atEnd) poly.push(nxt);
        else poly.unshift(nxt);
      }
    };
    extend(true);
    if (!closed) extend(false);
    if (closed) poly = poly.slice(0, -1);
    return { poly, closed, lines: Array.from(used) };
  }
  function doOffset(h) {
    const dist = toScene(opt.off);
    if (!(dist > 0)) return toast("Type a distance bigger than zero first.");
    if (h.mesh) {
      const en = entityOf(h);
      let poly = null,
        Pl = null;
      if (en.t === "sheet" && (en.mesh.userData.height || 0) === 0) {
        poly = en.mesh.userData.outline.poly;
        Pl = en.P;
      } else if (en.t === "round" && en.kind === "circle" && (en.mesh.userData.height || 0) === 0) {
        poly = arcPoly({ c: en.c, r: en.r, a0: 0, sweep: Math.PI * 2 }, 64).slice(0, -1);
        Pl = en.P;
      } else return toast("Offset works on sketch lines and flat sketch shapes. Pick a line, or a shape before extruding it.");
      return finishOffset(poly, true, Pl, []);
    }
    const en = entityOf(h);
    const Pl = en.P;
    const ch = chainFrom(h.line, Pl);
    finishOffset(ch.poly, ch.closed, Pl, ch.lines);
  }
  function finishOffset(poly, closed, Pl, srcLines) {
    const dist = toScene(opt.off);
    let d = dist;
    if (closed) {
      const ccw = polyArea(poly) > 0;
      d = (opt.outward ? -1 : 1) * (ccw ? 1 : -1) * dist; // left normal points inward on a counter-clockwise loop
    } else d = opt.outward ? dist : -dist;
    const res = offsetPoly(poly, d, closed);
    if (closed) {
      if (Math.abs(polyArea(res)) < 1e-4 || Math.sign(polyArea(res)) !== Math.sign(polyArea(poly))) return toast("That inward offset is bigger than the shape.");
      addSheet(sheetFrom(res, Pl), Pl, "Offset outline made " + (opt.outward ? "outside" : "inside") + " by " + opt.off + " " + UNITS[unitIndex].name + ".");
    } else {
      const ls = polyLines(res, Pl, null);
      commit(ls, [], Pl, false);
      ok("Parallel line drawn " + opt.off + " " + UNITS[unitIndex].name + " away. Flip Outside / Inside for the other side.");
    }
  }

  // ---------------------------------------------------------------- Project
  function doProject(h, e) {
    const m = h.mesh;
    if (!m) return toast("Tap a solid to project its edges.");
    const Pl = planeFor(e);
    m.updateMatrixWorld(true);
    const eg = new THREE.EdgesGeometry(m.geometry, 20),
      pos = eg.attributes.position;
    const [A, B] = others(Pl.axis);
    const seen = new Set(),
      segs = [];
    for (let i = 0; i + 1 < pos.count; i += 2) {
      const a = new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld),
        b = new THREE.Vector3().fromBufferAttribute(pos, i + 1).applyMatrix4(m.matrixWorld);
      const p = [r3(a[A]), r3(a[B])],
        q = [r3(b[A]), r3(b[B])];
      if (dist2(p, q) < 0.02) continue;
      const k = [key2(p), key2(q)].sort().join("|");
      if (seen.has(k)) continue;
      seen.add(k);
      segs.push([p, q]);
    }
    eg.dispose();
    if (!segs.length) return toast("Nothing to project from this side. Try another view.");
    const ls = segs.map(([p, q]) => mkLine(p, q, Pl, null));
    const res = commit(ls, [], Pl, opt.faces, "Projection");
    if (!(res && res.isMesh)) ok(segs.length + " edges projected onto " + (Pl.name || "the surface") + (opt.faces ? ". They didn't form a closed outline, so they stay as lines." : "."));
  }

  // ---------------------------------------------------------------- Constraints
  const CONS = [];
  const lineDir = (en) => {
    const [a, b] = ends2(en.o, en.P);
    const L = dist2(a, b) || 1;
    return { a, b, L, d: [(b[0] - a[0]) / L, (b[1] - a[1]) / L], m: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] };
  };
  const mirrorPt = (p, p0, u) => {
    const t = (p[0] - p0[0]) * u[0] + (p[1] - p0[1]) * u[1];
    const f = [p0[0] + u[0] * t, p0[1] + u[1] * t];
    return [2 * f[0] - p[0], 2 * f[1] - p[1]];
  };
  // work out the edits that make a rule true, driven entity = the second one picked
  function solve(con) {
    const e1 = resolveKey(con.k1),
      e2 = con.k2 ? resolveKey(con.k2) : null;
    if (!e1 || (con.k2 && !e2)) return null;
    const e3 = con.k3 ? resolveKey(con.k3) : null;
    if (con.k3 && !e3) return null;
    const edits = [],
      EPS = 1e-4;
    const lineTo = (en, a, b) => {
      const o = ends2(en.o, en.P);
      if (dist2(o[0], a) > EPS || dist2(o[1], b) > EPS) edits.push(editLine(en.o, en.P, a, b));
    };
    const roundTo = (en, c, r) => {
      if (dist2(en.c, c) > EPS || Math.abs(en.r - r) > EPS) edits.push(editRound(en, c, r));
    };
    const t = con.type;
    if (t === "horizontal" || t === "vertical") {
      // level or upright in the sketch plane, turning about the line's middle
      const L = lineDir(e1),
        d = t === "horizontal" ? [Math.sign(L.d[0]) || 1, 0] : [0, Math.sign(L.d[1]) || 1];
      lineTo(e1, [L.m[0] - (d[0] * L.L) / 2, L.m[1] - (d[1] * L.L) / 2], [L.m[0] + (d[0] * L.L) / 2, L.m[1] + (d[1] * L.L) / 2]);
      return { edits, ents: [e1] };
    }
    if (t === "coincident" || t === "midpoint") {
      // move the nearest end of the second line onto an end (or the middle) of the first
      const L1 = lineDir(e1),
        L2 = lineDir(e2);
      const targets = t === "midpoint" ? [L1.m] : [L1.a, L1.b];
      let best = null;
      [0, 1].forEach((w) => {
        const p = w ? L2.b : L2.a;
        targets.forEach((q) => {
          const d = dist2(p, q);
          if (!best || d < best.d) best = { d, w, q };
        });
      });
      if (best.w) lineTo(e2, L2.a, best.q);
      else lineTo(e2, best.q, L2.b);
      return { edits, ents: [e1, e2] };
    }
    if (t === "parallel" || t === "perpendicular") {
      const L1 = lineDir(e1),
        L2 = lineDir(e2);
      let dir = t === "parallel" ? L1.d : [-L1.d[1], L1.d[0]];
      if (dir[0] * L2.d[0] + dir[1] * L2.d[1] < 0) dir = [-dir[0], -dir[1]];
      lineTo(e2, [L2.m[0] - (dir[0] * L2.L) / 2, L2.m[1] - (dir[1] * L2.L) / 2], [L2.m[0] + (dir[0] * L2.L) / 2, L2.m[1] + (dir[1] * L2.L) / 2]);
    } else if (t === "equal") {
      if (e1.t === "line") {
        const L1 = lineDir(e1),
          L2 = lineDir(e2);
        lineTo(e2, [L2.m[0] - (L2.d[0] * L1.L) / 2, L2.m[1] - (L2.d[1] * L1.L) / 2], [L2.m[0] + (L2.d[0] * L1.L) / 2, L2.m[1] + (L2.d[1] * L1.L) / 2]);
      } else roundTo(e2, e2.c, e1.r);
    } else if (t === "concentric") {
      roundTo(e2, e1.c, e2.r);
    } else if (t === "tangent") {
      if (e1.t === "round" && e2.t === "line") {
        const L2 = lineDir(e2);
        const rel = [e1.c[0] - L2.a[0], e1.c[1] - L2.a[1]];
        const tt = rel[0] * L2.d[0] + rel[1] * L2.d[1];
        const f = [L2.a[0] + L2.d[0] * tt, L2.a[1] + L2.d[1] * tt];
        const dd = dist2(f, e1.c) || 1e-9;
        const sh = [((e1.c[0] - f[0]) / dd) * (dd - e1.r), ((e1.c[1] - f[1]) / dd) * (dd - e1.r)];
        lineTo(e2, [L2.a[0] + sh[0], L2.a[1] + sh[1]], [L2.b[0] + sh[0], L2.b[1] + sh[1]]);
      } else if (e1.t === "line" && e2.t === "round") {
        const L1 = lineDir(e1);
        const rel = [e2.c[0] - L1.a[0], e2.c[1] - L1.a[1]];
        const tt = rel[0] * L1.d[0] + rel[1] * L1.d[1];
        const f = [L1.a[0] + L1.d[0] * tt, L1.a[1] + L1.d[1] * tt];
        const dd = dist2(f, e2.c) || 1e-9;
        const nrm = [(e2.c[0] - f[0]) / dd, (e2.c[1] - f[1]) / dd];
        roundTo(e2, [f[0] + nrm[0] * e2.r, f[1] + nrm[1] * e2.r], e2.r);
      } else if (e1.t === "round" && e2.t === "round") {
        const dd = dist2(e1.c, e2.c) || 1e-9,
          want = e1.r + e2.r;
        roundTo(e2, [e1.c[0] + ((e2.c[0] - e1.c[0]) / dd) * want, e1.c[1] + ((e2.c[1] - e1.c[1]) / dd) * want], e2.r);
      }
    } else if (t === "symmetry") {
      const Lx = lineDir(e3);
      if (e1.t === "line") {
        const L1 = lineDir(e1);
        lineTo(e2, mirrorPt(L1.a, Lx.a, Lx.d), mirrorPt(L1.b, Lx.a, Lx.d));
      } else roundTo(e2, mirrorPt(e1.c, Lx.a, Lx.d), e1.r);
    }
    return { edits, ents: [e1, e2].concat(e3 ? [e3] : []) };
  }
  const lineObjsOf = (ents) => {
    const out = [];
    ents.forEach((en) => {
      if (en.t === "line") out.push(en.o);
      else if (en.pieces) en.pieces.forEach((p) => out.push(p));
    });
    return out;
  };
  const tint = (objs, on) =>
    objs.forEach((o) => {
      if (!o.material || !o.material.color) return;
      o.userData.nCons = Math.max(0, (o.userData.nCons || 0) + (on ? 1 : -1));
      o.material.color.setHex(o.userData.nCons > 0 ? GREEN : YELLOW);
    });
  const RULE = { coincident: "Coincident", midpoint: "Midpoint", horizontal: "Horizontal", vertical: "Vertical", parallel: "Parallel", perpendicular: "Perpendicular", tangent: "Tangent", concentric: "Concentric", equal: "Equal", symmetry: "Symmetry" };
  function validPair(type, en, i) {
    if (en.t === "curve" || en.t === "solid" || en.t === "sheet") return "Pick a line, circle or arc.";
    if (type === "coincident" || type === "midpoint") return en.t === "line" ? null : "Coincident and Midpoint work on straight lines.";
    if (type === "horizontal" || type === "vertical") return en.t === "line" ? null : "Horizontal and Vertical need a straight line.";
    if (type === "parallel" || type === "perpendicular") return en.t === "line" ? null : "Parallel and Perpendicular need straight lines.";
    if (type === "concentric") return en.t === "round" ? null : "Concentric needs circles or arcs.";
    if (type === "tangent") return null;
    if (type === "symmetry") return i === 2 ? (en.t === "line" ? null : "The mirror must be a straight line.") : null;
    return null;
  }
  function doConstrain(h) {
    const en = entityOf(h);
    const bad = validPair(opt.con, en, cpick.length);
    if (bad) return toast(bad);
    if (en.t === "round") {
      const b = roundOK(en);
      if (b) return toast(b);
    }
    if (cpick.length) {
      const first = cpick[0];
      if (opt.con === "equal" && first.t !== en.t) return toast("Equal needs two lines or two circles.");
      if (opt.con === "concentric" && first.t !== "round") return toast("Pick a circle or arc first.");
      if (opt.con === "tangent" && first.t === "line" && en.t === "line") return toast("Tangent needs a circle or arc.");
      if (cpick.some((c) => c.key === en.key)) return toast("Pick a different one.");
    }
    cpick.push(en);
    if (cpick.length < CNEED[opt.con]) {
      setStatus();
      hint.textContent = "Picked. Now tap the next one.";
      return;
    }
    const con = { type: opt.con, k1: cpick[0].key, k2: cpick[1] ? cpick[1].key : null, k3: cpick[2] ? cpick[2].key : null };
    const picked = cpick;
    cpick = [];
    setStatus();
    const sol = solve(con);
    if (!sol) return toast("Couldn't set that rule.");
    const objs = lineObjsOf(picked);
    // a rule you set by hand replaces automatic ones on the same lines (they would fight)
    const keys = [con.k1, con.k2, con.k3].filter(Boolean);
    const autos = CONS.filter((c) => c.auto && keys.includes(c.k1));
    perform({
      redo() {
        autos.forEach((a) => {
          const i = CONS.indexOf(a);
          if (i >= 0) CONS.splice(i, 1);
        });
        sol.edits.forEach((x) => x.redo());
        CONS.push(con);
        tint(objs, true);
      },
      undo() {
        sol.edits.slice().reverse().forEach((x) => x.undo());
        const i = CONS.indexOf(con);
        if (i >= 0) CONS.splice(i, 1);
        autos.forEach((a) => CONS.push(a));
        tint(objs, false);
      }
    });
    if (CNEED[con.type] === 1) ok(RULE[con.type] + " locked. It stays that way if you move it. Rule-locked lines are blue.");
    else ok(RULE[con.type] + " locked" + (sol.edits.length ? ". The second one moved to match." : ". They already matched.") + " They stay locked if you move either one. Rule-locked lines are blue.");
  }
  // Shapr3D-style auto rules: a line drawn exactly level or upright gets Horizontal / Vertical by itself
  const seenLines = new WeakSet();
  let autoReady = false;
  setInterval(() => {
    const ls = scene.children.filter((o2) => o2.userData && o2.userData.isLine && o2.userData.a && !o2.userData.curve);
    if (!autoReady) {
      ls.forEach((o2) => seenLines.add(o2)); // lines already there when the page loads stay as they are
      autoReady = true;
      return;
    }
    ls.forEach((o2) => {
      if (seenLines.has(o2)) return;
      seenLines.add(o2);
      if (window.cadAutoRules === false) return;
      const en = resolveKey(o2);
      if (!en) return;
      let L;
      try {
        L = lineDir(en);
      } catch (e) {
        return;
      }
      if (!L || L.L < 0.05) return;
      const type = Math.abs(L.d[1]) < 1e-6 ? "horizontal" : Math.abs(L.d[0]) < 1e-6 ? "vertical" : null;
      if (!type || CONS.some((c) => c.k1 === o2)) return;
      CONS.push({ type, k1: o2, k2: null, k3: null, auto: true });
      tint([o2], true);
    });
  }, 300);
  // dragging a line's end dot off level/upright drops that line's automatic rule
  window.cadDropAutoRules = function (line) {
    for (let i = CONS.length - 1; i >= 0; i--)
      if (CONS[i].auto && CONS[i].k1 === line) {
        CONS.splice(i, 1);
        tint([line], false);
      }
  };
  // keep locked rules true after the user moves things
  function resolveAll() {
    if (!CONS.length) return;
    const alive = [];
    const edits = [];
    CONS.forEach((c) => {
      const s = solve(c);
      if (!s) return;
      alive.push(c);
      s.edits.forEach((x) => edits.push(x));
    });
    const dropped = CONS.filter((c) => alive.indexOf(c) < 0);
    dropped.forEach((c) => CONS.splice(CONS.indexOf(c), 1));
    if (edits.length)
      perform({
        redo() {
          edits.forEach((x) => x.redo());
        },
        undo() {
          edits.slice().reverse().forEach((x) => x.undo());
        }
      });
  }
  window.addEventListener("pointerup", (e) => {
    if (!CONS.length || e.target !== renderer.domElement) return;
    setTimeout(() => {
      try {
        resolveAll();
      } catch (er) {}
    }, 30);
  });

  // ---------------------------------------------------------------- pointer handling
  const isDragTool = () => tool === "polygon" || tool === "ellipse";
  host.addEventListener(
    "pointerdown",
    (e) => {
      if (!NEW.has(tool) || e.button !== 0) return;
      pointers.add(e.pointerId);
      if (pointers.size > 1) {
        drag = null;
        setPrev(null);
        dn = null;
        return;
      }
      dn = { id: e.pointerId, x: e.clientX, y: e.clientY, t: Date.now() };
      if (isDragTool()) {
        P = planeFor(e);
        const a = ptOn(e, P);
        if (!a) return;
        drag = { id: e.pointerId, a };
        window.cadSketchBusy = true;
        renderer.domElement.setPointerCapture && renderer.domElement.setPointerCapture(e.pointerId);
        e.stopImmediatePropagation();
        e.preventDefault();
      }
    },
    true
  );
  host.addEventListener(
    "pointermove",
    (e) => {
      if (!NEW.has(tool)) return;
      if (drag && e.pointerId === drag.id) {
        const p = ptOn(e, P);
        if (p) {
          const poly = dragPoly(drag.a, p);
          showPrev(poly, P, true, [drag.a]);
          if (tool === "polygon") showMeasure("Radius: " + fmt(dist2(drag.a, p)) + "   Sides: " + opt.sides);
          else showMeasure("Width: " + fmt(Math.abs(p[0] - drag.a[0])) + "   Height: " + fmt(Math.abs(p[1] - drag.a[1])));
        }
        e.stopImmediatePropagation();
        return;
      }
      if ((tool === "arc" || tool === "spline") && pts.length && pointers.size <= 1) {
        const p = ptOn(e, P);
        if (!p) return;
        cur = p;
        if (tool === "arc") {
          if (pts.length === 1) showPrev([pts[0], p], P, false, pts);
          else {
            const arc = arcFrom3(pts[0], pts[1], p);
            showPrev(arc ? arcPoly(arc) : [pts[0], p], P, false, pts);
          }
        } else showPrev(catmull(pts.concat([p]), false), P, false, pts);
      }
    },
    true
  );
  const up = (commitIt) => (e) => {
    pointers.delete(e.pointerId);
    if (!NEW.has(tool)) return;
    if (drag && e.pointerId === drag.id) {
      const a = drag.a,
        p = commitIt ? ptOn(e, P) : null,
        Pl = P;
      drag = null;
      cancelAll();
      e.stopImmediatePropagation();
      if (!p || dist2(a, p) < 0.1) return;
      if (tool === "ellipse" && (Math.abs(p[0] - a[0]) < 0.1 || Math.abs(p[1] - a[1]) < 0.1)) return;
      addSheet(sheetFrom(dragPoly(a, p), Pl), Pl, (tool === "polygon" ? "Polygon" : "Ellipse") + " made. Drag its arrow to extrude.");
      return;
    }
    if (!commitIt || !dn || dn.id !== e.pointerId) return;
    const moved = Math.hypot(e.clientX - dn.x, e.clientY - dn.y),
      quick = Date.now() - dn.t < 700;
    dn = null;
    if (moved > 10 || !quick || pointers.size > 0) return;
    try {
      onTap(e);
    } catch (er) {
      toast("Sketch tool error: " + (er.message || er));
    }
  };
  host.addEventListener("pointerup", up(true), true);
  host.addEventListener("pointercancel", up(false), true);

  function onTap(e) {
    if (tool === "arc" || tool === "spline") {
      if (!pts.length) P = planeFor(e);
      const p = ptOn(e, P);
      if (!p) return;
      if (tool === "arc") arcTap(p, P);
      else splineTap(p, P);
      return;
    }
    if (tool === "text") {
      const Pl = planeFor(e),
        p = ptOn(e, Pl);
      if (!p) return;
      if (!String(opt.text).trim()) return toast("Type some text in the bar first.");
      const size = toScene(opt.size);
      if (!(size > 0)) return toast("Type a text height first.");
      const m = textSheet(opt.text, p, size, Pl);
      if (!m) return toast("Couldn't make an outline from that text.");
      addSheet(m, Pl, "Text made. Drag its arrow to extrude it, or push it into a solid and press Delete to engrave.");
      return;
    }
    const h = pickAny(e);
    if (tool === "project") {
      const hh = h && h.mesh ? h : null;
      return doProject(hh || {}, e);
    }
    if (!h) return toast(tool === "constrain" ? "Tap a line or circle." : "Tap a line first.");
    if (tool === "trim") {
      if (!h.line) return toast("Tap a line, arc or spline to trim.");
      return doTrim(h, e);
    }
    if (tool === "offset") return doOffset(h);
    if (tool === "constrain") return doConstrain(h);
  }

  // ---------------------------------------------------------------- housekeeping
  setInterval(() => {
    if (tool !== lastTool) {
      lastTool = tool;
      cancelAll();
      if (NEW.has(tool)) buildBar(tool);
      else bar.style.display = "none";
    }
  }, 150);
  addEventListener("keydown", (e) => {
    if (e.target && /input|textarea/i.test(e.target.tagName)) return;
    if (e.key === "Escape") cancelAll();
    if (e.key === "Enter" && tool === "spline" && pts.length) splineDone(false);
  });
  window.cadSketchTest = { traceText, arcFrom3, arcPoly, catmull, offsetPoly, segInt, CONS, solve, textSheet, opt };
})();
