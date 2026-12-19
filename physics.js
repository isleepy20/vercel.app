// Visibly smooth spring-damper physics for hair & wings with strict back-body clearance.
export const DEFAULT_PHYSICS = {
  enabled: true,
  stiffness: 14.0,
  damping: 3.8,
  wind: 0.55,
  bounce: 1.75,
  bodyClamp: 0.24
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

  update(dt, elapsed, modelGroup, hairOffset = { lift: 0.08, back: 0.28, side: 0.08 }) {
    if (!modelGroup || this.springs.size === 0) return;

    const safeDt = Math.max(dt, 0.001);
    const vy = (modelGroup.position.y - this.prev.y) / safeDt;
    const vRotY = (modelGroup.rotation.y - this.prev.rotY) / safeDt;
    const vRotZ = (modelGroup.rotation.z - this.prev.rotZ) / safeDt;
    this.prev.y = modelGroup.position.y;
    this.prev.rotY = modelGroup.rotation.y;
    this.prev.rotZ = modelGroup.rotation.z;

    const { enabled, stiffness, damping, wind, bounce, bodyClamp } = this.config;

    for (const { part, sx, sy, sz, rx, rz } of this.springs.values()) {
      const { obj, name, basePos, baseRot, kind } = part;

      let bx = 0, by = 0, bz = 0;
      if (kind === "hair") {
        by = hairOffset.lift;
        if (/hairback/i.test(name)) bz = -hairOffset.back;
        else if (/hairbang|hairfront|hairmiddle/i.test(name)) bz = hairOffset.side * 0.45;
        else if (/hairside\.l/i.test(name)) { bx = hairOffset.side; bz = -hairOffset.back * 0.25; }
        else if (/hairside\.r/i.test(name)) { bx = -hairOffset.side; bz = -hairOffset.back * 0.25; }
      }

      if (!enabled) {
        obj.position.set(basePos.x + bx, basePos.y + by, basePos.z + bz);
        obj.rotation.copy(baseRot);
        continue;
      }

      const phase = name.length * 0.85;
      const sway = Math.sin(elapsed * 2.1 + phase) * 0.032 * wind;
      const wave = Math.sin(elapsed * 3.3 + phase * 1.4) * 0.016 * wind;

      let tx = -vRotY * 0.035 * bounce + sway;
      let ty = -vy * 0.048 * bounce + wave * 0.6;
      let tz = -Math.abs(vRotY) * 0.025 * bounce;
      let trx = 0;
      let trz = -vRotZ * 0.065 * bounce + sway * 1.6;

      if (kind === "wing") {
        trz = Math.sin(elapsed * 3.6) * 0.055 * (0.5 + wind) + Math.abs(vy) * 0.22 * bounce;
        trx = Math.sin(elapsed * 2.2) * 0.028;
      } else if (/hairback/i.test(name)) {
        // Back hair visibly bounces & sways behind torso without ever crossing forward into skin
        tz = -Math.abs(vRotY) * 0.045 * bounce - Math.max(0, -vy) * 0.055 * bounce - Math.abs(wave);
        trx = Math.max(0.015 * wind, Math.abs(vy) * 0.07 * bounce);
        trz = -vRotZ * 0.08 * bounce + sway * 1.8;
        tx = -vRotY * 0.055 * bounce + sway * 1.1;
      } else if (/hairside/i.test(name)) {
        const sign = /\.l/i.test(name) ? 1 : -1;
        tx = sign * Math.max(0, Math.abs(vRotY) * 0.032 * bounce + Math.abs(sway) * 0.7);
        trz = -vRotZ * 0.075 * bounce + sway * 1.6;
      }

      const ox = sx.step(tx, stiffness, damping, dt);
      const oy = sy.step(ty, stiffness * 1.05, damping, dt);
      const oz = sz.step(tz, stiffness, damping, dt);
      const orx = rx.step(trx, stiffness * 0.9, damping, dt);
      const orz = rz.step(trz, stiffness, damping, dt);

      let finalX = basePos.x + bx + ox;
      let finalZ = basePos.z + bz + oz;
      let finalRx = baseRot.x + orx;

      if (/hairback/i.test(name)) {
        const wall = basePos.z - Math.max(hairOffset.back, bodyClamp);
        if (finalZ > wall) { finalZ = wall; if (sz.vel > 0) sz.vel *= -0.2; }
        if (finalRx < 0) finalRx = 0;
      } else if (/hairside\.l/i.test(name)) {
        finalX = Math.max(finalX, basePos.x + hairOffset.side * 0.55);
      } else if (/hairside\.r/i.test(name)) {
        finalX = Math.min(finalX, basePos.x - hairOffset.side * 0.55);
      }

      obj.position.set(finalX, basePos.y + by + oy, finalZ);
      obj.rotation.set(finalRx, baseRot.y, baseRot.z + orz);
    }
  }
}
