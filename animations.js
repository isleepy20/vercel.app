// Dedicated VTuber animation & gesture controller.
// Works on BOTH static .GLB models (expressive whole-body/head choreography)
// and rigged .VRM models (full humanoid bones: arms, forearms, spine, head, neck).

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
  { id: "sway",    label: "Free Sway" },
  { id: "spin",    label: "360 Spin" }
];

// Keyword detector to trigger natural listener reactions immediately from user text
export function detectGestureFromText(text = "") {
  const s = text.toLowerCase();
  if (/\b(hi|hey|hello|yo|sup|good morning|welcome|bye|goodbye|see ya)\b/.test(s)) return "wave";
  if (/\b(haha|lol|lmao|funny|joke|hilarious|yay|awesome|love it|nice|cool|gg)\b/.test(s)) return "bounce";
  if (/\b(spin|turn around|twirl|360|dance)\b/.test(s)) return "spin";
  if (/\b(whoa|wait what|omg|no way|seriously|really\?|what!|shocked|insane)\b/.test(s)) return "excited";
  if (/\b(cute|pretty|sweet|compliment|blush|crush|flirt|adore|bestie)\b/.test(s)) return "shy";
  if (/\b(think|wonder|maybe|probably|why|how does|explain|meaning|opinion)\b/.test(s)) return "think";
  if (/\b(idk|dunno|whatever|maybe not|guess so|meh|shrug)\b/.test(s)) return "shrug";
  if (/\b(no\b|nope|nah|wrong|disagree|never|bad idea|stop)\b/.test(s)) return "shake";
  if (/\b(yes|yeah|yep|agree|true|right|totally|exactly|okay|ok|got it)\b/.test(s)) return "nod";
  if (/\?/.test(s)) return "tilt";
  return null;
}

