// Hover highlight, like Shapr3D: in Select (and Extrude), the face under the cursor lights up
// softly before you tap, so you always know what a tap will pick.
// Load after select-tools.js.
(function () {
  const el = renderer.domElement;
  const TOOLS = new Set(["select", "extrude"]);
  const mat = new THREE.MeshBasicMaterial({
    color: 0x5aa9ff,
    transparent: true,
    opacity: 0.22,
    depthWrite: false,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2
  });
  const glow = new THREE.Mesh(new THREE.BufferGeometry(), mat);
  glow.raycast = () => {};
  glow.renderOrder = 3;
  glow.visible = false;
  scene.add(glow);
  let cur = null,
    pending = null;

  function show(f, T) {
    if (cur === f) return;
    cur = f;
    if (!f) return (glow.visible = false);
    const P = new Float32Array(f.tris.length * 9);
    f.tris.forEach((j, i) => T.tris[j].v.forEach((v, k) => P.set([v.x, v.y, v.z], 9 * i + 3 * k)));
    glow.geometry.dispose();
    glow.geometry = new THREE.BufferGeometry();
    glow.geometry.setAttribute("position", new THREE.BufferAttribute(P, 3));
    glow.visible = true;
  }
  function look(e) {
    if (!TOOLS.has(tool) || e.buttons || !window.cadTopo) return show(null);
    if (tool === "extrude" && window.cadExtrude && window.cadExtrude.state()) return show(null);
    setRay(e);
    const list = shapes.filter((s) => s.visible !== false && !s.userData.screw && !s.userData.isLine);
    const h = raycaster.intersectObjects(list, false).find((q) => q.face);
    if (!h) return show(null);
    try {
      const T = window.cadTopo(h.object);
      const t = T.tris[h.faceIndex];
      show(t ? T.faces[t.face] : null, T);
    } catch (err) {
      show(null);
    }
  }
  // check at most once per frame
  el.addEventListener("pointermove", (e) => (pending = e));
  el.addEventListener("pointerleave", () => {
    pending = null;
    show(null);
  });
  (function frame() {
    requestAnimationFrame(frame);
    if (pending) {
      look(pending);
      pending = null;
    }
    if (cur && !TOOLS.has(tool)) show(null);
    if (cur && cur.mesh && !cur.mesh.parent) show(null);
  })();
})();
