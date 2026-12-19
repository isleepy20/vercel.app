import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

const DEFAULT_MODEL_URL = "./models/KosekiBijou_SleepSuit_sk3fb.glb";

const THEME_LIGHTING = {
  bijou: { key: 0xfff0fa, fill: 0xb79cff, rim: 0xffa6d6, particle: 0xd8b4fe },
  sakura: { key: 0xfff2f6, fill: 0xf9a8d4, rim: 0xfda4af, particle: 0xfbcfe8 },
  lofi: { key: 0xffe4c4, fill: 0xf59e0b, rim: 0xff8a65, particle: 0xfde68a },
  obsidian: { key: 0xf4f4f5, fill: 0x818cf8, rim: 0xd4d4d8, particle: 0xa1a1aa }
};

export class VTuberStage {
  constructor(canvas, opts = {}) {
    this.canvas = canvas;
    this.onLoadStatus = opts.onLoadStatus || (() => {});
    this.theme = opts.theme || "bijou";
    this.brightness = Number(opts.brightness ?? 1.15);
    this.motionEnabled = opts.motionEnabled !== false;

    this.speakingEnergy = 0;
    this.smoothEnergy = 0;
    this.mood = "calm";
    this.blinkTimer = 2.8;
    this.blinkAmount = 0;
    this.clock = new THREE.Clock();

    this.modelGroup = null;
    this.vrm = null;
    this.vrmLib = null;

    this._initScene();
    this._buildParticles();
    this.applyTheme(this.theme);
    this._bindEvents();
    this._animate();
    this.loadGLB(DEFAULT_MODEL_URL, "KosekiBijou_SleepSuit_sk3fb.glb");
  }

  _initScene() {
    this.scene = new THREE.Scene();

    const w = this.canvas.clientWidth || window.innerWidth;
    const h = this.canvas.clientHeight || window.innerHeight;

    this.camera = new THREE.PerspectiveCamera(32, w / h, 0.05, 50);
    this.camera.position.set(0, 1.32, 2.55);

    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: true,
      alpha: true
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(w, h, false);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = this.brightness;

    this.controls = new OrbitControls(this.camera, this.canvas);
    this.controls.target.set(0, 1.18, 0);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.06;
    this.controls.minDistance = 0.52;
    this.controls.maxDistance = 5.5;
    this.controls.maxPolarAngle = Math.PI * 0.56;
    this.controls.update();

    this.ambient = new THREE.HemisphereLight(0xffffff, 0x2a2040, 1.35);
    this.scene.add(this.ambient);

    this.keyLight = new THREE.DirectionalLight(0xfff0fa, 1.45);
    this.keyLight.position.set(1.8, 3.0, 2.8);
    this.scene.add(this.keyLight);

    this.fillLight = new THREE.DirectionalLight(0xb79cff, 0.9);
    this.fillLight.position.set(-2.4, 1.5, 1.6);
    this.scene.add(this.fillLight);

    this.rimLight = new THREE.DirectionalLight(0xffa6d6, 1.15);
    this.rimLight.position.set(0, 2.2, -2.5);
    this.scene.add(this.rimLight);

    // Subtle reactive floor & halo rings
    const haloGeo = new THREE.TorusGeometry(0.95, 0.012, 12, 90);
    this.haloMat = new THREE.MeshBasicMaterial({
      color: 0xc9a7ff,
      transparent: true,
      opacity: 0.36
    });
    this.halo = new THREE.Mesh(haloGeo, this.haloMat);
    this.halo.position.set(0, 1.15, -0.85);
    this.scene.add(this.halo);

    const floorRingGeo = new THREE.RingGeometry(0.45, 0.72, 64);
    this.floorMat = new THREE.MeshBasicMaterial({
      color: 0xc9a7ff,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.16
    });
    this.floorRing = new THREE.Mesh(floorRingGeo, this.floorMat);
    this.floorRing.rotation.x = -Math.PI / 2;
    this.floorRing.position.y = 0.005;
    this.scene.add(this.floorRing);
  }

