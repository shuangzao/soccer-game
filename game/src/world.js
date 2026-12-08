// Riverside Cup — the match simulation. Pure and DOM-free: no rendering, no
// audio, no Math.random. Every random draw comes from the seeded RNG, so a
// match is fully reproducible from its seed. main.js, shots.js and the
// Node balance simulation all drive the same world through step().

import { CFG as C } from './config.js';
import { mulberry32, clamp, dist } from './random.js';

const CY = C.pitchH / 2;

// Base formation spots for a team attacking +x (home, first half).
// [GK, DF, DF, FW, FW]
const SPOTS = [
  [70, CY],
  [300, 170],
  [300, 490],
  [520, 250],
  [520, 410],
];
const KICKOFF_FW = 3; // the forward who takes the kickoff

export function createWorld(seed = 7) {
  const rng = mulberry32(seed);

  const world = {
    rng,
    seed,
    phase: 'title', // title | play | goal | halftime | fulltime
    phaseT: 0,
    time: 0, // real seconds of play (0..180)
    half: 1,
    score: [0, 0],
    freezeT: 0,
    restart: null, // { type, team } while a restart freeze runs
    events: [],
    players: [],
    ball: { x: C.pitchW / 2, y: CY, vx: 0, vy: 0, carrier: -1, lastTouch: -1, lastTouchTeam: -1, passTarget: -1, passT: 0 },
    stats: freshStats(),
    // attack direction per team: +1 attacks the right-hand goal, -1 the left.
    attackDir: [1, -1],
  };

  for (let t = 0; t < 2; t++) {
    for (let k = 0; k < 5; k++) {
      const role = k === 0 ? 'GK' : k <= 2 ? 'DF' : 'FW';
      world.players.push({
        i: t * 5 + k,
        team: t,
        role,
        num: k + 1,
        x: 0, y: 0, vx: 0, vy: 0,
        fx: t === 0 ? 1 : -1, fy: 0,
        stamina: C.staminaMax,
        charge: 0,
        tackleCd: 0,
        stagger: 0,
        slowT: 0,
        diveT: 0,
        carrierTime: 0,
      });
    }
  }

  placeFormation(world, 0);
  placeFormation(world, 1);
  world.ball.carrier = -1;
  return world;
}

function freshStats() {
  return {
    shots: [0, 0],
    onTarget: [0, 0],
    passes: [0, 0],
    tackles: [0, 0],
    saves: [0, 0],
    corners: [0, 0],
    possession: [0, 0], // seconds with the ball, per team
  };
}

function placeFormation(world, team) {
  const dir = world.attackDir[team];
  for (let k = 0; k < 5; k++) {
    const p = world.players[team * 5 + k];
    const [bx, by] = SPOTS[k];
    p.x = dir === 1 ? bx : C.pitchW - bx;
    p.y = by;
    p.vx = 0; p.vy = 0;
    p.fx = dir; p.fy = 0;
    p.stamina = C.staminaMax;
    p.charge = 0; p.tackleCd = 0; p.stagger = 0; p.slowT = 0; p.diveT = 0;
    p.carrierTime = 0;
  }
}

function goalX(world, team) {
  // The x of the goal the team attacks.
  return world.attackDir[team] === 1 ? C.pitchW : 0;
}

function ownGoalX(world, team) {
  return world.attackDir[team] === 1 ? 0 : C.pitchW;
}

export function startMatch(world) {
  world.phase = 'play';
  world.phaseT = 0;
  world.time = 0;
  world.half = 1;
  world.score = [0, 0];
  world.stats = freshStats();
  world.attackDir = [1, -1];
  world.events = [];
  kickoff(world, 0);
  world.events.push({ type: 'whistle', kind: 'start' });
}

export function kickoff(world, team) {
  placeFormation(world, team);
  placeFormation(world, 1 - team);
  const taker = world.players[team * 5 + KICKOFF_FW];
  taker.x = C.pitchW / 2;
  taker.y = CY;
  // The other forward stands just behind the ball.
  const mate = world.players[team * 5 + 4];
  mate.x = C.pitchW / 2 - world.attackDir[team] * 46;
  mate.y = CY + 56;
  world.ball.x = C.pitchW / 2;
  world.ball.y = CY;
  world.ball.vx = 0; world.ball.vy = 0;
  world.ball.carrier = taker.i;
  world.ball.lastTouch = taker.i;
  world.ball.lastTouchTeam = team;
  world.ball.passTarget = -1;
  world.freezeT = C.kickoffFreeze;
  world.restart = null;
}

