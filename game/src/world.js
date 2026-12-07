// Meadow Cup — the match simulation. Pure logic, no DOM: the browser loop,
// the screenshot stager and the headless balance simulation all drive it
// through the same step() call. One fixed step is 1/60 s.
//
// A control object per player, written each step by input (the human) or by
// ai.js (everyone else):
//   { mx, my, sprint, shootHeld, passTo, aim }
// shootHeld charges a shot while held and fires it on release; passTo is a
// one-shot {x, y} the world consumes the step it is set; aim is the shot's
// target point ({x, y}) or null for the player's facing direction.
import {
  PITCH, STEP, GAME_SECONDS_PER_REAL, HALF_GAME_MINUTES, FULL_GAME_MINUTES,
  SPEED, STAMINA, SHOOT, TACKLE, TIMING,
} from './config.js';

const BALL_R = 7;
const PLAYER_R = 14;

export const PHASE_KICKOFF = 'kickoff';
export const PHASE_PLAY = 'play';
export const PHASE_GOAL = 'goal';
export const PHASE_RESTART = 'restart';
export const PHASE_HALFTIME = 'halftime';
export const PHASE_FULLTIME = 'fulltime';

const EVENT_GOAL = 'goal';
const EVENT_SAVE = 'save';
const EVENT_POST = 'post';
const EVENT_BLOCK = 'block';
const EVENT_KICK = 'kick';
const EVENT_PASS = 'pass';
const EVENT_TACKLE = 'tackle';
const EVENT_WHISTLE = 'whistle';
const EVENT_RESTART = 'restart';
const EVENT_HALFTIME = 'halftime';
const EVENT_FULLTIME = 'fulltime';
export {
  EVENT_GOAL, EVENT_SAVE, EVENT_POST, EVENT_BLOCK, EVENT_KICK, EVENT_PASS,
  EVENT_TACKLE, EVENT_WHISTLE, EVENT_RESTART, EVENT_HALFTIME, EVENT_FULLTIME,
};

function dist(ax, ay, bx, by) {
  return Math.hypot(ax - bx, ay - by);
}

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

// Formation spots for a team attacking in direction `dir` (+1 right, -1 left).
// Returns spots in player order: GK, DF, DF, FW, FW.
function formation(dir) {
  const { w, h } = PITCH;
  const x = (fx) => (dir === 1 ? fx * w : (1 - fx) * w);
  return [
    { x: x(0.05), y: h / 2, role: 'gk' },
    { x: x(0.28), y: h * 0.28, role: 'df' },
    { x: x(0.28), y: h * 0.72, role: 'df' },
    { x: x(0.5), y: h * 0.36, role: 'fw' },
    { x: x(0.5), y: h * 0.64, role: 'fw' },
  ];
}

function makePlayer(team, index, spot) {
  return {
    id: `${team}-${index}`,
    team,
    index,
    num: index + 1,
    role: spot.role,
    x: spot.x,
    y: spot.y,
    vx: 0,
    vy: 0,
    face: team === 'home' ? 0 : Math.PI, // facing the opponent's goal
    stamina: STAMINA.max,
    sprintLock: false,
    tackleCd: 0,
    noTrapT: 0, // seconds this player cannot trap a loose ball (after a tackle)
    charge: 0,
    gkHoldT: 0, // how long the GK has held the ball
    control: { mx: 0, my: 0, sprint: false, shootHeld: false, passTo: null, aim: null },
  };
}

