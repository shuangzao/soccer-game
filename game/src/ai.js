// Riverside Cup — team AI. Each AI-controlled player re-thinks every
// aiThink seconds: where to run, when to sprint, when to shoot or pass.
// The human's team is AI-driven too, except for the one player the human
// controls (main.js fills that player's intent from the keyboard instead).

import { CFG as C } from './config.js';
import { clamp, dist } from './random.js';

const CY = C.pitchH / 2;

// Home spots (attacking +x); mirrored for a team attacking -x.
const SPOTS = [
  [70, CY],
  [300, 170],
  [300, 490],
  [520, 250],
  [520, 410],
];

function spotFor(world, p) {
  const dir = world.attackDir[p.team];
  const [bx, by] = SPOTS[p.i % 5];
  return { x: dir === 1 ? bx : C.pitchW - bx, y: by };
}

function goalX(world, team) {
  return world.attackDir[team] === 1 ? C.pitchW : 0;
}

function ownGoalX(world, team) {
  return world.attackDir[team] === 1 ? 0 : C.pitchW;
}

function nearestOpp(world, p, maxD = Infinity) {
  let best = null;
  let bestD = maxD;
  for (const o of world.players) {
    if (o.team === p.team) continue;
    const d = dist(o.x, o.y, p.x, p.y);
    if (d < bestD) { bestD = d; best = o; }
  }
  return { player: best, d: bestD };
}

function mostOpenMate(world, p) {
  let best = null;
  let bestScore = -Infinity;
  for (const q of world.players) {
    if (q.team !== p.team || q.i === p.i) continue;
    const pressure = nearestOpp(world, q).d;
    const forward = (q.x - p.x) * world.attackDir[p.team];
    const score = Math.min(pressure, 160) + forward * 0.35;
    if (score > bestScore) { bestScore = score; best = q; }
  }
  return best;
}

// One intent per player; `controlled[i] === true` means the human drives
// that player, so the AI leaves the slot empty.
export function aiIntents(world, controlled) {
  const b = world.ball;
  const intents = new Array(10).fill(null);
  const carrier = b.carrier >= 0 ? world.players[b.carrier] : null;

  for (const p of world.players) {
    if (controlled[p.i]) continue;
    if (p.aiT == null) p.aiT = world.rng() * C.aiThink;
    p.aiT -= 1 / 60;
    if (p.aiT > 0 && p.aiTarget && b.carrier === p.aiCarrierSeen) {
      // Keep running at the last decision until the next think tick.
      intents[p.i] = intentToward(world, p);
      continue;
    }
    p.aiT = C.aiThink;
    p.aiCarrierSeen = b.carrier;
    decide(world, p, carrier, intents);
    if (!intents[p.i]) intents[p.i] = intentToward(world, p);
  }
  return intents;
}

function intentToward(world, p) {
  const t = p.aiTarget || { x: p.x, y: p.y };
  const dx = t.x - p.x, dy = t.y - p.y;
  const d = Math.hypot(dx, dy);
  const it = {
    mx: d > 6 ? dx / d : 0,
    my: d > 6 ? dy / d : 0,
    sprint: d > 170 && p.stamina > 25,
    shoot: false,
    pass: false,
    clear: false,
    aimY: p.aiAimY || 0,
  };
  if (p.aiShootHold) it.shoot = true;
  if (p.aiPassTo != null) {
    it.pass = true;
    it.passTo = p.aiPassTo;
    p.aiPassTo = null;
  }
  if (p.aiClear) it.clear = true;
  return it;
}

