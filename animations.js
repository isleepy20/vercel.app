// Calm, talking-only VTuber animation controller.
// Never spins randomly when idle; only animates while actively speaking or reacting.

export const GESTURE_LIST = [
  { id: "relax",   label: "Relax" },
  { id: "wave",    label: "Wave" },
  { id: "nod",     label: "Nod" },
  { id: "shake",   label: "Head Shake" },
  { id: "tilt",    label: "Curious Tilt" },
  { id: "bounce",  label: "Happy Bounce" },
  { id: "excited", label: "Excited Hop" },
  { id: "think",   label: "Thinking" },
  { id: "shrug",   label: "Shrug" },
  { id: "shy",     label: "Shy" },
  { id: "sway",    label: "Sway" },
  { id: "spin",    label: "Spin" }
];

export function detectGestureFromText(text = "") {
  const s = text.toLowerCase();
  if (/\b(spin|turn around|twirl|360)\b/.test(s)) return "spin";
  if (/\b(hi|hey|hello|yo|sup|bye|goodbye)\b/.test(s)) return "wave";
  if (/\b(haha|lol|funny|yay|awesome|love it|nice|cool)\b/.test(s)) return "bounce";
  if (/\b(whoa|omg|no way|seriously|shocked)\b/.test(s)) return "excited";
  if (/\b(cute|pretty|sweet|blush|adore)\b/.test(s)) return "shy";
  if (/\b(think|wonder|why|how does|explain)\b/.test(s)) return "think";
  if (/\b(idk|dunno|whatever|meh)\b/.test(s)) return "shrug";
  if (/\b(no\b|nope|nah|wrong|disagree|stop)\b/.test(s)) return "shake";
  if (/\b(yes|yeah|yep|agree|true|right|okay|ok)\b/.test(s)) return "nod";
  if (/\?/.test(s)) return "tilt";
  return null;
}

export function gestureFromMood(mood = "calm") {
  const map = {
    happy: "bounce",
    playful: "tilt",
    curious: "tilt",
    thinking: "think",
    surprised: "excited",
    shy: "shy",
    calm: "relax"
  };
  return map[mood] || "relax";
}

function lerp(a, b, t) {
  return a + (b - a) * Math.min(1, Math.max(0, t));
}

export class AnimationController {
  constructor() {
    this.activeGesture = "relax";
    this.gestureTime = 0;
    this.gestureDuration = 2.4;
    this.mood = "calm";
    this.lastPos = { y: 0, z: 0 };
    this.lastRot = { x: 0, y: 0, z: 0 };
  }

  setMood(mood) {
    this.mood = mood || "calm";
  }

  trigger(gestureId, durationSec = 2.4) {
    const valid = GESTURE_LIST.some((g) => g.id === gestureId);
    this.activeGesture = valid ? gestureId : "relax";
    this.gestureTime = 0;
    this.gestureDuration = durationSec;
  }

  update(dt, elapsed, energy, { modelGroup, vrm, motionEnabled }) {
    this.gestureTime += dt;

    if (this.activeGesture !== "relax" && this.gestureTime >= this.gestureDuration) {
      this.activeGesture = "relax";
      this.gestureTime = 0;
    }

    if (!motionEnabled) return;

    const isTalking = energy > 0.04;
    // Block spin completely unless actively talking
    if (this.activeGesture === "spin" && !isTalking) {
      this.activeGesture = "relax";
    }

    const p = this.gestureDuration > 0 ? Math.min(1, this.gestureTime / this.gestureDuration) : 1;
    const env = this.activeGesture === "relax" ? 1 : Math.sin(p * Math.PI);
    const gt = this.gestureTime;

    // Very calm breathing idle when silent; lively only when speaking
    let ty = Math.sin(elapsed * 1.4) * 0.005 + energy * 0.018;
    let tz = 0;
    let rx = Math.sin(elapsed * 1.1) * 0.004;
    let ry = isTalking ? Math.sin(elapsed * 3.0) * energy * 0.025 : 0;
    let rz = 0;

    switch (this.activeGesture) {
      case "wave":
        rz += Math.sin(gt * 6.5) * 0.032 * env;
        ry += Math.sin(gt * 3.4) * 0.045 * env;
        ty += Math.abs(Math.sin(gt * 3.4)) * 0.01 * env;
        break;
      case "nod":
        rx += Math.sin(gt * 8.5) * 0.045 * env;
        ty += Math.sin(gt * 8.5) * 0.01 * env;
        break;
      case "shake":
        ry += Math.sin(gt * 9.5) * 0.09 * env;
        break;
      case "tilt":
        rz += 0.06 * env;
        break;
      case "bounce":
        ty += Math.abs(Math.sin(gt * 7.5)) * 0.038 * env;
        rz += Math.sin(gt * 3.7) * 0.022 * env;
        break;
      case "excited":
        ty += Math.abs(Math.sin(gt * 9.2)) * 0.055 * env;
        rx -= 0.03 * env;
        break;
      case "think":
        rz -= 0.045 * env;
        ry -= 0.05 * env;
        break;
      case "shrug":
        ty += 0.02 * env;
        rz += Math.sin(gt * 4.5) * 0.022 * env;
        break;
      case "shy":
        ry += Math.sin(gt * 2.4) * 0.06 * env;
        rz += 0.04 * env;
        break;
      case "sway":
        ry += Math.sin(gt * 2.4) * 0.1 * env;
        rz += Math.sin(gt * 2.4) * 0.03 * env;
        break;
      case "spin":
        // Only runs while talking (guarded above)
        ry += p * Math.PI * 2;
        ty += Math.sin(p * Math.PI) * 0.025;
        break;
      default:
        break;
    }

    const blend = Math.min(1, dt * 7);
    this.lastPos.y = lerp(this.lastPos.y, ty, blend);
    this.lastPos.z = lerp(this.lastPos.z, tz, blend);
    this.lastRot.x = lerp(this.lastRot.x, rx, blend);
    this.lastRot.y = lerp(this.lastRot.y, ry, blend);
    this.lastRot.z = lerp(this.lastRot.z, rz, blend);

    if (modelGroup) {
      modelGroup.position.y = this.lastPos.y;
      modelGroup.position.z = this.lastPos.z;
      modelGroup.rotation.x = this.lastRot.x;
      modelGroup.rotation.y = this.lastRot.y;
      modelGroup.rotation.z = this.lastRot.z;
    }

    if (vrm?.humanoid) {
      this._applyVrmBones(vrm.humanoid, elapsed, gt, env, energy, blend);
    }
  }

