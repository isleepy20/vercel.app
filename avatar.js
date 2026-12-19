import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { AnimationController } from "./animations.js";

const DEFAULT_MODEL_URL = "./models/KosekiBijou_SleepSuit_sk3fb.glb";

const THEME_LIGHTING = {
  bijou: { key: 0xfff0fa, fill: 0xb79cff, rim: 0xffa6d6, particle: 0xd8b4fe },
  sakura: { key: 0xfff2f6, fill: 0xf9a8d4, rim: 0xfda4af, particle: 0xfbcfe8 },
  lofi: { key: 0xffe4c4, fill: 0xf59e0b, rim: 0xff8a65, particle: 0xfde68a },
  obsidian: { key: 0xf4f4f5, fill: 0x818cf8, rim: 0xd4d4d8, particle: 0xa1a1aa }
};

const MOOD_MOTION = {
  calm:      { sway: 0.032, bob: 0.011, tilt: 0.010, speed: 1.0, talkBoost: 1.0 },
  happy:     { sway: 0.068, bob: 0.024, tilt: 0.024, speed: 1.45, talkBoost: 1.35 },
  playful:   { sway: 0.095, bob: 0.020, tilt: 0.034, speed: 1.65, talkBoost: 1.45 },
  curious:   { sway: 0.045, bob: 0.014, tilt: 0.048, speed: 1.15, talkBoost: 1.15 },
  thinking:  { sway: 0.025, bob: 0.008, tilt: 0.042, speed: 0.78, talkBoost: 0.9 },
  surprised: { sway: 0.055, bob: 0.036, tilt: 0.028, speed: 1.85, talkBoost: 1.5 },
  shy:       { sway: 0.028, bob: 0.010, tilt: 0.030, speed: 0.85, talkBoost: 0.85 }
};