export function createWorld(rng) {
  const world = {
    rng,
    phase: PHASE_KICKOFF,
    phaseT: 0,
    half: 1,
    clockGame: 0, // game-seconds played
    score: { home: 0, away: 0 },
    attackDir: { home: 1, away: -1 }, // home attacks right in the first half
    players: [],
    ball: { x: PITCH.w / 2, y: PITCH.h / 2, vx: 0, vy: 0, carrier: null, lastTouch: null, shot: null },
    stats: {
      home: { shots: 0, onTarget: 0, possession: 0 },
      away: { shots: 0, onTarget: 0, possession: 0 },
    },
    restart: null, // { kind, team, x, y, taker }
    goalTeam: null,
    kickoffTeam: 'home',
    events: [],
  };

  function placeKickoff() {
    const homeSpots = formation(world.attackDir.home);
    const awaySpots = formation(world.attackDir.away);
    world.players = [];
    for (let i = 0; i < 5; i += 1) {
      world.players.push(makePlayer('home', i, homeSpots[i]));
      world.players.push(makePlayer('away', i, awaySpots[i]));
    }
    // Order players home-0..4 then away-0..4 for stable indexing.
    world.players.sort((a, b) => (a.team === b.team ? a.index - b.index : a.team === 'home' ? -1 : 1));
    const kicker = world.players.find((p) => p.team === world.kickoffTeam && p.role === 'fw');
    world.ball.x = PITCH.w / 2;
    world.ball.y = PITCH.h / 2;
    world.ball.vx = 0;
    world.ball.vy = 0;
    world.ball.carrier = kicker.id;
    world.ball.lastTouch = world.kickoffTeam;
    world.ball.shot = null;
    kicker.x = PITCH.w / 2 - (world.attackDir[world.kickoffTeam] === 1 ? 24 : -24);
    kicker.y = PITCH.h / 2;
    kicker.face = world.attackDir[world.kickoffTeam] === 1 ? 0 : Math.PI;
    world.phase = PHASE_KICKOFF;
    world.phaseT = 0;
  }

  function goalLineX(team) {
    return world.attackDir[team] === 1 ? PITCH.w : 0;
  }

  function ownGoalX(team) {
    return world.attackDir[team] === 1 ? 0 : PITCH.w;
  }

  function mouthTop() {
    return PITCH.h / 2 - PITCH.goalH / 2;
  }

  function mouthBottom() {
    return PITCH.h / 2 + PITCH.goalH / 2;
  }

  function resolveShot(onTarget) {
    const shot = world.ball.shot;
    if (!shot) return;
    if (onTarget) world.stats[shot.team].onTarget += 1;
    world.ball.shot = null;
  }

  function shoot(player, power) {
    const aim = player.control.aim;
    let dx;
    let dy;
    if (aim) {
      dx = aim.x - player.x;
      dy = aim.y - player.y;
    } else {
      dx = Math.cos(player.face);
      dy = Math.sin(player.face);
    }
    const len = Math.hypot(dx, dy) || 1;
    const speed = SPEED.shotMin + power * (SPEED.shotMax - SPEED.shotMin);
    world.ball.vx = (dx / len) * speed;
    world.ball.vy = (dy / len) * speed;
    world.ball.carrier = null;
    world.ball.lastTouch = player.team;
    world.ball.shot = { team: player.team, t: 0 };
    world.stats[player.team].shots += 1;
    world.events.push({ type: EVENT_KICK, team: player.team, power });
  }

  function passBall(player, target) {
    const dx = target.x - player.x;
    const dy = target.y - player.y;
    const len = Math.hypot(dx, dy) || 1;
    const speed = Math.min(SPEED.pass, Math.max(240, len * 1.6));
    world.ball.vx = (dx / len) * speed;
    world.ball.vy = (dy / len) * speed;
    world.ball.carrier = null;
    world.ball.lastTouch = player.team;
    world.ball.shot = null;
    world.events.push({ type: EVENT_PASS, team: player.team });
  }

  function startRestart(kind, team, x, y) {
    world.restart = { kind, team, x, y, taker: null };
    world.phase = PHASE_RESTART;
    world.phaseT = 0;
    world.ball.x = x;
    world.ball.y = y;
    world.ball.vx = 0;
    world.ball.vy = 0;
    world.ball.carrier = null;
    world.ball.shot = null;
    // The taker is the nearest outfield player of the team (GK only for goal kicks).
    let best = null;
    let bestD = Infinity;
    for (const p of world.players) {
      if (p.team !== team) continue;
      if (kind === 'goalkick' && p.role !== 'gk') continue;
      if (kind !== 'goalkick' && p.role === 'gk') continue;
      const d = dist(p.x, p.y, x, y);
      if (d < bestD) {
        bestD = d;
        best = p;
      }
    }
    world.restart.taker = best ? best.id : null;
    world.events.push({ type: EVENT_RESTART, kind, team });
  }

  function scoreGoal(team) {
    world.score[team] += 1;
    world.goalTeam = team;
    resolveShot(true);
    world.phase = PHASE_GOAL;
    world.phaseT = 0;
    world.ball.vx = 0;
    world.ball.vy = 0;
    world.events.push({ type: EVENT_GOAL, team, score: { ...world.score } });
    world.events.push({ type: EVENT_WHISTLE, long: false });
  }

  function endHalfOrMatch() {
    if (world.half === 1) {
      world.half = 2;
      world.attackDir.home *= -1;
      world.attackDir.away *= -1;
      world.kickoffTeam = 'away';
      world.phase = PHASE_HALFTIME;
      world.phaseT = 0;
      world.events.push({ type: EVENT_HALFTIME });
      world.events.push({ type: EVENT_WHISTLE, long: true });
    } else {
      world.phase = PHASE_FULLTIME;
      world.phaseT = 0;
      world.events.push({ type: EVENT_FULLTIME });
      world.events.push({ type: EVENT_WHISTLE, long: true });
    }
  }

  function stepPlay(dt) {
    // Clock runs only while the ball is live.
    world.clockGame += dt * GAME_SECONDS_PER_REAL;
    const halfEnd = world.half === 1 ? HALF_GAME_MINUTES * 60 : FULL_GAME_MINUTES * 60;
    if (world.clockGame >= halfEnd) {
      world.clockGame = halfEnd;
      endHalfOrMatch();
      return;
    }

    const carrier = world.players.find((p) => p.id === world.ball.carrier) || null;

    // --- players: movement, stamina, charge, actions ---
    for (const p of world.players) {
      const c = p.control;
      const hasBall = carrier === p;
      if (p.tackleCd > 0) p.tackleCd -= dt;
      if (p.noTrapT > 0) p.noTrapT -= dt;

      let mx = c.mx || 0;
      let my = c.my || 0;
      const mag = Math.hypot(mx, my);
      if (mag > 1) {
        mx /= mag;
        my /= mag;
      }
      const wantSprint = !!c.sprint && !p.sprintLock && p.stamina > 0;
      if (wantSprint && mag > 0.1) p.stamina = Math.max(0, p.stamina - STAMINA.drainPerSec * dt);
      else p.stamina = Math.min(STAMINA.max, p.stamina + STAMINA.regenPerSec * dt);
      if (p.stamina <= STAMINA.lockoutBelow) p.sprintLock = true;
      if (p.sprintLock && p.stamina >= STAMINA.lockoutUntil) p.sprintLock = false;

      let speed = hasBall ? SPEED.dribble : SPEED.walk;
      if (wantSprint && mag > 0.1) speed = SPEED.sprint;
      if (p.role === 'gk' && !hasBall) speed = SPEED.gk;
      p.vx = mx * speed;
      p.vy = my * speed;
      p.x = clamp(p.x + p.vx * dt, PLAYER_R, PITCH.w - PLAYER_R);
      p.y = clamp(p.y + p.vy * dt, PLAYER_R, PITCH.h - PLAYER_R);
      if (mag > 0.1) p.face = Math.atan2(my, mx);

      // Shot charging: hold to charge, release to fire.
      if (hasBall) {
        if (c.shootHeld) {
          p.charge = Math.min(1, p.charge + SHOOT.chargePerSec * dt);
        } else if (p.charge >= SHOOT.minCharge) {
          const power = p.charge;
          p.charge = 0;
          shoot(p, power);
        } else {
          p.charge = 0;
        }
        if (c.passTo) {
          passBall(p, c.passTo);
          c.passTo = null;
        }
      } else {
        p.charge = 0;
        c.passTo = null;
      }
      if (p.role === 'gk' && hasBall) p.gkHoldT += dt;
      else p.gkHoldT = 0;
    }

    // The goalkeeper clears on its own if it holds the ball too long.
    const gkWithBall = world.players.find((p) => p.role === 'gk' && world.ball.carrier === p.id);
    if (gkWithBall && gkWithBall.gkHoldT > 1.5) {
      const dir = world.attackDir[gkWithBall.team];
      passBall(gkWithBall, {
        x: clamp(gkWithBall.x + dir * 420, 60, PITCH.w - 60),
        y: PITCH.h / 2 + (rng.next() - 0.5) * 220,
      });
      gkWithBall.gkHoldT = 0;
    }

    // --- ball: glued to the carrier, or free physics ---
    if (world.ball.carrier) {
      const p = world.players.find((q) => q.id === world.ball.carrier);
      if (p) {
        world.ball.x = p.x + Math.cos(p.face) * (PLAYER_R + BALL_R + 1);
        world.ball.y = p.y + Math.sin(p.face) * (PLAYER_R + BALL_R + 1);
        world.ball.vx = 0;
        world.ball.vy = 0;
        world.stats[p.team].possession += dt;
      } else {
        world.ball.carrier = null;
      }
    } else {
      const b = world.ball;
      const decay = Math.pow(SPEED.ballFriction, dt);
      b.vx *= decay;
      b.vy *= decay;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      const speed = Math.hypot(b.vx, b.vy);

      // Posts: bounce off with a clang.
      for (const gx of [0, PITCH.w]) {
        for (const gy of [mouthTop(), mouthBottom()]) {
          const d = dist(b.x, b.y, gx, gy);
          if (d < PITCH.postR + BALL_R && d > 0.01) {
            const nx = (b.x - gx) / d;
            const ny = (b.y - gy) / d;
            const dot = b.vx * nx + b.vy * ny;
            if (dot < 0) {
              b.vx -= 2 * dot * nx;
              b.vy -= 2 * dot * ny;
              b.vx *= 0.55;
              b.vy *= 0.55;
              resolveShot(true);
              world.events.push({ type: EVENT_POST, x: gx, y: gy });
            }
          }
        }
      }

      // Goalkeeper save: a fast ball close to the GK is caught.
      for (const p of world.players) {
        if (p.role !== 'gk' || p.noTrapT > 0) continue;
        const d = dist(b.x, b.y, p.x, p.y);
        const towardGoal = world.attackDir[p.team] === 1 ? b.vx < 0 : b.vx > 0;
        if (d < 30 && (speed < 300 || towardGoal)) {
          if (b.shot && speed > 300) {
            resolveShot(true);
            world.events.push({ type: EVENT_SAVE, team: p.team });
          } else {
            resolveShot(false);
          }
          b.carrier = p.id;
          b.vx = 0;
          b.vy = 0;
          b.lastTouch = p.team;
          p.gkHoldT = 0;
          break;
        }
      }

      // Outfield trap / block. A teammate's pass can be trapped at speed;
      // an opponent's shot can only be blocked. A player staggered by a
      // tackle cannot trap the ball until the stagger wears off. When
      // several players can reach a loose ball, the NEAREST takes it —
      // taking the first in array order would hand every contested ball to
      // the home team, whose players are listed first.
      if (!world.ball.carrier) {
        let best = null;
        let bestD = Infinity;
        for (const p of world.players) {
          if (p.role === 'gk' || p.noTrapT > 0) continue;
          const d = dist(b.x, b.y, p.x, p.y);
          if (d < PLAYER_R + BALL_R + 2 && d < bestD) {
            bestD = d;
            best = p;
          }
        }
        const p = best;
        if (p) {
          const d = bestD;
          const trapSpeed = world.ball.lastTouch === p.team ? 470 : 300;
          if (speed < trapSpeed) {
            b.carrier = p.id;
            b.vx = 0;
            b.vy = 0;
            b.lastTouch = p.team;
            resolveShot(false);
          } else {
            // A shot blocked by an outfield body.
            const nx = (b.x - p.x) / (d || 1);
            const ny = (b.y - p.y) / (d || 1);
            b.vx = nx * 130 + (rng.next() - 0.5) * 90;
            b.vy = ny * 130 + (rng.next() - 0.5) * 90;
            resolveShot(false);
            world.events.push({ type: EVENT_BLOCK, team: p.team });
          }
        }
      }

      // A shot that has run its course without reaching the goal is off target.
      if (b.shot) {
        b.shot.t += dt;
        if (b.shot.t > 3) resolveShot(false);
      }

      // Out of bounds.
      if (!world.ball.carrier) {
        if (b.y < 0 || b.y > PITCH.h) {
          const team = b.lastTouch === 'home' ? 'away' : 'home';
          resolveShot(false);
          startRestart('throw', team, clamp(b.x, 30, PITCH.w - 30), b.y < 0 ? 8 : PITCH.h - 8);
          return;
        }
        if (b.x < 0 || b.x > PITCH.w) {
          const crossedRight = b.x > PITCH.w;
          const inMouth = b.y > mouthTop() && b.y < mouthBottom();
          if (inMouth) {
            const scoring = crossedRight
              ? (world.attackDir.home === 1 ? 'home' : 'away')
              : (world.attackDir.home === 1 ? 'away' : 'home');
            scoreGoal(scoring);
            return;
          }
          // Behind the goal line but outside the mouth.
          resolveShot(false);
          const attacking = crossedRight
            ? (world.attackDir.home === 1 ? 'home' : 'away')
            : (world.attackDir.home === 1 ? 'away' : 'home');
          if (b.lastTouch === attacking) {
            // Attacker touched it last: goal kick for the defenders.
            const def = attacking === 'home' ? 'away' : 'home';
            startRestart('goalkick', def, ownGoalX(def) === 0 ? 70 : PITCH.w - 70, PITCH.h / 2);
          } else {
            // Defender touched it last: corner for the attackers.
            const cx = crossedRight ? PITCH.w - 12 : 12;
            const cy = b.y < PITCH.h / 2 ? 12 : PITCH.h - 12;
            startRestart('corner', attacking, cx, cy);
          }
          return;
        }
      }
    }

    // --- tackles: a defender close to the carrier pokes the ball loose ---
    if (world.ball.carrier) {
      const c = world.players.find((p) => p.id === world.ball.carrier);
      if (c) {
        for (const p of world.players) {
          if (p.team === c.team || p.tackleCd > 0) continue;
          if (dist(p.x, p.y, c.x, c.y) < TACKLE.range) {
            p.tackleCd = TACKLE.cooldown;
            // Poke the ball sideways, away from the tackler — never straight
            // back to the carrier's feet — and stagger the carrier so the
            // tackle actually takes the ball sometimes.
            const away = Math.atan2(c.y - p.y, c.x - p.x)
              + (rng.next() < 0.5 ? 1 : -1) * (0.9 + rng.next() * 0.6);
            c.noTrapT = TACKLE.stagger;
            world.ball.carrier = null;
            world.ball.vx = Math.cos(away) * TACKLE.looseSpeed;
            world.ball.vy = Math.sin(away) * TACKLE.looseSpeed;
            world.ball.lastTouch = p.team;
            world.ball.shot = null;
            world.events.push({ type: EVENT_TACKLE, team: p.team });
            break;
          }
        }
      }
    }
  }

  function stepFreeze(dt, spots) {
    // During a stoppage players drift back toward their spots; the ball waits.
    for (const p of world.players) {
      const s = spots[p.team][p.index];
      p.x += (s.x - p.x) * Math.min(1, dt * 2.2);
      p.y += (s.y - p.y) * Math.min(1, dt * 2.2);
      p.vx = 0;
      p.vy = 0;
    }
  }

  function spotsFor(team) {
    return { home: formation(world.attackDir.home), away: formation(world.attackDir.away) }[team];
  }

  function allSpots() {
    return { home: formation(world.attackDir.home), away: formation(world.attackDir.away) };
  }

  function step(dt) {
    world.events = [];
    world.phaseT += dt;
    switch (world.phase) {
      case PHASE_KICKOFF: {
        stepFreeze(dt, allSpots());
        // Keep the kicker glued to the ball at the centre spot.
        const kicker = world.players.find((p) => p.id === world.ball.carrier);
        if (kicker) {
          kicker.x = PITCH.w / 2 - (world.attackDir[world.kickoffTeam] === 1 ? 24 : -24);
          kicker.y = PITCH.h / 2;
          world.ball.x = PITCH.w / 2;
          world.ball.y = PITCH.h / 2;
        }
        if (world.phaseT >= TIMING.kickoffFreeze) {
          world.phase = PHASE_PLAY;
          world.phaseT = 0;
          world.events.push({ type: EVENT_WHISTLE, long: false });
        }
        break;
      }
      case PHASE_PLAY:
        stepPlay(dt);
        break;
      case PHASE_GOAL: {
        // The ball stays in the net; players celebrate in place.
        if (world.phaseT >= TIMING.goalCelebrate) {
          world.kickoffTeam = world.goalTeam === 'home' ? 'away' : 'home';
          placeKickoff();
        }
        break;
      }
      case PHASE_RESTART: {
        stepFreeze(dt, allSpots());
        const r = world.restart;
        if (r) {
          const taker = world.players.find((p) => p.id === r.taker);
          if (taker) {
            taker.x += (r.x - taker.x) * Math.min(1, dt * 3);
            taker.y += (r.y - taker.y) * Math.min(1, dt * 3);
          }
          world.ball.x = r.x;
          world.ball.y = r.y;
        }
        if (world.phaseT >= TIMING.restartFreeze) {
          if (r && r.taker) {
            world.ball.carrier = r.taker;
            world.ball.lastTouch = r.team;
          }
          world.restart = null;
          world.phase = PHASE_PLAY;
          world.phaseT = 0;
        }
        break;
      }
      case PHASE_HALFTIME: {
        stepFreeze(dt, allSpots());
        if (world.phaseT >= TIMING.halftime) {
          placeKickoff();
        }
        break;
      }
      case PHASE_FULLTIME:
        break;
      default:
        break;
    }
    return world.events;
  }

  function reset() {
    world.phase = PHASE_KICKOFF;
    world.phaseT = 0;
    world.half = 1;
    world.clockGame = 0;
    world.score = { home: 0, away: 0 };
    world.attackDir = { home: 1, away: -1 };
    world.stats = {
      home: { shots: 0, onTarget: 0, possession: 0 },
      away: { shots: 0, onTarget: 0, possession: 0 },
    };
    world.restart = null;
    world.goalTeam = null;
    world.kickoffTeam = 'home';
    world.events = [];
    placeKickoff();
  }

  reset();

  return {
    state: world,
    step,
    reset,
    formation,
    goalLineX,
    ownGoalX,
    mouthTop,
    mouthBottom,
    placeKickoff,
  };
}
