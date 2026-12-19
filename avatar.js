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
    this.bodyProfile = null;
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
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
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

    // Measure exact live world anchors & full cross-section body profile so garments fit tightly on ANY model!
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
      top: measureGroup(this.partGroups.shirt) || null,
      bottom: measureGroup(this.partGroups.shorts) || null,
      body: bodyNode ? measureGroup([bodyNode]) : measureGroup([obj])
    };

    this.bodyProfile = this._measureBodyProfile(obj);

    // Populate fallback anchors from the live measured body profile when a swapped model lacks Ao/Quan names
    if (!this.anchors.top) {
      const z = this.bodyProfile.zones.top;
      this.anchors.top = {
        center: new THREE.Vector3(z.centerX, z.centerY, z.centerZ),
        size: new THREE.Vector3(z.sleeveWidth || z.width, z.height, z.depth)
      };
    }
    if (!this.anchors.bottom) {
      const z = this.bodyProfile.zones.bottom;
      this.anchors.bottom = {
        center: new THREE.Vector3(z.centerX, z.centerY, z.centerZ),
        size: new THREE.Vector3(z.width, z.height, z.depth)
      };
    }

    // Automatically re-fit every custom garment to match the newly loaded model's exact body bounds
    if (this.customOutfits.size > 0) {
      this.autoFitAllOutfits();
    }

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

  // ---------------------------------------------------------------------------
  // Body-Aware Auto-Scaling & Tight-Fit Engine
  // Works for ANY loaded character model (.glb/.gltf/.vrm/.obj/.fbx) and ANY garment
  // ---------------------------------------------------------------------------

  _percentile(sortedArr, p) {
    if (!sortedArr.length) return 0;
    const idx = THREE.MathUtils.clamp(Math.floor((sortedArr.length - 1) * p), 0, sortedArr.length - 1);
    return sortedArr[idx];
  }

  _sampleWorldVertices(root, { maxSamples = 6000, filterFn = null } = {}) {
    root.updateMatrixWorld(true);
    const meshes = [];
    let totalVerts = 0;
    root.traverse((c) => {
      if (!c.isMesh || !c.visible || !c.geometry?.attributes?.position) return;
      if (filterFn && !filterFn(c)) return;
      const count = c.geometry.attributes.position.count;
      if (count > 0) {
        meshes.push({ mesh: c, count });
        totalVerts += count;
      }
    });
    if (totalVerts === 0) return [];

    const stride = Math.max(1, Math.floor(totalVerts / maxSamples));
    const v = new THREE.Vector3();
    const points = [];
    for (const { mesh, count } of meshes) {
      const pos = mesh.geometry.attributes.position;
      const m = mesh.matrixWorld;
      for (let i = 0; i < count; i += stride) {
        v.fromBufferAttribute(pos, i).applyMatrix4(m);
        if (Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.z)) {
          points.push({ x: v.x, y: v.y, z: v.z });
        }
      }
    }
    return points;
  }

  _computeRobustBounds(points, lowP = 0.02, highP = 0.98) {
    if (!points.length) {
      return {
        minX: -0.1, maxX: 0.1, width: 0.2,
        minY: 0, maxY: 0.2, height: 0.2,
        minZ: -0.08, maxZ: 0.08, depth: 0.16,
        centerX: 0, centerY: 0.1, centerZ: 0
      };
    }
    const xs = points.map((p) => p.x).sort((a, b) => a - b);
    const ys = points.map((p) => p.y).sort((a, b) => a - b);
    const zs = points.map((p) => p.z).sort((a, b) => a - b);

    const minX = this._percentile(xs, lowP);
    const maxX = this._percentile(xs, highP);
    const minY = this._percentile(ys, lowP);
    const maxY = this._percentile(ys, highP);
    const minZ = this._percentile(zs, lowP);
    const maxZ = this._percentile(zs, highP);

    return {
      minX, maxX, width: Math.max(0.001, maxX - minX),
      minY, maxY, height: Math.max(0.001, maxY - minY),
      minZ, maxZ, depth: Math.max(0.001, maxZ - minZ),
      centerX: (minX + maxX) * 0.5,
      centerY: (minY + maxY) * 0.5,
      centerZ: (minZ + maxZ) * 0.5
    };
  }

  // Isolates the central torso/body cluster in a horizontal slice so T-pose arms do NOT inflate width!
  _extractTorsoCoreCluster(slicePts, refCenterX, gapThreshold) {
    if (slicePts.length < 4) return slicePts;
    const sorted = slicePts.slice().sort((a, b) => a.x - b.x);
    let seedIdx = 0;
    let bestDist = Infinity;
    for (let i = 0; i < sorted.length; i++) {
      const d = Math.abs(sorted[i].x - refCenterX);
      if (d < bestDist) {
        bestDist = d;
        seedIdx = i;
      }
    }
    let left = seedIdx;
    while (left > 0 && sorted[left].x - sorted[left - 1].x <= gapThreshold) {
      left -= 1;
    }
    let right = seedIdx;
    while (right < sorted.length - 1 && sorted[right + 1].x - sorted[right].x <= gapThreshold) {
      right += 1;
    }
    const cluster = sorted.slice(left, right + 1);
    return cluster.length >= 4 ? cluster : sorted;
  }

  _measureBodyProfile(obj) {
    const isExcludedMesh = (mesh) => {
      const matName = Array.isArray(mesh.material)
        ? mesh.material.map((m) => m?.name || "").join(" ")
        : (mesh.material?.name || "");
      const sem = `${mesh.parent?.name || ""} ${mesh.name || ""} ${matName}`.toLowerCase();
      return /outline|hair|wing|headphone|bitmat|mask|gem|vong|jewelry|halo|eye_highlight/.test(sem);
    };

    const isPreferredBodyMesh = (mesh) => {
      if (isExcludedMesh(mesh)) return false;
      const sem = `${mesh.parent?.name || ""} ${mesh.name || ""}`.toLowerCase();
      return /body|^body($|_)|skin|torso|base_body|avatar_body/.test(sem);
    };

    // Prefer pure skin/body meshes for exact tight sizing; fallback to all non-hair/non-accessory meshes
    let bodyPoints = this._sampleWorldVertices(obj, {
      maxSamples: 9000,
      filterFn: isPreferredBodyMesh
    });
    let source = "body_mesh";
    if (bodyPoints.length < 150) {
      bodyPoints = this._sampleWorldVertices(obj, {
        maxSamples: 9000,
        filterFn: (m) => !isExcludedMesh(m)
      });
      source = "filtered_model";
    }
    if (bodyPoints.length < 40) {
      bodyPoints = this._sampleWorldVertices(obj, { maxSamples: 6000 });
      source = "full_model";
    }

    const fullBox = new THREE.Box3().setFromObject(obj);
    const modelMinY = fullBox.isEmpty() ? 0 : fullBox.min.y;
    const modelMaxY = fullBox.isEmpty() ? 1.75 : fullBox.max.y;
    const modelHeight = Math.max(0.2, modelMaxY - modelMinY);

    // Estimate torso midline X from the middle height band (waist/chest)
    const midBandPts = bodyPoints.filter(
      (p) => p.y >= modelMinY + modelHeight * 0.40 && p.y <= modelMinY + modelHeight * 0.72
    );
    const refXs = (midBandPts.length ? midBandPts : bodyPoints).map((p) => p.x).sort((a, b) => a - b);
    const refCenterX = this._percentile(refXs, 0.5);
    const gapThreshold = Math.max(0.032, modelHeight * 0.024);

    // Slice the body into 48 horizontal cross-sections
    const sliceCount = 48;
    const sliceH = modelHeight / sliceCount;
    const buckets = Array.from({ length: sliceCount }, () => []);
    for (const p of bodyPoints) {
      const idx = THREE.MathUtils.clamp(Math.floor((p.y - modelMinY) / sliceH), 0, sliceCount - 1);
      buckets[idx].push(p);
    }

    const slices = [];
    for (let i = 0; i < sliceCount; i++) {
      const pts = buckets[i];
      if (pts.length < 3) continue;
      const y = modelMinY + (i + 0.5) * sliceH;
      const corePts = this._extractTorsoCoreCluster(pts, refCenterX, gapThreshold);

      const coreXs = corePts.map((p) => p.x).sort((a, b) => a - b);
      const coreZs = corePts.map((p) => p.z).sort((a, b) => a - b);
      const allXs = pts.map((p) => p.x).sort((a, b) => a - b);

      const minX = this._percentile(coreXs, 0.02);
      const maxX = this._percentile(coreXs, 0.98);
      const minZ = this._percentile(coreZs, 0.02);
      const maxZ = this._percentile(coreZs, 0.98);
      const rawSpanX = this._percentile(allXs, 0.99) - this._percentile(allXs, 0.01);

      slices.push({
        y,
        minX,
        maxX,
        width: Math.max(0.01, maxX - minX),
        rawSpanX: Math.max(0.01, rawSpanX),
        minZ,
        maxZ,
        depth: Math.max(0.01, maxZ - minZ),
        centerX: (minX + maxX) * 0.5,
        centerZ: (minZ + maxZ) * 0.5,
        points: corePts
      });
    }

    // Identify anatomical landmarks automatically from cross-sections
    const inRange = (f0, f1) =>
      slices.filter((s) => s.y >= modelMinY + modelHeight * f0 && s.y <= modelMinY + modelHeight * f1);

    const chestCandidates = inRange(0.58, 0.76);
    const chestSlice = chestCandidates.reduce(
      (best, s) => (!best || s.depth > best.depth ? s : best),
      null
    );

    const waistCandidates = inRange(0.48, 0.64);
    const waistSlice = waistCandidates.reduce(
      (best, s) => (!best || s.width * s.depth < best.width * best.depth ? s : best),
      null
    );

    const hipCandidates = inRange(0.36, 0.54);
    const hipSlice = hipCandidates.reduce(
      (best, s) => (!best || s.width > best.width ? s : best),
      null
    );

    const shoulderCandidates = inRange(0.68, 0.84);
    const shoulderSlice = shoulderCandidates.reduce(
      (best, s) => (!best || s.rawSpanX > best.rawSpanX ? s : best),
      null
    );

    const chestY = chestSlice ? chestSlice.y : modelMinY + modelHeight * 0.66;
    const waistY = waistSlice ? waistSlice.y : modelMinY + modelHeight * 0.55;
    const hipY = hipSlice ? hipSlice.y : modelMinY + modelHeight * 0.45;
    const shoulderY = shoulderSlice ? shoulderSlice.y : modelMinY + modelHeight * 0.75;

    const getBand = (yMin, yMax) => {
      const band = slices.filter((s) => s.y >= yMin && s.y <= yMax);
      const use = band.length ? band : slices;
      if (!use.length) {
        return {
          yMin, yMax, height: Math.max(0.1, yMax - yMin),
          centerX: 0, centerY: (yMin + yMax) * 0.5, centerZ: 0,
          width: 0.24, depth: 0.16, avgWidth: 0.22, avgDepth: 0.15, sleeveWidth: 0.72,
          minX: -0.12, maxX: 0.12, minZ: -0.08, maxZ: 0.08
        };
      }
      const widths = use.map((s) => s.width).sort((a, b) => a - b);
      const depths = use.map((s) => s.depth).sort((a, b) => a - b);
      const cXs = use.map((s) => s.centerX).sort((a, b) => a - b);
      const cZs = use.map((s) => s.centerZ).sort((a, b) => a - b);
      const rawSpans = use.map((s) => s.rawSpanX).sort((a, b) => a - b);
      const minX = Math.min(...use.map((s) => s.minX));
      const maxX = Math.max(...use.map((s) => s.maxX));
      const minZ = Math.min(...use.map((s) => s.minZ));
      const maxZ = Math.max(...use.map((s) => s.maxZ));

      return {
        yMin,
        yMax,
        height: Math.max(0.06, yMax - yMin),
        centerX: this._percentile(cXs, 0.5),
        centerY: (yMin + yMax) * 0.5,
        centerZ: this._percentile(cZs, 0.5),
        width: this._percentile(widths, 0.92),
        depth: this._percentile(depths, 0.92),
        avgWidth: widths.reduce((a, b) => a + b, 0) / widths.length,
        avgDepth: depths.reduce((a, b) => a + b, 0) / depths.length,
        sleeveWidth: this._percentile(rawSpans, 0.90),
        minX,
        maxX,
        minZ,
        maxZ
      };
    };

    const chestBand = getBand(
      Math.max(waistY, chestY - modelHeight * 0.065),
      Math.min(shoulderY, chestY + modelHeight * 0.065)
    );
    const topBand = getBand(waistY - modelHeight * 0.02, Math.max(shoulderY, chestY + modelHeight * 0.08));
    const bottomBand = getBand(Math.max(modelMinY + modelHeight * 0.08, hipY - modelHeight * 0.28), waistY + modelHeight * 0.03);
    const hipBand = getBand(Math.max(modelMinY + modelHeight * 0.25, hipY - modelHeight * 0.09), waistY + modelHeight * 0.025);
    const outfitBand = getBand(hipY - modelHeight * 0.08, Math.max(shoulderY, chestY + modelHeight * 0.08));

    return {
      source,
      modelMinY,
      modelMaxY,
      modelHeight,
      refCenterX,
      landmarks: { shoulderY, chestY, waistY, hipY },
      slices,
      points: bodyPoints,
      zones: {
        chest: chestBand,
        top: topBand,
        bottom: bottomBand,
        hips: hipBand,
        outfit: outfitBand
      },
      // Strict per-model maximum fit dimensions so garments can NEVER spawn oversized or floating
      maxBounds: {
        chest: { width: chestBand.width * 1.09, depth: chestBand.depth * 1.09, height: Math.max(chestBand.height * 1.22, modelHeight * 0.14) },
        top: { width: topBand.width * 1.12, depth: topBand.depth * 1.12, height: topBand.height * 1.15, sleeveWidth: topBand.sleeveWidth * 1.04 },
        hips: { width: hipBand.width * 1.10, depth: hipBand.depth * 1.10, height: Math.max(hipBand.height * 1.18, modelHeight * 0.16) },
        bottom: { width: hipBand.width * 1.12, depth: hipBand.depth * 1.12, height: bottomBand.height * 1.05 },
        outfit: { width: outfitBand.width * 1.14, depth: outfitBand.depth * 1.14, height: outfitBand.height * 1.12, sleeveWidth: topBand.sleeveWidth * 1.04 }
      }
    };
  }

  _getBodyBandStats(yMin, yMax) {
    const bp = this.bodyProfile;
    if (!bp || !bp.slices.length) return null;
    const band = bp.slices.filter((s) => s.y >= yMin && s.y <= yMax);
    const use = band.length ? band : bp.slices;
    const widths = use.map((s) => s.width).sort((a, b) => a - b);
    const depths = use.map((s) => s.depth).sort((a, b) => a - b);
    const cXs = use.map((s) => s.centerX).sort((a, b) => a - b);
    const cZs = use.map((s) => s.centerZ).sort((a, b) => a - b);
    return {
      width: this._percentile(widths, 0.90),
      depth: this._percentile(depths, 0.90),
      centerX: this._percentile(cXs, 0.5),
      centerZ: this._percentile(cZs, 0.5),
      slices: use
    };
  }

  _computeGarmentAutoFit(garmentRoot, slot = "outfit") {
    const bp = this.bodyProfile || (this.modelGroup ? this._measureBodyProfile(this.modelGroup) : null);
    if (!bp) {
      return {
        scaleVec: new THREE.Vector3(1, 1, 1),
        pos: new THREE.Vector3(0, 1.0, 0),
        zoneKey: slot,
        clearancePct: 3,
        fitDims: { width: 0, depth: 0, height: 0 },
        maxDims: { width: 0, depth: 0, height: 0 }
      };
    }

    // Extract garment vertices in its local/wrapper frame
    const rawPts = this._sampleWorldVertices(garmentRoot, { maxSamples: 5000 });
    const core = this._computeRobustBounds(rawPts, 0.02, 0.98);
    const gW = core.width;
    const gH = core.height;
    const gD = core.depth;
    const aspectWH = gW / gH;

    // Detect garment shape automatically so bras, crop tops, briefs, skirts, shirts, and dresses all land in the right zone!
    const upperPts = rawPts.filter((p) => p.y >= core.centerY);
    const lowerPts = rawPts.filter((p) => p.y < core.centerY);
    const upperW = upperPts.length > 8 ? this._computeRobustBounds(upperPts, 0.03, 0.97).width : gW;
    const lowerW = lowerPts.length > 8 ? this._computeRobustBounds(lowerPts, 0.03, 0.97).width : gW;
    const hasSleeves = aspectWH > 1.42 && upperW > lowerW * 1.18;

    const isCompactTop = (slot === "top" || slot === "outfit") && !hasSleeves && aspectWH > 1.15 && gH < gW * 0.85;
    const isShortBottom = slot === "bottom" && gH < gW * 0.82;

    let zoneKey = "outfit";
    let targetZone = bp.zones.outfit;
    let maxZone = bp.maxBounds.outfit;
    let clearance = 0.035; // 3.5% tight clearance outside skin

    if (isCompactTop) {
      zoneKey = "chest";
      targetZone = bp.zones.chest;
      maxZone = bp.maxBounds.chest;
      clearance = 0.025; // super snug on chest/bra/crop-top
    } else if (slot === "top") {
      zoneKey = "top";
      targetZone = bp.zones.top;
      maxZone = bp.maxBounds.top;
      clearance = 0.04;
    } else if (isShortBottom) {
      zoneKey = "hips";
      targetZone = bp.zones.hips;
      maxZone = bp.maxBounds.hips;
      clearance = 0.025; // super snug on waist/hips
    } else if (slot === "bottom") {
      zoneKey = "bottom";
      targetZone = bp.zones.bottom;
      maxZone = bp.maxBounds.bottom;
      clearance = 0.035;
    }

    // Target body width & depth for this garment
    const useSleeveWidth = hasSleeves && (targetZone.sleeveWidth || 0) > targetZone.width * 1.35;
    const targetW = useSleeveWidth ? targetZone.sleeveWidth : targetZone.width;
    const targetD = targetZone.depth;

    // Independent X/Y/Z auto-scaling so garments with mismatched proportions fit tightly without floating!
    let sx = (targetW * (1 + clearance)) / gW;
    let sz = (targetD * (1 + clearance)) / gD;

    // Keep height natural relative to X/Z scale, clamped to the model's exact zone height limit
    let sy = Math.min(sx, sz);
    const scaledH = gH * sy;
    if (scaledH > maxZone.height) {
      sy = maxZone.height / gH;
    } else if (isCompactTop && scaledH < targetZone.height * 0.45) {
      sy = Math.min(maxZone.height / gH, (targetZone.height * 0.65) / gH);
    }

    // Hard-clamp X and Z to the model's computed maximum size for this specific zone
    const maxWAllowed = useSleeveWidth ? (maxZone.sleeveWidth || targetW * 1.04) : maxZone.width;
    sx = Math.min(sx, maxWAllowed / gW);
    sz = Math.min(sz, maxZone.depth / gD);

    // Prevent extreme distortion on unusually shaped meshes while still guaranteeing no oversized floating
    const minValid = 0.005;
    sx = Math.max(minValid, sx);
    sy = Math.max(minValid, sy);
    sz = Math.max(minValid, sz);

    // Align garment's robust CORE center (NOT skewed bounding-box center!) directly onto the body zone center
    let targetX = targetZone.centerX;
    let targetY = targetZone.centerY;
    let targetZ = targetZone.centerZ;

    if (slot === "bottom") {
      // Anchor top edge of bottoms to the model's waist line so waistbands never drop behind/below the hips
      const waistTopY = bp.landmarks.waistY + bp.modelHeight * 0.015;
      targetY = waistTopY - (gH * sy) * 0.5;
    } else if (isCompactTop) {
      targetY = bp.landmarks.chestY;
    } else if (slot === "top") {
      const shoulderTopY = bp.landmarks.shoulderY + bp.modelHeight * 0.01;
      targetY = shoulderTopY - (gH * sy) * 0.5;
    }

    // Iterative surface-tightness refinement using actual body slices in the garment's final vertical span
    const finalYMin = targetY - (gH * sy) * 0.5;
    const finalYMax = targetY + (gH * sy) * 0.5;
    const bandStats = this._getBodyBandStats(finalYMin, finalYMax);

    if (bandStats && !useSleeveWidth) {
      const desiredW = Math.min(maxWAllowed, bandStats.width * (1 + clearance));
      const desiredD = Math.min(maxZone.depth, bandStats.depth * (1 + clearance));
      sx = Math.max(minValid, Math.min(maxWAllowed / gW, desiredW / gW));
      sz = Math.max(minValid, Math.min(maxZone.depth / gD, desiredD / gD));
      targetX = bandStats.centerX;
      targetZ = bandStats.centerZ;
    }

    // Secondary Z-balance & front/back tightness pass on torso garments
    if (!useSleeveWidth && bandStats && rawPts.length >= 12) {
      const coreYs = rawPts.map((p) => p.y - core.centerY);
      const localMinY = -gH * 0.45;
      const localMaxY = gH * 0.45;
      let gFrontMax = -Infinity;
      let gBackMin = Infinity;
      for (let i = 0; i < rawPts.length; i++) {
        if (coreYs[i] >= localMinY && coreYs[i] <= localMaxY) {
          const z = (rawPts[i].z - core.centerZ) * sz + targetZ;
          if (z > gFrontMax) gFrontMax = z;
          if (z < gBackMin) gBackMin = z;
        }
      }
      if (Number.isFinite(gFrontMax) && Number.isFinite(gBackMin)) {
        const garmentMidZ = (gFrontMax + gBackMin) * 0.5;
        targetZ += (bandStats.centerZ - garmentMidZ) * 0.85;
      }
    }

    return {
      scaleVec: new THREE.Vector3(sx, sy, sz),
      pos: new THREE.Vector3(targetX, targetY, targetZ),
      coreCenter: new THREE.Vector3(core.centerX, core.centerY, core.centerZ),
      zoneKey,
      clearancePct: Math.round(clearance * 100),
      fitDims: {
        width: Number((gW * sx).toFixed(3)),
        depth: Number((gD * sz).toFixed(3)),
        height: Number((gH * sy).toFixed(3))
      },
      maxDims: {
        width: Number(maxWAllowed.toFixed(3)),
        depth: Number(maxZone.depth.toFixed(3)),
        height: Number(maxZone.height.toFixed(3))
      }
    };
  }

  getModelFitSummary() {
    const bp = this.bodyProfile;
    if (!bp) return null;
    const t = bp.zones.top;
    const h = bp.zones.hips;
    return {
      source: bp.source,
      height: Number(bp.modelHeight.toFixed(2)),
      chestW: Number(bp.zones.chest.width.toFixed(2)),
      chestD: Number(bp.zones.chest.depth.toFixed(2)),
      waistW: Number(t.avgWidth.toFixed(2)),
      hipW: Number(h.width.toFixed(2)),
      hipD: Number(h.depth.toFixed(2))
    };
  }

  addBuiltInGarment(slot = "top") {
    if (!this.modelGroup) throw new Error("Wait for the base model to finish loading first.");
    const bp = this.bodyProfile || this._measureBodyProfile(this.modelGroup);
    const t = bp.zones.top;
    const h = bp.zones.hips;
    const b = bp.zones.bottom;
    const group = new THREE.Group();

    if (slot === "top") {
      const mat = new THREE.MeshBasicMaterial({ color: 0xf472b6, side: THREE.DoubleSide, toneMapped: false });
      const bodyW = t.width * 1.04;
      const topH = t.height * 0.94;
      const topD = t.depth * 1.04;

      const torso = new THREE.Mesh(new THREE.CylinderGeometry(bodyW * 0.46, bodyW * 0.49, topH, 28), mat);
      torso.scale.set(1.0, 1.0, topD / Math.max(0.01, bodyW));
      group.add(torso);

      const sleeveLen = Math.max(0.10, (t.sleeveWidth - bodyW) * 0.36);
      const sleeveRad = Math.max(0.042, topD * 0.34);
      const sleeveGeo = new THREE.CylinderGeometry(sleeveRad, sleeveRad * 0.90, sleeveLen, 18);
      const sleeveL = new THREE.Mesh(sleeveGeo, mat);
      sleeveL.rotation.z = Math.PI / 2;
      sleeveL.position.set(bodyW * 0.48 + sleeveLen * 0.38, topH * 0.32, 0);
      const sleeveR = sleeveL.clone();
      sleeveR.position.x = -sleeveL.position.x;
      group.add(sleeveL, sleeveR);

      group.position.set(t.centerX, t.centerY, t.centerZ);
    } else {
      const mat = new THREE.MeshBasicMaterial({ color: 0x334155, side: THREE.DoubleSide, toneMapped: false });
      const hipW = h.width * 1.04;
      const hipD = h.depth * 1.04;
      const waistY = bp.landmarks.waistY;

      const waist = new THREE.Mesh(new THREE.CylinderGeometry(hipW * 0.47, hipW * 0.50, Math.max(0.12, h.height * 0.78), 26), mat);
      waist.scale.set(1.0, 1.0, hipD / Math.max(0.01, hipW));
      waist.position.set(0, 0.25, 0);

      const legLen = Math.max(0.45, waistY - bp.modelMinY - bp.modelHeight * 0.14);
      const legGeo = new THREE.CylinderGeometry(hipW * 0.23, hipW * 0.16, legLen, 20);
      const legL = new THREE.Mesh(legGeo, mat);
      legL.position.set(hipW * 0.23, 0.25 - legLen * 0.5, 0.01);
      const legR = legL.clone();
      legR.position.x = -legL.position.x;

      group.add(waist, legL, legR);
      group.position.set(b.centerX, waistY - 0.25, b.centerZ);
    }

    const baseScaleVec = new THREE.Vector3(1, 1, 1);
    this.customOutfitRoot.add(group);
    const id = `outfit_${++this.customOutfitSeq}`;
    const entry = {
      id,
      name: slot === "top" ? "Built-in Top (Auto-Fit)" : "Built-in Pants (Auto-Fit)",
      ext: slot.toUpperCase(),
      slot,
      rawObject: group,
      obj: group,
      baseScale: 1.0,
      baseScaleVec,
      scale: 1.0,
      posX: group.position.x,
      posY: group.position.y,
      posZ: group.position.z,
      rotY: 0,
      visible: true,
      fitInfo: {
        zoneKey: slot === "top" ? "top" : "bottom",
        clearancePct: 4,
        fitDims: slot === "top"
          ? { width: Number((t.width * 1.04).toFixed(3)), depth: Number((t.depth * 1.04).toFixed(3)), height: Number((t.height * 0.94).toFixed(3)) }
          : { width: Number((h.width * 1.04).toFixed(3)), depth: Number((h.depth * 1.04).toFixed(3)), height: Number((b.height).toFixed(3)) }
      }
    };
    this.customOutfits.set(id, entry);
    if (slot === "top") this.setPartVisible("shirt", false);
    if (slot === "bottom") this.setPartVisible("shorts", false);
    return {
      id: entry.id, name: entry.name, ext: entry.ext, slot,
      scale: entry.scale, posX: entry.posX, posY: entry.posY, posZ: entry.posZ, rotY: entry.rotY,
      visible: true, fitInfo: entry.fitInfo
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
        ? /ao|^ao($|_)|shirt|top|hoodie|jacket|sweater|dress|vest|bra|corset|camisole/i
        : /quan|^quan($|_)|pant|short|skirt|jean|bottom|trouser|underwear|panty|brief/i;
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

    // Compute exact model-specific auto-fit transform (independent X/Y/Z scaling + core centering + max-size clamp)
    const fit = this._computeGarmentAutoFit(object, slot);

    const wrapper = new THREE.Group();
    object.position.sub(fit.coreCenter);
    wrapper.add(object);
    wrapper.scale.copy(fit.scaleVec);
    wrapper.position.copy(fit.pos);

    this.customOutfitRoot.add(wrapper);

    const avgScale = (fit.scaleVec.x + fit.scaleVec.y + fit.scaleVec.z) / 3;
    const id = `outfit_${++this.customOutfitSeq}`;
    const entry = {
      id,
      name: displayName,
      ext: ext.toUpperCase(),
      slot,
      rawObject: object,
      obj: wrapper,
      baseScale: avgScale,
      baseScaleVec: fit.scaleVec.clone(),
      scale: 1.0,
      posX: fit.pos.x,
      posY: fit.pos.y,
      posZ: fit.pos.z,
      rotY: 0,
      visible: true,
      fitInfo: {
        zoneKey: fit.zoneKey,
        clearancePct: fit.clearancePct,
        fitDims: fit.fitDims,
        maxDims: fit.maxDims
      }
    };
    this.customOutfits.set(id, entry);
    if (slot === "top") this.setPartVisible("shirt", false);
    if (slot === "bottom") this.setPartVisible("shorts", false);
    return {
      id: entry.id, name: entry.name, ext: entry.ext, slot,
      scale: entry.scale, posX: entry.posX, posY: entry.posY, posZ: entry.posZ, rotY: entry.rotY,
      visible: true, fitInfo: entry.fitInfo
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
    if (typeof scale === "number") {
      entry.scale = scale;
      const bv = entry.baseScaleVec || new THREE.Vector3(entry.baseScale, entry.baseScale, entry.baseScale);
      entry.obj.scale.set(bv.x * scale, bv.y * scale, bv.z * scale);
    }
    if (typeof posX === "number") { entry.posX = posX; entry.obj.position.x = posX; }
    if (typeof posY === "number") { entry.posY = posY; entry.obj.position.y = posY; }
    if (typeof posZ === "number") { entry.posZ = posZ; entry.obj.position.z = posZ; }
    if (typeof rotY === "number") { entry.rotY = rotY; entry.obj.rotation.y = rotY * (Math.PI / 180); }
  }

  autoFitOutfit(id) {
    const entry = this.customOutfits.get(id);
    if (!entry || !this.bodyProfile) return null;

    // Reset rawObject position briefly to measure clean unscaled bounds
    if (entry.rawObject && entry.rawObject !== entry.obj) {
      entry.obj.scale.set(1, 1, 1);
      entry.obj.position.set(0, 0, 0);
      entry.obj.rotation.set(0, 0, 0);
      entry.rawObject.position.set(0, 0, 0);
      entry.obj.updateMatrixWorld(true);

      const fit = this._computeGarmentAutoFit(entry.rawObject, entry.slot);
      entry.rawObject.position.sub(fit.coreCenter);
      entry.baseScaleVec = fit.scaleVec.clone();
      entry.baseScale = (fit.scaleVec.x + fit.scaleVec.y + fit.scaleVec.z) / 3;
      entry.scale = 1.0;
      entry.rotY = 0;
      entry.posX = fit.pos.x;
      entry.posY = fit.pos.y;
      entry.posZ = fit.pos.z;
      entry.fitInfo = {
        zoneKey: fit.zoneKey,
        clearancePct: fit.clearancePct,
        fitDims: fit.fitDims,
        maxDims: fit.maxDims
      };

      entry.obj.scale.copy(entry.baseScaleVec);
      entry.obj.position.set(entry.posX, entry.posY, entry.posZ);
      entry.obj.rotation.y = 0;
    } else {
      // Built-in procedural garment: re-center cleanly onto current model zone
      const bp = this.bodyProfile;
      const z = entry.slot === "top" ? bp.zones.top : bp.zones.bottom;
      entry.scale = 1.0;
      entry.rotY = 0;
      entry.posX = z.centerX;
      entry.posY = entry.slot === "top" ? z.centerY : bp.landmarks.waistY - 0.25;
      entry.posZ = z.centerZ;
      entry.obj.scale.set(1, 1, 1);
      entry.obj.position.set(entry.posX, entry.posY, entry.posZ);
      entry.obj.rotation.y = 0;
    }

    return {
      scale: entry.scale,
      posX: entry.posX,
      posY: entry.posY,
      posZ: entry.posZ,
      rotY: entry.rotY,
      fitInfo: entry.fitInfo
    };
  }

  autoFitAllOutfits() {
    const results = [];
    this.customOutfits.forEach((_entry, id) => {
      const updated = this.autoFitOutfit(id);
      if (updated) results.push({ id, ...updated });
    });
    return results;
  }

  // Backward-compatible alias
  autoFitOutfitToWaist(id) {
    return this.autoFitOutfit(id);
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
