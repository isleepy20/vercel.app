import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";

const THEME_LIGHTING = {
  neon: { key: 0xffe4f0, fill: 0x8b7cff, rim: 0xff6b9d, particle: 0xc4b5fd },
  sakura: { key: 0xfff1f5, fill: 0xf9a8d4, rim: 0xfda4af, particle: 0xfbcfe8 },
  lofi: { key: 0xffe4c4, fill: 0xf59e0b, rim: 0xff8a65, particle: 0xfde68a },
  obsidian: { key: 0xf4f4f5, fill: 0x818cf8, rim: 0xe4e4e7, particle: 0xa1a1aa }
};

export class VTuberStage {
  constructor(canvas, initialAppearance = {}) {
    this.canvas = canvas;
    this.appearance = {
      theme: "neon",
      hairColor: "#f4b8c8",
      eyeColor: "#7c6cff",
      outfitColor: "#ff6b9d",
      ...initialAppearance
    };

    this.mood = "calm";
    this.tracking = true;
    this.pointer = { x: 0, y: 0 };
    this.speakingEnergy = 0;
    this.targetMouth = 0;
    this.mouthOpen = 0;
    this.blinkTimer = 2.6;
    this.blinkAmount = 0;
    this.clock = new THREE.Clock();

    this.customVrm = null;
    this.vrmModule = null;

    this._initScene();
    this._buildProceduralAvatar();
    this._buildParticles();
    this.applyTheme(this.appearance.theme);
    this._bindEvents();
    this._animate();
  }

  _initScene() {
    this.scene = new THREE.Scene();

    const w = this.canvas.clientWidth || window.innerWidth;
    const h = this.canvas.clientHeight || window.innerHeight;

    this.camera = new THREE.PerspectiveCamera(32, w / h, 0.1, 40);
    this.camera.position.set(0, 1.48, 2.35);

    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: true,
      alpha: true
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(w, h, false);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;

    this.controls = new OrbitControls(this.camera, this.canvas);
    this.controls.target.set(0, 1.4, 0);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.06;
    this.controls.enablePan = false;
    this.controls.minDistance = 0.72;
    this.controls.maxDistance = 4.2;
    this.controls.minPolarAngle = Math.PI * 0.28;
    this.controls.maxPolarAngle = Math.PI * 0.68;
    this.controls.update();

    this.ambient = new THREE.HemisphereLight(0xfff5fa, 0x201830, 1.15);
    this.scene.add(this.ambient);

    this.keyLight = new THREE.DirectionalLight(0xffe4f0, 1.45);
    this.keyLight.position.set(1.6, 2.6, 2.5);
    this.scene.add(this.keyLight);

    this.fillLight = new THREE.DirectionalLight(0x8b7cff, 0.85);
    this.fillLight.position.set(-2.2, 1.4, 1.5);
    this.scene.add(this.fillLight);

    this.rimLight = new THREE.DirectionalLight(0xff6b9d, 1.2);
    this.rimLight.position.set(0, 2.1, -2.4);
    this.scene.add(this.rimLight);

    // Subtle studio ring halo behind character
    const ringGeo = new THREE.TorusGeometry(0.92, 0.012, 12, 80);
    this.haloMat = new THREE.MeshBasicMaterial({
      color: 0xff7ba5,
      transparent: true,
      opacity: 0.35
    });
    this.halo = new THREE.Mesh(ringGeo, this.haloMat);
    this.halo.position.set(0, 1.38, -0.78);
    this.scene.add(this.halo);
  }

  _toonMat(color, opts = {}) {
    return new THREE.MeshStandardMaterial({
      color,
      roughness: opts.roughness ?? 0.52,
      metalness: opts.metalness ?? 0.05,
      emissive: opts.emissive ?? 0x000000,
      emissiveIntensity: opts.emissiveIntensity ?? 0
    });
  }

