// ✨ AI builder: say or type what you want ("a Switch Lite stand with game slots on the side"),
// the AI plans it from simple shapes, and Bubble3D builds real CAD bodies you can keep editing.
// Ask for changes ("make the slots 1 mm wider") and it rebuilds the same design.
(function () {
  const V3 = THREE.Vector3;
  const S = 0.1; // mm -> scene units (1 scene unit = 10 mm)
  let lastSpec = null,
    lastBodies = [],
    history = [],
    busy = false;

  // ---------- UI ----------
  const css = document.createElement("style");
  css.textContent = `
  #aiBtn{position:fixed;right:16px;bottom:110px;z-index:60;width:52px;height:52px;border-radius:26px;border:none;
    background:linear-gradient(135deg,#3b8bff,#8a5cff);color:#fff;font-size:24px;box-shadow:0 6px 18px rgba(0,0,0,.35);cursor:pointer}
  #aiPanel{position:fixed;right:16px;bottom:172px;z-index:61;width:min(360px,calc(100vw - 32px));display:none;
    background:rgba(28,31,38,.97);color:#e8ecf2;border:1px solid #343a46;border-radius:14px;padding:12px;
    font:14px -apple-system,system-ui,sans-serif;box-shadow:0 10px 30px rgba(0,0,0,.45)}
  #aiPanel h4{margin:0 0 8px;font-size:15px;display:flex;justify-content:space-between;align-items:center}
  #aiPanel textarea{width:100%;box-sizing:border-box;min-height:74px;resize:vertical;background:#15171c;color:#fff;
    border:1px solid #3a404c;border-radius:10px;padding:8px;font:15px -apple-system,system-ui,sans-serif}
  #aiPanel .row{display:flex;gap:8px;margin-top:8px}
  #aiPanel button{border:none;border-radius:10px;padding:9px 12px;font-size:14px;background:#2a2f3a;color:#e8ecf2;cursor:pointer}
  #aiPanel button.go{background:#3b8bff;color:#fff;flex:1}
  #aiPanel button.mic.on{background:#e5484d;color:#fff}
  #aiPics{display:flex;gap:6px;flex-wrap:wrap;margin-top:6px}
  #aiPics div{position:relative;width:56px;height:56px;border-radius:8px;background:#000 center/cover;border:1px solid #3a404c}
  #aiPics b{position:absolute;top:-6px;right:-6px;width:20px;height:20px;border-radius:10px;background:#e5484d;color:#fff;
    font-size:12px;line-height:20px;text-align:center;cursor:pointer}
  #aiLog{max-height:150px;overflow:auto;margin-top:8px;font-size:13px;color:#aab3c2;white-space:pre-wrap}
  #aiLog b{color:#e8ecf2}
  `;
  document.head.appendChild(css);
  const btn = document.createElement("button");
  btn.id = "aiBtn";
  btn.title = "AI builder";
  btn.textContent = "✨";
  const panel = document.createElement("div");
  panel.id = "aiPanel";
  panel.innerHTML = `<h4><span>✨ AI builder</span><button id="aiX" style="padding:4px 9px">✕</button></h4>
    <textarea id="aiTxt" placeholder="What should I build? e.g. A stand for a Switch Lite with 6 game slots on the side and finger notches"></textarea>
    <div id="aiPics"></div>
    <div class="row"><button id="aiCam" title="Add a photo">📷</button><button class="mic" id="aiMic" title="Talk">🎤</button><button class="go" id="aiGo">Build</button><button id="aiNew" title="Start a new design">New</button></div>
    <div id="aiLog"></div>`;
  document.body.appendChild(btn);
  document.body.appendChild(panel);
  [btn, panel].forEach((el) =>
    ["pointerdown", "pointerup", "click", "keydown", "keyup", "wheel", "touchstart"].forEach((ev) => el.addEventListener(ev, (e) => e.stopPropagation()))
  );
  const $ = (id) => document.getElementById(id);
  const log = (html) => {
    const d = document.createElement("div");
    d.innerHTML = html;
    $("aiLog").appendChild(d);
    $("aiLog").scrollTop = 1e9;
  };
  const esc = (t) => String(t).replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]);
  const setGo = () => ($("aiGo").textContent = busy ? "Building…" : lastSpec ? "Change it" : "Build");
  btn.onclick = () => {
    panel.style.display = panel.style.display === "block" ? "none" : "block";
    if (panel.style.display === "block") {
      setGo();
      $("aiTxt").focus();
    }
  };
  $("aiX").onclick = () => (panel.style.display = "none");
  $("aiNew").onclick = () => {
    lastSpec = null;
    lastBodies = [];
    history = [];
    $("aiLog").innerHTML = "";
    setGo();
    log("New design. What should I build?");
  };
  $("aiGo").onclick = () => run();

  // photos: take one with the camera or pick from the library; shrunk so they upload fast
  let pics = [];
  function drawPics() {
    $("aiPics").innerHTML = "";
    pics.forEach((p, i) => {
      const d = document.createElement("div");
      d.style.backgroundImage = "url(data:" + p.mime + ";base64," + p.data + ")";
      const x = document.createElement("b");
      x.textContent = "✕";
      x.onclick = (e) => {
        e.stopPropagation();
        pics.splice(i, 1);
        drawPics();
      };
      d.appendChild(x);
      $("aiPics").appendChild(d);
    });
  }
  function shrink(file) {
    return new Promise((ok, bad) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        const M = 1280,
          k = Math.min(1, M / Math.max(img.width, img.height));
        const c = document.createElement("canvas");
        c.width = Math.round(img.width * k);
        c.height = Math.round(img.height * k);
        c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        ok({ mime: "image/jpeg", data: c.toDataURL("image/jpeg", 0.82).split(",")[1] });
      };
      img.onerror = () => bad(new Error("couldn't read that photo"));
      img.src = url;
    });
  }
  $("aiCam").onclick = () => {
    if (pics.length >= 4) return log("Up to 4 photos at a time. Remove one first (tap its ✕).");
    const f = document.createElement("input");
    f.type = "file";
    f.accept = "image/*";
    f.multiple = true;
    f.onchange = async () => {
      for (const file of [...(f.files || [])].slice(0, 4 - pics.length)) {
        try {
          pics.push(await shrink(file));
        } catch (e) {
          log("⚠️ " + esc(e.message));
        }
      }
      drawPics();
      if (!$("aiTxt").value) $("aiTxt").placeholder = "Say what to make from the photo, and one real size if you know it (e.g. it's 80 mm tall)";
    };
    f.click();
  };
  $("aiTxt").addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      run();
    }
  });

  // talk instead of typing (Safari on iPad and Chrome support this)
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  let rec = null;
  if (!SR) $("aiMic").style.display = "none";
  $("aiMic").onclick = () => {
    if (rec) {
      rec.stop();
      return;
    }
    rec = new SR();
    rec.lang = "en-US";
    rec.interimResults = true;
    rec.continuous = false;
    const base = $("aiTxt").value ? $("aiTxt").value + " " : "";
    rec.onresult = (e) => {
      let t = "";
      for (let i = 0; i < e.results.length; i++) t += e.results[i][0].transcript;
      $("aiTxt").value = base + t;
    };
    rec.onend = () => {
      rec = null;
      $("aiMic").classList.remove("on");
    };
    rec.onerror = () => {};
    $("aiMic").classList.add("on");
    rec.start();
  };

  // ---------- build a design plan into exact solids ----------
  const num = (v, d) => (typeof v === "number" && isFinite(v) ? v : d);
  const vec = (a, d) => (Array.isArray(a) ? [num(a[0], d[0]), num(a[1], d[1]), num(a[2], d[2])] : d);
  function rotM(rx, ry, rz) {
    const e = new THREE.Euler((rx * Math.PI) / 180, (ry * Math.PI) / 180, (rz * Math.PI) / 180, "XYZ");
    return new THREE.Matrix4().makeRotationFromEuler(e);
  }
  function xf(k, s, M) {
    const e = M.elements; // column-major
    return k.transform(s, [e[0], e[4], e[8], e[12], e[1], e[5], e[9], e[13], e[2], e[6], e[10], e[14]]);
  }
  // one part in the plan's frame (mm, Z up) == OCCT's frame, scaled to scene units
  function partShape(k, p) {
    const sh = String(p.shape || "box").toLowerCase();
    let s, center;
    const at = vec(p.at, [0, 0, 0]).map((v) => v * S);
    if (sh === "box" || sh === "cube") {
      const z = vec(p.size, [10, 10, 10]).map((v) => Math.max(0.01, Math.abs(v) * S));
      s = k.translate(k.makeBox(z[0], z[1], z[2]), at[0], at[1], at[2]);
      center = [at[0] + z[0] / 2, at[1] + z[1] / 2, at[2] + z[2] / 2];
    } else if (sh === "sphere" || sh === "ball") {
      const r = Math.max(0.01, num(p.r, 5) * S);
      s = k.translate(k.makeSphere(r), at[0], at[1], at[2]);
      center = at;
    } else {
      const h = Math.max(0.01, num(p.h, 10) * S);
      if (sh === "cone") s = k.makeCone(Math.max(0, num(p.r1, 5) * S), Math.max(0, num(p.r2, 0) * S), h);
      else s = k.makeCylinder(Math.max(0.01, num(p.r, 5) * S), h);
      const ax = String(p.axis || "z").toLowerCase();
      if (ax === "x") s = xf(k, s, new THREE.Matrix4().makeRotationY(Math.PI / 2));
      else if (ax === "y") s = xf(k, s, new THREE.Matrix4().makeRotationX(-Math.PI / 2));
      s = k.translate(s, at[0], at[1], at[2]);
      const half = [ax === "x" ? h / 2 : 0, ax === "y" ? h / 2 : 0, ax === "z" ? h / 2 : 0];
      center = [at[0] + half[0], at[1] + half[1], at[2] + half[2]];
    }
    const r = vec(p.rotate, [0, 0, 0]);
    if (r[0] || r[1] || r[2]) {
      const C = new THREE.Matrix4().makeTranslation(center[0], center[1], center[2]);
      const Ci = new THREE.Matrix4().makeTranslation(-center[0], -center[1], -center[2]);
      s = xf(k, s, C.multiply(rotM(r[0], r[1], r[2])).multiply(Ci));
    }
    return s;
  }
  function expand(p) {
    const rep = p.repeat;
    const n = rep ? Math.max(1, Math.min(60, Math.round(num(rep.count, 1)))) : 1;
    const st = rep ? vec(rep.step, [0, 0, 0]) : [0, 0, 0];
    const out = [];
    for (let i = 0; i < n; i++) {
      const at = vec(p.at, [0, 0, 0]);
      out.push(Object.assign({}, p, { at: [at[0] + st[0] * i, at[1] + st[1] * i, at[2] + st[2] * i], repeat: null }));
    }
    return out;
  }
  function buildBody(k, b) {
    const parts = (b.parts || []).flatMap(expand).slice(0, 200);
    const adds = parts.filter((p) => (p.op || "add") !== "cut").map((p) => partShape(k, p));
    const cuts = parts.filter((p) => p.op === "cut").map((p) => partShape(k, p));
    if (!adds.length) return null;
    let s = adds.length === 1 ? adds[0] : k.fuseAll(adds);
    if (cuts.length) s = k.cut(s, cuts.length === 1 ? cuts[0] : k.fuseAll(cuts));
    try {
      s = k.unifySameDomain(s) || s;
    } catch (e) {}
    const rr = num(b.round, 0) * S;
    if (rr > 0) {
      try {
        s = k.fillet(s, k.getSubShapes(s, "edge"), rr);
      } catch (e) {
        try {
          s = k.fillet(s, k.getSubShapes(s, "edge"), rr / 2);
        } catch (e2) {}
      }
    }
    return s;
  }
  function boxOf(k, s) {
    const b = k.getBoundingBox(s);
    if (b && typeof b.xmin === "number") return { min: [b.xmin, b.ymin, b.zmin], max: [b.xmax, b.ymax, b.zmax] };
    if (b && b.min && b.max) return { min: [b.min.x, b.min.y, b.min.z], max: [b.max.x, b.max.y, b.max.z] };
    if (b && b.length >= 6) return { min: [b[0], b[1], b[2]], max: [b[3], b[4], b[5]] };
    return null;
  }
  function build(spec) {
    const k = window.occtKernel;
    const bodies = (spec.bodies || []).slice(0, 12);
    const solids = [];
    bodies.forEach((b) => {
      try {
        const s = buildBody(k, b);
        if (s) solids.push({ s, b });
      } catch (e) {
        log("⚠️ Skipped “" + esc(b.name || "a body") + "”: " + esc(e.message || e));
      }
    });
    if (!solids.length) throw new Error("nothing could be built from that plan");
    // sit the whole design on the plate, centered
    let mn = [1e9, 1e9, 1e9],
      mx = [-1e9, -1e9, -1e9];
    solids.forEach((o) => {
      const bb = boxOf(k, o.s);
      if (!bb) return;
      for (let i = 0; i < 3; i++) {
        mn[i] = Math.min(mn[i], bb.min[i]);
        mx[i] = Math.max(mx[i], bb.max[i]);
      }
    });
    if (mn[0] > mx[0]) mn = mx = [0, 0, 0];
    const dx = -(mn[0] + mx[0]) / 2,
      dy = -(mn[1] + mx[1]) / 2,
      dz = -mn[2];
    return solids.map((o, i) => {
      const s = k.translate(o.s, dx, dy, dz);
      let col = 0x3e5166;
      try {
        if (o.b.color) col = new THREE.Color(o.b.color).getHex();
      } catch (e) {}
      const m = window.cadMeshFromSolid(k, s, col);
      m.userData.name = (o.b.name || spec.name || "AI part") + (solids.length > 1 ? "" : "");
      m.userData.ai = true;
      return m;
    });
  }

  // ---------- talk to the AI ----------
  async function run() {
    const text = $("aiTxt").value.trim() || (pics.length ? "Build this." : "");
    if (!text || busy) return;
    if (!window.cadKernelReady) return log("⚠️ The CAD engine is still loading. Try again in a moment.");
    busy = true;
    setGo();
    log("<b>You:</b> " + esc(text) + (pics.length ? " 📷×" + pics.length : ""));
    $("aiTxt").value = "";
    try {
      const r = await fetch("/api/ai", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt: text, current: lastSpec, history, images: pics })
      });
      const j = await r.json().catch(() => ({ error: "The AI didn't answer (is the site deployed with the api folder?)." }));
      if (j.error === "nokey") {
        log("⚠️ The AI key isn't set up yet. In Vercel: bubble3d project → Settings → Environment Variables → add GEMINI_API_KEY, then redeploy.");
        return;
      }
      if (j.error) {
        log("⚠️ " + esc(j.error));
        return;
      }
      const spec = j.spec;
      if (spec && spec.ask && !(spec.bodies || []).length) {
        // the AI needs more before it can build: keep the photos, show what it wants
        history.push({ role: "user", text }, { role: "model", text: spec.ask });
        history = history.slice(-6);
        log("<b>AI:</b> 📷 " + esc(spec.ask));
        $("aiTxt").placeholder = "Add the photo or size it asked for, then tap Build";
        return;
      }
      const made = build(spec);
      pics = [];
      drawPics();
      const old = lastBodies.filter((m) => shapes.includes(m));
      const prevSpec = lastSpec,
        prevBodies = lastBodies;
      perform({
        redo() {
          old.forEach((m) => removeFromScene(m));
          made.forEach((m) => addToScene(m));
          lastSpec = spec;
          lastBodies = made;
        },
        undo() {
          made.forEach((m) => removeFromScene(m));
          old.forEach((m) => addToScene(m));
          lastSpec = prevSpec;
          lastBodies = prevBodies;
        }
      });
      history.push({ role: "user", text }, { role: "model", text: spec.note || spec.name || "Done." });
      history = history.slice(-6);
      log("<b>AI:</b> " + esc(spec.note || "Built " + (spec.name || "it") + ".") + (old.length ? " (Replaced the last version. Undo brings it back.)" : ""));
      if (window.cadCameraSnap) try { window.cadCameraSnap(); } catch (e) {}
    } catch (e) {
      log("⚠️ " + esc(e.message || e));
    } finally {
      busy = false;
      setGo();
    }
  }
  window.cadAI = { build, run, state: () => ({ lastSpec, n: lastBodies.length }) };
})();
