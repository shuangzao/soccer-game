// Meadow Cup — team AI. One job: write a control object for every player of
// a team each step. The human's player is skipped (main.js drives it);
// in screenshots and simulations the AI drives all ten.
//
// Behaviour: the carrier dribbles at the goal, shoots inside range, passes
// when pressed; off-ball players run to space; the nearest defender presses
// the carrier, the rest mark goal-side; the keeper tracks the ball on his
// line, dives at danger and clears upfield when he holds it.
import { PITCH, SPEED, SHOOT, STAMINA } from './config.js';

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function dist(ax, ay, bx, by) {
  return Math.hypot(ax - bx, ay - by);
}

export function createAI(rng) {
  // Per-player memory: decision timers and the shot-charge state.
  const memory = new Map();

  function mem(player) {
    let m = memory.get(player.id);
    if (!m) {
      m = { thinkT: rng.next() * 0.12, passCd: 0, charging: false, target: null };
      memory.set(player.id, m);
    }
    return m;
  }

  function seek(player, tx, ty, sprint) {
    const dx = tx - player.x;
    const dy = ty - player.y;
    const len = Math.hypot(dx, dy);
    if (len < 6) {
      player.control.mx = 0;
      player.control.my = 0;
    } else {
      player.control.mx = dx / len;
      player.control.my = dy / len;
    }
    player.control.sprint = !!sprint && len > 40;
  }

  function stop(player) {
    player.control.mx = 0;
    player.control.my = 0;
    player.control.sprint = false;
  }

  function decide(world, team, humanId) {
    const st = world.state;
    const players = st.players.filter((p) => p.team === team);
    const foes = st.players.filter((p) => p.team !== team);
    const ball = st.ball;
    const carrier = st.players.find((p) => p.id === ball.carrier) || null;
    const hasBall = carrier && carrier.team === team;
    const goalX = world.goalLineX(team);
    const ownX = world.ownGoalX(team);
    const my = st.attackDir[team];
    const ballSpeed = Math.hypot(ball.vx, ball.vy);

    for (const p of players) {
      if (humanId && p.id === humanId) continue;
      const m = mem(p);
      m.thinkT -= 1 / 60;
      m.passCd -= 1 / 60;
      // A tackle ends any shot being charged.
      if (carrier !== p) m.charging = false;
      const c = p.control;
      c.passTo = null;

      // --- goalkeeper ---
      if (p.role === 'gk') {
        if (ball.carrier === p.id) {
          // Hold it a beat, then clear upfield to the furthest forward.
          const fw = players.filter((q) => q.role === 'fw')
            .sort((a, b) => Math.abs(b.x - goalX) - Math.abs(a.x - goalX))[0];
          const target = fw || { x: PITCH.w / 2, y: PITCH.h / 2 };
          c.passTo = { x: clamp(target.x + my * 60, 80, PITCH.w - 80), y: target.y };
          stop(p);
          continue;
        }
        const danger = ballSpeed > 220 && ((my === 1 && ball.vx < 0) || (my === -1 && ball.vx > 0));
        const ballClose = dist(ball.x, ball.y, ownX, PITCH.h / 2) < 300;
        if (ball.shot && danger) {
          // A shot is coming: dive at where it will cross the goal line.
          const t = clamp((ownX - ball.x) / (ball.vx || 1), 0, 1.2);
          const iy = clamp(ball.y + ball.vy * t, PITCH.h / 2 - 90, PITCH.h / 2 + 90);
          seek(p, ownX === 0 ? 44 : PITCH.w - 44, iy, true);
        } else if (!ball.carrier && danger && ballClose) {
          // Dive: burst at the ball's line.
          const t = clamp((ownX - ball.x) / (ball.vx || 1), 0, 0.6);
          seek(p, ball.x + ball.vx * t, ball.y + ball.vy * t, true);
        } else {
          // Track the ball along the line, a step in front of it.
          const gx = ownX === 0 ? 46 : PITCH.w - 46;
          const gy = clamp(ball.y, PITCH.h / 2 - 110, PITCH.h / 2 + 110);
          seek(p, gx, gy, false);
        }
        continue;
      }

      // --- the ball carrier ---
      if (carrier === p) {
        const goalDist = dist(p.x, p.y, goalX, PITCH.h / 2);
        const gk = foes.find((q) => q.role === 'gk');
        const nearestFoe = foes.reduce((best, q) => {
          const d = dist(p.x, p.y, q.x, q.y);
          return d < best.d ? { q, d } : best;
        }, { q: null, d: Infinity });
        const pressed = nearestFoe.d < 55;

        if (m.charging) {
          // Keep holding until the shot is charged, then let go.
          c.shootHeld = true;
          if (p.charge >= 0.65) {
            c.shootHeld = false;
            m.charging = false;
          }
          seek(p, goalX, PITCH.h / 2, false);
          continue;
        }
        if (goalDist < SHOOT.range && (!pressed || goalDist < 260)) {
          // Shoot at the far post from the keeper — close in, even pressed.
          const farY = gk && gk.y < PITCH.h / 2
            ? PITCH.h / 2 + 62
            : PITCH.h / 2 - 62;
          const err = (rng.next() - 0.5) * 2 * SHOOT.aimError;
          c.aim = { x: goalX, y: clamp(farY + err, PITCH.h / 2 - 78, PITCH.h / 2 + 78) };
          c.shootHeld = true;
          m.charging = true;
          seek(p, goalX, PITCH.h / 2, false);
          continue;
        }
        if (pressed && m.passCd <= 0) {
          // Pass to the teammate with the most space ahead of the ball.
          let bestMate = null;
          let bestScore = -Infinity;
          for (const mate of players) {
            if (mate === p || mate.role === 'gk') continue;
            const forward = (mate.x - p.x) * my;
            const nearestOpp = Math.min(...foes.map((q) => dist(mate.x, mate.y, q.x, q.y)));
            const score = forward * 0.6 + nearestOpp - Math.abs(mate.y - PITCH.h / 2) * 0.2;
            if (score > bestScore) {
              bestScore = score;
              bestMate = mate;
            }
          }
          if (bestMate) {
            c.passTo = { x: bestMate.x + bestMate.vx * 0.25, y: bestMate.y + bestMate.vy * 0.25 };
            m.passCd = 0.9;
            continue;
          }
        }
        // Dribble at goal, steering around the nearest defender.
        let tx = goalX;
        let ty = PITCH.h / 2 + (p.y < PITCH.h / 2 ? -40 : 40);
        if (nearestFoe.q && nearestFoe.d < 80) {
          const side = p.y < nearestFoe.q.y ? -1 : 1;
          ty = clamp(p.y + side * 90, 60, PITCH.h - 60);
        }
        seek(p, tx, ty, goalDist > 260);
        continue;
      }

      // --- off the ball ---
      if (hasBall) {
        // Attack: run to space ahead of the ball, spread out.
        const spots = world.formation(my);
        const spot = spots[p.index];
        const tx = clamp(spot.x + (ball.x - PITCH.w / 2) * 0.35, 50, PITCH.w - 50);
        const ty = clamp(spot.y + (ball.y - PITCH.h / 2) * 0.35, 50, PITCH.h - 50);
        // Forwards push beyond the ball; defenders hold behind it.
        const push = p.role === 'fw' ? 70 * my : -30 * my;
        seek(p, clamp(tx + push, 50, PITCH.w - 50), ty, false);
      } else if (ball.carrier) {
        // Defend: closest outfield player presses, the rest mark goal-side.
        const ranked = players
          .filter((q) => q.role !== 'gk')
          .map((q) => ({ q, d: dist(q.x, q.y, ball.x, ball.y) }))
          .sort((a, b) => a.d - b.d);
        if (ranked[0] && ranked[0].q === p) {
          seek(p, ball.x, ball.y, dist(p.x, p.y, ball.x, ball.y) > 120);
        } else {
          const mark = foes
            .filter((q) => q.role !== 'gk')
            .reduce((best, q) => {
              const d = dist(p.x, p.y, q.x, q.y);
              return d < best.d ? { q, d } : best;
            }, { q: null, d: Infinity });
          if (mark.q) {
            // Stand between the marked man and our goal.
            const tx = mark.q.x + (ownX - mark.q.x) * 0.22;
            const ty = mark.q.y + (PITCH.h / 2 - mark.q.y) * 0.15;
            seek(p, tx, ty, false);
          } else {
            const spots = world.formation(my);
            seek(p, spots[p.index].x, spots[p.index].y, false);
          }
        }
      } else {
        // Loose ball: nearest chases it, the rest hold shape.
        const ranked = players
          .filter((q) => q.role !== 'gk')
          .map((q) => ({ q, d: dist(q.x, q.y, ball.x, ball.y) }))
          .sort((a, b) => a.d - b.d);
        if (ranked[0] && ranked[0].q === p) {
          seek(p, ball.x + ball.vx * 0.2, ball.y + ball.vy * 0.2, true);
        } else {
          const spots = world.formation(my);
          const spot = spots[p.index];
          seek(p, spot.x, spot.y, false);
        }
      }
    }
  }

  return { decide };
}
