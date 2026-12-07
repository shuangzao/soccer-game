// Boot and the one loop: input is read every frame, the world advances in
// fixed 1/60 s steps (several in a slow frame, none in a fast one), and the
// renderer paints what is there. The match moves between title, play, goal,
// halftime, restart and full time; P pauses, M mutes, Enter starts or replays.
//
// ?seed=N fixes the match. ?shot=start|play|goal|end (with &seed=N) stages
// that scene instead of running the loop, paints it twice and sets
// window.__shotReady for a screenshot.
import { STEP, TEAMS } from './config.js';
import { createRandom } from './random.js';
import { createWorld } from './world.js';
import {
  EVENT_GOAL, EVENT_KICK, EVENT_PASS, EVENT_POST, EVENT_SAVE, EVENT_TACKLE,
  EVENT_WHISTLE, EVENT_RESTART, EVENT_HALFTIME, EVENT_FULLTIME,
  PHASE_FULLTIME, PHASE_GOAL, PHASE_HALFTIME, PHASE_PLAY, PHASE_RESTART,
} from './world.js';
import { createAI } from './ai.js';
import { createAudio } from './audio.js';
import {
  ACTION_CONFIRM, ACTION_MUTE, ACTION_PASS, ACTION_PAUSE, createInput,
} from './input.js';
import {
  createRenderer, SCREEN_FULLTIME, SCREEN_GOAL, SCREEN_HALFTIME,
  SCREEN_PAUSED, SCREEN_PLAY, SCREEN_TITLE,
} from './render.js';
import { stageShot } from './shots.js';

const MAX_FRAME = 0.25;

const params = new URLSearchParams(window.location.search);
const shot = params.get('shot');
const seedParam = Number.parseInt(params.get('seed') ?? '', 10);
const seed = Number.isInteger(seedParam) ? seedParam : Math.floor(Math.random() * 4294967296);

const canvas = document.getElementById('game');
const status = document.getElementById('status');
const world = createWorld(createRandom(seed));
const ai = createAI(createRandom(seed + 1));
const audio = createAudio();
const renderer = createRenderer(canvas);
const state = world.state;

let screen = SCREEN_TITLE;
let paused = false;
let started = false;
let crowdEnergy = 0;
let crowdUntil = 0;
let banner = null;
let restartLabel = null;
let selectedId = null;

function teamName(team) {
  return team === 'home' ? TEAMS.home.name : TEAMS.away.name;
}

function restartText(kind, team) {
  const label = { throw: 'Throw-in', goalkick: 'Goal kick', corner: 'Corner', kickoff: 'Kick-off' }[kind] || kind;
  return `${label} — ${teamName(team)}`;
}

function announce(message) {
  status.textContent = message;
}

function nearestHomeOutfield() {
  let best = null;
  let bestD = Infinity;
  for (const p of state.players) {
    if (p.team !== 'home' || p.role === 'gk') continue;
    const d = Math.hypot(p.x - state.ball.x, p.y - state.ball.y);
    if (d < bestD) {
      bestD = d;
      best = p;
    }
  }
  return best;
}

// The human always controls the home player on the ball — or, when the ball
// is loose, the nearest home outfield player to it.
function reselect() {
  const carrier = state.players.find((p) => p.id === state.ball.carrier);
  if (carrier && carrier.team === 'home' && carrier.role !== 'gk') {
    selectedId = carrier.id;
    return;
  }
  const near = nearestHomeOutfield();
  if (near) selectedId = near.id;
}

function handleEvents(events) {
  for (const e of events) {
    if (e.type === EVENT_GOAL) {
      audio.cheer();
      audio.whistle(false);
      renderer.celebrate();
      crowdEnergy = 1;
      crowdUntil = performance.now() + 2600;
      banner = `${teamName(e.team)} score!  ${e.score.home} - ${e.score.away}`;
      screen = SCREEN_GOAL;
      announce(`Goal! ${teamName(e.team)} score. ${e.score.home} - ${e.score.away}.`);
    } else if (e.type === EVENT_KICK) {
      audio.kick(e.power || 0.5);
    } else if (e.type === EVENT_PASS) {
      audio.pass();
    } else if (e.type === EVENT_POST) {
      audio.post();
      announce('Off the post!');
    } else if (e.type === EVENT_SAVE) {
      announce('Saved by the keeper!');
    } else if (e.type === EVENT_TACKLE) {
      audio.kick(0.2);
    } else if (e.type === EVENT_WHISTLE) {
      audio.whistle(e.long);
    } else if (e.type === EVENT_RESTART) {
      restartLabel = restartText(e.kind, e.team);
      announce(restartLabel);
    } else if (e.type === EVENT_HALFTIME) {
      screen = SCREEN_HALFTIME;
      announce(`Half time. ${state.score.home} - ${state.score.away}.`);
    } else if (e.type === EVENT_FULLTIME) {
      screen = SCREEN_FULLTIME;
      const winner = state.score.home > state.score.away
        ? `${TEAMS.home.name} win`
        : state.score.away > state.score.home
          ? `${TEAMS.away.name} win`
          : 'A draw';
      announce(`Full time. ${state.score.home} - ${state.score.away}. ${winner}. Press Enter to play again.`);
    }
  }
}

function runShot(name) {
  const staged = stageShot(name, world, ai);
  if (staged.screen === SCREEN_GOAL) {
    banner = staged.banner;
    renderer.celebrate();
    crowdEnergy = 1;
  }
  let painted = 0;
  function paint() {
    renderer.draw(state, staged.screen, {
      selectedId: null,
      crowdEnergy: staged.screen === SCREEN_GOAL ? 1 : 0,
      banner,
      restartLabel: null,
      muted: false,
      mousePitch: null,
    });
    painted += 1;
    if (painted < 2) requestAnimationFrame(paint);
    else window.__shotReady = true;
  }
  requestAnimationFrame(paint);
}

