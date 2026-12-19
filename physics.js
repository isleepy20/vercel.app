// Spring-damper physics controller for hair, wings, and body motion.
// Adds a torso-repulsion plane for HairBack & side locks so strands rest cleanly
// against/behind the body instead of dipping inside during bounces or spins.

export const DEFAULT_PHYSICS = {
  enabled: true,
  stiffness: 20.0,
  damping: 5.8,
  wind: 0.22,
  bounce: 1.0,
  bodyClamp: 0.16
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

  update(dt, elapsed, modelGroup, hairOffset = { lift: 0.08, back: 0.22, side: 0.08 }) {
    if (!modelGroup || this.springs.size === 0) return;

    const safeDt = Math.max(dt, 0.001);
    const vy = (modelGroup.position.y - this.prevBody.y) / safeDt;
    const vRotY = (modelGroup.rotation.y - this.prevBody.rotY) / safeDt;
    const vRotZ = (modelGroup.rotation.z - this.prevBody.rotZ) / safeDt;

    this.prevBody.y = modelGroup.position.y;
    this.prevBody.rotY = modelGroup.rotation.y;
    this.prevBody.rotZ = modelGroup.rotation.z;

    const { enabled, stiffness, damping, wind, bounce, bodyClamp } = this.config;

    for (const entry of this.springs.values()) {
      const { part, sx, sy, sz, rx, rz } = entry;
      const { obj, name, basePos, baseRot, kind } = part;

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
          baseDz = -hairOffset.back * 0.25;
        } else if (/hairside\.r/i.test(name)) {
          baseDx = -hairOffset.side;
          baseDz = -hairOffset.back * 0.25;
        }
      }

      if (!enabled) {
        obj.position.set(basePos.x + baseDx, basePos.y + baseDy, basePos.z + baseDz);
        obj.rotation.copy(baseRot);
        continue;
      }

      const phase = name.length * 0.73;
      const breeze = Math.sin(elapsed * 1.9 + phase) * 0.014 * wind;

      let targetX = -vRotY * 0.022 * bounce + breeze;
      let targetY = -vy * 0.028 * bounce;
      let targetZ = -Math.abs(vRotY) * 0.014 * bounce;
      let targetRx = 0;
      let targetRz = -vRotZ * 0.036 * bounce + breeze * 1.1;

      if (kind === "wing") {
        const flutter = Math.sin(elapsed * 3.1) * 0.025 + Math.abs(vy) * 0.14 * bounce;
        targetRz = flutter;
        targetRx = Math.sin(elapsed * 2.2) * 0.015;
      } else if (/hairback/i.test(name)) {
        // Slide strictly backward & flat along torso surface—never swing forward into the back
        targetZ = -Math.abs(vRotY) * 0.028 * bounce - Math.max(0, -vy) * 0.035 * bounce;
        targetRx = Math.max(0, vy * 0.04 * bounce);
        targetRz = -vRotZ * 0.05 * bounce + breeze * 1.4;
        targetX = -vRotY * 0.032 * bounce + breeze * 0.7;
      } else if (/hairside/i.test(name)) {
        // Push side hair gently outward so it slides over shoulders instead of cheeks/chest
        const sign = /\.l/i.test(name) ? 1 : -1;
        targetX = sign * Math.max(0, Math.abs(vRotY) * 0.02 * bounce + breeze * 0.45);
        targetRz = -vRotZ * 0.048 * bounce + breeze * 1.2;
      }

      const ox = sx.step(targetX, stiffness, damping, dt);
      const oy = sy.step(targetY, stiffness * 1.1, damping, dt);
      const oz = sz.step(targetZ, stiffness, damping, dt);
      const orx = rx.step(targetRx, stiffness * 0.9, damping, dt);
      const orz = rz.step(targetRz, stiffness, damping, dt);

      let finalX = basePos.x + baseDx + ox;
      let finalZ = basePos.z + baseDz + oz;
      let finalRx = baseRot.x + orx;

      // Hard torso collision-plane enforcement (keeps hair flat outside the body shell)
      if (/hairback/i.test(name)) {
        const backWall = basePos.z - Math.max(hairOffset.back, bodyClamp);
        if (finalZ > backWall) {
          finalZ = backWall;
          if (sz.vel > 0) sz.vel *= -0.15;
        }
        if (finalRx < 0) finalRx = 0;
      } else if (/hairside\.l/i.test(name)) {
        finalX = Math.max(finalX, basePos.x + hairOffset.side * 0.55);
      } else if (/hairside\.r/i.test(name)) {
        finalX = Math.min(finalX, basePos.x - hairOffset.side * 0.55);
      }

      obj.position.set(finalX, basePos.y + baseDy + oy, finalZ);
      obj.rotation.set(finalRx, baseRot.y, baseRot.z + orz);
    }
  }
}
