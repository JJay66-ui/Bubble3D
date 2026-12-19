// Screws and bolts: pick a type and size, tap a surface to place one, adjust it, then press
// "Set" to cut a matching hole (with your fit gap) in whatever it passes through.
// Holes work for screws that point straight up or down. Load after carve.js.
(function () {
  const TYPES = {
    pan: "Pan head",
    socket: "Socket cap",
    flat: "Flat (countersunk)",
    hex: "Hex bolt",
    flange: "Flange bolt",
    carriage: "Carriage bolt",
    nut: "Hex nut",
    washer: "Washer",
    set: "Set screw (no head)",
    wood: "Wood screw"
  };
  const SIZES = { M2: 2, M3: 3, M4: 4, M5: 5, M6: 6, M8: 8, M10: 10, M12: 12 }; // millimetres
  const mm2s = (mm) => mm / 10; // one scene unit is 10 mm
  const P = { type: "socket", size: "M4", d: mm2s(4), L: mm2s(16), headD: 0, fit: mm2s(0.2) };
  let cur = null,
    placing = false;

  // ---------- Geometry ----------
  function part(g, x, y, z) {
    const m = g.index ? g.toNonIndexed() : g;
    if (x || y || z) m.translate(x || 0, y || 0, z || 0);
    return m;
  }
  function merge(list) {
    let n = 0;
    list.forEach((g) => (n += g.attributes.position.count));
    const arr = new Float32Array(n * 3);
    let o = 0;
    list.forEach((g) => {
      arr.set(g.attributes.position.array, o);
      o += g.attributes.position.count * 3;
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(arr, 3));
    g.computeVertexNormals();
    return g;
  }
  // local frame: head sits on +Y side of the surface (y 0 to headH), the shank goes down to y = -L
  // Smooth, real-looking parts: a true spiral thread, round heads made by spinning a profile,
  // crisp hex flats. Lots of sides so nothing looks like triangles.
  const SEG = 72;
  const lathe = (pts) => new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(Math.max(x, 1e-4), y)), SEG);
  // spiral thread between y = yTop and y = yBot (yTop > yBot), outer radius r
  function thread(r, pitch, yTop, yBot, tipLen) {
    const depth = r * 0.16,
      rows = Math.max(8, Math.ceil(((yTop - yBot) / pitch) * 16)),
      pos = [],
      idx = [];
    for (let j = 0; j <= rows; j++) {
      const y = yTop - ((yTop - yBot) * j) / rows;
      const toTip = tipLen > 0 ? Math.min(1, (y - yBot) / tipLen) : 1; // taper at the tip
      for (let i = 0; i <= SEG; i++) {
        const a = (i / SEG) * Math.PI * 2;
        let f = (y / pitch + i / SEG) % 1;
        if (f < 0) f += 1;
        const prof = f < 0.5 ? f * 2 : 2 - f * 2; // 0..1..0 = the thread's V shape
        const rr = (r - depth + depth * prof) * (0.25 + 0.75 * toTip);
        pos.push(Math.cos(a) * rr, y, Math.sin(a) * rr);
      }
    }
    for (let j = 0; j < rows; j++)
      for (let i = 0; i < SEG; i++) {
        const a = j * (SEG + 1) + i,
          b = a + SEG + 1;
        idx.push(a, a + 1, b, a + 1, b + 1, b);
      }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    return g;
  }
  function hexPrism(across, h, y0) {
    const g = new THREE.CylinderGeometry(across / Math.sqrt(3), across / Math.sqrt(3), h, 6);
    g.rotateY(Math.PI / 6);
    return part(g, 0, y0 + h / 2);
  }
  function buildGeo(p) {
    const r = p.d / 2,
      L = Math.max(p.L, p.d),
      parts = [];
    const isBolt = p.type === "hex" || p.type === "flange" || p.type === "carriage";
    let headD = p.headD > 0 ? p.headD : p.d * (isBolt ? 1.7 : p.type === "socket" ? 1.5 : 2);
    let headH = p.d * (p.type === "pan" || p.type === "wood" ? 0.6 : isBolt ? 0.65 : p.type === "flat" ? 0.55 : 1);
    if (p.type === "set") headH = 0;
    if (p.type === "nut") headH = 0;
    const pitch = Math.max(p.d * 0.16, 0.02);
    if (p.type === "washer") {
      const ro = p.d, ri = r * 1.08, t = p.d * 0.18;
      parts.push(part(lathe([[ri, 0], [ro, 0], [ro, t], [ri, t], [ri, 0]])));
      return { geo: merge(parts), headH: t, headD: ro * 2 };
    }
    if (p.type === "nut") {
      const h = p.d * 0.8, across = p.d * 1.7;
      // hex outside with a round hole through the middle
      const R = across / Math.sqrt(3),
        sh = new THREE.Shape();
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        if (i === 0) sh.moveTo(Math.cos(a) * R, Math.sin(a) * R);
        else sh.lineTo(Math.cos(a) * R, Math.sin(a) * R);
      }
      sh.closePath();
      const hole = new THREE.Path();
      hole.absarc(0, 0, r * 1.02, 0, Math.PI * 2, true);
      sh.holes.push(hole);
      const ng = new THREE.ExtrudeGeometry(sh, { depth: h, bevelEnabled: true, bevelThickness: h * 0.06, bevelSize: h * 0.06, bevelSegments: 2, curveSegments: SEG });
      ng.rotateX(-Math.PI / 2);
      parts.push(part(ng));
      parts.push(part(thread(r * 1.02, pitch, h, 0, 0))); // inner thread look
      return { geo: merge(parts), headH: h, headD: across };
    }
    const tip = p.type === "wood" ? Math.min(L * 0.3, p.d * 1.6) : Math.min(L * 0.12, p.d * 0.35);
    // flat (countersunk) head is a cone inside the surface
    let top = 0;
    if (p.type === "flat") {
      parts.push(part(lathe([[0, 0], [headD / 2, 0], [r, -headH], [0, -headH]])));
      top = -headH;
    }
    // bolts have a smooth unthreaded neck under the head, then thread
    const smoothLen = isBolt && L > p.d * 3 ? L * 0.35 : 0;
    if (p.type === "carriage") {
      const sq = p.d * 0.95; // square neck that locks in wood
      const g = new THREE.BoxGeometry(sq, p.d * 0.6, sq);
      parts.push(part(g, 0, -p.d * 0.3));
      top = -p.d * 0.6;
    }
    if (smoothLen > 0) parts.push(part(lathe([[r * 0.98, top], [r * 0.98, top - smoothLen]])));
    const tStart = top - smoothLen;
    parts.push(part(thread(p.type === "wood" ? r * 1.15 : r, p.type === "wood" ? pitch * 2.2 : pitch, tStart, -L, tip)));
    parts.push(part(lathe([[0, -L], [r * 0.2, -L]]))); // closed tip
    // heads
    if (p.type === "pan" || p.type === "wood") {
      const R = headD / 2, H = headH, prof = [[0, 0], [R, 0]];
      for (let i = 0; i <= 12; i++) {
        const t = i / 12;
        prof.push([R * (1 - 0.35 * t * t), H * Math.sin((t * Math.PI) / 2)]);
      }
      prof.push([0, H]);
      parts.push(part(lathe(prof)));
    } else if (p.type === "socket") {
      const R = headD / 2, H = headH, c = H * 0.08;
      const s = r * 0.85; // hex key recess
      parts.push(part(lathe([[0, 0], [R - c, 0], [R, c], [R, H - c], [R - c, H], [s, H], [s, H * 0.55], [0, H * 0.55]])));
    } else if (p.type === "hex") {
      parts.push(hexPrism(headD, headH, 0));
    } else if (p.type === "flange") {
      parts.push(part(lathe([[0, 0], [headD * 0.62, 0], [headD * 0.62, headH * 0.2], [0, headH * 0.2]])));
      parts.push(hexPrism(headD * 0.95, headH * 0.8, headH * 0.2));
    } else if (p.type === "carriage") {
      const R = headD / 2 * 1.2, H = headH * 0.8, prof = [[0, 0], [R, 0]];
      for (let i = 0; i <= 14; i++) {
        const t = i / 14;
        prof.push([R * Math.cos((t * Math.PI) / 2), H * Math.sin((t * Math.PI) / 2)]);
      }
      parts.push(part(lathe(prof)));
    }
    return { geo: merge(parts), headH, headD };
  }

  window.cadScrewGeo = buildGeo;
  // ---------- The screw object ----------
  function make(point, n) {
    const mat = new THREE.MeshStandardMaterial({ color: 0xb8bcc4, metalness: 0.8, roughness: 0.35, side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(new THREE.BufferGeometry(), mat);
    mesh.userData.screw = { n: n.clone() };
    mesh.userData.imported = true;
    mesh.userData.height = 0;
    mesh.userData.name = "Screw";
    mesh.position.copy(point);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), n);
    rebuild(mesh);
    return mesh;
  }
  function rebuild(m) {
    const { geo } = buildGeo(P);
    if (m.geometry) m.geometry.dispose();
    m.geometry = geo;
    m.userData.screw.p = Object.assign({}, P);
    if (m.userData.edges) m.remove(m.userData.edges);
    m.userData.edges = new THREE.LineSegments(new THREE.EdgesGeometry(geo, 30), new THREE.LineBasicMaterial({ color: 0x555a66 }));
    m.add(m.userData.edges);
    m.updateMatrixWorld(true);
  }

  // ---------- Panel ----------
  const box = document.createElement("div");
  box.style.cssText =
    "position:fixed;left:84px;top:90px;z-index:7;width:176px;box-sizing:border-box;border-radius:16px;background:rgba(28,31,38,.94);border:1px solid #3a4150;color:#fff;font:13px -apple-system,sans-serif;user-select:none;display:none";
  const head = document.createElement("div");
  head.textContent = "☰ Screws";
  head.style.cssText = "padding:6px 10px;color:#9aa4b5;cursor:grab;touch-action:none";
  box.appendChild(head);
  const body = document.createElement("div");
  body.style.cssText = "padding:0 8px 8px";
  box.appendChild(body);
  box.dataset.dragkey = "screws";
  document.body.appendChild(box);
  if (typeof makeDraggable === "function") makeDraggable(box, head);

  // ---- Toolbar category "Screws" under Shape, with a flyout of screw types ----
  const ico = {
    pan: '<path d="M6 8a6 4 0 0 1 12 0z"/><path d="M10 8v12l2 2 2-2V8"/><path d="M10 12h4M10 16h4"/>',
    socket: '<path d="M6 3h12v5H6z"/><path d="M10 5.5h4"/><path d="M10 8v12l2 2 2-2V8"/><path d="M10 12h4M10 16h4"/>',
    flat: '<path d="M4 4h16L14 9v11l-2 2-2-2V9z"/><path d="M10 13h4M10 17h4"/>',
    hex: '<path d="M8 3h8l3 3v3H5V6z"/><path d="M10 9v11l2 2 2-2V9"/><path d="M10 13h4M10 17h4"/>',
    set: '<path d="M9 3v17l3 2 3-2V3z"/><path d="M9 8h6M9 12h6M9 16h6"/>',
    wood: '<path d="M6 8a6 4 0 0 1 12 0z"/><path d="M9 8l3 14 3-14"/><path d="M9.5 12l5 1M10 16l4 1"/>',
    flange: '<path d="M4 9h16"/><path d="M8 3h8l2 3v3H6V6z"/><path d="M10 9v11l2 2 2-2V9"/><path d="M10 14h4M10 18h4"/>',
    carriage: '<path d="M5 8a7 5 0 0 1 14 0z"/><path d="M9.5 8h5v3h-5z"/><path d="M10 11v9l2 2 2-2v-9"/><path d="M10 15h4M10 19h4"/>',
    nut: '<path d="M8 5h8l4 7-4 7H8l-4-7z"/><circle cx="12" cy="12" r="3"/>',
    washer: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3.5"/>'
  };
  const svg = (k) => '<svg viewBox="0 0 24 24">' + ico[k] + "</svg>";
  const grp = document.createElement("div");
  grp.className = "grp";
  const open = document.createElement("button");
  open.className = "bubble";
  open.innerHTML = svg("socket") + "<span>Screws</span>";
  const fly = document.createElement("div");
  fly.className = "flyout";
  document.body.appendChild(fly);
  if (typeof flyouts !== "undefined") flyouts.push(fly);
  grp.appendChild(open);
  if (typeof bar !== "undefined") bar.appendChild(grp);
  else document.body.appendChild(grp);
  const typeBtns = {};
  Object.keys(TYPES).forEach((k) => {
    const b = document.createElement("button");
    b.className = "bubble";
    b.innerHTML = svg(k) + "<span>" + TYPES[k].split(" (")[0].replace(" head", "").replace("Set screw", "Set") + "</span>";
    b.addEventListener("click", (ev) => {
      ev.stopPropagation();
      P.type = k;
      typeSel.value = k;
      open.innerHTML = svg(k) + "<span>Screws</span>";
      open.classList.add("active");
      fly.classList.remove("open");
      box.style.display = "none";
      startPlacing();
    });
    typeBtns[k] = b;
    fly.appendChild(b);
  });
  function placeFly() {
    if (!fly.classList.contains("open")) return;
    const r = open.getBoundingClientRect();
    const h = fly.offsetHeight;
    // line the first screw up beside Select (top of the bar) so it sits clear of the bottom text
    const sb = typeof buttons !== "undefined" && buttons.select ? buttons.select.getBoundingClientRect() : r;
    let top = typeof bar !== "undefined" ? bar.getBoundingClientRect().top : sb.top - 4; // outer border lines up with the bar border
    let limit = innerHeight - 8;
    const tgl = Array.from(document.querySelectorAll("button")).find((b) => b.textContent.indexOf("Cut object:") === 0);
    if (tgl && tgl.offsetParent !== null) limit = Math.min(limit, tgl.getBoundingClientRect().top - 8);
    top = Math.max(8, Math.min(top, limit - h));
    fly.style.left = r.right + 10 + "px";
    fly.style.top = top + "px";
  }
  open.addEventListener("click", (ev) => {
    ev.stopPropagation();
    const was = fly.classList.contains("open");
    if (typeof closeFlyouts === "function") closeFlyouts();
    if (!was) {
      fly.classList.add("open");
      placeFly();
      requestAnimationFrame(() => { placeFly(); requestAnimationFrame(placeFly); });
      setTimeout(placeFly, 200);
    }
  });
  const closePanel = () => {
    box.style.display = "none";
    open.classList.remove("active");
    stopPlacing();
  };
  const xb = document.createElement("span");
  xb.textContent = "\u2715";
  xb.style.cssText = "position:absolute;right:6px;top:4px;width:30px;height:26px;line-height:26px;text-align:center;cursor:pointer;font-size:15px;z-index:2";
  box.style.position = "fixed";
  ["pointerdown", "pointerup", "touchstart", "mousedown"].forEach((t) => xb.addEventListener(t, (e) => e.stopPropagation()));
  const closeBtn = document.createElement("button");
  closeBtn.textContent = "Close";
  closeBtn.style.cssText = "width:100%;height:32px;border:none;border-radius:10px;background:#3a4150;color:#fff;font-size:12px;margin:2px 0 10px";
  closeBtn.addEventListener("click", () => closePanel());
  body.appendChild(closeBtn);
  const kill = (e) => { e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation(); closePanel(); };
  xb.addEventListener("pointerdown", kill, true);
  xb.addEventListener("click", kill, true);
  xb.style.zIndex = "60";
  
  box.appendChild(xb);

  const row = (label, el) => {
    const r = document.createElement("div");
    r.style.cssText = "display:flex;align-items:center;gap:6px;margin:6px 0";
    const l = document.createElement("span");
    l.textContent = label;
    l.style.cssText = "width:54px;font-size:11px;color:#9aa4b5";
    r.append(l, el);
    body.appendChild(r);
    return r;
  };
  const field = "flex:1;min-width:0;height:30px;box-sizing:border-box;border:1px solid #3a4150;border-radius:8px;background:#1b1f27;color:#fff;padding:0 6px;font-size:13px";
  const sel = (opts, val, fn) => {
    const s = document.createElement("select");
    Object.keys(opts).forEach((k) => {
      const o = document.createElement("option");
      o.value = k;
      o.textContent = opts[k];
      s.appendChild(o);
    });
    s.value = val;
    s.style.cssText = field;
    s.onchange = () => fn(s.value);
    return s;
  };
  const num = (fn) => {
    const i = document.createElement("input");
    i.type = "number";
    i.step = "any";
    i.min = "0";
    i.style.cssText = field;
    i.onchange = fn;
    return i;
  };
  const sizeNames = {};
  Object.keys(SIZES).forEach((k) => (sizeNames[k] = k + " (" + SIZES[k] + " mm)"));
  sizeNames.custom = "Custom";
  const typeSel = sel(TYPES, P.type, (v) => ((P.type = v), apply()));
  const sizeSel = sel(sizeNames, P.size, (v) => {
    P.size = v;
    if (SIZES[v]) P.d = mm2s(SIZES[v]);
    sync();
    apply();
  });
  const dIn = num(() => ((P.d = toScene(parseFloat(dIn.value) || 0.1)), (P.size = "custom"), (sizeSel.value = "custom"), apply()));
  const lIn = num(() => ((P.L = toScene(parseFloat(lIn.value) || 1)), apply()));
  const hIn = num(() => ((P.headD = toScene(parseFloat(hIn.value) || 0)), apply()));
  const fIn = num(() => (P.fit = toScene(parseFloat(fIn.value) || 0)));
  const unitName = document.createElement("div");
  unitName.style.cssText = "color:#9aa4b5;font-size:11px;margin:2px 0";
  row("Type", typeSel);
  row("Size", sizeSel);
  row("Diameter", dIn);
  row("Length", lIn);
  row("Head width", hIn);
  row("Hole gap", fIn);
  body.appendChild(unitName);
  const note = document.createElement("div");
  note.style.cssText = "color:#9aa4b5;font-size:11px;margin:6px 0;min-height:28px";
  const btn = (t, fn, bg) => {
    const b = document.createElement("button");
    b.textContent = t;
    b.onclick = fn;
    b.style.cssText = "flex:1;height:34px;border:none;border-radius:10px;background:" + (bg || "#2f8cff") + ";color:#fff;font-size:12px;padding:0 4px";
    return b;
  };
  const placeBtn = btn("Place on surface", () => (placing ? stopPlacing() : startPlacing()));
  const r1 = document.createElement("div");
  r1.style.cssText = "display:flex;gap:6px;margin:6px 0";
  r1.append(placeBtn, btn("Flip", flip, "#3a4150"));
  const r2 = document.createElement("div");
  r2.style.cssText = "display:flex;gap:6px;margin:6px 0";
  const r3 = document.createElement("div");
  r3.style.cssText = "display:flex;gap:6px;margin:6px 0";
  const ringBtn = btn("Rings: On", () => {
    ringsOn = !ringsOn;
    ringBtn.textContent = "Rings: " + (ringsOn ? "On" : "Off");
    ringBtn.style.background = ringsOn ? "#2f8cff" : "#3a4150";
  }, "#2f8cff");
  let follow = true;
  const followBtn = btn("Follow threads: On", () => {
    follow = !follow;
    followBtn.textContent = "Follow threads: " + (follow ? "On" : "Off");
    followBtn.style.background = follow ? "#2f8cff" : "#3a4150";
  }, "#2f8cff");
  const r4 = document.createElement("div");
  r4.style.cssText = "display:flex;gap:6px;margin:6px 0";
  r4.append(followBtn, btn("Duplicate", () => dup(), "#3a4150"));
  r3.append(btn("Upright", () => upright(), "#3a4150"), ringBtn);
  r2.append(btn("Set (cut hole)", setScrew, "#1f9d63"), btn("Delete", del, "#8a2f2f"));
  body.append(r1, r3, r4, r2, note);

  function sync() {
    dIn.value = Math.round(toDisplay(P.d) * 100) / 100;
    lIn.value = Math.round(toDisplay(P.L) * 100) / 100;
    hIn.value = Math.round(toDisplay(P.headD) * 100) / 100;
    fIn.value = Math.round(toDisplay(P.fit) * 1000) / 1000;
    unitName.textContent = "Sizes in " + UNITS[unitIndex].name + ". Head width 0 = automatic.";
  }
  sync();
  setInterval(() => box.style.display !== "none" && document.activeElement.tagName !== "INPUT" && sync(), 800);

  function apply() {
    if (cur && cur.parent) rebuild(cur);
  }
  function say(t, ok) {
    note.textContent = t;
    if (window.cadToast) window.cadToast(t, ok !== false);
  }

  // ---------- Placing ----------
  function startPlacing() {
    placing = true;
    placeBtn.textContent = "Tap a surface… (tap to stop)";
    placeBtn.style.background = "#d98a1f";
    note.textContent = "Tap the surface where the screw goes. It points into the object.";
  }
  function stopPlacing() {
    placing = false;
    placeBtn.textContent = "Place on surface";
    placeBtn.style.background = "#2f8cff";
  }
  const hostEl = document.getElementById("view");
  const V3 = THREE.Vector3;
  const inView = (e) => e.target === hostEl || hostEl.contains(e.target) || e.target === renderer.domElement;
  const drawing = () => tool === "line" || tool === "rect" || tool === "circle" || (window.cadSketchTools && window.cadSketchTools.has(tool));

  // select an existing screw and load its size into the panel
  window.cadPickScrew = (m) => pick(m);
  function pick(m) {
    cur = m;
    const p = m.userData.screw.p;
    if (p) {
      Object.assign(P, p);
      typeSel.value = P.type;
      sizeSel.value = SIZES[P.size] ? P.size : "custom";
      sync();
    }
    box.style.display = "block";
    open.classList.add("active");
  }
  function place(point, n, host) {
    const s = make(point, n);
    // the screw takes the color of the part it goes into (on the plate it stays steel)
    if (host && host.material && host.material.color) {
      s.material.color.copy(host.material.color);
      s.material.metalness = 0.15;
      s.material.roughness = 0.5;
      s.material.userData.lin = true; // already in the right color space
    }
    perform({
      redo() {
        addToScene(s);
      },
      undo() {
        removeFromScene(s);
      }
    });
    pick(s);
    stopPlacing();
    say(
      Math.abs(n.y) > 0.99
        ? "Screw placed. Drag the screw to move it, drag the two curved arrows to tilt it, then press Set to cut the hole."
        : "Screw placed. Drag the curved arrows to tilt it. Holes are cut for upright screws (use Upright).",
      true
    );
  }

  let drag = null,
    ringsOn = true;
  // ---- rotation arrows: two curved double-headed arrows (red = swings sideways, blue = front/back) ----
  const ringMat = (c) => new THREE.MeshBasicMaterial({ color: c, depthTest: false, transparent: true, opacity: 0.9 });
  const mkRing = (c, flat) => {
    // a curved double-headed arrow: an arc with a cone at each end showing which ways it turns
    const a0 = (22 * Math.PI) / 180,
      a1 = (158 * Math.PI) / 180;
    const parts = [];
    const arc = new THREE.TorusGeometry(1, 0.045, 8, 48, a1 - a0);
    arc.rotateZ(a0);
    parts.push(arc.toNonIndexed());
    const H = 0.3;
    const head = (theta, flip) => {
      const g = new THREE.ConeGeometry(0.12, H, 14);
      g.rotateZ(theta + (flip ? Math.PI : 0)); // +y now points along the way the arrow travels
      const dir = flip ? [Math.sin(theta), -Math.cos(theta)] : [-Math.sin(theta), Math.cos(theta)];
      g.translate(Math.cos(theta) + dir[0] * (H / 2), Math.sin(theta) + dir[1] * (H / 2), 0);
      return g.toNonIndexed();
    };
    parts.push(head(a1, false), head(a0, true));
    let n = 0;
    parts.forEach((g) => (n += g.attributes.position.count));
    const P = new Float32Array(n * 3);
    let o = 0;
    parts.forEach((g) => {
      P.set(g.attributes.position.array, o);
      o += g.attributes.position.array.length;
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(P, 3));
    if (!flat) g.rotateY(Math.PI / 2);
    const r = new THREE.Mesh(g, ringMat(c));
    r.renderOrder = 999;
    r.visible = false;
    r.userData.noSelect = true;
    return r;
  };
  const ringA = mkRing(0xff5a5a, true); // swings sideways, turns about the world Z axis
  const ringB = mkRing(0x4f9dff, false); // swings front/back, turns about the world X axis
  ringA.userData.axis = new V3(0, 0, 1);
  ringA.userData.u = new V3(1, 0, 0);
  ringA.userData.v = new V3(0, 1, 0);
  ringB.userData.axis = new V3(1, 0, 0);
  ringB.userData.u = new V3(0, 1, 0);
  ringB.userData.v = new V3(0, 0, 1);
  scene.add(ringA, ringB);
  (function loop() {
    const on = ringsOn && cur && cur.parent && box.style.display !== "none" && cur.visible !== false;
    [ringA, ringB].forEach((r) => {
      r.visible = !!on;
      if (on) {
        r.position.copy(cur.position);
        const R = Math.max(P.L * 0.75, (P.headD > 0 ? P.headD : P.d * 2) * 1.2, 0.6);
        r.scale.setScalar(R);
        r.material.opacity = drag && drag.ring === r ? 1 : 0.8;
      }
    });
    requestAnimationFrame(loop);
  })();

  const tmp = new V3();
  function surfacePoint(e, ignore) {
    setRay(e);
    const targets = shapes.filter((x) => x !== ignore && x.visible !== false && !x.userData.screw && !x.userData.isLine);
    const hit = raycaster.intersectObjects(targets, false)[0];
    if (hit) {
      const n = hit.face ? hit.face.normal.clone().transformDirection(hit.object.matrixWorld).normalize() : new V3(0, 1, 0);
      if (n.dot(raycaster.ray.direction) > 0) n.negate();
      return { point: hit.point.clone(), n, host: hit.object };
    }
    const g = typeof ground !== "undefined" ? raycaster.intersectObject(ground)[0] : null;
    if (g) return { point: g.point.clone(), n: new V3(0, 1, 0) };
    const pl = new THREE.Plane(new V3(0, 1, 0), 0);
    return raycaster.ray.intersectPlane(pl, tmp) ? { point: tmp.clone(), n: new V3(0, 1, 0) } : null;
  }
  function ringAngle(r, e) {
    setRay(e);
    const pl = new THREE.Plane().setFromNormalAndCoplanarPoint(r.userData.axis, cur.position);
    if (!raycaster.ray.intersectPlane(pl, tmp)) return null;
    tmp.sub(cur.position);
    return Math.atan2(tmp.dot(r.userData.v), tmp.dot(r.userData.u));
  }
  function setN(m) {
    m.userData.screw.n.set(0, 1, 0).applyQuaternion(m.quaternion).normalize();
    m.updateMatrixWorld(true);
  }
  function startDrag(e) {
    const rings = [ringA, ringB].filter((r) => r.visible);
    setRay(e);
    const rh = rings.length ? raycaster.intersectObjects(rings, false)[0] : null;
    if (rh) {
      const a = ringAngle(rh.object, e);
      if (a === null) return false;
      drag = { kind: "rot", ring: rh.object, last: a, q0: cur.quaternion.clone() };
      return true;
    }
    const sh = shapes.filter((x) => x.userData.screw && x.visible !== false);
    const h = raycaster.intersectObjects(sh, false)[0];
    if (h) {
      if (h.object !== cur) pick(h.object);
      // drag in a plane facing the camera, so the screw can slide into holes and through surfaces
      const camDir = new V3();
      camera.getWorldDirection(camDir);
      const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(camDir, cur.position);
      const hp = new V3();
      setRay(e);
      drag = { kind: "move", p0: cur.position.clone(), plane, grab: new V3() };
      if (raycaster.ray.intersectPlane(plane, hp)) drag.grab = cur.position.clone().sub(hp);
      return true;
    }
    return false;
  }
  let swallowUp = false;
  addEventListener(
    "pointerdown",
    (e) => {
      try {
        if (!inView(e) || (e.pointerType === "mouse" && e.button !== 0)) return;
        if (placing) {
          e.stopImmediatePropagation();
          e.preventDefault();
          swallowUp = true;
          const sp = surfacePoint(e, null);
          if (!sp) return say("Tap on the grid or an object's surface.", false);
          place(sp.point, sp.n, sp.host);
          return;
        }
        if (drawing() || box.style.display === "none" && !shapes.some((x) => x.userData.screw)) return;
        if (box.style.display === "none") {
          // tapping a screw while the panel is closed reselects it
          setRay(e);
          const h = raycaster.intersectObjects(shapes.filter((x) => x.userData.screw && x.visible !== false), false)[0];
          if (!h) return;
          pick(h.object);
        }
        if (startDrag(e)) {
          e.stopImmediatePropagation();
          e.preventDefault();
          swallowUp = true;
        }
      } catch (err) {
        say("Screw error: " + (err.message || err), false);
      }
    },
    true
  );
  addEventListener(
    "pointermove",
    (e) => {
      if (!drag) return;
      e.stopImmediatePropagation();
      try {
        if (drag.kind === "rot") {
          const a = ringAngle(drag.ring, e);
          if (a === null) return;
          let d = a - drag.last;
          while (d > Math.PI) d -= Math.PI * 2;
          while (d < -Math.PI) d += Math.PI * 2;
          drag.last = a;
          cur.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(drag.ring.userData.axis, d));
          setN(cur);
        } else {
          setRay(e);
          const hp = new V3();
          if (raycaster.ray.intersectPlane(drag.plane, hp)) {
            cur.position.copy(hp.add(drag.grab));
            if (cur.position.y < 0) cur.position.y = 0;
            // drop it back in its own hole: snap to the spot it was set in
            const home = cur.userData.screw.home;
            if (home && cur.position.distanceTo(home.p) < 0.35) {
              cur.position.copy(home.p);
              cur.quaternion.copy(home.q);
              setN(cur);
              if (window.showMeasure) showMeasure("Back in its hole");
            }
            cur.updateMatrixWorld(true);
          }
        }
      } catch (err) {
        say("Screw error: " + (err.message || err), false);
      }
    },
    true
  );
  const endDrag = (e) => {
    if (swallowUp) {
      e.stopImmediatePropagation();
      swallowUp = false;
    }
    if (!drag) return;
    const d = drag,
      m = cur;
    drag = null;
    if (d.kind === "rot") {
      const q1 = m.quaternion.clone(),
        q0 = d.q0;
      if (q1.angleTo(q0) < 1e-4) return;
      undoStack.push({
        redo() {
          m.quaternion.copy(q1);
          setN(m);
        },
        undo() {
          m.quaternion.copy(q0);
          setN(m);
        }
      });
    } else {
      const p1 = m.position.clone(),
        p0 = d.p0;
      if (p1.distanceTo(p0) < 1e-4) return;
      undoStack.push({
        redo() {
          m.position.copy(p1);
          m.updateMatrixWorld(true);
        },
        undo() {
          m.position.copy(p0);
          m.updateMatrixWorld(true);
        }
      });
    }
    redoStack.length = 0;
  };
  addEventListener("pointerup", endDrag, true);
  addEventListener("pointercancel", endDrag, true);

  function dup() {
    if (!cur || !cur.parent) return say("Place a screw first.", false);
    const n = cur.userData.screw.n.clone();
    Object.assign(P, cur.userData.screw.p || {});
    const s = make(cur.position.clone().add(new V3(0.6, 0, 0.6)), n);
    s.quaternion.copy(cur.quaternion);
    setN(s);
    perform({
      redo() {
        addToScene(s);
      },
      undo() {
        removeFromScene(s);
      }
    });
    pick(s);
    say("Duplicated. Drag the copy where you want it, then press Set to cut another threaded hole.", true);
  }
  function upright() {
    if (!cur) return say("Place a screw first.", false);
    const m = cur,
      q0 = m.quaternion.clone(),
      n = new V3(0, m.userData.screw.n.y >= 0 ? 1 : -1, 0),
      q1 = new THREE.Quaternion().setFromUnitVectors(new V3(0, 1, 0), n);
    perform({
      redo() {
        m.quaternion.copy(q1);
        setN(m);
      },
      undo() {
        m.quaternion.copy(q0);
        setN(m);
      }
    });
  }

  function flip() {
    if (!cur) return say("Place a screw first.", false);
    const old = { q: cur.quaternion.clone(), n: cur.userData.screw.n.clone() };
    const n = old.n.clone().negate();
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), n);
    const m = cur;
    perform({
      redo() {
        m.quaternion.copy(q);
        m.userData.screw.n.copy(n);
        m.updateMatrixWorld(true);
      },
      undo() {
        m.quaternion.copy(old.q);
        m.userData.screw.n.copy(old.n);
        m.updateMatrixWorld(true);
      }
    });
  }
  function del() {
    if (!cur) return;
    const m = cur;
    perform({
      redo() {
        removeFromScene(m);
      },
      undo() {
        addToScene(m);
      }
    });
    cur = null;
  }

  // ---------- Set: cut a clearance hole in everything the shank passes through ----------
  async function setScrew() {
    if (!cur || !cur.parent) return say("Place a screw first.", false);
    const m = cur,
      n = m.userData.screw.n,
      p = m.userData.screw.p;
    // Preferred route: cut with the kernel in the screw's own direction (any angle, with threads)
    if (window.cadAxisHole) {
      const L0 = Math.max(p.L, p.d),
        dirIn = n.clone().negate(),
        rr0 = p.d / 2 + Math.max(0, P.fit) / 2;
      const end0 = m.position.clone().addScaledVector(dirIn, L0);
      const bx = new THREE.Box3().setFromPoints([m.position, end0]).expandByScalar(rr0 * 1.3);
      const hs0 = shapes.filter(
        (s) => s !== m && !s.userData.screw && s.visible !== false && !s.userData.isLine && new THREE.Box3().setFromObject(s).intersectsBox(bx)
      );
      if (!hs0.length) return say("The screw isn't passing through anything yet. Move it into an object or press Flip.", false);
      const gap0 = Math.max(0, P.fit) / 2,
        r00 = p.d / 2;
      let core = rr0,
        grooves = [];
      if (follow && p.type !== "set") {
        const tip0 = Math.min(L0 / 4, p.d * 0.9),
          shank0 = L0 - tip0,
          pitch0 = Math.max(p.d * 0.3, 0.02),
          start0 = p.type === "flat" ? p.d * 0.5 : 0.1 * p.d,
          end1 = shank0 + tip0 * 0.6;
        core = r00 * 0.78 + gap0;
        const rg0 = r00 * (p.type === "wood" ? 1.35 : 1.2) + gap0;
        for (let y = start0 + pitch0, c = 0; y < end1 && c < 40; y += pitch0, c++)
          grooves.push({ s0: y - pitch0 * 0.25, s1: y + pitch0 * 0.25, r: rg0 });
      }
      const c0 = window.cadAxisHole(hs0, m.position.clone(), dirIn, core, L0, grooves, "Hole cut for the screw" + (grooves.length ? " with threads" : ""));
      if (c0) {
        m.userData.screw.set = true;
        m.userData.screw.home = { p: m.position.clone(), q: m.quaternion.clone() };
        say("Hole cut in " + c0 + " object" + (c0 > 1 ? "s" : "") + (grooves.length ? " with thread grooves." : "."), true);
        return;
      }
      window.cadAxisWhy = window.cadAxisHoleWhy;
    }
    if (Math.abs(n.y) < 0.99) {
      // screw pointing sideways along the X or Z axis: cut with the kernel
      const ax = Math.abs(n.x) > 0.99 ? "x" : Math.abs(n.z) > 0.99 ? "z" : null;
      if (!ax) return say("Tilted screws can't cut a hole. Press Upright, or turn it to point straight along the grid.", false);
      if (!window.cadSideHole) return say("pushpull.js is out of date, so side holes can't be cut.", false);
      const sgn = ax === "x" ? Math.sign(n.x) : Math.sign(n.z);
      const L2 = Math.max(p.L, p.d);
      const base = ax === "x" ? m.position.x : m.position.z;
      const a0 = sgn > 0 ? base - L2 : base,
        a1 = sgn > 0 ? base : base + L2;
      const rr = p.d / 2 + Math.max(0, P.fit) / 2;
      const box = new THREE.Box3(
        new THREE.Vector3(m.position.x - (ax === "x" ? L2 : rr), m.position.y - rr, m.position.z - (ax === "z" ? L2 : rr)),
        new THREE.Vector3(m.position.x + (ax === "x" ? L2 : rr), m.position.y + rr, m.position.z + (ax === "z" ? L2 : rr))
      );
      const hs = shapes.filter(
        (s) => s !== m && !s.userData.screw && s.visible !== false && !s.userData.isLine && new THREE.Box3().setFromObject(s).intersectsBox(box)
      );
      if (!hs.length) return say("The screw isn't passing through anything yet. Move it into an object or press Flip.", false);
      const c = await new Promise((res) => res(window.cadSideHole(hs, ax, m.position.clone(), rr, a0 - 0.001, a1 + 0.001, "Hole cut for the screw (gap " + fmt(P.fit) + ")")));
      if (c) {
        m.userData.screw.set = true;
        m.userData.screw.home = { p: m.position.clone(), q: m.quaternion.clone() };
        say("Plain hole only, no threads (" + (window.cadAxisWhy || "kernel route not used") + ").", true);
      } else say("Couldn't cut a side hole: " + (window.cadAxisWhy || window.cadSideHoleWhy || "unknown reason"), false);
      return;
    }
    if (!window.cadCutHoles) return say("carve.js is missing, so holes can't be cut.", false);
    const top = m.position.y,
      L = Math.max(p.L, p.d);
    const y0 = n.y > 0 ? top - L : top,
      y1 = n.y > 0 ? top : top + L;
    const rh = p.d / 2 + Math.max(0, P.fit) / 2;
    const ring = [];
    for (let i = 0; i <= 48; i++) {
      const a = (i / 48) * Math.PI * 2;
      ring.push([m.position.x + Math.cos(a) * rh, m.position.z + Math.sin(a) * rh]);
    }
    const sb = new THREE.Box3(
      new THREE.Vector3(m.position.x - rh, y0, m.position.z - rh),
      new THREE.Vector3(m.position.x + rh, y1, m.position.z + rh)
    );
    const hosts = shapes.filter(
      (s) =>
        s !== m &&
        !s.userData.screw &&
        s.visible !== false &&
        !s.userData.isLine &&
        (Math.abs(s.userData.height || 0) > 0.05 || s.userData.imported || s.userData.fromLines) &&
        new THREE.Box3().setFromObject(s).intersectsBox(sb)
    );
    if (!hosts.length) return say("The screw isn't passing through anything yet, so there is nothing to cut. Move it into an object.", false);
    const circ = (rad) => {
      const o = [];
      for (let i = 0; i <= 48; i++) {
        const a = (i / 48) * Math.PI * 2;
        o.push([m.position.x + Math.cos(a) * rad, m.position.z + Math.sin(a) * rad]);
      }
      return o;
    };
    let ok;
    if (follow && p.type !== "set") {
      // core hole at the thread root, then a groove for every thread ring so the hole follows the threads
      const gap = Math.max(0, P.fit) / 2,
        r0 = p.d / 2,
        tip = Math.min(L / 4, p.d * 0.9),
        shank = L - tip,
        pitch = Math.max(p.d * 0.3, 0.02),
        headH = p.type === "flat" ? p.d * 0.5 : 0,
        start = p.type === "flat" ? headH : 0.1 * p.d,
        end = shank + tip * 0.6;
      // bands from the bottom of the hole to the top: thin core radius, wider radius where a thread ring sits
      const rc = r0 * 0.78 + gap,
        rg = r0 * (p.type === "wood" ? 1.35 : 1.2) + gap,
        hh = pitch * 0.5,
        yz = (y) => (n.y > 0 ? top - y : top + y);
      const gro = [];
      for (let y = start + pitch, c = 0; y < end && c < 60; y += pitch, c++) {
        const a1 = yz(y) - hh / 2,
          a2 = yz(y) + hh / 2;
        gro.push([Math.max(y0, a1), Math.min(y1, a2)]);
      }
      gro.sort((u, v) => u[0] - v[0]);
      const bands = [];
      let cy = y0 - 0.001;
      gro.forEach(([g0, g1]) => {
        if (g1 - g0 < 1e-4) return;
        if (g0 > cy + 1e-4) bands.push({ ring: circ(rc), y0: cy, y1: g0 });
        bands.push({ ring: circ(rg), y0: g0, y1: g1 });
        cy = g1;
      });
      if (y1 + 0.001 > cy + 1e-4) bands.push({ ring: circ(rc), y0: cy, y1: y1 + 0.001 });
      ok = await window.cadCutHoles(hosts, bands, 0, 0, null, "Threaded hole cut");
    } else ok = await window.cadCutHoles(hosts, ring, y0 - 0.001, y1 + 0.001, null, "Hole cut for the screw (gap " + fmt(P.fit) + ")");
    if (ok) {
      m.userData.screw.set = true;
      m.userData.screw.home = { p: m.position.clone(), q: m.quaternion.clone() };
      say("Plain hole only, no threads (" + (window.cadAxisWhy || "kernel route not used") + ").", true);
    } else say("Couldn't cut a hole. Kernel cut: " + (window.cadAxisWhy || "not tried") + ". Simple cut: this shape type isn't supported.", false);
  }

  // ---- Keep every flyout inside the page ----
  function fit(f) {
    if (!f.classList.contains("open")) return;
    // use layout values (not animated rects) so the flyout keeps its normal gap from the bar
    const h = f.offsetHeight, w = f.offsetWidth;
    let top = f.offsetTop, left = f.offsetLeft;
    const limit = innerHeight - 8;
    if (h > limit - 8) {
      f.style.maxHeight = limit - 8 + "px";
      f.style.overflowY = "auto";
    }
    if (top + h > limit) top = limit - h;
    if (left + w > innerWidth - 8) left = innerWidth - 8 - w;
    top = Math.max(8, top);
    if (top !== f.offsetTop) f.style.top = top + "px";
    if (left !== f.offsetLeft) f.style.left = left + "px";
  }
  if (typeof flyouts !== "undefined") {
    const mo = new MutationObserver((l) => l.forEach((m) => fit(m.target)));
    flyouts.forEach((f) => f !== fly && mo.observe(f, { attributes: true, attributeFilter: ["class"] }));
    addEventListener("resize", () => flyouts.forEach((f) => (f === fly ? placeFly() : fit(f))));
  }


  // used by project loading
  window.cadRestoreScrew = function (rec) {
    const keep = Object.assign({}, P);
    Object.assign(P, rec.p || {});
    const s = make(new V3().fromArray(rec.pos), new V3().fromArray(rec.n));
    s.quaternion.fromArray(rec.quat);
    setN(s);
    s.userData.screw.set = !!rec.set;
    if (rec.home) s.userData.screw.home = { p: new V3().fromArray(rec.home.p), q: new THREE.Quaternion().fromArray(rec.home.q) };
    Object.assign(P, keep);
    return s;
  };
  // A screw is never stretched by the height arrow
  if (typeof setHeight === "function") {
    const _sh = setHeight;
    setHeight = function (m) {
      if (m && m.userData && m.userData.screw) return;
      return _sh.apply(this, arguments);
    };
  }
  if (typeof showArrow === "function") {
    const _sa = showArrow;
    showArrow = function (m) {
      if (m && m.userData && m.userData.screw) {
        if (typeof hideArrow === "function") hideArrow();
        pick(m);
        return;
      }
      return _sa.apply(this, arguments);
    };
  }
})();