// Fallback gesture mapped from AI reply mood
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
    this.gestureDuration = 2.6;
    this.mood = "calm";
    this.speakingEnergy = 0;
    this.lastPos = { y: 0, z: 0 };
    this.lastRot = { x: 0, y: 0, z: 0 };
  }

  setMood(mood) {
    this.mood = mood || "calm";
  }

  trigger(gestureId, durationSec = 2.6) {
    const valid = GESTURE_LIST.some((g) => g.id === gestureId);
    this.activeGesture = valid ? gestureId : "relax";
    this.gestureTime = 0;
    this.gestureDuration = durationSec;
  }

  update(dt, elapsed, energy, { modelGroup, vrm, motionEnabled }) {
    this.speakingEnergy = energy;
    this.gestureTime += dt;

    // Auto-return to relaxed idle when a one-shot gesture finishes
    if (this.activeGesture !== "relax" && this.gestureTime >= this.gestureDuration) {
      this.activeGesture = "relax";
      this.gestureTime = 0;
    }

    if (!motionEnabled) return;

    const p = this.gestureDuration > 0 ? Math.min(1, this.gestureTime / this.gestureDuration) : 1;
    // Smooth bell envelope so gestures ease in and out organically
    const env = this.activeGesture === "relax" ? 1 : Math.sin(p * Math.PI);
    const gt = this.gestureTime;

    // Target transform for whole model (works great on static GLB + complements VRM)
    let ty = Math.sin(elapsed * 1.7) * 0.011 + energy * 0.025;
    let tz = 0;
    let rx = Math.sin(elapsed * 1.2) * 0.01;
    let ry = Math.sin(elapsed * 0.55) * 0.038 + Math.sin(elapsed * 3.8) * energy * 0.032;
    let rz = Math.sin(elapsed * 0.85) * 0.012;

    switch (this.activeGesture) {
      case "wave":
        rz += Math.sin(gt * 7.5) * 0.048 * env;
        ry += Math.sin(gt * 3.8) * 0.07 * env;
        ty += Math.abs(Math.sin(gt * 3.8)) * 0.016 * env;
        break;
      case "nod":
        rx += Math.sin(gt * 9.5) * 0.065 * env;
        ty += Math.sin(gt * 9.5) * 0.018 * env;
        break;
      case "shake":
        ry += Math.sin(gt * 11.0) * 0.14 * env;
        break;
      case "tilt":
        rz += 0.085 * env;
        tz += 0.04 * env;
        break;
      case "bounce":
        ty += Math.abs(Math.sin(gt * 8.2)) * 0.055 * env;
        rz += Math.sin(gt * 4.1) * 0.035 * env;
        break;
      case "excited":
        ty += Math.abs(Math.sin(gt * 10.5)) * 0.082 * env;
        rx -= 0.045 * env;
        tz += 0.055 * env;
        break;
      case "think":
        rz -= 0.065 * env;
        ry -= 0.09 * env;
        rx -= 0.03 * env;
        break;
      case "shrug":
        ty += 0.03 * env;
        rz += Math.sin(gt * 5.0) * 0.032 * env;
        break;
      case "shy":
        ry += Math.sin(gt * 2.5) * 0.09 * env;
        rz += 0.06 * env;
        rx += 0.04 * env;
        tz -= 0.03 * env;
        break;
      case "sway":
        ry += Math.sin(gt * 2.8) * 0.24 * env;
        rz += Math.sin(gt * 2.8) * 0.06 * env;
        ty += Math.abs(Math.sin(gt * 2.8)) * 0.03 * env;
        break;
      case "spin":
        ry += p * Math.PI * 2;
        ty += Math.sin(p * Math.PI) * 0.04;
        break;
      default:
        break;
    }

    const blend = Math.min(1, dt * 8);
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

    // Full humanoid bone animation when a rigged .VRM avatar is loaded
    if (vrm?.humanoid) {
      this._applyVrmBones(vrm.humanoid, elapsed, gt, env, energy, blend);
    }
  }

  _applyVrmBones(humanoid, elapsed, gt, env, energy, blend) {
    const head = humanoid.getNormalizedBoneNode("head");
    const neck = humanoid.getNormalizedBoneNode("neck");
    const spine = humanoid.getNormalizedBoneNode("spine");
    const lUpper = humanoid.getNormalizedBoneNode("leftUpperArm");
    const rUpper = humanoid.getNormalizedBoneNode("rightUpperArm");
    const lLower = humanoid.getNormalizedBoneNode("leftLowerArm");
    const rLower = humanoid.getNormalizedBoneNode("rightLowerArm");

    // Relaxed neutral baseline
    let hx = Math.sin(elapsed * 5.8) * energy * 0.05;
    let hy = Math.sin(elapsed * 0.65) * 0.04;
    let hz = Math.sin(elapsed * 0.9) * 0.025;
    let sx = Math.sin(elapsed * 1.6) * 0.018;

    let luZ = -1.18 + Math.sin(elapsed * 2.2) * energy * 0.08;
    let ruZ = 1.18 - Math.sin(elapsed * 2.2 + 0.5) * energy * 0.08;
    let luX = 0;
    let ruX = 0;
    let llZ = -0.14;
    let rlZ = 0.14;

    switch (this.activeGesture) {
      case "wave":
        ruZ = lerp(ruZ, -0.35 + Math.sin(gt * 9.0) * 0.25, env);
        ruX = lerp(ruX, -0.3, env);
        rlZ = lerp(rlZ, -0.5 + Math.sin(gt * 9.0) * 0.35, env);
        hz += 0.08 * env;
        break;
      case "nod":
        hx += Math.sin(gt * 9.5) * 0.22 * env;
        break;
      case "shake":
        hy += Math.sin(gt * 11.5) * 0.3 * env;
        break;
      case "tilt":
        hz += 0.22 * env;
        if (neck) neck.rotation.z = lerp(neck.rotation.z, 0.08 * env, blend);
        break;
      case "bounce":
      case "excited":
        luZ = lerp(luZ, -0.65 + Math.sin(gt * 8.0) * 0.18, env);
        ruZ = lerp(ruZ, 0.65 - Math.sin(gt * 8.0) * 0.18, env);
        llZ = lerp(llZ, -0.55, env);
        rlZ = lerp(rlZ, 0.55, env);
        sx -= 0.06 * env;
        break;
      case "think":
        ruZ = lerp(ruZ, 0.45, env);
        ruX = lerp(ruX, -0.75, env);
        rlZ = lerp(rlZ, 1.35, env);
        hz -= 0.16 * env;
        hy -= 0.14 * env;
        break;
      case "shrug":
        luZ = lerp(luZ, -0.82, env);
        ruZ = lerp(ruZ, 0.82, env);
        llZ = lerp(llZ, -0.78, env);
        rlZ = lerp(rlZ, 0.78, env);
        hz += 0.1 * env;
        break;
      case "shy":
        luZ = lerp(luZ, -1.02, env);
        ruZ = lerp(ruZ, 1.02, env);
        hx += 0.12 * env;
        hy += Math.sin(gt * 2.5) * 0.12 * env;
        break;
      default:
        break;
    }

    if (head) {
      head.rotation.x = lerp(head.rotation.x, hx, blend);
      head.rotation.y = lerp(head.rotation.y, hy, blend);
      head.rotation.z = lerp(head.rotation.z, hz, blend);
    }
    if (spine) spine.rotation.x = lerp(spine.rotation.x, sx, blend);
    if (lUpper) {
      lUpper.rotation.z = lerp(lUpper.rotation.z, luZ, blend);
      lUpper.rotation.x = lerp(lUpper.rotation.x, luX, blend);
    }
    if (rUpper) {
      rUpper.rotation.z = lerp(rUpper.rotation.z, ruZ, blend);
      rUpper.rotation.x = lerp(rUpper.rotation.x, ruX, blend);
    }
    if (lLower) lLower.rotation.z = lerp(lLower.rotation.z, llZ, blend);
    if (rLower) rLower.rotation.z = lerp(rLower.rotation.z, rlZ, blend);
  }
}

export function pickTalkGesture(mood = "calm") {
  const pools = {
    happy: ["bounce", "wave", "sway", "spin", "nod"],
    playful: ["sway", "tilt", "spin", "bounce", "shrug"],
    curious: ["tilt", "think", "nod", "sway"],
    thinking: ["think", "tilt", "nod"],
    surprised: ["excited", "bounce", "shake"],
    shy: ["shy", "tilt", "sway"],
    calm: ["nod", "sway", "tilt", "relax"]
  };
  const pool = pools[mood] || pools.calm;
  return pool[Math.floor(Math.random() * pool.length)];
}
