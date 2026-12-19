// Studio lighting, like Shapr3D: sky/ground fill plus key, fill and rim lights so fillets,
// chamfers and curves read clearly, filmic tone mapping and correct color output.
(function () {
  if (typeof THREE === "undefined" || typeof renderer === "undefined" || typeof scene === "undefined") return;
  try {
    renderer.outputEncoding = THREE.sRGBEncoding;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.9;
    renderer.physicallyCorrectLights = false;

    // the floor grid uses per-vertex colors: keep its tone after switching to sRGB output
    if (typeof gridHelper !== "undefined" && gridHelper.geometry.attributes.color) {
      const ca = gridHelper.geometry.attributes.color,
        c = new THREE.Color();
      for (let i = 0; i < ca.count; i++) {
        c.setRGB(ca.getX(i), ca.getY(i), ca.getZ(i)).convertSRGBToLinear();
        ca.setXYZ(i, c.r, c.g, c.b);
      }
      ca.needsUpdate = true;
    }
    // studio lights: soft sky/ground fill, a key light, a cool fill and a rim light
    scene.children.slice().forEach((o) => {
      if (o.isAmbientLight) o.intensity = 0.18;
      if (o.isDirectionalLight) o.intensity = 0.0; // replaced by the key light below
    });
    const hemi = new THREE.HemisphereLight(0xe8eef7, 0x2a2e36, 0.5);
    const key = new THREE.DirectionalLight(0xffffff, 0.85);
    key.position.set(12, 22, 16);
    const fill = new THREE.DirectionalLight(0xbcd2ff, 0.35);
    fill.position.set(-18, 8, -6);
    const rim = new THREE.DirectionalLight(0xffffff, 0.4);
    rim.position.set(-6, 14, -22);
    const low = new THREE.DirectionalLight(0xffffff, 0.18);
    low.position.set(4, -6, 18);
    scene.add(hemi, key, fill, rim, low);
    // a touch of gloss so curves catch the light
    const gloss = (m) => {
      if (m && m.isMesh && m.material && m.material.isMeshStandardMaterial && !m.material.transparent) {
        if (!m.material.userData.lin) {
          m.material.userData.lin = true;
          m.material.color.convertSRGBToLinear(); // keep the chosen color as picked
          // crisp dark outlines on the light body, like Shapr3D
          m.children.forEach((c) => {
            if ((c.isLineSegments || c.isLine) && c.material && c.material.color) c.material.color.set(0x2b2f36);
          });
        }
        m.material.roughness = Math.min(m.material.roughness, 0.42);
        m.material.metalness = Math.max(m.material.metalness || 0, 0.06);
        m.material.needsUpdate = true;
      }
    };
    const sketchLook = (m) => {
      if (!m || !m.isMesh || !m.material || m.userData.sketchLook) return;
      const b = new THREE.Box3().setFromObject(m),
        z = b.getSize(new THREE.Vector3());
      if (!(Math.min(z.x, z.y, z.z) < 0.06)) return;
      m.userData.sketchLook = true;
      m.material = m.material.clone();
      m.material.color.set(0x8cbcff).convertSRGBToLinear();
      m.material.transparent = true;
      m.material.opacity = 0.5;
      m.material.depthWrite = false;
      m.material.needsUpdate = true;
      m.renderOrder = 2;
      m.children.forEach((c) => {
        if ((c.isLineSegments || c.isLine) && c.material && c.material.color) c.material.color.set(0x3b8bff);
      });
    };
    setInterval(() => shapes.forEach((m) => (sketchLook(m), gloss(m))), 500);
  } catch (e) {
    console.warn("studio lighting off:", e);
  }
})();
