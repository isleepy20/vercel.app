import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { OBJLoader } from "three/addons/loaders/OBJLoader.js";
import { FBXLoader } from "three/addons/loaders/FBXLoader.js";
import { AnimationController } from "./animations.js";
import { HairAndBodyPhysics } from "./physics.js";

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
    this.brightness = Number(opts.brightness ?? 1.0);
    this.motionEnabled = opts.motionEnabled !== false;
    this.hairOffset = {
      lift: Number(opts.hairLift ?? 0.0),
      back: Number(opts.hairBack ?? 0.08),
      side: Number(opts.hairSide ?? 0.0)
    };

    this.speakingEnergy = 0;
    this.paused = false;
    this.smoothEnergy = 0;
    this.mood = "calm";
    this.blinkTimer = 2.8;
    this.blinkAmount = 0;
    this.clock = new THREE.Clock();

    this.modelGroup = null;
    this.partGroups = {};
    this.clothMats = [];
    this.customOutfits = new Map();
    this.customOutfitSeq = 0;
    this.vrm = null;
    this.vrmLib = null;
    this.vrmAnimLib = null;
    this.mixer = null;
    this.activeCustomAction = null;

    this.animator = new AnimationController();
    this.physics = new HairAndBodyPhysics({
      enabled: Boolean(opts.physicsEnabled),
      stiffness: Number(opts.physicsStiffness ?? 16),
      damping: Number(opts.physicsDamping ?? 5.5),
      wind: Number(opts.physicsWind ?? 0.25),
      bounce: Number(opts.physicsBounce ?? 0.85)
    });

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
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, window.innerWidth < 860 ? 1.25 : 2));
    this.renderer.setSize(w, h, false);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NoToneMapping;

    this.controls = new OrbitControls(this.camera, this.canvas);
    this.controls.target.set(0, 1.18, 0);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.06;
    this.controls.enablePan = true;
    this.controls.minDistance = 0.35;
    this.controls.maxDistance = 6.5;
    this.controls.minPolarAngle = 0;
    this.controls.maxPolarAngle = Math.PI;
    this.controls.minAzimuthAngle = -Infinity;
    this.controls.maxAzimuthAngle = Infinity;
    this.controls.update();

    this.ambient = new THREE.HemisphereLight(0xffffff, 0x3b3154, 1.15);
    this.scene.add(this.ambient);

    this.keyLight = new THREE.DirectionalLight(0xfff0fa, 1.2);
    this.keyLight.position.set(1.8, 3.0, 2.8);
    this.scene.add(this.keyLight);

    this.fillLight = new THREE.DirectionalLight(0xb79cff, 0.85);
    this.fillLight.position.set(-2.4, 1.5, 1.6);
    this.scene.add(this.fillLight);

    this.rimLight = new THREE.DirectionalLight(0xffa6d6, 0.9);
    this.rimLight.position.set(0, 2.2, -2.5);
    this.scene.add(this.rimLight);

    const haloGeo = new THREE.TorusGeometry(0.95, 0.012, 12, 90);
    this.haloMat = new THREE.MeshBasicMaterial({
      color: 0xc9a7ff,
      transparent: true,
      opacity: 0.34,
      toneMapped: false
    });
    this.halo = new THREE.Mesh(haloGeo, this.haloMat);
    this.halo.position.set(0, 1.15, -0.85);
    this.halo.visible = false;
    this.scene.add(this.halo);

    const floorRingGeo = new THREE.RingGeometry(0.45, 0.72, 64);
    this.floorMat = new THREE.MeshBasicMaterial({
      color: 0xc9a7ff,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.16,
      toneMapped: false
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
      opacity: 0.55,
      toneMapped: false
    });
    this.particles = new THREE.Points(geo, this.particleMat);
    this.particles.visible = false;
    this.scene.add(this.particles);
  }

  _fixMaterial(m, isHair) {
    if (!m) return m;
    const matName = m.name || "";

    if (/outline/i.test(matName)) {
      return new THREE.MeshBasicMaterial({
        name: matName,
        visible: false,
        transparent: true,
        opacity: 0,
        depthWrite: false
      });
    }

    const tex = (/^(cloth|acc)$/i.test(matName) && m.emissiveMap) ? m.emissiveMap : (m.map || m.emissiveMap);

    if (tex) {
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.needsUpdate = true;
      const b = THREE.MathUtils.clamp(this.brightness, 0.7, 1.35);
      return new THREE.MeshBasicMaterial({
        name: matName,
        map: tex,
        color: new THREE.Color(b, b, b),
        side: THREE.DoubleSide,
        toneMapped: false,
        transparent: Boolean(m.transparent),
        alphaTest: m.alphaTest || 0,
        polygonOffset: isHair,
        polygonOffsetFactor: isHair ? -1.5 : 0,
        polygonOffsetUnits: isHair ? -2.0 : 0
      });
    }

    if (m.map) {
      m.map.colorSpace = THREE.SRGBColorSpace;
      m.map.needsUpdate = true;
    }
    m.side = THREE.DoubleSide;
    m.toneMapped = false;
    m.needsUpdate = true;
    return m;
  }

  _normalizeAndMount(obj) {
    if (this.modelGroup) {
      this.scene.remove(this.modelGroup);
    }
    this.modelGroup = new THREE.Group();
    this.customOutfitRoot = new THREE.Group();
    this.partGroups = { wings: [], headphones: [], mask: [], shoes: [], socks: [], shorts: [], gems: [], jewelry: [], shirt: [] };
    this.clothMats = [];
    const physicsParts = [];

    const addedPartSet = new Set();
    const indexPart = (key, target) => {
      if (!target) return;
      const uid = `${key}:${target.uuid}`;
      if (addedPartSet.has(uid)) return;
      addedPartSet.add(uid);
      this.partGroups[key].push(target);
    };

    const getSemanticName = (child) => {
      const n = (child.name || "").trim();
      const p = (child.parent && child.parent !== obj && child.parent.name ? child.parent.name : "").trim();
      return `${p} ${n}`.toLowerCase();
    };

    // Index top-level glTF nodes too (multi-primitive meshes like Ao, Wings, Headphone become Groups)
    obj.traverse((node) => {
      const n = (node.name || "").toLowerCase();
      if (/^wings($|_)/i.test(n)) indexPart("wings", node);
      else if (/^headphone($|_)/i.test(n)) indexPart("headphones", node);
      else if (/^bitmat($|_)/i.test(n)) indexPart("mask", node);
      else if (/^dep_bong($|_)/i.test(n)) indexPart("shoes", node);
      else if (/^tat($|_)/i.test(n)) indexPart("socks", node);
      else if (/^quan($|_)/i.test(n)) indexPart("shorts", node);
      else if (/gem/i.test(n)) indexPart("gems", node);
      else if (/vong/i.test(n)) indexPart("jewelry", node);
      else if (/^ao($|_)/i.test(n)) indexPart("shirt", node);
    });

    obj.traverse((child) => {
      if (child.isMesh) {
        const sem = getSemanticName(child);
        const parentName = (child.parent && child.parent !== obj && child.parent.name) ? child.parent.name : child.name;
        const isHair = /hair/.test(sem);
        const isWing = /wing/.test(sem);

        if (isHair || isWing) {
          physicsParts.push({
            obj: child,
            name: parentName || child.name || "",
            kind: isHair ? "hair" : "wing",
            basePos: child.position.clone(),
            baseRot: child.rotation.clone()
          });
          if (isHair) child.renderOrder = 2;
        }

        if (Array.isArray(child.material)) {
          child.material = child.material.map((m) => this._fixMaterial(m, isHair));
        } else {
          child.material = this._fixMaterial(child.material, isHair);
        }

        // Match Sleep Shirt (Ao) whether single mesh or split into Ao_1 / Ao_2 under Group "Ao"
        if (/\bao\b|^ao($|_)/.test(sem) || /^ao($|_)/i.test(parentName || "")) {
          const mats = Array.isArray(child.material) ? child.material : [child.material];
          mats.forEach((m) => { if (m && m.color && m.visible) this.clothMats.push(m); });
        }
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
    this.modelGroup.add(this.customOutfitRoot);

    // Re-attach any custom outfits already loaded by the user
    this.customOutfits.forEach((entry) => {
      if (entry.obj) this.customOutfitRoot.add(entry.obj);
    });

    this.scene.add(this.modelGroup);
    this.modelGroup.updateMatrixWorld(true);

    // Measure exact live world anchors for Top (Ao), Bottoms (Quan), and Body so garments NEVER float behind the hair!
    const measureGroup = (nodes) => {
      const box = new THREE.Box3();
      (nodes || []).forEach((n) => {
        n.updateMatrixWorld(true);
        const b = new THREE.Box3().setFromObject(n);
        if (!b.isEmpty()) box.union(b);
      });
      if (box.isEmpty()) return null;
      const center = new THREE.Vector3();
      const size = new THREE.Vector3();
      box.getCenter(center);
      box.getSize(size);
      return { box, center, size };
    };

    let bodyNode = null;
    obj.traverse((c) => { if (c.isMesh && /^body($|_)/i.test(c.name || c.parent?.name || "")) bodyNode = c; });
    this.anchors = {
      top: measureGroup(this.partGroups.shirt) || {
        center: new THREE.Vector3(0, 1.115, 0.193),
        size: new THREE.Vector3(0.736, 0.606, 0.290)
      },
      bottom: measureGroup(this.partGroups.shorts) || {
        center: new THREE.Vector3(0, 0.943, 0.184),
        size: new THREE.Vector3(0.334, 0.246, 0.225)
      },
      body: bodyNode ? measureGroup([bodyNode]) : {
        center: new THREE.Vector3(0, 0.753, 0.189),
        size: new THREE.Vector3(1.455, 1.463, 0.217)
      }
    };

    this.physics.registerParts(physicsParts);
    this.setCameraPreset("wide");
  }

  async _parse3DFile(file) {
    const ext = (file.name.split(".").pop() || "").toLowerCase();
    const url = URL.createObjectURL(file);
    try {
      if (ext === "vrm") {
        this.vrmLib =
          this.vrmLib ||
          (await import("https://cdn.jsdelivr.net/npm/@pixiv/three-vrm@3.6.1/lib/three-vrm.module.js"));
        const loader = new GLTFLoader();
        loader.register((parser) => new this.vrmLib.VRMLoaderPlugin(parser));
        const gltf = await loader.loadAsync(url);
        const vrm = gltf.userData.vrm;
        if (!vrm) throw new Error("Not a valid VRM file.");
        this.vrmLib.VRMUtils.rotateVRM0(vrm);
        return { object: vrm.scene, vrm, ext };
      }
      if (ext === "glb" || ext === "gltf") {
        const loader = new GLTFLoader();
        const gltf = await loader.loadAsync(url);
        return { object: gltf.scene, vrm: null, ext };
      }
      if (ext === "obj") {
        const loader = new OBJLoader();
        const obj = await loader.loadAsync(url);
        return { object: obj, vrm: null, ext };
      }
      if (ext === "fbx") {
        const loader = new FBXLoader();
        const obj = await loader.loadAsync(url);
        return { object: obj, vrm: null, ext };
      }
      throw new Error(`Unsupported format ".${ext}". Use .glb, .gltf, .obj, .fbx, or .vrm.`);
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  addBuiltInGarment(slot = "top") {
    if (!this.modelGroup) throw new Error("Wait for the base model to finish loading first.");
    const a = this.anchors || {
      top: { center: new THREE.Vector3(0, 1.115, 0.193), size: new THREE.Vector3(0.736, 0.606, 0.290) },
      bottom: { center: new THREE.Vector3(0, 0.943, 0.184), size: new THREE.Vector3(0.334, 0.246, 0.225) },
      body: { center: new THREE.Vector3(0, 0.753, 0.189), size: new THREE.Vector3(1.455, 1.463, 0.217) }
    };
    const group = new THREE.Group();

    if (slot === "top") {
      // Exact coordinate fit over Ao (torso center z = +0.193, NOT z = 0!)
      const mat = new THREE.MeshBasicMaterial({ color: 0xf472b6, side: THREE.DoubleSide, toneMapped: false });
      const bodyW = a.bottom.size.x * 0.96;
      const topH = a.top.size.y * 0.80;
      const topD = a.top.size.z * 0.84;

      const torso = new THREE.Mesh(new THREE.CylinderGeometry(bodyW * 0.44, bodyW * 0.50, topH, 28), mat);
      torso.scale.set(1.0, 1.0, topD / bodyW);
      group.add(torso);

      // Matching T-pose short sleeves aligned cleanly at shoulder height
      const sleeveLen = a.top.size.x * 0.30;
      const sleeveRad = 0.068;
      const sleeveGeo = new THREE.CylinderGeometry(sleeveRad, sleeveRad * 0.92, sleeveLen, 18);
      const sleeveL = new THREE.Mesh(sleeveGeo, mat);
      sleeveL.rotation.z = Math.PI / 2;
      sleeveL.position.set(bodyW * 0.50 + sleeveLen * 0.34, topH * 0.30, 0);
      const sleeveR = sleeveL.clone();
      sleeveR.position.x = -sleeveL.position.x;
      group.add(sleeveL, sleeveR);

      group.position.set(a.top.center.x, a.top.center.y + 0.05, a.top.center.z);
    } else {
      // Exact coordinate fit over Quan + legs (center z = +0.184, running straight down both legs!)
      const mat = new THREE.MeshBasicMaterial({ color: 0x334155, side: THREE.DoubleSide, toneMapped: false });
      const hipW = a.bottom.size.x * 1.02;
      const hipD = a.bottom.size.z * 1.02;
      const waistY = a.bottom.center.y + 0.03;

      const waist = new THREE.Mesh(new THREE.CylinderGeometry(hipW * 0.48, hipW * 0.50, a.bottom.size.y * 0.65, 26), mat);
      waist.scale.set(1.0, 1.0, hipD / hipW);
      waist.position.set(0, 0.25, 0);

      const legLen = Math.max(0.56, a.bottom.center.y - 0.14);
      const legGeo = new THREE.CylinderGeometry(hipW * 0.24, hipW * 0.17, legLen, 20);
      const legL = new THREE.Mesh(legGeo, mat);
      legL.position.set(hipW * 0.24, 0.25 - legLen * 0.5, 0.01);
      const legR = legL.clone();
      legR.position.x = -legL.position.x;

      group.add(waist, legL, legR);
      group.position.set(a.bottom.center.x, waistY - 0.25, a.bottom.center.z);
    }

    this.customOutfitRoot.add(group);
    const id = `outfit_${++this.customOutfitSeq}`;
    const entry = {
      id,
      name: slot === "top" ? "Built-in Top (Exact Fit)" : "Built-in Pants (Exact Fit)",
      ext: slot.toUpperCase(),
      slot,
      obj: group,
      baseScale: 1.0,
      scale: 1.0,
      posX: group.position.x,
      posY: group.position.y,
      posZ: group.position.z,
      rotY: 0,
      visible: true
    };
    this.customOutfits.set(id, entry);
    if (slot === "top") this.setPartVisible("shirt", false);
    if (slot === "bottom") this.setPartVisible("shorts", false);
    return {
      id: entry.id, name: entry.name, ext: entry.ext, slot,
      scale: entry.scale, posX: entry.posX, posY: entry.posY, posZ: entry.posZ, rotY: entry.rotY, visible: true
    };
  }

  async addCustomOutfitFile(file, slot = "outfit") {
    if (!this.modelGroup) throw new Error("Wait for the base model to finish loading first.");
    const { object, ext } = await this._parse3DFile(file);

    // Detect if the user uploaded a FULL character model (has head/hair/body meshes)
    const allMeshes = [];
    object.traverse((c) => { if (c.isMesh) allMeshes.push(c); });
    const fullCharCount = allMeshes.filter((c) => {
      const s = `${c.parent?.name || ""} ${c.name || ""}`.toLowerCase();
      return /hair|head|body|eyeball|teeth/.test(s);
    }).length;
    const isFullCharacter = fullCharCount >= 2;

    let displayName = file.name;
    if (isFullCharacter && (slot === "top" || slot === "bottom")) {
      const regex = slot === "top"
        ? /\bao\b|^ao($|_)|shirt|top|hoodie|jacket|sweater|dress|vest/i
        : /\bquan\b|^quan($|_)|pant|short|skirt|jean|bottom|trouser|underwear|panty/i;
      let matched = 0;
      allMeshes.forEach((c) => {
        const s = `${c.parent?.name || ""} ${c.name || ""}`;
        const keep = regex.test(s);
        c.visible = keep;
        if (keep) matched += 1;
      });
      if (matched === 0) {
        throw new Error(`No ${slot} garment mesh found inside ${file.name}. Upload a standalone ${slot} file or use the Built-in ${slot === "top" ? "Top" : "Pants"} button.`);
      }
      displayName = `${slot === "top" ? "Top" : "Bottom"} from ${file.name}`;
    }

    // Apply the exact same _fixMaterial so Cloth/Acc keep true pastel colors & P_outline stays hidden!
    object.traverse((child) => {
      if (child.isMesh) {
        child.castShadow = false;
        child.receiveShadow = false;
        const isHair = /hair/i.test(`${child.parent?.name || ""} ${child.name || ""}`);
        if (Array.isArray(child.material)) {
          child.material = child.material.map((m) => this._fixMaterial(m, isHair));
        } else {
          child.material = this._fixMaterial(child.material, isHair);
        }
      }
    });

    const box = new THREE.Box3();
    object.updateMatrixWorld(true);
    object.traverse((c) => {
      if (c.isMesh && c.visible) {
        const b = new THREE.Box3().setFromObject(c);
        if (!b.isEmpty()) box.union(b);
      }
    });
    if (box.isEmpty()) box.setFromObject(object);
    const size = new THREE.Vector3();
    const center = new THREE.Vector3();
    box.getSize(size);
    box.getCenter(center);

    const a = this.anchors || {
      top: { center: new THREE.Vector3(0, 1.115, 0.193), size: new THREE.Vector3(0.736, 0.606, 0.290) },
      bottom: { center: new THREE.Vector3(0, 0.943, 0.184), size: new THREE.Vector3(0.334, 0.246, 0.225) },
      body: { center: new THREE.Vector3(0, 0.753, 0.189), size: new THREE.Vector3(1.455, 1.463, 0.217) }
    };

    // Exact waist-driven auto-sizing so both Top & Bottom match the character's true waist size
    const waistW = Math.max(a.bottom.size.x, 0.2);
    const waistD = Math.max(a.bottom.size.z, 0.12);
    const rawW = Math.max(size.x, 0.001);
    const rawH = Math.max(size.y, 0.001);
    const rawD = Math.max(size.z, 0.001);

    let baseScale = 1.0;
    let targetX = a.bottom.center.x;
    let targetY = a.top.center.y;
    let targetZ = a.bottom.center.z;

    if (slot === "bottom") {
      // Scale bottoms to match exact character waist width (+3% clearance so it wraps cleanly outside)
      baseScale = (waistW * 1.03) / rawW;
      const scaledH = rawH * baseScale;
      const waistTopY = a.bottom.center.y + a.bottom.size.y * 0.5;
      targetY = waistTopY - scaledH * 0.5;
      targetZ = a.bottom.center.z;
    } else if (slot === "top") {
      // If wide T-pose sleeves are included (aspect > 1.45), match shoulder span; else match exact waist width (+8% ease)
      const aspect = rawW / rawH;
      baseScale = aspect > 1.45
        ? (a.top.size.x * 1.02) / rawW
        : (waistW * 1.08) / rawW;
      targetY = a.top.center.y;
      targetZ = a.top.center.z;
    } else {
      baseScale = (waistW * 1.1) / Math.min(rawW, Math.max(rawD, waistD));
      targetY = a.top.center.y;
      targetZ = a.top.center.z;
    }

    const wrapper = new THREE.Group();
    object.position.sub(center);
    wrapper.add(object);
    wrapper.scale.setScalar(baseScale);
    wrapper.position.set(targetX, targetY, targetZ);

    this.customOutfitRoot.add(wrapper);

    const id = `outfit_${++this.customOutfitSeq}`;
    const entry = {
      id,
      name: displayName,
      ext: ext.toUpperCase(),
      slot,
      obj: wrapper,
      baseScale,
      scale: 1.0,
      posX: targetX,
      posY: targetY,
      posZ: targetZ,
      rotY: 0,
      visible: true
    };
    this.customOutfits.set(id, entry);
    if (slot === "top") this.setPartVisible("shirt", false);
    if (slot === "bottom") this.setPartVisible("shorts", false);
    return {
      id: entry.id, name: entry.name, ext: entry.ext, slot,
      scale: entry.scale, posX: entry.posX, posY: entry.posY, posZ: entry.posZ, rotY: entry.rotY, visible: true
    };
  }

  setCustomOutfitVisible(id, visible) {
    const entry = this.customOutfits.get(id);
    if (!entry) return;
    entry.visible = Boolean(visible);
    entry.obj.visible = entry.visible;
  }

  updateCustomOutfitTransform(id, { scale, posX, posY, posZ, rotY }) {
    const entry = this.customOutfits.get(id);
    if (!entry) return;
    if (typeof scale === "number") { entry.scale = scale; entry.obj.scale.setScalar(entry.baseScale * scale); }
    if (typeof posX === "number") { entry.posX = posX; entry.obj.position.x = posX; }
    if (typeof posY === "number") { entry.posY = posY; entry.obj.position.y = posY; }
    if (typeof posZ === "number") { entry.posZ = posZ; entry.obj.position.z = posZ; }
    if (typeof rotY === "number") { entry.rotY = rotY; entry.obj.rotation.y = rotY * (Math.PI / 180); }
  }

  autoFitOutfitToWaist(id) {
    const entry = this.customOutfits.get(id);
    if (!entry) return null;
    entry.scale = 1.0;
    entry.rotY = 0;
    entry.obj.scale.setScalar(entry.baseScale);
    entry.obj.rotation.y = 0;
    const a = this.anchors;
    if (a) {
      entry.posX = a.bottom.center.x;
      entry.posZ = entry.slot === "top" ? a.top.center.z : a.bottom.center.z;
      if (entry.slot === "bottom") {
        const b = new THREE.Box3().setFromObject(entry.obj);
        const h = b.max.y - b.min.y;
        const waistTopY = a.bottom.center.y + a.bottom.size.y * 0.5;
        entry.posY = waistTopY - h * 0.5;
      } else {
        entry.posY = a.top.center.y;
      }
      entry.obj.position.set(entry.posX, entry.posY, entry.posZ);
    }
    return { scale: entry.scale, posX: entry.posX, posY: entry.posY, posZ: entry.posZ, rotY: entry.rotY };
  }

  deleteCustomOutfit(id) {
    const entry = this.customOutfits.get(id);
    if (!entry) return;
    this.customOutfitRoot?.remove(entry.obj);
    this.customOutfits.delete(id);
  }

  setHairOffset(partial) {
    this.hairOffset = { ...this.hairOffset, ...partial };
  }

  setPhysicsConfig(partial) {
    this.physics.setConfig(partial);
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
    this.onLoadStatus({ loading: true, text: `Loading ${file.name}...` });
    try {
      const { object, vrm, ext } = await this._parse3DFile(file);
      this.vrm = vrm;
      this._normalizeAndMount(object);
      if (vrm) this._relaxVrmPose(vrm);
      this.onLoadStatus({ loading: false, label: file.name, isVrm: ext === "vrm" });
    } catch (err) {
      this.onLoadStatus({ loading: false, error: err?.message || "Failed to load model." });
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

  setPartVisible(groupKey, isVisible) {
    // Keep the base shirt on unless a custom outfit is actively replacing it
    if (groupKey === "shirt" && !isVisible) {
      const hasCustomWorn = Array.from(this.customOutfits.values()).some((o) => o.visible);
      if (!hasCustomWorn) return;
    }
    const arr = this.partGroups[groupKey] || [];
    arr.forEach((node) => {
      node.visible = Boolean(isVisible);
      node.traverse((c) => { if (c.isMesh) c.visible = Boolean(isVisible); });
    });
  }

  hasCustomOutfitWorn() {
    return Array.from(this.customOutfits.values()).some((o) => o.visible);
  }

  setOutfitTint(hexColor) {
    const b = THREE.MathUtils.clamp(this.brightness, 0.55, 1.35);
    const col = new THREE.Color(hexColor || "#ffffff").multiplyScalar(b);
    this.currentOutfitTint = hexColor || "#ffffff";
    this.clothMats.forEach((m) => { m.color.copy(col); m.needsUpdate = true; });
  }

  setBrightness(val) {
    this.brightness = Number(val);
    const b = THREE.MathUtils.clamp(this.brightness, 0.55, 1.35);
    if (this.modelGroup) {
      this.modelGroup.traverse((child) => {
        if (!child.isMesh) return;
        const mats = Array.isArray(child.material) ? child.material : [child.material];
        mats.forEach((m) => {
          if (m && m.isMeshBasicMaterial && m.visible && m.color) {
            m.color.setRGB(b, b, b);
          }
        });
      });
    }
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
          throw new Error("Load a rigged .VRM avatar first to play .VRMA bone animations.");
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

  setPaused(flag) {
    this.paused = Boolean(flag);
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
      this.camera.position.set(0, 1.0, 2.95);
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
    if (this.paused) return;
    const dt = Math.min(this.clock.getDelta(), 0.05);
    const t = this.clock.elapsedTime;

    this.smoothEnergy = THREE.MathUtils.lerp(this.smoothEnergy, this.speakingEnergy, Math.min(1, dt * 16));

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

    this.animator.update(dt, t, this.smoothEnergy, {
      modelGroup: this.modelGroup,
      vrm: this.vrm,
      motionEnabled: this.motionEnabled
    });

    if (!this.vrm) {
      this.physics.update(dt, t, this.modelGroup, this.hairOffset);
    }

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