  _buildProceduralAvatar() {
    this.avatarRoot = new THREE.Group();
    this.scene.add(this.avatarRoot);

    this.hairMat = this._toonMat(this.appearance.hairColor, { roughness: 0.42 });
    this.eyeIrisMat = this._toonMat(this.appearance.eyeColor, {
      roughness: 0.18,
      emissive: this.appearance.eyeColor,
      emissiveIntensity: 0.28
    });
    this.outfitMat = this._toonMat(this.appearance.outfitColor, { roughness: 0.48 });
    this.skinMat = this._toonMat(0xffe1d4, { roughness: 0.62 });
    this.darkMat = this._toonMat(0x232032, { roughness: 0.55 });
    this.whiteMat = this._toonMat(0xfaf8ff, { roughness: 0.35 });
    this.blushMat = new THREE.MeshBasicMaterial({
      color: 0xff8ea8,
      transparent: true,
      opacity: 0.24
    });

    // Torso / Shoulders
    this.bodyGroup = new THREE.Group();
    this.bodyGroup.position.set(0, 0.92, 0);
    this.avatarRoot.add(this.bodyGroup);

    const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.24, 0.52, 24), this.darkMat);
    torso.position.y = 0.08;
    torso.scale.set(1.12, 1, 0.72);
    this.bodyGroup.add(torso);

    // Inner blouse / collar
    const blouse = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.24, 24), this.whiteMat);
    blouse.rotation.x = Math.PI;
    blouse.position.set(0, 0.24, 0.045);
    blouse.scale.set(0.95, 1, 0.55);
    this.bodyGroup.add(blouse);

    // Jacket shoulders & sleeves
    const shoulderGeo = new THREE.CapsuleGeometry(0.085, 0.22, 8, 16);
    const leftShoulder = new THREE.Mesh(shoulderGeo, this.outfitMat);
    leftShoulder.position.set(-0.24, 0.14, 0);
    leftShoulder.rotation.z = 0.36;
    this.bodyGroup.add(leftShoulder);

    const rightShoulder = new THREE.Mesh(shoulderGeo, this.outfitMat);
    rightShoulder.position.set(0.24, 0.14, 0);
    rightShoulder.rotation.z = -0.36;
    this.bodyGroup.add(rightShoulder);

    // Ribbon bow at collar
    const bowCenter = new THREE.Mesh(new THREE.SphereGeometry(0.028, 12, 12), this.outfitMat);
    bowCenter.position.set(0, 0.255, 0.13);
    this.bodyGroup.add(bowCenter);

    const bowWingGeo = new THREE.ConeGeometry(0.04, 0.095, 12);
    const bowL = new THREE.Mesh(bowWingGeo, this.outfitMat);
    bowL.position.set(-0.046, 0.255, 0.125);
    bowL.rotation.z = -Math.PI * 0.52;
    this.bodyGroup.add(bowL);

    const bowR = new THREE.Mesh(bowWingGeo, this.outfitMat);
    bowR.position.set(0.046, 0.255, 0.125);
    bowR.rotation.z = Math.PI * 0.52;
    this.bodyGroup.add(bowR);

    // Neck + choker
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.056, 0.068, 0.18, 20), this.skinMat);
    neck.position.set(0, 0.38, 0);
    this.bodyGroup.add(neck);

    const choker = new THREE.Mesh(new THREE.TorusGeometry(0.062, 0.008, 10, 24), this.outfitMat);
    choker.rotation.x = Math.PI / 2;
    choker.position.set(0, 0.36, 0);
    this.bodyGroup.add(choker);

    // Head Group
    this.headGroup = new THREE.Group();
    this.headGroup.position.set(0, 0.58, 0.01);
    this.bodyGroup.add(this.headGroup);

    // Face shape (soft anime-style ovoid)
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.245, 36, 36), this.skinMat);
    head.scale.set(0.96, 1.04, 0.9);
    this.headGroup.add(head);

    // Slight chin taper
    const chin = new THREE.Mesh(new THREE.SphereGeometry(0.11, 20, 16), this.skinMat);
    chin.position.set(0, -0.175, 0.06);
    chin.scale.set(1.12, 0.85, 0.88);
    this.headGroup.add(chin);

    // Ears
    const earGeo = new THREE.SphereGeometry(0.048, 14, 14);
    const earL = new THREE.Mesh(earGeo, this.skinMat);
    earL.position.set(-0.228, -0.02, -0.01);
    earL.scale.set(0.5, 1.05, 0.65);
    this.headGroup.add(earL);

    const earR = earL.clone();
    earR.position.x = 0.228;
    this.headGroup.add(earR);

    // Cute subtle nose
    const nose = new THREE.Mesh(new THREE.SphereGeometry(0.013, 12, 12), this.skinMat);
    nose.position.set(0, -0.04, 0.228);
    nose.scale.set(0.9, 0.85, 1.2);
    this.headGroup.add(nose);

    // Blush cheeks
    const blushGeo = new THREE.CircleGeometry(0.048, 20);
    this.blushL = new THREE.Mesh(blushGeo, this.blushMat);
    this.blushL.position.set(-0.125, -0.055, 0.196);
    this.blushL.rotation.y = -0.45;
    this.blushL.scale.set(1.2, 0.62, 1);
    this.headGroup.add(this.blushL);

    this.blushR = new THREE.Mesh(blushGeo, this.blushMat);
    this.blushR.position.set(0.125, -0.055, 0.196);
    this.blushR.rotation.y = 0.45;
    this.blushR.scale.set(1.2, 0.62, 1);
    this.headGroup.add(this.blushR);

    // Eyes
    this.leftEye = this._createEye(-0.088);
    this.rightEye = this._createEye(0.088);
    this.headGroup.add(this.leftEye.group, this.rightEye.group);

    // Eyebrows
    const browGeo = new THREE.CapsuleGeometry(0.0085, 0.068, 6, 12);
    this.browL = new THREE.Mesh(browGeo, this.hairMat);
    this.browL.position.set(-0.088, 0.075, 0.205);
    this.browL.rotation.z = Math.PI / 2;
    this.browL.rotation.y = -0.22;
    this.headGroup.add(this.browL);

    this.browR = new THREE.Mesh(browGeo, this.hairMat);
    this.browR.position.set(0.088, 0.075, 0.205);
    this.browR.rotation.z = Math.PI / 2;
    this.browR.rotation.y = 0.22;
    this.headGroup.add(this.browR);

    // Articulated Lip-Sync Mouth
    this.mouthGroup = new THREE.Group();
    this.mouthGroup.position.set(0, -0.108, 0.214);
    this.headGroup.add(this.mouthGroup);

    const cavityMat = new THREE.MeshBasicMaterial({ color: 0x4b1d2e });
    const tongueMat = new THREE.MeshBasicMaterial({ color: 0xf47292 });
    const lipMat = new THREE.MeshStandardMaterial({ color: 0xe88ca5, roughness: 0.4 });

    this.mouthCavity = new THREE.Mesh(new THREE.SphereGeometry(0.036, 20, 16), cavityMat);
    this.mouthCavity.scale.set(1.15, 0.14, 0.35);
    this.mouthGroup.add(this.mouthCavity);

    this.tongue = new THREE.Mesh(new THREE.SphereGeometry(0.022, 16, 12), tongueMat);
    this.tongue.position.set(0, -0.012, 0.006);
    this.tongue.scale.set(1.05, 0.42, 0.25);
    this.tongue.visible = false;
    this.mouthGroup.add(this.tongue);

    this.upperLip = new THREE.Mesh(new THREE.TorusGeometry(0.034, 0.0055, 8, 24, Math.PI), lipMat);
    this.upperLip.position.set(0, -0.004, 0.012);
    this.mouthGroup.add(this.upperLip);

    // Hair cap + bangs + flowing locks
    this.hairGroup = new THREE.Group();
    this.headGroup.add(this.hairGroup);

    const hairCap = new THREE.Mesh(
      new THREE.SphereGeometry(0.268, 32, 28, 0, Math.PI * 2, 0, Math.PI * 0.62),
      this.hairMat
    );
    hairCap.position.set(0, 0.018, -0.018);
    hairCap.scale.set(1.0, 1.06, 0.96);
    this.hairGroup.add(hairCap);

    // Front bangs
    const bangSpecs = [
      { x: -0.145, y: 0.105, z: 0.195, rz: 0.28, sx: 0.72, sy: 1.55 },
      { x: -0.085, y: 0.115, z: 0.222, rz: 0.14, sx: 0.66, sy: 1.48 },
      { x: -0.015, y: 0.118, z: 0.232, rz: -0.04, sx: 0.72, sy: 1.55 },
      { x: 0.06, y: 0.115, z: 0.224, rz: -0.15, sx: 0.66, sy: 1.46 },
      { x: 0.135, y: 0.105, z: 0.198, rz: -0.28, sx: 0.72, sy: 1.52 }
    ];
    for (const b of bangSpecs) {
      const bang = new THREE.Mesh(new THREE.ConeGeometry(0.065, 0.18, 12), this.hairMat);
      bang.position.set(b.x, b.y, b.z);
      bang.rotation.z = Math.PI + b.rz;
      bang.rotation.x = 0.22;
      bang.scale.set(b.sx, b.sy, 0.48);
      this.hairGroup.add(bang);
    }

    // Side locks framing face
    this.sideLockL = new THREE.Mesh(new THREE.CapsuleGeometry(0.048, 0.34, 8, 16), this.hairMat);
    this.sideLockL.position.set(-0.228, -0.09, 0.09);
    this.sideLockL.rotation.z = 0.12;
    this.sideLockL.scale.set(0.8, 1, 0.6);
    this.hairGroup.add(this.sideLockL);

    this.sideLockR = this.sideLockL.clone();
    this.sideLockR.position.x = 0.228;
    this.sideLockR.rotation.z = -0.12;
    this.hairGroup.add(this.sideLockR);

    // Back long hair curtain
    this.backHair = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.34, 0.72, 24), this.hairMat);
    this.backHair.position.set(0, -0.2, -0.14);
    this.backHair.scale.set(1.02, 1, 0.62);
    this.hairGroup.add(this.backHair);

    // VTuber Headphones with glowing rings
    const band = new THREE.Mesh(
      new THREE.TorusGeometry(0.285, 0.02, 12, 40, Math.PI),
      this.darkMat
    );
    band.position.set(0, 0.04, 0);
    this.headGroup.add(band);

    const cupGeo = new THREE.CylinderGeometry(0.072, 0.072, 0.055, 22);
    const cupL = new THREE.Mesh(cupGeo, this.darkMat);
    cupL.rotation.z = Math.PI / 2;
    cupL.position.set(-0.278, 0.0, 0.01);
    this.headGroup.add(cupL);

    const cupR = cupL.clone();
    cupR.position.x = 0.278;
    this.headGroup.add(cupR);

    const glowRingGeo = new THREE.TorusGeometry(0.056, 0.009, 10, 24);
    const glowL = new THREE.Mesh(glowRingGeo, this.outfitMat);
    glowL.rotation.y = Math.PI / 2;
    glowL.position.set(-0.306, 0.0, 0.01);
    this.headGroup.add(glowL);

    const glowR = glowL.clone();
    glowR.position.x = 0.306;
    this.headGroup.add(glowR);
  }

  _createEye(offsetX) {
    const group = new THREE.Group();
    group.position.set(offsetX, 0.005, 0.194);
    group.rotation.y = offsetX < 0 ? -0.2 : 0.2;

    const sclera = new THREE.Mesh(new THREE.CircleGeometry(0.052, 24), this.whiteMat);
    sclera.scale.set(0.95, 1.12, 1);
    group.add(sclera);

    const iris = new THREE.Mesh(new THREE.CircleGeometry(0.036, 24), this.eyeIrisMat);
    iris.position.set(0, -0.004, 0.003);
    iris.scale.set(0.92, 1.15, 1);
    group.add(iris);

    const pupil = new THREE.Mesh(
      new THREE.CircleGeometry(0.016, 18),
      new THREE.MeshBasicMaterial({ color: 0x151120 })
    );
    pupil.position.set(0, -0.004, 0.006);
    pupil.scale.set(0.92, 1.1, 1);
    group.add(pupil);

    // Glossy anime catchlights
    const shineMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const shine1 = new THREE.Mesh(new THREE.CircleGeometry(0.011, 12), shineMat);
    shine1.position.set(0.014, 0.018, 0.009);
    group.add(shine1);

    const shine2 = new THREE.Mesh(new THREE.CircleGeometry(0.0055, 10), shineMat);
    shine2.position.set(-0.012, -0.018, 0.009);
    group.add(shine2);

    // Upper eyelid lash
    const lash = new THREE.Mesh(
      new THREE.TorusGeometry(0.048, 0.009, 8, 20, Math.PI),
      new THREE.MeshBasicMaterial({ color: 0x1c1528 })
    );
    lash.position.set(0, 0.006, 0.011);
    group.add(lash);

    // Eyelid cover for smooth blinking
    const lid = new THREE.Mesh(new THREE.PlaneGeometry(0.115, 0.125), this.skinMat);
    lid.position.set(0, 0.056, 0.013);
    lid.scale.y = 0.02;
    group.add(lid);

    return { group, iris, pupil, lid };
  }

  _buildParticles() {
    const count = 90;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      positions[i * 3] = (Math.random() - 0.5) * 6.5;
      positions[i * 3 + 1] = Math.random() * 3.4 + 0.1;
      positions[i * 3 + 2] = -Math.random() * 3.2 - 0.4;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    this.particleMat = new THREE.PointsMaterial({
      color: 0xc4b5fd,
      size: 0.04,
      transparent: true,
      opacity: 0.55
    });
    this.particles = new THREE.Points(geo, this.particleMat);
    this.scene.add(this.particles);
  }

  _bindEvents() {
    this._onResize = () => {
      const w = this.canvas.clientWidth || window.innerWidth;
      const h = this.canvas.clientHeight || window.innerHeight;
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(w, h, false);
    };
    window.addEventListener("resize", this._onResize);

    window.addEventListener("pointermove", (e) => {
      const rect = this.canvas.getBoundingClientRect();
      this.pointer.x = ((e.clientX - rect.left) / Math.max(rect.width, 1)) * 2 - 1;
      this.pointer.y = -((e.clientY - rect.top) / Math.max(rect.height, 1)) * 2 + 1;
    });
  }

  applyTheme(theme) {
    this.appearance.theme = theme;
    const t = THEME_LIGHTING[theme] || THEME_LIGHTING.neon;
    this.keyLight.color.setHex(t.key);
    this.fillLight.color.setHex(t.fill);
    this.rimLight.color.setHex(t.rim);
    this.haloMat.color.setHex(t.rim);
    if (this.particleMat) this.particleMat.color.setHex(t.particle);
  }

  setAppearance(partial) {
    this.appearance = { ...this.appearance, ...partial };
    if (partial.theme) this.applyTheme(partial.theme);
    if (partial.hairColor) this.hairMat.color.set(partial.hairColor);
    if (partial.eyeColor) {
      this.eyeIrisMat.color.set(partial.eyeColor);
      this.eyeIrisMat.emissive.set(partial.eyeColor);
    }
    if (partial.outfitColor) this.outfitMat.color.set(partial.outfitColor);
  }

  setMood(mood) {
    this.mood = mood || "calm";
  }

  setTracking(enabled) {
    this.tracking = Boolean(enabled);
  }

  setSpeakingLevel(level) {
    this.speakingEnergy = Math.max(0, Math.min(1, level));
  }

  zoom(delta) {
    const dir = new THREE.Vector3().subVectors(this.camera.position, this.controls.target);
    const len = THREE.MathUtils.clamp(dir.length() + delta, this.controls.minDistance, this.controls.maxDistance);
    dir.setLength(len);
    this.camera.position.copy(this.controls.target).add(dir);
    this.controls.update();
  }

  setCameraPreset(preset) {
    if (preset === "closeup") {
      this.camera.position.set(0, 1.54, 1.15);
      this.controls.target.set(0, 1.51, 0);
    } else if (preset === "bust") {
      this.camera.position.set(0, 1.48, 2.15);
      this.controls.target.set(0, 1.38, 0);
    } else {
      this.camera.position.set(0, 1.42, 3.25);
      this.controls.target.set(0, 1.24, 0);
    }
    this.controls.update();
  }

  async loadCustomVRM(file) {
    const url = URL.createObjectURL(file);
    try {
      const [{ GLTFLoader }, vrmLib] = await Promise.all([
        import("three/addons/loaders/GLTFLoader.js"),
        this.vrmModule || import("https://cdn.jsdelivr.net/npm/@pixiv/three-vrm@3.2.0/lib/three-vrm.module.js")
      ]);
      this.vrmModule = vrmLib;

      const loader = new GLTFLoader();
      loader.register((parser) => new vrmLib.VRMLoaderPlugin(parser));

      const gltf = await loader.loadAsync(url);
      const vrm = gltf.userData.vrm;
      if (!vrm) throw new Error("Not a valid VRM file.");

      if (this.customVrm) {
        this.scene.remove(this.customVrm.scene);
      }

      vrmLib.VRMUtils.rotateVRM0(vrm);
      this.customVrm = vrm;
      this.avatarRoot.visible = false;
      this.scene.add(vrm.scene);
      this.setCameraPreset("bust");
      return true;
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  resetToBuiltIn() {
    if (this.customVrm) {
      this.scene.remove(this.customVrm.scene);
      this.customVrm = null;
    }
    this.avatarRoot.visible = true;
    this.setCameraPreset("bust");
  }

  _updateExpressionAndLipSync(dt, elapsed) {
    // Natural blink timing
    this.blinkTimer -= dt;
    if (this.blinkTimer <= 0) {
      this.blinkAmount = 1;
      this.blinkTimer = 2.4 + Math.random() * 3.1;
    }
    this.blinkAmount = Math.max(0, this.blinkAmount - dt * 7.5);

    // Lip-sync oscillation driven by speakingEnergy
    if (this.speakingEnergy > 0.04) {
      const syllable = Math.abs(Math.sin(elapsed * 16.5)) * 0.65 + Math.abs(Math.sin(elapsed * 27.3)) * 0.35;
      this.targetMouth = Math.min(1, syllable * this.speakingEnergy * 1.15);
    } else {
      this.targetMouth = this.mood === "surprised" ? 0.36 : 0.0;
    }
    this.mouthOpen = THREE.MathUtils.lerp(this.mouthOpen, this.targetMouth, Math.min(1, dt * 18));

    // If custom VRM loaded, drive its blendshapes
    if (this.customVrm && this.customVrm.expressionManager) {
      const em = this.customVrm.expressionManager;
      em.setValue("blink", this.blinkAmount);
      em.setValue("aa", this.mouthOpen);
      em.setValue("happy", this.mood === "happy" || this.mood === "playful" ? 0.85 : 0);
      em.setValue("surprised", this.mood === "surprised" ? 0.8 : 0);
      em.setValue("relaxed", this.mood === "calm" ? 0.5 : 0);
      this.customVrm.update(dt);
      return;
    }

    // Procedural avatar facial rigging
    const lidScale = Math.max(0.02, this.blinkAmount * 0.98);
    this.leftEye.lid.scale.y = lidScale;
    this.rightEye.lid.scale.y = lidScale;
    this.leftEye.lid.position.y = 0.056 - lidScale * 0.052;
    this.rightEye.lid.position.y = 0.056 - lidScale * 0.052;

    // Eyebrow & blush mood adjustments
    const browTargets = {
      calm: { ly: 0.075, ry: 0.075, lrot: 0, rrot: 0, blush: 0.24 },
      happy: { ly: 0.088, ry: 0.088, lrot: 0.08, rrot: -0.08, blush: 0.38 },
      playful: { ly: 0.092, ry: 0.068, lrot: 0.12, rrot: 0.04, blush: 0.35 },
      curious: { ly: 0.095, ry: 0.072, lrot: 0.14, rrot: -0.02, blush: 0.22 },
      thinking: { ly: 0.066, ry: 0.085, lrot: -0.1, rrot: 0.05, blush: 0.16 },
      surprised: { ly: 0.105, ry: 0.105, lrot: 0.06, rrot: -0.06, blush: 0.28 },
      shy: { ly: 0.074, ry: 0.074, lrot: -0.12, rrot: 0.12, blush: 0.52 }
    };
    const bt = browTargets[this.mood] || browTargets.calm;

    this.browL.position.y = THREE.MathUtils.lerp(this.browL.position.y, bt.ly, dt * 8);
    this.browR.position.y = THREE.MathUtils.lerp(this.browR.position.y, bt.ry, dt * 8);
    this.browL.rotation.z = THREE.MathUtils.lerp(this.browL.rotation.z, Math.PI / 2 + bt.lrot, dt * 8);
    this.browR.rotation.z = THREE.MathUtils.lerp(this.browR.rotation.z, Math.PI / 2 + bt.rrot, dt * 8);
    this.blushMat.opacity = THREE.MathUtils.lerp(this.blushMat.opacity, bt.blush, dt * 6);

    // Mouth open / width articulation
    const openY = 0.12 + this.mouthOpen * 0.92;
    const widthX = this.mood === "happy" || this.mood === "playful" ? 1.28 : 1.05 - this.mouthOpen * 0.18;
    this.mouthCavity.scale.set(widthX, openY, 0.35);
    this.tongue.visible = this.mouthOpen > 0.26;
    this.upperLip.rotation.z = this.mood === "happy" || this.mood === "playful" ? Math.PI : 0;
    this.upperLip.position.y = this.mood === "happy" || this.mood === "playful" ? 0.012 : -0.004;

    // Gentle idle breathing + head tracking
    this.bodyGroup.position.y = 0.92 + Math.sin(elapsed * 1.9) * 0.012;
    const headYawTarget = this.tracking ? THREE.MathUtils.clamp(this.pointer.x * 0.26, -0.32, 0.32) : 0;
    const headPitchTarget = this.tracking ? THREE.MathUtils.clamp(-this.pointer.y * 0.14, -0.18, 0.18) : 0;
    const talkNod = this.speakingEnergy > 0.04 ? Math.sin(elapsed * 7.5) * 0.035 : Math.sin(elapsed * 1.1) * 0.025;

    this.headGroup.rotation.y = THREE.MathUtils.lerp(this.headGroup.rotation.y, headYawTarget, dt * 4.5);
    this.headGroup.rotation.x = THREE.MathUtils.lerp(this.headGroup.rotation.x, headPitchTarget + talkNod, dt * 4.5);
    this.headGroup.rotation.z = Math.sin(elapsed * 0.9) * 0.028;

    // Eye micro-tracking
    const eyeX = this.tracking ? this.pointer.x * 0.009 : 0;
    const eyeY = this.tracking ? this.pointer.y * 0.007 : 0;
    this.leftEye.iris.position.set(eyeX, -0.004 + eyeY, 0.003);
    this.leftEye.pupil.position.set(eyeX, -0.004 + eyeY, 0.006);
    this.rightEye.iris.position.set(eyeX, -0.004 + eyeY, 0.003);
    this.rightEye.pupil.position.set(eyeX, -0.004 + eyeY, 0.006);

    // Subtle hair sway
    this.sideLockL.rotation.z = 0.12 + Math.sin(elapsed * 1.7) * 0.035;
    this.sideLockR.rotation.z = -0.12 - Math.sin(elapsed * 1.7 + 0.6) * 0.035;
    this.backHair.rotation.z = Math.sin(elapsed * 1.3) * 0.02;
  }

  _animate() {
    requestAnimationFrame(() => this._animate());
    const dt = Math.min(this.clock.getDelta(), 0.05);
    const elapsed = this.clock.elapsedTime;

    this._updateExpressionAndLipSync(dt, elapsed);

    if (this.particles) {
      this.particles.rotation.y = elapsed * 0.025;
      this.particles.position.y = Math.sin(elapsed * 0.5) * 0.08;
    }
    if (this.halo) {
      this.halo.rotation.z = elapsed * 0.08;
    }

    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  }
}
