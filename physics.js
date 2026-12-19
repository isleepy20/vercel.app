// Dedicated spring-damper physics controller for hair, wings, and body motion.
// Gives real velocity-based sway, bounce, and gentle wind to Bijou's separated
// hair meshes (HairBack, HairBang, HairFront, HairMiddle, HairSide.L, hairSide.R)
// and wings—plus clamps back hair so it stays clear of the body/torso.

export const DEFAULT_PHYSICS = {
  enabled: true,
  stiffness: 18.0,   // higher = snappier spring return
  damping: 5.2,      // higher = settles faster with less wobble
  wind: 0.25,        // subtle ambient breeze
  bounce: 1.0,       // reaction strength to head/body movement
  bodyClamp: 0.08    // min Z clearance behind torso for back hair
};

class Spring1D {
  constructor(value = 0) {
    this.value = value;
    this.vel = 0;
  }
  step(target, stiffness, damping, dt) {
    const force = (target - this.value) * stiffness;
    this.vel += (force - this.vel * damping) * dt;
    this.value += this.vel * dt;
    return this.value;
  }
}

export class HairAndBodyPhysics {
  constructor(opts = {}) {
    this.config = { ...DEFAULT_PHYSICS, ...opts };
    this.springs = new Map();
    this.prevBody = { y: 0, rotY: 0, rotZ: 0 };
    this.velBody = { y: 0, rotY: 0, rotZ: 0 };
  }

  setConfig(partial) {
    this.config = { ...this.config, ...partial };
  }

  registerParts(parts = []) {
    this.springs.clear();
    for (const part of parts) {
      this.springs.set(part.name, {
        part,
        sx: new Spring1D(0),
        sy: new Spring1D(0),
        sz: new Spring1D(0),
        rx: new Spring1D(0),
        rz: new Spring1D(0)
      });
    }
  }

  update(dt, elapsed, modelGroup, hairOffset = { lift: 0.08, back: 0.14, side: 0.06 }) {
    if (!modelGroup || this.springs.size === 0) return;

    // Estimate instantaneous body velocity so hair lags and swings naturally
    const safeDt = Math.max(dt, 0.001);
    const vy = (modelGroup.position.y - this.prevBody.y) / safeDt;
    const vRotY = (modelGroup.rotation.y - this.prevBody.rotY) / safeDt;
    const vRotZ = (modelGroup.rotation.z - this.prevBody.rotZ) / safeDt;

    this.prevBody.y = modelGroup.position.y;
    this.prevBody.rotY = modelGroup.rotation.y;
    this.prevBody.rotZ = modelGroup.rotation.z;

    this.velBody.y = vy;
    this.velBody.rotY = vRotY;
    this.velBody.rotZ = vRotZ;

    const { enabled, stiffness, damping, wind, bounce, bodyClamp } = this.config;

    for (const entry of this.springs.values()) {
      const { part, sx, sy, sz, rx, rz } = entry;
      const { obj, name, basePos, baseRot, kind } = part;

      // Base static offset (keeps hair off skull/body)
      let baseDx = 0;
      let baseDy = 0;
      let baseDz = 0;

      if (kind === "hair") {
        baseDy = hairOffset.lift;
        if (/hairback/i.test(name)) {
          baseDz = -hairOffset.back;
        } else if (/hairbang|hairfront|hairmiddle/i.test(name)) {
          baseDz = hairOffset.side * 0.45;
        } else if (/hairside\.l/i.test(name)) {
          baseDx = hairOffset.side;
          baseDz = -hairOffset.back * 0.2;
        } else if (/hairside\.r/i.test(name)) {
          baseDx = -hairOffset.side;
          baseDz = -hairOffset.back * 0.2;
        }
      }

      if (!enabled) {
        obj.position.set(basePos.x + baseDx, basePos.y + baseDy, basePos.z + baseDz);
        obj.rotation.copy(baseRot);
        continue;
      }

      // Compute natural spring target driven by velocity + subtle breeze
      const phase = name.length * 0.73;
      const breeze = Math.sin(elapsed * 1.9 + phase) * 0.018 * wind;

      let targetX = -vRotY * 0.025 * bounce + breeze;
      let targetY = -vy * 0.032 * bounce;
      let targetZ = -Math.abs(vRotY) * 0.012 * bounce + breeze * 0.4;
      let targetRx = 0;
      let targetRz = -vRotZ * 0.04 * bounce + breeze * 1.2;

      if (kind === "wing") {
        // Gentle wing flutter scaled by movement
        const flutter = Math.sin(elapsed * 3.1) * 0.025 + Math.abs(vy) * 0.14 * bounce;
        targetRz = flutter;
        targetRx = Math.sin(elapsed * 2.2) * 0.015;
      } else if (/hairback/i.test(name)) {
        // Back hair lags backward & resists moving forward into torso
        targetZ = Math.min(-0.005, -Math.abs(vRotY) * 0.028 * bounce - Math.max(0, -vy) * 0.03 * bounce);
        targetRz = -vRotZ * 0.06 * bounce + breeze * 1.6;
        targetX = -vRotY * 0.04 * bounce + breeze * 0.8;
      } else if (/hairside/i.test(name)) {
        // Side locks swing outward slightly more than inward to avoid cheek clipping
        const sign = /\.l/i.test(name) ? 1 : -1;
        targetX = Math.max(-0.01, sign * (Math.abs(vRotY) * 0.018 * bounce + breeze * 0.5));
        targetRz = -vRotZ * 0.055 * bounce + breeze * 1.3;
      }

      const ox = sx.step(targetX, stiffness, damping, dt);
      const oy = sy.step(targetY, stiffness * 1.1, damping, dt);
      const oz = sz.step(targetZ, stiffness, damping, dt);
      const orx = rx.step(targetRx, stiffness * 0.9, damping, dt);
      const orz = rz.step(targetRz, stiffness, damping, dt);

      let finalZ = basePos.z + baseDz + oz;
      // Hard clamp so HairBack never swings forward into the body/torso
      if (/hairback/i.test(name)) {
        finalZ = Math.min(finalZ, basePos.z - Math.max(0, hairOffset.back * 0.5, bodyClamp * 0.25));
      }

      obj.position.set(
        basePos.x + baseDx + ox,
        basePos.y + baseDy + oy,
        finalZ
      );
      obj.rotation.set(baseRot.x + orx, baseRot.y, baseRot.z + orz);
    }
  }
}