function doRestart(world, type, team, x, y) {
  // Ball placed at the restart spot; the nearest outfield player (or the GK
  // for a goal kick) takes it and play resumes after a short freeze.
  const b = world.ball;
  b.x = clamp(x, 30, C.pitchW - 30);
  b.y = clamp(y, 30, C.pitchH - 30);
  b.vx = 0; b.vy = 0; b.passTarget = -1;
  let taker;
  if (type === 'goalkick') {
    taker = world.players[team * 5];
    taker.x = ownGoalX(world, team) === 0 ? 90 : C.pitchW - 90;
    taker.y = CY + (b.y > CY ? 60 : -60);
    b.x = taker.x; b.y = taker.y;
  } else {
    let best = null;
    let bestD = Infinity;
    for (let k = 1; k < 5; k++) {
      const p = world.players[team * 5 + k];
      const d = dist(p.x, p.y, b.x, b.y);
      if (d < bestD) { bestD = d; best = p; }
    }
    taker = best;
    taker.x = b.x; taker.y = b.y;
  }
  taker.vx = 0; taker.vy = 0;
  b.carrier = taker.i;
  b.lastTouch = taker.i;
  b.lastTouchTeam = team;
  world.freezeT = 0.6;
  world.restart = { type, team };
  world.events.push({ type, team, x: b.x, y: b.y });
}

export function gameMinutes(world) {
  // 180 real seconds = 90 game minutes: 1 game minute per 2 real seconds.
  return Math.min(90, Math.floor(world.time * 0.5));
}