function decide(world, p, carrier, intents) {
  const b = world.ball;
  const gx = goalX(world, p.team);
  const ogx = ownGoalX(world, p.team);
  p.aiShootHold = false;
  p.aiClear = false;
  p.aiAimY = 0;

  // ---- goalkeeper ----
  if (p.role === 'GK') {
    if (carrier === p) {
      // Hold the ball a beat, then clear it upfield.
      p.aiTarget = { x: p.x, y: p.y };
      if (p.carrierTime > 0.4) p.aiClear = true;
      return;
    }
    const lineX = ogx === 0 ? 34 : C.pitchW - 34;
    const ty = clamp(CY + (b.y - CY) * 0.55, CY - 78, CY + 78);
    if (b.carrier < 0 && dist(p.x, p.y, b.x, b.y) < 130 && Math.hypot(b.vx, b.vy) < 240) {
      p.aiTarget = { x: b.x, y: b.y }; // smother a slow loose ball
    } else {
      p.aiTarget = { x: lineX, y: ty };
    }
    return;
  }

  const myTeamHasBall = carrier && carrier.team === p.team;
  const oppHasBall = carrier && carrier.team !== p.team;

  // ---- I have the ball ----
  if (carrier === p) {
    const dGoal = dist(p.x, p.y, gx, CY);
    const press = nearestOpp(world, p);
    if (dGoal < C.aiShootRange && world.rng() < 0.75) {
      // Shoot: aim away from the keeper, charge harder from further out.
      const gk = world.players[(1 - p.team) * 5];
      p.aiAimY = gk.y > CY ? -0.55 : 0.55;
      const want = clamp(0.45 + dGoal / 700, 0.5, 0.92);
      if (p.charge < want) {
        p.aiShootHold = true;
        p.aiTarget = { x: gx, y: CY + p.aiAimY * 60 };
      }
      // Releasing happens when charge reaches `want`: the world shoots on
      // the tick the hold drops, so hold until then, then stop holding.
      if (p.charge >= want) p.aiShootHold = false;
      return;
    }
    if (press.d < C.aiPassPressure && world.rng() < 0.8) {
      const mate = mostOpenMate(world, p);
      if (mate) {
        p.aiPassTo = mate.i;
        p.aiTarget = { x: p.x, y: p.y };
        return;
      }
    }
    // Dribble toward goal, steering around the nearest defender.
    const tx = gx;
    let ty = CY + (p.y > CY ? -1 : 1) * 60;
    if (press.player && press.d < 90) {
      ty = p.y + (p.y < press.player.y ? -70 : 70);
    }
    p.aiTarget = { x: tx, y: clamp(ty, 60, C.pitchH - 60) };
    return;
  }

  // ---- my team has the ball: offer a passing lane / spread out ----
  if (myTeamHasBall) {
    const spot = spotFor(world, p);
    const pull = 0.35; // drift toward the ball's x so lanes stay open
    p.aiTarget = {
      x: clamp(spot.x + (b.x - spot.x) * pull, 60, C.pitchW - 60),
      y: clamp(spot.y + (b.y - spot.y) * 0.25, 50, C.pitchH - 50),
    };
    return;
  }

  // ---- loose ball: the closest outfielders chase it ----
  if (!carrier) {
    const rank = world.players
      .filter((q) => q.team === p.team && q.role !== 'GK')
      .map((q) => ({ q, d: dist(q.x, q.y, b.x, b.y) }))
      .sort((a, z) => a.d - z.d);
    if (rank[0] && rank[0].q.i === p.i) {
      p.aiTarget = { x: b.x, y: b.y };
      return;
    }
    if (rank[1] && rank[1].q.i === p.i) {
      p.aiTarget = { x: b.x + (p.x - b.x) * 0.2, y: b.y };
      return;
    }
  }

  // ---- opponents have the ball: press with the two nearest, mark the rest ----
  if (oppHasBall) {
    const rank = world.players
      .filter((q) => q.team === p.team && q.role !== 'GK')
      .map((q) => ({ q, d: dist(q.x, q.y, carrier.x, carrier.y) }))
      .sort((a, z) => a.d - z.d);
    const idx = rank.findIndex((r) => r.q.i === p.i);
    if (idx === 0 || (idx === 1 && rank[0].d > 130)) {
      p.aiTarget = { x: carrier.x, y: carrier.y }; // press the carrier
      return;
    }
    // Mark the nearest attacker, goal-side of them.
    const attackers = world.players
      .filter((q) => q.team !== p.team && q.role !== 'GK')
      .map((q) => ({ q, d: dist(q.x, q.y, p.x, p.y) }))
      .sort((a, z) => a.d - z.d);
    const mark = attackers[0] ? attackers[0].q : carrier;
    p.aiTarget = {
      x: clamp(mark.x + (ogx - mark.x) * 0.18, 40, C.pitchW - 40),
      y: clamp(mark.y + (CY - mark.y) * 0.12, 40, C.pitchH - 40),
    };
    return;
  }

  // Fallback: hold the formation spot.
  p.aiTarget = spotFor(world, p);
}
