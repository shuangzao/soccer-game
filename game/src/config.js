// Riverside Cup — all tuning constants in one place.
// Units are pitch units (the pitch is 1040 x 660); speeds are units/second;
// times are real seconds. 3 real minutes = 90 game minutes.

export const CFG = {
  pitchW: 1040,
  pitchH: 660,
  goalHalf: 85, // half the goal-mouth width (mouth = 170)
  goalDepth: 42,
  postR: 7,
  ballR: 9,
  playerR: 15,

  matchSeconds: 180, // 3 real minutes
  halfSeconds: 90,
  halftimePause: 4, // real seconds the half-time overlay shows
  goalCelebrate: 2.6, // real seconds the GOAL! banner shows
  kickoffFreeze: 0.7, // real seconds teams hold formation after a kickoff

  runSpeed: 218,
  sprintSpeed: 288,
  carrySpeedMul: 0.88,
  accel: 1500,
  friction: 0.55, // player velocity damping per second when no input
  ballFriction: 0.62, // ball velocity damping per second
  ballMaxSpeed: 980,

  staminaMax: 100,
  staminaDrain: 26, // per second while sprinting
  staminaRegen: 15, // per second while not sprinting
  staminaMinSprint: 12, // need at least this much to start a sprint

  dribbleDist: 21, // ball sits this far ahead of its carrier
  trapRange: 27, // loose ball is trapped by the nearest player inside this
  trapBallSpeed: 300, // ball faster than this cannot be trapped
  carrierStagger: 0.35, // seconds a tackled carrier cannot re-trap the ball

  tackleRange: 30,
  tackleCooldown: 1.8,
  tackleSuccess: 0.58,
  tacklePopSpeed: 215, // loose ball speed after a successful tackle
  tackleStumble: 0.45, // seconds a failed tackler is slowed

  passSpeed: 540,
  passLead: 0.35, // seconds of the receiver's motion the pass leads by
  shootChargeTime: 0.85, // seconds holding Space to reach full power
  shootMinPower: 470,
  shootMaxPower: 920,
  shootWobble: 20, // aim wobble in pitch units at the goal line

  gkDiveSpeed: 400,
  gkDiveTime: 0.45,
  gkCatchRange: 30,
  gkClearDelay: 0.55, // seconds the GK holds the ball before clearing

  aiThink: 0.15, // seconds between AI re-evaluations per player
  aiShootRange: 305, // AI shoots inside this distance to the goal
  aiPassPressure: 42, // AI passes when an opponent is this close

  crowdCount: 260,
};