export function clockText(world) {
  const m = gameMinutes(world);
  const s = Math.floor((world.time * 0.5 - m) * 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function step(world, dt, intents) {
  world.events.length = 0;
  if (world.phase === 'title' || world.phase === 'fulltime') return;
  if (world.phase === 'goal') {
    world.phaseT += dt;
    if (world.phaseT >= C.goalCelebrate) {
      kickoff(world, 1 - world.lastScorer);
      world.phase = 'play';
      world.phaseT = 0;
    }
    return;
  }
  if (world.phase === 'halftime') {
    world.phaseT += dt;
    if (world.phaseT >= C.halftimePause) {
      world.half = 2;
      world.attackDir = [-1, 1];
      kickoff(world, 1);
      world.phase = 'play';
      world.phaseT = 0;
      world.events.push({ type: 'whistle', kind: 'start' });
    }
    return;
  }

  // ---- play ----
  world.time += dt;
  world.phaseT += dt;
  const b = world.ball;

  if (world.freezeT > 0) world.freezeT -= dt;

  // Possession clock.
  if (b.carrier >= 0) world.stats.possession[world.players[b.carrier].team] += dt;

  for (const p of world.players) {
    if (p.tackleCd > 0) p.tackleCd -= dt;
    if (p.stagger > 0) p.stagger -= dt;
    if (p.slowT > 0) p.slowT -= dt;
    if (p.diveT > 0) p.diveT -= dt;
    if (b.carrier === p.i) p.carrierTime += dt;
    else p.carrierTime = 0;
  }
  if (b.passT > 0) { b.passT -= dt; if (b.passT <= 0) b.passTarget = -1; }

  const frozen = world.freezeT > 0;

  for (const p of world.players) {
    const it = intents[p.i] || {};
    const isCarrier = b.carrier === p.i;
    const wantSprint = !!it.sprint && p.stamina > (p.slowT > 0 ? 1e9 : C.staminaMinSprint);
    let speed = C.runSpeed;
    if (wantSprint && p.stamina > 0) speed = C.sprintSpeed;
    if (isCarrier) speed *= C.carrySpeedMul;
    if (p.slowT > 0) speed *= 0.5;
    if (p.diveT > 0) speed = C.gkDiveSpeed;

    let mx = 0, my = 0;
    if (!frozen && p.stagger <= 0) {
      mx = it.mx || 0; my = it.my || 0;
      const len = Math.hypot(mx, my);
      if (len > 1) { mx /= len; my /= len; }
    }
    if (p.diveT > 0) {
      // A diving GK flies toward the dive point, ignoring the stick. The
      // direction lives on the player: the intents array is rebuilt every
      // tick, so a direction stored there would be lost after one tick.
      mx = p.diveX ?? 0; my = p.diveY ?? 0;
      const len = Math.hypot(mx, my) || 1;
      mx /= len; my /= len;
    }
    p.vx += mx * C.accel * dt;
    p.vy += my * C.accel * dt;
    const damp = Math.exp(-C.friction * dt);
    p.vx *= damp; p.vy *= damp;
    const sp = Math.hypot(p.vx, p.vy);
    if (sp > speed) { p.vx = (p.vx / sp) * speed; p.vy = (p.vy / sp) * speed; }
    p.x = clamp(p.x + p.vx * dt, C.playerR, C.pitchW - C.playerR);
    p.y = clamp(p.y + p.vy * dt, C.playerR, C.pitchH - C.playerR);
    if (sp > 20) { p.fx = p.vx / sp; p.fy = p.vy / sp; }

    if (wantSprint && sp > 40) p.stamina = Math.max(0, p.stamina - C.staminaDrain * dt);
    else p.stamina = Math.min(C.staminaMax, p.stamina + C.staminaRegen * dt);

    // ---- shooting: hold Space to charge, release to shoot ----
    if (isCarrier && !frozen) {
      if (it.shoot) {
        p.charge = Math.min(1, p.charge + dt / C.shootChargeTime);
      } else if (p.charge > 0.12) {
        shoot(world, p, it.aimY ?? 0);
        p.charge = 0;
      } else {
        p.charge = 0;
      }
      // ---- passing ----
      if (it.pass) passBall(world, p, it);
      // ---- GK clearance ----
      if (p.role === 'GK' && it.clear && p.carrierTime > 0.3) {
        const dir = world.attackDir[p.team];
        b.carrier = -1;
        b.vx = dir * 640;
        b.vy = (world.rng() - 0.5) * 420;
        b.lastTouch = p.i; b.lastTouchTeam = p.team;
        world.events.push({ type: 'kick', x: p.x, y: p.y });
      }
    } else if (p.charge > 0) {
      p.charge = 0;
    }
  }

  // ---- tackles: a defender close to the carrier tries to win the ball ----
  if (!frozen) {
    for (const p of world.players) {
      if (b.carrier < 0 || b.carrier === p.i) continue;
      const c = world.players[b.carrier];
      if (p.team === c.team) continue;
      if (p.tackleCd > 0 || p.stagger > 0) continue;
      if (dist(p.x, p.y, c.x, c.y) > C.tackleRange) continue;
      p.tackleCd = C.tackleCooldown;
      world.stats.tackles[p.team]++;
      if (world.rng() < C.tackleSuccess) {
        // The ball pops loose sideways and the carrier is staggered, so they
        // cannot instantly trap it again.
        const dx = c.x - p.x, dy = c.y - p.y;
        const len = Math.hypot(dx, dy) || 1;
        const side = world.rng() < 0.5 ? 1 : -1;
        const px = -dy / len * side, py = dx / len * side;
        b.carrier = -1;
        b.vx = px * C.tacklePopSpeed + dx / len * 60;
        b.vy = py * C.tacklePopSpeed + dy / len * 60;
        b.x = c.x + px * 18; b.y = c.y + py * 18;
        b.lastTouch = p.i; b.lastTouchTeam = p.team;
        c.stagger = C.carrierStagger;
        world.events.push({ type: 'tackle', x: c.x, y: c.y, team: p.team });
      } else {
        p.slowT = C.tackleStumble;
      }
    }
  }

  // ---- GK dives: a keeper reads a fast ball heading for their goal ----
  if (!frozen && b.carrier < 0) {
    for (let t = 0; t < 2; t++) {
      const gk = world.players[t * 5];
      if (gk.diveT > 0) continue;
      const gx = ownGoalX(world, t);
      const toGoal = gx === 0 ? -b.vx : b.vx;
      if (toGoal < 380) continue;
      const tLine = Math.abs((gx - b.x) / b.vx);
      if (tLine > 0.8 || tLine <= 0) continue;
      const crossY = b.y + b.vy * tLine;
      if (Math.abs(crossY - CY) > C.goalHalf + 55) continue;
      gk.diveT = C.gkDiveTime;
      const dx = gx - gk.x, dy = crossY - gk.y;
      const len = Math.hypot(dx, dy) || 1;
      gk.diveX = dx / len;
      gk.diveY = dy / len;
      gk.vx = gk.diveX * C.gkDiveSpeed;
      gk.vy = gk.diveY * C.gkDiveSpeed;
    }
  }

  // ---- ball: glued dribble or free flight ----
  if (b.carrier >= 0) {
    const c = world.players[b.carrier];
    b.x = c.x + c.fx * C.dribbleDist;
    b.y = c.y + c.fy * C.dribbleDist;
    b.vx = 0; b.vy = 0;
  } else {
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    const damp = Math.exp(-C.ballFriction * dt);
    b.vx *= damp; b.vy *= damp;
    if (Math.hypot(b.vx, b.vy) < 8) { b.vx = 0; b.vy = 0; }

    // Posts: the ball clangs off them and bounces back.
    for (const px of [0, C.pitchW]) {
      for (const py of [CY - C.goalHalf, CY + C.goalHalf]) {
        const d = dist(b.x, b.y, px, py);
        const minD = C.postR + C.ballR;
        if (d < minD && d > 0.01) {
          const nx = (b.x - px) / d, ny = (b.y - py) / d;
          const dot = b.vx * nx + b.vy * ny;
          if (dot < 0) {
            b.vx = (b.vx - 2 * dot * nx) * 0.55;
            b.vy = (b.vy - 2 * dot * ny) * 0.55;
            b.x = px + nx * (minD + 1);
            b.y = py + ny * (minD + 1);
            world.events.push({ type: 'post', x: px, y: py });
          }
        }
      }
    }

    // Goal or out of bounds.
    if (b.x < -C.ballR || b.x > C.pitchW + C.ballR) {
      const attacking = b.x > C.pitchW / 2 ? 0 : 1; // team attacking that end
      const scoredTeam = b.x < 0 ? 1 : 0; // team whose goal this is NOT
      const inMouth = Math.abs(b.y - CY) < C.goalHalf - 2;
      if (inMouth) {
        const scorer = b.x < 0 ? 1 : 0;
        onGoal(world, scorer);
      } else {
        // Last touch decides: defender's touch = corner, attacker's = goal kick.
        const defending = b.x < 0 ? 0 : 1;
        if (b.lastTouchTeam === defending) {
          world.stats.corners[1 - defending]++;
          doRestart(world, 'corner', 1 - defending, b.x < 0 ? 26 : C.pitchW - 26, b.y < CY ? 26 : C.pitchH - 26);
        } else {
          doRestart(world, 'goalkick', defending, 0, b.y);
        }
      }
    } else if (b.y < -C.ballR || b.y > C.pitchH + C.ballR) {
      const team = 1 - b.lastTouchTeam; // throw to the other team
      doRestart(world, 'throw', team, b.x, b.y < 0 ? 24 : C.pitchH - 24);
    }

    // ---- trapping: the NEAREST player inside range takes a loose ball ----
    if (b.carrier < 0 && world.phase === 'play') {
      const speed = Math.hypot(b.vx, b.vy);
      let best = null;
      let bestD = Infinity;
      for (const p of world.players) {
        if (p.stagger > 0) continue;
        // A fast ball can only be stopped by its intended receiver or by a
        // diving keeper throwing themselves at it.
        const divingGk = p.role === 'GK' && p.diveT > 0;
        if (speed >= C.trapBallSpeed && b.passTarget !== p.i && !divingGk) continue;
        // A diving keeper reaches further than a standing player.
        const range = p.role === 'GK' && p.diveT > 0 ? C.gkCatchRange : C.trapRange;
        const d = dist(p.x, p.y, b.x, b.y);
        if (d < range && d < bestD) { bestD = d; best = p; }
      }
      if (best) {
        const wasShot = speed > 380;
        b.carrier = best.i;
        b.vx = 0; b.vy = 0;
        b.lastTouch = best.i; b.lastTouchTeam = best.team;
        b.passTarget = -1;
        if (wasShot && best.role === 'GK') {
          world.stats.saves[best.team]++;
          world.events.push({ type: 'save', x: b.x, y: b.y, team: best.team });
        } else {
          world.events.push({ type: 'trap', x: b.x, y: b.y, team: best.team });
        }
      }
    }
  }

  // ---- half time / full time ----
  if (world.half === 1 && world.time >= C.halfSeconds) {
    world.phase = 'halftime';
    world.phaseT = 0;
    world.events.push({ type: 'whistle', kind: 'half' });
  } else if (world.time >= C.matchSeconds) {
    world.phase = 'fulltime';
    world.phaseT = 0;
    world.events.push({ type: 'whistle', kind: 'full' });
  }
}

function onGoal(world, scorer) {
  world.score[scorer]++;
  world.lastScorer = scorer;
  world.phase = 'goal';
  world.phaseT = 0;
  world.ball.vx = 0; world.ball.vy = 0;
  world.ball.carrier = -1;
  world.events.push({ type: 'goal', team: scorer, score: [...world.score] });
}

function shoot(world, p, aimY) {
  const b = world.ball;
  const gx = goalX(world, p.team);
  const power = C.shootMinPower + (C.shootMaxPower - C.shootMinPower) * p.charge;
  const wobble = (world.rng() * 2 - 1) * C.shootWobble;
  const ty = CY + clamp(aimY, -1, 1) * (C.goalHalf - 14) + wobble;
  const dx = gx - p.x, dy = ty - p.y;
  const len = Math.hypot(dx, dy) || 1;
  b.carrier = -1;
  b.vx = (dx / len) * power;
  b.vy = (dy / len) * power;
  b.lastTouch = p.i; b.lastTouchTeam = p.team;
  b.passTarget = -1;
  world.stats.shots[p.team]++;
  if (Math.abs(ty - CY) < C.goalHalf) world.stats.onTarget[p.team]++;
  world.events.push({ type: 'shoot', x: p.x, y: p.y, team: p.team });
}

function passBall(world, p, it) {
  const b = world.ball;
  // Pick the best teammate: the named target, else the one best aligned
  // with the requested direction and most open.
  let target = null;
  if (it.passTo != null && it.passTo >= 0) {
    const cand = world.players[it.passTo];
    if (cand && cand.team === p.team && cand.i !== p.i) target = cand;
  }
  if (!target) {
    const dx = (it.passX ?? p.fx) - p.x;
    const dy = (it.passY ?? p.fy) - p.y;
    const dl = Math.hypot(dx, dy) || 1;
    let bestScore = -Infinity;
    for (const q of world.players) {
      if (q.team !== p.team || q.i === p.i) continue;
      const qdx = q.x - p.x, qdy = q.y - p.y;
      const ql = Math.hypot(qdx, qdy) || 1;
      const align = (qdx * dx + qdy * dy) / (ql * dl);
      let pressure = Infinity;
      for (const o of world.players) {
        if (o.team === p.team) continue;
        pressure = Math.min(pressure, dist(o.x, o.y, q.x, q.y));
      }
      const score = align * 2 + Math.min(pressure, 120) / 120 - ql / 1200;
      if (score > bestScore) { bestScore = score; target = q; }
    }
  }
  if (!target) return;
  const leadX = target.x + target.vx * C.passLead;
  const leadY = target.y + target.vy * C.passLead;
  const dx = leadX - p.x, dy = leadY - p.y;
  const len = Math.hypot(dx, dy) || 1;
  b.carrier = -1;
  b.vx = (dx / len) * C.passSpeed;
  b.vy = (dy / len) * C.passSpeed;
  b.lastTouch = p.i; b.lastTouchTeam = p.team;
  b.passTarget = target.i;
  b.passT = 1.2;
  world.stats.passes[p.team]++;
  world.events.push({ type: 'pass', x: p.x, y: p.y, team: p.team });
}