  _buildParticles() {
    const count = 95;
    const pos = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      pos[i * 3] = (Math.random() - 0.5) * 6.5;
      pos[i * 3 + 1] = Math.random() * 3.2 + 0.1;
      pos[i * 3 + 2] = -Math.random() * 3.2 - 0.4;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    this.particleMat = new THREE.PointsMaterial({
      color: 0xd8b4fe,
      size: 0.04,
      transparent: true,
      opacity: 0.58
    });
    this.particles = new THREE.Points(geo, this.particleMat);
    this.scene.add(this.particles);
  }

  _normalizeAndMount(obj) {
    if (this.modelGroup) {
      this.scene.remove(this.modelGroup);
    }
    this.modelGroup = new THREE.Group();

    // Ensure anime hair/cloth/outline materials render cleanly
    obj.traverse((child) => {
      if (child.isMesh) {
        const mats = Array.isArray(child.material) ? child.material : [child.material];
        mats.forEach((m) => {
          if (!m) return;
          if (m.name && /outline/i.test(m.name)) {
            m.side = THREE.BackSide;
          } else {
            m.side = THREE.DoubleSide;
          }
          if (m.map) {
            m.map.colorSpace = THREE.SRGBColorSpace;
            m.map.needsUpdate = true;
          }
          if (typeof m.roughness === "number") m.roughness = Math.max(m.roughness, 0.55);
          m.needsUpdate = true;
        });
      }
    });

    const box = new THREE.Box3().setFromObject(obj);
    const size = new THREE.Vector3();
    const center = new THREE.Vector3();
    box.getSize(size);
    box.getCenter(center);

    const targetHeight = 1.75;
    const scale = size.y > 0.001 ? targetHeight / size.y : 1;
    obj.scale.setScalar(scale);

    // Recompute bounds after scaling so feet rest at y = 0 and X/Z centered
    obj.updateMatrixWorld(true);
    const sBox = new THREE.Box3().setFromObject(obj);
    const sCenter = new THREE.Vector3();
    sBox.getCenter(sCenter);
    obj.position.x -= sCenter.x;
    obj.position.z -= sCenter.z;
    obj.position.y -= sBox.min.y;

    this.modelGroup.add(obj);
    this.scene.add(this.modelGroup);
    this.setCameraPreset("bust");
  }

  async loadGLB(url, label = "model.glb") {
    this.onLoadStatus({ loading: true, text: `Loading ${label}...` });
    this.vrm = null;
    try {
      const loader = new GLTFLoader();
      const gltf = await loader.loadAsync(url);
      this._normalizeAndMount(gltf.scene);
      this.onLoadStatus({ loading: false, label, isVrm: false });
    } catch (err) {
      this.onLoadStatus({
        loading: false,
        error: `Could not load ${label}. Make sure models/KosekiBijou_SleepSuit_sk3fb.glb is uploaded to GitHub.`
      });
    }
  }