function runGame() {
  const input = createInput(canvas);
  let accumulator = 0;
  let last = performance.now();
  reselect();

  function startMatch() {
    world.reset();
    started = true;
    paused = false;
    screen = SCREEN_PLAY;
    banner = null;
    restartLabel = null;
    reselect();
    audio.unlock();
    audio.click();
    announce('Playing. Meadow FC kick off.');
  }

  function driveHuman(dt) {
    const player = state.players.find((p) => p.id === selectedId);
    if (!player) return;
    const move = input.move();
    const c = player.control;
    c.mx = move.x;
    c.my = move.y;
    c.sprint = input.sprint();
    c.shootHeld = input.isShootHeld();
    // Aim: the mouse position on the pitch when it is over the pitch.
    const mouse = input.mouse();
    if (mouse.inside) {
      const pitch = renderer.toPitch(mouse.x, mouse.y);
      c.aim = { x: pitch.x, y: pitch.y };
    } else {
      c.aim = null;
    }
  }

  function passToward(point) {
    const player = state.players.find((p) => p.id === selectedId);
    if (!player || state.ball.carrier !== player.id) return;
    // Pass to the point, leading the nearest teammate to it.
    let mate = null;
    let bestD = Infinity;
    for (const p of state.players) {
      if (p.team !== 'home' || p === player || p.role === 'gk') continue;
      const d = Math.hypot(p.x - point.x, p.y - point.y);
      if (d < bestD) {
        bestD = d;
        mate = p;
      }
    }
    const target = mate && bestD < 260
      ? { x: mate.x + mate.vx * 0.25, y: mate.y + mate.vy * 0.25 }
      : point;
    player.control.passTo = target;
    if (mate) selectedId = mate.id;
  }

  function handleActions() {
    const { actions, clicked } = input.takeActions();
    if (actions & ACTION_MUTE) {
      audio.setMuted(!audio.isMuted());
      announce(audio.isMuted() ? 'Muted.' : 'Sound on.');
    }
    if (!started) {
      if (actions & ACTION_CONFIRM) startMatch();
      return;
    }
    if (screen === SCREEN_FULLTIME) {
      if (actions & ACTION_CONFIRM) startMatch();
      return;
    }
    if (actions & ACTION_PAUSE) {
      if (screen === SCREEN_PLAY) {
        paused = true;
        screen = SCREEN_PAUSED;
        announce('Paused.');
      } else if (screen === SCREEN_PAUSED) {
        paused = false;
        screen = SCREEN_PLAY;
        announce('Playing.');
      }
    }
    if (paused || screen !== SCREEN_PLAY) return;
    if (actions & ACTION_PASS) {
      const player = state.players.find((p) => p.id === selectedId);
      if (player && state.ball.carrier === player.id) {
        // Pass ahead, toward the facing direction.
        passToward({
          x: player.x + Math.cos(player.face) * 220,
          y: player.y + Math.sin(player.face) * 220,
        });
      }
    }
    if (clicked) {
      const pitch = renderer.toPitch(clicked.x, clicked.y);
      passToward(pitch);
    }
  }

  function step() {
    reselect();
    driveHuman();
    ai.decide(world, 'home', selectedId);
    ai.decide(world, 'away', null);
    const events = world.step(STEP);
    if (state.phase === PHASE_RESTART && state.restart) {
      restartLabel = restartText(state.restart.kind, state.restart.team);
    } else if (state.phase !== PHASE_RESTART) {
      restartLabel = null;
    }
    if (state.phase === PHASE_PLAY) {
      screen = SCREEN_PLAY;
      banner = null;
    } else if (state.phase === PHASE_GOAL) {
      screen = SCREEN_GOAL;
    } else if (state.phase === PHASE_HALFTIME) {
      screen = SCREEN_HALFTIME;
    } else if (state.phase === PHASE_FULLTIME) {
      screen = SCREEN_FULLTIME;
    }
    if (performance.now() > crowdUntil) crowdEnergy = 0;
    handleEvents(events);
  }

  function frame(now) {
    requestAnimationFrame(frame);
    accumulator += Math.min((now - last) / 1000, MAX_FRAME);
    last = now;
    handleActions();
    if (started && !paused && screen !== SCREEN_FULLTIME) {
      while (accumulator >= STEP) {
        step();
        accumulator -= STEP;
      }
    } else {
      accumulator = 0;
    }
    renderer.draw(state, started ? screen : SCREEN_TITLE, {
      selectedId,
      crowdEnergy,
      banner,
      restartLabel,
      muted: audio.isMuted(),
      mousePitch: (() => {
        const mouse = input.mouse();
        return mouse.inside ? renderer.toPitch(mouse.x, mouse.y) : null;
      })(),
    });
  }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden && started && screen === SCREEN_PLAY) {
      paused = true;
      screen = SCREEN_PAUSED;
      announce('Paused.');
    }
  });

  canvas.addEventListener('mousedown', () => audio.unlock());
  announce('Meadow Cup. Press Enter to kick off.');
  requestAnimationFrame(frame);
}

if (shot) runShot(shot);
else runGame();

// Debug handle for automated play tests: the live state, the screen and the
// clock. Read-only; the game never writes through it.
window.__meadowCup = {
  get state() {
    return state;
  },
  get screen() {
    return started ? screen : SCREEN_TITLE;
  },
  get selectedId() {
    return selectedId;
  },
};
