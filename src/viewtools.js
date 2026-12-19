// Add (reference geometry), Look (materials, lighting, picture), Inspect (measure, section, 2D drawing).
// Load after solidtools.js.
(function () {
  const NEW = new Set(["cpoint", "caxis", "cplane", "cimage", "material", "lighting", "snapshot", "measure", "section", "drawing"]);
  window.cadViewTools = NEW;
  const host = document.getElementById("view");
  const toast = (t) => (window.cadToast ? window.cadToast(t, false) : (hint.textContent = t));
  const ok = (t) => (window.cadToast ? window.cadToast(t, true) : (hint.textContent = t));
  const unit = () => UNITS[unitIndex].name;

  // ------------------------------------------------------------ bar
  const bar = document.createElement("div");
  bar.style.cssText =
    "position:fixed;left:50%;bottom:90px;transform:translateX(-50%);z-index:30;display:none;gap:8px;align-items:center;flex-wrap:wrap;justify-content:center;max-width:94vw;padding:9px 12px;border-radius:16px;background:rgba(28,31,38,.95);border:1px solid rgba(255,255,255,.18);color:#fff;font:13px -apple-system,sans-serif";
  document.body.appendChild(bar);
  const guard = (el) => ["pointerdown", "keydown", "keyup"].forEach((ev) => el.addEventListener(ev, (e) => e.stopPropagation()));
  const btn = (label, fn, bg) => {
    const b = document.createElement("button");
    b.textContent = label;
    b.style.cssText = "padding:7px 12px;border:none;border-radius:12px;color:#fff;font-size:13px;background:" + (bg || "rgba(255,255,255,.16)");
    b.addEventListener("click", (ev) => {
      ev.stopPropagation();
      try {
        const r = fn(b);
        if (r && r.catch) r.catch((e) => toast(label + " failed: " + (e && e.message ? e.message : e)));
      } catch (e) {
        toast(label + " failed: " + (e && e.message ? e.message : e));
      }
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
    i.type = type || "number";
    if (!type) i.step = "any";
    i.value = val;
    i.style.cssText = "width:" + w + "px;padding:6px 8px;border-radius:10px;border:1px solid rgba(255,255,255,.25);background:rgba(0,0,0,.35);color:#fff;font-size:14px";
    guard(i);
    return i;
  };
  let status = null;
  const stat = (txt) => {
    status = lab(txt);
    status.style.cssText = "flex-basis:100%;text-align:center;opacity:.85";
    bar.appendChild(status);
    hint.textContent = txt;
  };
  const say = (t) => {
    if (status) status.textContent = t;
    hint.textContent = t;
  };

  // ------------------------------------------------------------ helpers
  const bodies = () => shapes.filter((s) => s.visible !== false && !s.userData.screw && !s.userData.isLine && !s.userData.construction && s.parent === scene);
  function pickPoint(e, snap) {
    setRay(e);
    const hit = raycaster.intersectObjects(bodies(), false)[0];
    if (hit) {
      let p = hit.point.clone();
      if (snap !== false && hit.face) {
        const pos = hit.object.geometry.attributes.position,
          idx = hit.object.geometry.index;
        const ids = idx ? [idx.getX(hit.faceIndex * 3), idx.getX(hit.faceIndex * 3 + 1), idx.getX(hit.faceIndex * 3 + 2)] : [hit.faceIndex * 3, hit.faceIndex * 3 + 1, hit.faceIndex * 3 + 2];
        hit.object.updateMatrixWorld(true);
        let bd = 0.35;
        ids.forEach((i) => {
          const v = new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(hit.object.matrixWorld);
          const d = v.distanceTo(hit.point);
          if (d < bd) {
            bd = d;
            p = v;
          }
        });
      }
      return { p, obj: hit.object, n: hit.face ? hit.face.normal.clone().transformDirection(hit.object.matrixWorld) : null };
    }
    const g = groundPoint(e);
    return g ? { p: g, obj: null, n: new THREE.Vector3(0, 1, 0) } : null;
  }
  function addPlain(objs, tag) {
    objs.forEach((o) => {
      o.userData.construction = true;
      o.userData.refTag = tag;
    });
    perform({
      redo() {
        objs.forEach((o) => scene.add(o));
      },
      undo() {
        objs.forEach((o) => scene.remove(o));
      }
    });
  }
  const marks = []; // measurement overlays
  const labels = [];
  const labelBox = document.createElement("div");
  labelBox.style.cssText = "position:fixed;left:0;top:0;width:100%;height:100%;pointer-events:none;z-index:8";
  document.body.appendChild(labelBox);
  function addLabel(pos, text) {
    const d = document.createElement("div");
    d.style.cssText = "position:absolute;transform:translate(-50%,-120%);padding:3px 8px;border-radius:10px;background:rgba(28,31,38,.92);color:#ffd23f;font:12px -apple-system,sans-serif;white-space:nowrap;border:1px solid rgba(255,255,255,.2)";
    d.textContent = text;
    labelBox.appendChild(d);
    labels.push({ d, pos: pos.clone() });
  }
  function clearMarks() {
    marks.forEach((o) => scene.remove(o));
    marks.length = 0;
    labels.forEach((l) => l.d.remove());
    labels.length = 0;
  }
  const dot = (p, col) => {
    const m = new THREE.Mesh(new THREE.SphereGeometry(0.12, 12, 8), new THREE.MeshBasicMaterial({ color: col || 0xffd23f, depthTest: false }));
    m.position.copy(p);
    m.renderOrder = 9;
    m.userData.construction = true;
    return m;
  };
  const seg = (a, b, col, dashed) => {
    const g = new THREE.BufferGeometry().setFromPoints([a, b]);
    const l = new THREE.Line(g, dashed ? new THREE.LineDashedMaterial({ color: col, dashSize: 0.3, gapSize: 0.2, depthTest: false }) : new THREE.LineBasicMaterial({ color: col, depthTest: false }));
    if (dashed) l.computeLineDistances();
    l.renderOrder = 8;
    return l;
  };

  // ------------------------------------------------------------ Add: point / axis / plane / image
  let first = null;
  function tapPoint(e) {
    const r = pickPoint(e);
    if (!r) return;
    const m = dot(r.p, 0xff5a5a);
    addPlain([m], "point");
    ok("Reference point placed. It snaps to corners of solids. Axis and Measure can use it.");
  }
  function tapAxis(e) {
    const r = pickPoint(e);
    if (!r) return;
    if (!first) {
      first = r.p.clone();
      marks.push(dot(first, 0xff5a5a));
      scene.add(marks[marks.length - 1]);
      return say("Tap the second point of the axis.");
    }
    const a = first.clone(),
      b = r.p.clone();
    first = null;
    clearMarks();
    if (a.distanceTo(b) < 0.05) return toast("Pick a different second point.");
    const dir = b.clone().sub(a).normalize();
    const a2 = a.clone().addScaledVector(dir, -20),
      b2 = a.clone().addScaledVector(dir, 20);
    const l = new THREE.Line(new THREE.BufferGeometry().setFromPoints([a2, b2]), new THREE.LineBasicMaterial({ color: 0x35d6ff, depthTest: false }));
    l.renderOrder = 6;
    l.userData.isLine = true;
    l.userData.used = true;
    l.userData.a = a2;
    l.userData.b = b2;
    l.userData.name = "Axis";
    l.userData.construction = true;
    perform({
      redo() {
        addToScene(l);
      },
      undo() {
        removeFromScene(l);
      }
    });
    ok("Axis made. Revolve, Mirror and Pattern can use it like any line.");
    say("Tap two points for another axis.");
  }
  let planeAxis = "y",
    planeOff = 0;
  function makePlane() {
    const g = new THREE.PlaneGeometry(24, 24);
    const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: 0x35d6ff, transparent: true, opacity: 0.18, side: THREE.DoubleSide, depthWrite: false }));
    if (planeAxis === "y") m.rotation.x = -Math.PI / 2;
    if (planeAxis === "x") m.rotation.y = Math.PI / 2;
    m.position[planeAxis] = planeOff / 10;
    const edge = new THREE.LineSegments(new THREE.EdgesGeometry(g), new THREE.LineBasicMaterial({ color: 0x35d6ff }));
    m.add(edge);
    m.userData.name = "Plane " + planeAxis.toUpperCase();
    addPlain([m], "plane");
    ok("Reference plane " + planeAxis.toUpperCase() + " at " + planeOff + " mm added. Undo removes it.");
  }
  function tapPlane(e) {
    const r = pickPoint(e, false);
    if (!r || !r.n) return;
    // plane through the tapped surface point, facing along its normal
    const n = r.n.clone().normalize();
    const g = new THREE.PlaneGeometry(24, 24);
    const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: 0x35d6ff, transparent: true, opacity: 0.18, side: THREE.DoubleSide, depthWrite: false }));
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), n);
    m.position.copy(r.p);
    m.add(new THREE.LineSegments(new THREE.EdgesGeometry(g), new THREE.LineBasicMaterial({ color: 0x35d6ff })));
    addPlain([m], "plane");
    ok("Reference plane placed on that surface.");
  }
  function pickImage() {
    const f = document.createElement("input");
    f.type = "file";
    f.accept = "image/*";
    f.onchange = () => {
      const file = f.files && f.files[0];
      if (!file) return;
      const url = URL.createObjectURL(file);
      new THREE.TextureLoader().load(
        url,
        (tex) => {
          const w = tex.image.width,
            h = tex.image.height,
            s = 12 / Math.max(w, h);
          const m = new THREE.Mesh(new THREE.PlaneGeometry(w * s, h * s), new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0.8, side: THREE.DoubleSide }));
          m.rotation.x = -Math.PI / 2;
          m.position.y = 0.01;
          m.userData.name = "Image " + file.name;
          addPlain([m], "image");
          ok("Image placed flat on the plate as a tracing reference. Draw over it with Line or Spline.");
        },
        undefined,
        () => toast("Couldn't read that image.")
      );
    };
    f.click();
  }

  // ------------------------------------------------------------ Look: materials, lighting, picture
  const MATS = {
    Plastic: { color: 0x4f9dff, metalness: 0.05, roughness: 0.45, opacity: 1 },
    Metal: { color: 0xb9c2cc, metalness: 0.95, roughness: 0.25, opacity: 1 },
    Gold: { color: 0xffc94d, metalness: 1, roughness: 0.3, opacity: 1 },
    Glass: { color: 0xbfe6ff, metalness: 0, roughness: 0.05, opacity: 0.35 },
    Rubber: { color: 0x2b2b2b, metalness: 0, roughness: 0.95, opacity: 1 },
    Wood: { color: 0xa9733b, metalness: 0, roughness: 0.8, opacity: 1 }
  };
  const mat = { color: "#4f9dff", metal: 0.1, rough: 0.6, opacity: 1 };
  function applyMat(m) {
    const t = m.material;
    if (!t || !t.color) return;
    const old = { c: t.color.getHex(), me: t.metalness, ro: t.roughness, op: t.opacity, tr: t.transparent };
    const nw = { c: new THREE.Color(mat.color).getHex(), me: mat.metal, ro: mat.rough, op: mat.opacity, tr: mat.opacity < 1 };
    const set = (v) => {
      t.color.setHex(v.c);
      t.metalness = v.me;
      t.roughness = v.ro;
      t.opacity = v.op;
      t.transparent = v.tr;
      t.needsUpdate = true;
    };
    perform({
      redo() {
        set(nw);
      },
      undo() {
        set(old);
      }
    });
  }
  const lightSets = {
    Studio: { bg: 0x1c1f26, k: 1, tint: 0xffffff },
    Daylight: { bg: 0xbfd9f2, k: 1.35, tint: 0xfff4e0 },
    Sunset: { bg: 0xe9946a, k: 1.1, tint: 0xffb27a },
    Night: { bg: 0x070a12, k: 0.45, tint: 0x9db8ff }
  };
  const lightOrig = new Map();
  function setLighting(name) {
    const s = lightSets[name];
    scene.children.filter((o) => o.isLight).forEach((l) => {
      if (!lightOrig.has(l)) lightOrig.set(l, { i: l.intensity, c: l.color.getHex() });
      const o = lightOrig.get(l);
      l.intensity = o.i * s.k;
      l.color.setHex(name === "Studio" ? o.c : s.tint);
    });
    scene.background = new THREE.Color(s.bg);
    ok("Lighting: " + name + ".");
  }
  function snapshot() {
    renderer.render(scene, camera);
    const url = renderer.domElement.toDataURL("image/png");
    const a = document.createElement("a");
    a.href = url;
    a.download = "bubble3d-picture.png";
    document.body.appendChild(a);
    a.click();
    a.remove();
    ok("Picture saved as bubble3d-picture.png.");
  }

  // ------------------------------------------------------------ Measure
  let mpts = [];
  let mmode = "dist";
  function doMeasureTap(e) {
    const r = pickPoint(e);
    if (!r) return;
    mpts.push(r.p.clone());
    const d = dot(r.p);
    scene.add(d);
    marks.push(d);
    if (mmode === "dist" && mpts.length === 2) {
      const [a, b] = mpts,
        l = seg(a, b, 0xffd23f, false);
      scene.add(l);
      marks.push(l);
      const dv = b.clone().sub(a);
      addLabel(a.clone().add(b).multiplyScalar(0.5), fmt(a.distanceTo(b)) + "   Δx " + fmt(Math.abs(dv.x)) + "  Δy " + fmt(Math.abs(dv.y)) + "  Δz " + fmt(Math.abs(dv.z)));
      mpts = [];
      return say("Tap two more points to measure again, or Clear.");
    }
    if (mmode === "angle" && mpts.length === 3) {
      const [a, v, c] = mpts;
      [seg(v, a, 0xffd23f), seg(v, c, 0xffd23f)].forEach((l) => {
        scene.add(l);
        marks.push(l);
      });
      const u1 = a.clone().sub(v).normalize(),
        u2 = c.clone().sub(v).normalize();
      const ang = (Math.acos(Math.max(-1, Math.min(1, u1.dot(u2)))) * 180) / Math.PI;
      addLabel(v, ang.toFixed(1) + "°");
      mpts = [];
      return say("Tap three more points (corner in the middle) to measure again.");
    }
    say(mmode === "dist" ? "Tap the second point." : mpts.length === 1 ? "Tap the corner point (the middle one)." : "Tap the last point.");
  }

  // ------------------------------------------------------------ Section view
  const secPlane = new THREE.Plane(new THREE.Vector3(1, 0, 0), 0);
  let secOn = false,
    secAxis = "x",
    secPos = 0,
    secFlip = false;
  const chip = document.createElement("button");
  chip.textContent = "Section on ✕";
  chip.style.cssText = "position:fixed;left:50%;top:64px;transform:translateX(-50%);z-index:29;display:none;padding:6px 14px;border:none;border-radius:14px;background:#c0392b;color:#fff;font-size:13px";
  chip.onclick = () => secOff();
  document.body.appendChild(chip);
  function secApply() {
    const n = new THREE.Vector3();
    n[secAxis] = secFlip ? -1 : 1;
    secPlane.normal.copy(n);
    secPlane.constant = secFlip ? secPos : -secPos;
    renderer.localClippingEnabled = false;
    renderer.clippingPlanes = secOn ? [secPlane] : [];
    chip.style.display = secOn ? "block" : "none";
  }
  function secOff() {
    secOn = false;
    secApply();
    if (tool === "section") say("Section off.");
  }
  function sceneRange(axis) {
    const b = new THREE.Box3();
    bodies().forEach((m) => b.expandByObject(m));
    if (b.isEmpty()) return [-10, 10];
    return [Math.floor(b.min[axis] * 10) / 10, Math.ceil(b.max[axis] * 10) / 10];
  }

  // ------------------------------------------------------------ 2D drawing sheet (SVG)
  function edgesOf(m) {
    m.updateMatrixWorld(true);
    const eg = new THREE.EdgesGeometry(m.geometry, 30),
      pos = eg.attributes.position,
      out = [];
    for (let i = 0; i + 1 < pos.count; i += 2) out.push([new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld), new THREE.Vector3().fromBufferAttribute(pos, i + 1).applyMatrix4(m.matrixWorld)]);
    eg.dispose();
    return out;
  }
  function drawingSVG(tolText, title) {
    const ms = bodies();
    if (!ms.length) throw new Error("nothing to draw yet");
    const segs = [];
    const box = new THREE.Box3();
    ms.forEach((m) => {
      box.expandByObject(m);
      edgesOf(m).forEach((s) => segs.push(s));
    });
    const sz = box.getSize(new THREE.Vector3());
    const W = 1000,
      H = 720,
      M = 60;
    const views = [
      { name: "FRONT", u: (v) => v.x, w: (v) => -v.y, a: sz.x, b: sz.y },
      { name: "TOP", u: (v) => v.x, w: (v) => v.z, a: sz.x, b: sz.z },
      { name: "RIGHT", u: (v) => -v.z, w: (v) => -v.y, a: sz.z, b: sz.y }
    ];
    const cellW = (W - M * 3) / 2,
      cellH = (H - M * 3 - 40) / 2;
    const fit = (a2, b2) => Math.min((cellW - 70) / Math.max(a2, 1e-6), (cellH - 80) / Math.max(b2, 1e-6));
    const scale = Math.max(1e-6, Math.min(fit(sz.x, sz.y), fit(sz.x, sz.z), fit(sz.z, sz.y)));
    let svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + W + " " + H + '" width="' + W + '" height="' + H + '" font-family="Arial,sans-serif">';
    svg += '<rect width="100%" height="100%" fill="#fff"/><rect x="10" y="10" width="' + (W - 20) + '" height="' + (H - 20) + '" fill="none" stroke="#000" stroke-width="2"/>';
    const cells = [
      [M, M],
      [M * 2 + cellW, M],
      [M, M * 2 + cellH]
    ];
    const u2 = (n) => (Math.round(toDisplay(n) * 100) / 100).toString() + " " + unit();
    views.forEach((v, i) => {
      const [cx, cy] = cells[i];
      // view bounds
      let mnU = Infinity,
        mxU = -Infinity,
        mnW = Infinity,
        mxW = -Infinity;
      segs.forEach((s) =>
        s.forEach((p) => {
          mnU = Math.min(mnU, v.u(p));
          mxU = Math.max(mxU, v.u(p));
          mnW = Math.min(mnW, v.w(p));
          mxW = Math.max(mxW, v.w(p));
        })
      );
      const ox = cx + (cellW - (mxU - mnU) * scale) / 2 - mnU * scale,
        oy = cy + 24 + (cellH - 24 - (mxW - mnW) * scale) / 2 - mnW * scale;
      svg += '<g stroke="#111" stroke-width="1.4" stroke-linecap="round">';
      segs.forEach((s) => {
        svg += '<line x1="' + (ox + v.u(s[0]) * scale).toFixed(1) + '" y1="' + (oy + v.w(s[0]) * scale).toFixed(1) + '" x2="' + (ox + v.u(s[1]) * scale).toFixed(1) + '" y2="' + (oy + v.w(s[1]) * scale).toFixed(1) + '"/>';
      });
      svg += "</g>";
      svg += '<text x="' + cx + '" y="' + (cy + 12) + '" font-size="13" font-weight="700">' + v.name + "</text>";
      // overall dimensions
      const x0 = ox + mnU * scale,
        x1 = ox + mxU * scale,
        y0 = oy + mnW * scale,
        y1 = oy + mxW * scale;
      const dimLine = (xa, ya, xb, yb, txt, vert) => {
        svg += '<g stroke="#c0392b" stroke-width="1" fill="#c0392b"><line x1="' + xa + '" y1="' + ya + '" x2="' + xb + '" y2="' + yb + '"/>';
        svg += '<line x1="' + xa + '" y1="' + (vert ? ya : ya - 4) + '" x2="' + (vert ? xa + 0 : xa) + '" y2="' + (vert ? ya : ya + 4) + '"/></g>';
        const mx = (xa + xb) / 2,
          my = (ya + yb) / 2;
        svg += '<text x="' + (vert ? mx + 6 : mx) + '" y="' + (vert ? my : my - 4) + '" font-size="11" fill="#c0392b" text-anchor="' + (vert ? "start" : "middle") + '">' + txt + "</text>";
      };
      dimLine(x0, y1 + 16, x1, y1 + 16, u2((mxU - mnU)), false);
      dimLine(x1 + 16, y0, x1 + 16, y1, u2((mxW - mnW)), true);
    });
    svg += '<text x="' + (M * 2 + cellW) + '" y="' + (M * 2 + cellH + 20) + '" font-size="13" font-weight="700">ISOMETRIC NOTES</text>';
    svg += '<text x="' + (M * 2 + cellW) + '" y="' + (M * 2 + cellH + 44) + '" font-size="12">Overall: ' + u2(sz.x) + " × " + u2(sz.z) + " × " + u2(sz.y) + "  (W × D × H)</text>";
    svg += '<text x="' + (M * 2 + cellW) + '" y="' + (M * 2 + cellH + 64) + '" font-size="12">General tolerance: ' + (tolText || "±0.1 mm") + "</text>";
    svg += '<text x="' + (M * 2 + cellW) + '" y="' + (M * 2 + cellH + 84) + '" font-size="12">Scale: ' + (scale * 10).toFixed(2) + " px per mm   Units: " + unit() + "</text>";
    svg += '<text x="' + (M * 2 + cellW) + '" y="' + (M * 2 + cellH + 108) + '" font-size="14" font-weight="700">' + (title || "Bubble 3D Modeler drawing").replace(/</g, "&lt;") + "</text>";
    svg += "</svg>";
    return svg;
  }
  function saveDrawing(tol, title) {
    const svg = drawingSVG(tol, title);
    const blob = new Blob([svg], { type: "image/svg+xml" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "bubble3d-drawing.svg";
    document.body.appendChild(a);
    a.click();
    a.remove();
    ok("Drawing saved as bubble3d-drawing.svg: Front, Top and Right views with overall sizes and tolerance note.");
  }

  // ------------------------------------------------------------ bars
  function setBar(t) {
    bar.innerHTML = "";
    status = null;
    bar.style.display = "flex";
    if (t === "cpoint") stat("Tap anywhere to drop a reference point. It snaps to corners of solids.");
    else if (t === "caxis") stat("Tap two points to draw a reference axis through them.");
    else if (t === "cplane") {
      const ax = btn("Axis " + planeAxis.toUpperCase(), () => {
        planeAxis = planeAxis === "x" ? "y" : planeAxis === "y" ? "z" : "x";
        ax.textContent = "Axis " + planeAxis.toUpperCase();
      });
      const off = inp(planeOff, 56);
      off.addEventListener("input", () => (planeOff = parseFloat(off.value) || 0));
      bar.append(ax, lab("Offset"), off, lab("mm"), btn("Add plane", makePlane, "#2f8cff"));
      stat("Add a plane at an offset, or tap a surface to put a plane on it.");
    } else if (t === "material") {
      const col = inp(mat.color, 44, "color");
      col.addEventListener("input", () => (mat.color = col.value));
      const mk = (key, w) => {
        const i = inp(mat[key], w);
        i.addEventListener("input", () => (mat[key] = Math.max(0, Math.min(1, parseFloat(i.value) || 0))));
        return i;
      };
      bar.append(lab("Color"), col);
      Object.keys(MATS).forEach((n) =>
        bar.append(
          btn(n, () => {
            const p = MATS[n];
            mat.color = "#" + p.color.toString(16).padStart(6, "0");
            mat.metal = p.metalness;
            mat.rough = p.roughness;
            mat.opacity = p.opacity;
            setBar("material");
          })
        )
      );
      bar.append(lab("Shiny"), mk("metal", 46), lab("Rough"), mk("rough", 46), lab("See-through"), mk("opacity", 46));
      stat("Pick a look, then tap a body to apply it. (0 to 1 for the sliders; 1 = see-through off.)");
    } else if (t === "lighting") {
      Object.keys(lightSets).forEach((n) => bar.append(btn(n, () => setLighting(n))));
      stat("Choose a lighting setting for the whole scene.");
    } else if (t === "measure") {
      const dm = btn("Distance", () => {
        mmode = "dist";
        mpts = [];
        say("Tap two points.");
      });
      const am = btn("Angle", () => {
        mmode = "angle";
        mpts = [];
        say("Tap three points (corner in the middle).");
      });
      bar.append(dm, am, btn("Clear", () => (clearMarks(), (mpts = []))));
      stat("Tap two points on your model (they snap to corners) to read the distance.");
    } else if (t === "section") {
      const ax = btn("Slice " + secAxis.toUpperCase(), () => {
        secAxis = secAxis === "x" ? "y" : secAxis === "y" ? "z" : "x";
        ax.textContent = "Slice " + secAxis.toUpperCase();
        const r = sceneRange(secAxis);
        sl.min = r[0];
        sl.max = r[1];
        secPos = Math.max(r[0], Math.min(r[1], secPos));
        sl.value = secPos;
        secOn = true;
        secApply();
      });
      const r = sceneRange(secAxis);
      const sl = document.createElement("input");
      sl.type = "range";
      sl.min = r[0];
      sl.max = r[1];
      sl.step = 0.05;
      sl.value = Math.max(r[0], Math.min(r[1], secPos));
      sl.style.width = "180px";
      guard(sl);
      sl.addEventListener("input", () => {
        secPos = parseFloat(sl.value);
        secOn = true;
        secApply();
      });
      bar.append(ax, sl, btn("Flip side", () => ((secFlip = !secFlip), (secOn = true), secApply())), btn("Off", secOff, "#c0392b"));
      stat("Drag the slider to slice through the model and see inside. Switch Slice X / Y / Z for another direction.");
    } else if (t === "drawing") {
      const tol = inp("±0.1 mm", 90, "text"),
        ti = inp("Part drawing", 130, "text");
      bar.append(lab("Tolerance"), tol, lab("Title"), ti, btn("Save drawing", () => saveDrawing(tol.value, ti.value), "#2f8cff"));
      stat("Makes a sheet with Front, Top and Right views and overall sizes from everything on screen (saves as SVG).");
    } else bar.style.display = "none";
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
    try {
      onTap(e);
    } catch (er) {
      toast("Tool error: " + (er && er.message ? er.message : er));
    }
  };
  host.addEventListener("pointerup", up(true), true);
  host.addEventListener("pointercancel", up(false), true);
  function onTap(e) {
    if (tool === "cpoint") return tapPoint(e);
    if (tool === "caxis") return tapAxis(e);
    if (tool === "cplane") return tapPlane(e);
    if (tool === "measure") return doMeasureTap(e);
    if (tool === "material") {
      setRay(e);
      const h = raycaster.intersectObjects(bodies(), false)[0];
      if (!h) return;
      applyMat(h.object);
      // one body per pick: go straight back to Select so later taps never repaint anything
      setTimeout(() => chooseTool("select"), 0);
      return ok("Look applied. Back to Select (pick 🎨 Material again to paint another).");
    }
  }

  // ------------------------------------------------------------ housekeeping
  let lastTool = null;
  setInterval(() => {
    if (tool === "snapshot") {
      chooseTool("select");
      try {
        snapshot();
      } catch (e) {
        toast("Couldn't save the picture: " + (e.message || e));
      }
      return;
    }
    if (tool === "cimage") {
      chooseTool("select");
      pickImage();
      return;
    }
    if (tool !== lastTool) {
      const prevTool = lastTool;
      lastTool = tool;
      first = null;
      mpts = [];
      if (prevTool === "caxis") clearMarks();
      if (NEW.has(tool)) setBar(tool);
      else if (!(window.cadSketchTools && window.cadSketchTools.has(tool)) && !(window.cadSolidTools && window.cadSolidTools.has(tool))) bar.style.display = "none";
      else bar.style.display = "none";
    }
  }, 150);
  // keep measurement labels on their points
  (function frame() {
    requestAnimationFrame(frame);
    labels.forEach((l) => {
      const p = l.pos.clone().project(camera);
      const vis = p.z < 1 && p.z > -1;
      l.d.style.display = vis ? "block" : "none";
      l.d.style.left = ((p.x + 1) / 2) * innerWidth + "px";
      l.d.style.top = ((1 - p.y) / 2) * innerHeight + "px";
    });
  })();
})();
