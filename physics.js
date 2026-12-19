// Static GLB pivot-safe hair & accessory clearance controller.
// Keeps every mesh locked to its original skull/body position with ZERO side-to-side drift.
export const DEFAULT_PHYSICS = {
  enabled: false,
  stiffness: 16.0,
  damping: 6.0,
  wind: 0.0,
  bounce: 0.0,
  bodyClamp: 0.14
};

export class HairAndBodyPhysics {
  constructor(opts = {}) {
    this.config = { ...DEFAULT_PHYSICS, ...opts };
    this.parts = [];
  }

  setConfig(partial) {
    this.config = { ...this.config, ...partial };
  }

  registerParts(parts = []) {
    this.parts = parts;
  }

  update(_dt, _elapsed, modelGroup, hairOffset = { lift: 0.0, back: 0.08, side: 0.0 }) {
    if (!modelGroup || this.parts.length === 0) return;

    for (const part of this.parts) {
      const { obj, name, basePos, baseRot, kind } = part;
      let by = 0, bz = 0;
      if (kind === "hair") {
        by = Math.max(-0.02, Math.min(0.08, hairOffset.lift || 0));
        if (/hairback/i.test(name)) {
          bz = -Math.max(0.0, Math.min(0.22, hairOffset.back || 0));
        }
      }
      // Locked strictly to original orientation — no side-to-side floating or detaching!
      obj.position.set(basePos.x, basePos.y + by, basePos.z + bz);
      obj.rotation.copy(baseRot);
    }
  }
}