  async loadFile(file) {
    const url = URL.createObjectURL(file);
    const isVrm = /\.vrm$/i.test(file.name);
    this.onLoadStatus({ loading: true, text: `Loading ${file.name}...` });
    try {
      if (isVrm) {
        this.vrmLib =
          this.vrmLib ||
          (await import("https://cdn.jsdelivr.net/npm/@pixiv/three-vrm@3.2.0/lib/three-vrm.module.js"));
        const loader = new GLTFLoader();
        loader.register((parser) => new this.vrmLib.VRMLoaderPlugin(parser));
        const gltf = await loader.loadAsync(url);
        const vrm = gltf.userData.vrm;
        if (!vrm) throw new Error("Not a valid VRM file.");
        this.vrmLib.VRMUtils.rotateVRM0(vrm);
        this.vrm = vrm;
        this._normalizeAndMount(vrm.scene);
        this.onLoadStatus({ loading: false, label: file.name, isVrm: true });
      } else {
        await this.loadGLB(url, file.name);
      }
    } catch (err) {
      this.onLoadStatus({ loading: false, error: err?.message || "Failed to load model." });
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  resetToDefault() {
    return this.loadGLB(DEFAULT_MODEL_URL, "KosekiBijou_SleepSuit_sk3fb.glb");
  }

  applyTheme(theme) {
    this.theme = theme;
    const t = THEME_LIGHTING[theme] || THEME_LIGHTING.bijou;
    this.keyLight.color.setHex(t.key);
    this.fillLight.color.setHex(t.fill);
    this.rimLight.color.setHex(t.rim);
    this.haloMat.color.setHex(t.rim);
    this.floorMat.color.setHex(t.fill);
    if (this.particleMat) this.particleMat.color.setHex(t.particle);
  }

  setBrightness(val) {
    this.brightness = Number(val);
    this.renderer.toneMappingExposure = this.brightness;
  }

  setMotionEnabled(enabled) {
    this.motionEnabled = Boolean(enabled);
  }

  setMood(mood) {
    this.mood = mood || "calm";
  }

  setSpeakingEnergy(level) {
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
      this.camera.position.set(0, 1.48, 0.85);
      this.controls.target.set(0, 1.44, 0);
    } else if (preset === "bust") {
      this.camera.position.set(0, 1.32, 1.9);
      this.controls.target.set(0, 1.24, 0);
    } else {
      this.camera.position.set(0, 1.15, 3.15);
      this.controls.target.set(0, 0.9, 0);
    }
    this.controls.update();
  }

  _bindEvents() {
    window.addEventListener("resize", () => {
      const w = this.canvas.clientWidth || window.innerWidth;
      const h = this.canvas.clientHeight || window.innerHeight;
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(w, h, false);
    });
  }

  _animate() {
    requestAnimationFrame(() => this._animate());
    const dt = Math.min(this.clock.getDelta(), 0.05);
    const t = this.clock.elapsedTime;

    this.smoothEnergy = THREE.MathUtils.lerp(this.smoothEnergy, this.speakingEnergy, Math.min(1, dt * 16));

    // Reactive studio halo & floor pulse with real audio energy
    const haloScale = 1 + this.smoothEnergy * 0.14;
    this.halo.scale.setScalar(haloScale);
    this.haloMat.opacity = 0.28 + this.smoothEnergy * 0.55;
    this.halo.rotation.z = t * 0.1;
    this.floorRing.scale.setScalar(1 + this.smoothEnergy * 0.18);
    this.floorMat.opacity = 0.14 + this.smoothEnergy * 0.3;

    if (this.particles) {
      this.particles.rotation.y = t * 0.025;
      this.particles.position.y = Math.sin(t * 0.5) * 0.08;
    }

    // Gentle idle breathing + subtle speaking bounce on the model
    if (this.modelGroup && this.motionEnabled) {
      const idleBob = Math.sin(t * 1.7) * 0.012;
      const talkBounce = this.smoothEnergy * 0.032;
      this.modelGroup.position.y = idleBob + talkBounce;
      this.modelGroup.rotation.y = Math.sin(t * 0.55) * 0.045;
      this.modelGroup.rotation.z = Math.sin(t * 0.9) * 0.012 + Math.sin(t * 8.5) * this.smoothEnergy * 0.016;
    }

    // If user uploaded a rigged .VRM, drive real mouth & blink blendshapes
    if (this.vrm && this.vrm.expressionManager) {
      this.blinkTimer -= dt;
      if (this.blinkTimer <= 0) {
        this.blinkAmount = 1;
        this.blinkTimer = 2.4 + Math.random() * 3.0;
      }
      this.blinkAmount = Math.max(0, this.blinkAmount - dt * 7.5);
      const em = this.vrm.expressionManager;
      em.setValue("blink", this.blinkAmount);
      em.setValue("aa", Math.min(1, this.smoothEnergy * 1.35));
      em.setValue("happy", this.mood === "happy" || this.mood === "playful" ? 0.85 : 0);
      em.setValue("surprised", this.mood === "surprised" ? 0.8 : 0);
      this.vrm.update(dt);
    }

    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  }
}