  _applyVrmBones(humanoid, elapsed, gt, env, energy, blend) {
    const head = humanoid.getNormalizedBoneNode("head");
    const spine = humanoid.getNormalizedBoneNode("spine");
    const lUpper = humanoid.getNormalizedBoneNode("leftUpperArm");
    const rUpper = humanoid.getNormalizedBoneNode("rightUpperArm");
    const lLower = humanoid.getNormalizedBoneNode("leftLowerArm");
    const rLower = humanoid.getNormalizedBoneNode("rightLowerArm");

    let hx = Math.sin(elapsed * 5.0) * energy * 0.04;
    let hy = 0;
    let hz = 0;
    let sx = Math.sin(elapsed * 1.4) * 0.01;
    let luZ = -1.18 + Math.sin(elapsed * 2.0) * energy * 0.06;
    let ruZ = 1.18 - Math.sin(elapsed * 2.0) * energy * 0.06;
    let llZ = -0.14;
    let rlZ = 0.14;

    if (this.activeGesture === "wave") {
      ruZ = lerp(ruZ, -0.35 + Math.sin(gt * 8.0) * 0.22, env);
      rlZ = lerp(rlZ, -0.5 + Math.sin(gt * 8.0) * 0.3, env);
    } else if (this.activeGesture === "nod") {
      hx += Math.sin(gt * 9.0) * 0.18 * env;
    } else if (this.activeGesture === "shake") {
      hy += Math.sin(gt * 10.5) * 0.22 * env;
    } else if (this.activeGesture === "tilt") {
      hz += 0.18 * env;
    }

    if (head) {
      head.rotation.x = lerp(head.rotation.x, hx, blend);
      head.rotation.y = lerp(head.rotation.y, hy, blend);
      head.rotation.z = lerp(head.rotation.z, hz, blend);
    }
    if (spine) spine.rotation.x = lerp(spine.rotation.x, sx, blend);
    if (lUpper) lUpper.rotation.z = lerp(lUpper.rotation.z, luZ, blend);
    if (rUpper) rUpper.rotation.z = lerp(rUpper.rotation.z, ruZ, blend);
    if (lLower) lLower.rotation.z = lerp(lLower.rotation.z, llZ, blend);
    if (rLower) rLower.rotation.z = lerp(rLower.rotation.z, rlZ, blend);
  }
}

// Talking-only gesture picker (never randomly spins during calm/idle!)
export function pickTalkGesture(mood = "calm") {
  const pools = {
    happy: ["bounce", "wave", "nod", "tilt"],
    playful: ["tilt", "bounce", "shrug", "sway"],
    curious: ["tilt", "think", "nod"],
    thinking: ["think", "tilt", "nod"],
    surprised: ["excited", "bounce", "shake"],
    shy: ["shy", "tilt"],
    calm: ["nod", "tilt", "relax"]
  };
  const pool = pools[mood] || pools.calm;
  return pool[Math.floor(Math.random() * pool.length)];
}
