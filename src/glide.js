// Glide: makes the view feel fluid, like Shapr3D.
// 1. The camera eases toward where you steer it (orbit, pan, zoom, view-cube jumps)
//    instead of jumping there, so every move is smooth.
// 2. Flick-to-spin: let go of an orbit while moving and the view keeps turning, then slows down.
// 3. Shape boxes are remembered: a shape is only re-measured when it moves or changes,
//    instead of every frame, which removes most of the stutter on big models.
// Load LAST (after viewcube.js, which sets up updateCamera with the zoom target).
(function () {
  // ---------- 3. Remembered boxes ----------
  const origSet = THREE.Box3.prototype.setFromObject;
  const memo = new WeakMap();
  function signature(obj) {
    const sig = [];
    obj.traverse((o) => {
      const g = o.geometry;
      if (!g) return;
      const p = g.attributes && g.attributes.position;
      sig.push(g, p, p ? p.version : -1, g.drawRange.start, g.drawRange.count);
      const e = o.matrixWorld.elements;
      for (let i = 0; i < 16; i++) sig.push(e[i]);
    });
    return sig;
  }
  function same(a, b) {
    if (!a || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
    return true;
  }
  THREE.Box3.prototype.setFromObject = function (obj) {
    if (!obj || !obj.isObject3D) return origSet.call(this, obj);
    obj.updateWorldMatrix(false, true);
    const sig = signature(obj),
      m = memo.get(obj);
    if (m && same(m.sig, sig)) {
      this.min.copy(m.min);
      this.max.copy(m.max);
      return this;
    }
    origSet.call(this, obj);
    memo.set(obj, { sig, min: this.min.clone(), max: this.max.clone() });
    return this;
  };

  // ---------- 1. Gliding camera ----------
  if (typeof updateCamera !== "function") return;
  const place = updateCamera; // the real one (knows about orthographic and the zoom target)
  const T = window.camTarget || new THREE.Vector3();
  const shown = { yaw, pitch, dist, t: T.clone() };
  const goalT = new THREE.Vector3();
  const TAU = Math.PI * 2;
  const wrap = (a) => a - TAU * Math.round(a / TAU);
  let moving = false;

  function draw() {
    // Put the camera at the shown spot, then put the goal values back.
    const gy = yaw, gp = pitch, gd = dist;
    goalT.copy(T);
    yaw = shown.yaw;
    pitch = shown.pitch;
    dist = shown.dist;
    T.copy(shown.t);
    try {
      place();
    } finally {
      yaw = gy;
      pitch = gp;
      dist = gd;
      T.copy(goalT);
    }
  }
  updateCamera = function () {
    moving = true;
  };
  // For anything that needs the camera to land at once (snapshots, saved views).
  window.cadCameraSnap = function () {
    shown.yaw = yaw;
    shown.pitch = pitch;
    shown.dist = dist;
    shown.t.copy(T);
    moving = false;
    draw();
  };

  // ---------- 2. Flick-to-spin ----------
  const downs = new Set();
  let samples = [],
    spin = null;
  addEventListener("pointerdown", (e) => {
    downs.add(e.pointerId);
    spin = null;
    samples = [];
  }, true);
  const up = (e) => {
    downs.delete(e.pointerId);
    if (downs.size) return;
    const now = performance.now();
    const recent = samples.filter((s) => now - s.t < 90);
    samples = [];
    if (recent.length < 2) return;
    const a = recent[0],
      b = recent[recent.length - 1],
      dt = (b.t - a.t) / 1000;
    if (dt <= 0 || now - b.t > 60) return; // finger stopped before letting go: no spin
    const vy = (b.yaw - a.yaw) / dt,
      vp = (b.pitch - a.pitch) / dt;
    if (Math.hypot(vy, vp) > 0.6) spin = { vy, vp };
  };
  addEventListener("pointerup", up, true);
  addEventListener("pointercancel", up, true);
  addEventListener("wheel", () => (spin = null), { capture: true, passive: true });

  // ---------- The ease loop ----------
  let last = performance.now();
  (function tick() {
    requestAnimationFrame(tick);
    const now = performance.now(),
      dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (downs.size) {
      samples.push({ t: now, yaw, pitch });
      if (samples.length > 12) samples.shift();
    }
    if (spin) {
      yaw += spin.vy * dt;
      pitch = Math.min(1.5, Math.max(-1.5, pitch + spin.vp * dt));
      const f = Math.exp(-dt * 3.2);
      spin.vy *= f;
      spin.vp *= f;
      moving = true;
      if (Math.hypot(spin.vy, spin.vp) < 0.05) spin = null;
    }
    if (!moving) return;
    const kTurn = 1 - Math.exp(-dt * 20),
      kZoom = 1 - Math.exp(-dt * 13);
    const dy = wrap(yaw - shown.yaw);
    shown.yaw = yaw - dy * (1 - kTurn);
    shown.pitch += (pitch - shown.pitch) * kTurn;
    shown.dist *= Math.pow(dist / shown.dist, kZoom); // zoom eases evenly near and far
    shown.t.lerp(T, kZoom);
    const done =
      Math.abs(dy) < 1e-4 &&
      Math.abs(pitch - shown.pitch) < 1e-4 &&
      Math.abs(dist - shown.dist) < 1e-4 * dist &&
      shown.t.distanceToSquared(T) < 1e-8;
    if (done) {
      shown.yaw = yaw;
      shown.pitch = pitch;
      shown.dist = dist;
      shown.t.copy(T);
      moving = !!spin;
    }
    draw();
  })();
})();
