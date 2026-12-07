// Meadow Cup — pitch, teams and tuning. One place for every number the
// simulation and the renderer share, so a balance change is one edit here.

export const VIEW_W = 1280;
export const VIEW_H = 800;

// Logical pitch, in the units the simulation runs in. The renderer maps
// this onto the canvas with a margin for the crowd and the scoreboard.
export const PITCH = {
  w: 1040,
  h: 640,
  marginX: 90,
  marginY: 70,
  goalH: 170, // goal mouth height
  goalDepth: 34,
  postR: 5,
};

export const STEP = 1 / 60; // fixed simulation step, seconds

// A 3-real-minute match is 90 game-minutes: 1 real second is 30 game-seconds.
export const GAME_SECONDS_PER_REAL = 30;
export const HALF_GAME_MINUTES = 45;
export const FULL_GAME_MINUTES = 90;

export const TEAMS = {
  home: {
    name: 'Meadow FC',
    short: 'MEA',
    color: '#2fae5f', // green kits
    dark: '#1d7a40',
    light: '#7fe0a4',
    text: '#ffffff',
  },
  away: {
    name: 'Brookside',
    short: 'BRO',
    color: '#e8702a', // orange kits
    dark: '#a84a12',
    light: '#ffb37a',
    text: '#ffffff',
  },
};

// Movement speeds, units per second.
export const SPEED = {
  walk: 175, // base outfield speed
  dribble: 158, // carrying the ball is a touch slower
  sprint: 248, // Shift: costs stamina
  gk: 200, // goalkeeper's burst when diving
  ballFriction: 0.55, // ball velocity kept per second (exponential decay)
  ballMax: 900,
  pass: 430,
  shotMin: 360,
  shotMax: 640,
  clearance: 520,
};

export const STAMINA = {
  max: 100,
  drainPerSec: 26, // sprinting
  regenPerSec: 15, // not sprinting
  lockoutBelow: 12, // sprint locked until stamina recovers past this
  lockoutUntil: 30,
};

export const SHOOT = {
  chargePerSec: 1.35, // hold Space ~0.75 s for a full-power shot
  minCharge: 0.2, // a tap is a pass, not a shot
  range: 430, // AI starts thinking about shooting inside this distance
  aimError: 26, // units of wobble on an AI shot's aim point
};

export const TACKLE = {
  range: 26, // defender close enough to poke the ball loose
  cooldown: 1.8, // seconds between tackle attempts per player
  looseSpeed: 200, // how hard the ball pops out
  stagger: 0.35, // seconds the tackled carrier cannot trap the ball again
};

// Restarts and celebrations, real seconds.
export const TIMING = {
  goalCelebrate: 2.6,
  restartFreeze: 1.4, // throw-in / goal-kick / corner setup
  halftime: 3.0,
  kickoffFreeze: 0.8,
};

export const KEYS = {
  up: ['KeyW', 'ArrowUp'],
  down: ['KeyS', 'ArrowDown'],
  left: ['KeyA', 'ArrowLeft'],
  right: ['KeyD', 'ArrowRight'],
  sprint: ['ShiftLeft', 'ShiftRight'],
  shoot: ['Space'],
  pass: ['KeyX', 'KeyK'],
  pause: ['KeyP'],
  mute: ['KeyM'],
  confirm: ['Enter', 'Space'],
};