export class VTuberStage {
  constructor(canvas, opts = {}) {
    this.canvas = canvas;
    this.onLoadStatus = opts.onLoadStatus || (() => {});
    this.theme = opts.theme || "bijou";
    this.brightness = Number(opts.brightness ?? 1.15);
    this.motionEnabled = opts.motionEnabled !== false;
    this.hairOffset = {
      lift: Number(opts.hairLift ?? 0.08),
      back: Number(opts.hairBack ?? 0.14),
      side: Number(opts.hairSide ?? 0.06)
    };

    this.speakingEnergy = 0;
    this.smoothEnergy = 0;
    this.mood = "calm";
    this.animator = new AnimationController();
    this.blinkTimer = 2.8;
    this.blinkAmount = 0;
    this.clock = new THREE.Clock();

    this.modelGroup = null;
    this.hairMeshes = [];
    this.vrm = null;
    this.vrmLib = null;
    this.vrmAnimLib = null;
    this.mixer = null;
    this.activeCustomAction = null;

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
    this.hairMeshes = [];

    obj.traverse((child) => {
      if (child.isMesh) {
        const name = child.name || "";
        const isHair = /hair/i.test(name);
        if (isHair) {
          this.hairMeshes.push({
            obj: child,
            name,
            basePos: child.position.clone()
          });
          // Slight renderOrder boost prevents z-fighting on overlapping hair/skull surfaces
          child.renderOrder = 2;
        }

        const mats = Array.isArray(child.material) ? child.material : [child.material];
        mats.forEach((m) => {
          if (!m) return;
          if (m.name && /outline/i.test(m.name)) {
            m.side = THREE.BackSide;
          } else {
            m.side = THREE.DoubleSide;
          }
          if (isHair) {
            m.polygonOffset = true;
            m.polygonOffsetFactor = -1.5;
            m.polygonOffsetUnits = -2.0;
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
    box.getSize(size);

    const targetHeight = 1.75;
    const scale = size.y > 0.001 ? targetHeight / size.y : 1;
    obj.scale.setScalar(scale);

    obj.updateMatrixWorld(true);
    const sBox = new THREE.Box3().setFromObject(obj);
    const sCenter = new THREE.Vector3();
    sBox.getCenter(sCenter);
    obj.position.x -= sCenter.x;
    obj.position.z -= sCenter.z;
    obj.position.y -= sBox.min.y;

    this.modelGroup.add(obj);
    this.scene.add(this.modelGroup);
    this.applyHairOffsets();
    this.setCameraPreset("bust");
  }

  applyHairOffsets() {
    // Nudge individual static GLB hair meshes upward/outward away from skull & torso
    for (const item of this.hairMeshes) {
      const { obj, name, basePos } = item;
      let dx = 0;
      let dy = this.hairOffset.lift;
      let dz = 0;

      if (/hairback/i.test(name)) {
        dz = -this.hairOffset.back;
      } else if (/hairbang|hairfront|hairmiddle/i.test(name)) {
        dz = this.hairOffset.side * 0.45;
      } else if (/hairside\.l/i.test(name)) {
        dx = this.hairOffset.side;
        dz = -this.hairOffset.back * 0.2;
      } else if (/hairside\.r/i.test(name)) {
        dx = -this.hairOffset.side;
        dz = -this.hairOffset.back * 0.2;
      }

      obj.position.set(basePos.x + dx, basePos.y + dy, basePos.z + dz);
    }
  }

  setHairOffset(partial) {
    this.hairOffset = { ...this.hairOffset, ...partial };
    this.applyHairOffsets();
  }

  async loadGLB(url, label = "model.glb") {
    this.onLoadStatus({ loading: true, text: `Loading ${label}...` });
    this.vrm = null;
    try {
      const loader = new GLTFLoader();
      const gltf = await loader.loadAsync(url);
      this._normalizeAndMount(gltf.scene);
      this.onLoadStatus({ loading: false, label, isVrm: false });
    } catch {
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
          (await import("https://cdn.jsdelivr.net/npm/@pixiv/three-vrm@3.6.1/lib/three-vrm.module.js"));
        const loader = new GLTFLoader();
        loader.register((parser) => new this.vrmLib.VRMLoaderPlugin(parser));
        const gltf = await loader.loadAsync(url);
        const vrm = gltf.userData.vrm;
        if (!vrm) throw new Error("Not a valid VRM file.");
        this.vrmLib.VRMUtils.rotateVRM0(vrm);
        this.vrm = vrm;
        this._normalizeAndMount(vrm.scene);
        this._relaxVrmPose(vrm);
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

  _relaxVrmPose(vrm) {
    if (!vrm?.humanoid) return;
    const leftArm = vrm.humanoid.getNormalizedBoneNode("leftUpperArm");
    const rightArm = vrm.humanoid.getNormalizedBoneNode("rightUpperArm");
    const leftFore = vrm.humanoid.getNormalizedBoneNode("leftLowerArm");
    const rightFore = vrm.humanoid.getNormalizedBoneNode("rightLowerArm");
    if (leftArm) leftArm.rotation.z = -1.18;
    if (rightArm) rightArm.rotation.z = 1.18;
    if (leftFore) leftFore.rotation.z = -0.14;
    if (rightFore) rightFore.rotation.z = 0.14;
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
    this.animator.setMood(this.mood);
  }

  playGesture(gestureId, durationSec = 2.6) {
    this.animator.trigger(gestureId, durationSec);
  }

  stopCustomAnimation() {
    if (this.activeCustomAction) {
      this.activeCustomAction.stop();
      this.activeCustomAction = null;
    }
  }

  async playCustomAnimation(urlOrFile, label = "animation") {
    const isFile = urlOrFile instanceof File;
    const fileName = isFile ? urlOrFile.name : label;
    const url = isFile ? URL.createObjectURL(urlOrFile) : urlOrFile;
    const isVrma = /\.vrma$/i.test(fileName);

    try {
      if (isVrma) {
        if (!this.vrm) {
          throw new Error("Load a rigged .VRM avatar first to play .VRMA bone animations (static .GLB meshes don't have a skeleton).");
        }
        this.vrmAnimLib =
          this.vrmAnimLib ||
          (await import("https://cdn.jsdelivr.net/npm/@pixiv/three-vrm-animation@3/lib/three-vrm-animation.module.min.js"));
        const loader = new GLTFLoader();
        loader.register((parser) => new this.vrmAnimLib.VRMAnimationLoaderPlugin(parser));
        const gltf = await loader.loadAsync(url);
        const vrmAnim = gltf.userData.vrmAnimations?.[0];
        if (!vrmAnim) throw new Error("No valid VRM animation track found inside this .vrma file.");

        const clip = this.vrmAnimLib.createVRMAnimationClip(vrmAnim, this.vrm);
        this.mixer = this.mixer || new THREE.AnimationMixer(this.vrm.scene);
        this.stopCustomAnimation();
        this.activeCustomAction = this.mixer.clipAction(clip);
        this.activeCustomAction.reset().fadeIn(0.25).play();
        return { ok: true, label: fileName };
      } else {
        const loader = new GLTFLoader();
        const gltf = await loader.loadAsync(url);
        const clip = gltf.animations?.[0];
        if (!clip) throw new Error("No animation clip found inside this .glb file.");
        const target = this.vrm ? this.vrm.scene : this.modelGroup;
        if (!target) throw new Error("No model loaded.");
        this.mixer = new THREE.AnimationMixer(target);
        this.stopCustomAnimation();
        this.activeCustomAction = this.mixer.clipAction(clip);
        this.activeCustomAction.reset().fadeIn(0.25).play();
        return { ok: true, label: fileName };
      }
    } finally {
      if (isFile) URL.revokeObjectURL(url);
    }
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
    const m = MOOD_MOTION[this.mood] || MOOD_MOTION.calm;

    this.smoothEnergy = THREE.MathUtils.lerp(this.smoothEnergy, this.speakingEnergy, Math.min(1, dt * 16));

    // Reactive studio halo & floor pulse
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

    // Delegate movement & gesture choreography to animations.js
    this.animator.update(dt, t, this.smoothEnergy, {
      modelGroup: this.modelGroup,
      vrm: this.vrm,
      motionEnabled: this.motionEnabled
    });

    if (this.vrm) {

      if (this.vrm.expressionManager) {
        this.blinkTimer -= dt;
        if (this.blinkTimer <= 0) {
          this.blinkAmount = 1;
          this.blinkTimer = 2.4 + Math.random() * 3.0;
        }
        this.blinkAmount = Math.max(0, this.blinkAmount - dt * 7.5);
        const em = this.vrm.expressionManager;
        em.setValue("blink", this.blinkAmount);
        em.setValue("aa", Math.min(1, this.smoothEnergy * 1.35));
        em.setValue("oh", Math.min(0.65, this.smoothEnergy * 0.6 * Math.abs(Math.sin(t * 9.0))));
        em.setValue("happy", this.mood === "happy" || this.mood === "playful" ? 0.85 : 0);
        em.setValue("surprised", this.mood === "surprised" ? 0.8 : 0);
        em.setValue("relaxed", this.mood === "calm" ? 0.5 : 0);
      }
      this.vrm.update(dt);
    }

    if (this.mixer) this.mixer.update(dt);
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  }
}
