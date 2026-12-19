// Anchored spring-damper physics: hair stays attached to the skull (zero side-to-side drift!)
// and keys every sub-mesh by UUID so multi-primitive hair meshes never detach.
export const DEFAULT_PHYSICS = {
  enabled: true,
  stiffness: 16.0,
  damping: 5.5,
  wind: 0.25,
  bounce: 0.85,
  bodyClamp: 0.14
};

class Spring1D {
  constructor(v = 0) {
    this.value = v;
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
    this.prev = { y: 0, rotY: 0, rotZ: 0 };
  }

  setConfig(partial) {
    this.config = { ...this.config, ...partial };
  }

  registerParts(parts = []) {
    this.springs.clear();
    for (const part of parts) {
      // Key by UUID so multi-primitive meshes (HairBack_1, HairBack_2) stay locked together!
      this.springs.set(part.obj.uuid, {
        part,
        rx: new Spring1D(0),
        rz: new Spring1D(0)
      });
    }
  }

  update(dt, elapsed, modelGroup, hairOffset = { lift: 0.0, back: 0.08, side: 0.0 }) {
    if (!modelGroup || this.springs.size === 0) return;

    const safeDt = Math.max(dt, 0.001);
    const vy = (modelGroup.position.y - this.prev.y) / safeDt;
    const vRotZ = (modelGroup.rotation.z - this.prev.rotZ) / safeDt;
    this.prev.y = modelGroup.position.y;
    this.prev.rotY = modelGroup.rotation.y;
    this.prev.rotZ = modelGroup.rotation.z;

    const { enabled, stiffness, damping, wind, bounce } = this.config;

    for (const { part, rx, rz } of this.springs.values()) {
      const { obj, name, basePos, baseRot, kind } = part;

      // Hair root stays strictly anchored to skull (no floating/detaching side-to-side!)
      let by = 0, bz = 0;
      if (kind === "hair") {
        by = Math.max(-0.02, Math.min(0.08, hairOffset.lift || 0));
        if (/hairback/i.test(name)) {
          bz = -Math.max(0.0, Math.min(0.22, hairOffset.back || 0));
        }
      }

      obj.position.set(basePos.x, basePos.y + by, basePos.z + bz);

      if (!enabled) {
        obj.rotation.copy(baseRot);
        continue;
      }

      let trx = 0;
      let trz = 0;

      if (kind === "wing") {
        trz = Math.sin(elapsed * 2.8) * 0.03 * (0.3 + wind) + Math.abs(vy) * 0.12 * bounce;
        trx = Math.sin(elapsed * 1.8) * 0.015;
      } else if (/hairback/i.test(name)) {
        // Gentle vertical breathing flare backward away from the back — never clips forward into skin
        const breath = Math.sin(elapsed * 1.8) * 0.006 * wind;
        trx = Math.max(0, 0.008 * wind + Math.abs(vy) * 0.045 * bounce + breath);
        trz = Math.max(-0.025, Math.min(0.025, -vRotZ * 0.04 * bounce));
      } else {
        // Front/side hair stays tightly locked with only micro movement
        trz = Math.max(-0.012, Math.min(0.012, -vRotZ * 0.02 * bounce));
      }

      const orx = rx.step(trx, stiffness, damping, dt);
      const orz = rz.step(trz, stiffness, damping, dt);

      obj.rotation.set(
        baseRot.x + (/hairback/i.test(name) ? Math.max(0, orx) : orx),
        baseRot.y,
        baseRot.z + orz
      );
    }
  }
}
