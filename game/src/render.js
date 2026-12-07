// Meadow Cup — the painter. One job: turn the world state into a frame on
// the canvas. Pitch, players, ball, scoreboard, overlays, confetti and the
// crowd are all drawn here; the simulation never touches the canvas.
import { PITCH, VIEW_W, VIEW_H, TEAMS } from './config.js';
import { createRandom } from './random.js';

export const SCREEN_TITLE = 'title';
export const SCREEN_PLAY = 'play';
export const SCREEN_PAUSED = 'paused';
export const SCREEN_GOAL = 'goal';
export const SCREEN_HALFTIME = 'halftime';
export const SCREEN_FULLTIME = 'fulltime';

const CONFETTI_COLORS = ['#ffd23e', '#ff5a5a', '#4ecb71', '#4aa8ff', '#ff9ff3', '#ffffff'];

export function createRenderer(canvas) {
  const ctx = canvas.getContext('2d');
  const scale = Math.min(
    (VIEW_W - PITCH.marginX * 2) / PITCH.w,
    (VIEW_H - PITCH.marginY * 2 - 30) / PITCH.h,
  );
  const ox = (VIEW_W - PITCH.w * scale) / 2;
  const oy = (VIEW_H - PITCH.h * scale) / 2 + 14;

  // The crowd: fixed seats around the pitch, generated once from a seed so
  // every frame (and every screenshot) shows the same crowd.
  const crowdRng = createRandom(20261207);
  const crowd = [];
  for (let i = 0; i < 340; i += 1) {
    const side = i % 4;
    let x;
    let y;
    if (side === 0) {
      x = ox + crowdRng.next() * PITCH.w * scale;
      y = oy - 14 - crowdRng.next() * 26;
    } else if (side === 1) {
      x = ox + crowdRng.next() * PITCH.w * scale;
      y = oy + PITCH.h * scale + 14 + crowdRng.next() * 26;
    } else if (side === 2) {
      x = ox - 14 - crowdRng.next() * 26;
      y = oy + crowdRng.next() * PITCH.h * scale;
    } else {
      x = ox + PITCH.w * scale + 14 + crowdRng.next() * 26;
      y = oy + crowdRng.next() * PITCH.h * scale;
    }
    crowd.push({ x, y, c: crowdRng.pick(['#f4f1de', '#ffd23e', '#ff8fa3', '#8ecae6', '#e07a5f', '#b7e4c7']), r: 3 + crowdRng.next() * 2.5 });
  }

  let confetti = [];
  let lastBall = null;
  let shake = 0;

  function toCanvas(x, y) {
    return { x: ox + x * scale, y: oy + y * scale };
  }

  function toPitch(cx, cy) {
    return { x: (cx - ox) / scale, y: (cy - oy) / scale };
  }

  function roundRect(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function drawPitch() {
    // Surround.
    ctx.fillStyle = '#123f27';
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    // Mowing stripes.
    const stripeW = PITCH.w / 10;
    for (let i = 0; i < 10; i += 1) {
      ctx.fillStyle = i % 2 === 0 ? '#2f9e57' : '#2a8f4f';
      ctx.fillRect(ox + i * stripeW * scale, oy, stripeW * scale + 1, PITCH.h * scale);
    }
    // Lines.
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.lineWidth = 2;
    ctx.strokeRect(ox, oy, PITCH.w * scale, PITCH.h * scale);
    ctx.beginPath();
    ctx.moveTo(ox + (PITCH.w / 2) * scale, oy);
    ctx.lineTo(ox + (PITCH.w / 2) * scale, oy + PITCH.h * scale);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(ox + (PITCH.w / 2) * scale, oy + (PITCH.h / 2) * scale, 62 * scale, 0, Math.PI * 2);
    ctx.stroke();
    // Penalty boxes.
    const boxW = 130 * scale;
    const boxH = 300 * scale;
    ctx.strokeRect(ox, oy + (PITCH.h / 2) * scale - boxH / 2, boxW, boxH);
    ctx.strokeRect(ox + PITCH.w * scale - boxW, oy + (PITCH.h / 2) * scale - boxH / 2, boxW, boxH);
    const sixW = 58 * scale;
    const sixH = 170 * scale;
    ctx.strokeRect(ox, oy + (PITCH.h / 2) * scale - sixH / 2, sixW, sixH);
    ctx.strokeRect(ox + PITCH.w * scale - sixW, oy + (PITCH.h / 2) * scale - sixH / 2, sixW, sixH);
    // Spots and corner arcs.
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.beginPath();
    ctx.arc(ox + (PITCH.w / 2) * scale, oy + (PITCH.h / 2) * scale, 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(ox + 92 * scale, oy + (PITCH.h / 2) * scale, 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(ox + (PITCH.w - 92) * scale, oy + (PITCH.h / 2) * scale, 3, 0, Math.PI * 2);
    ctx.fill();
    // Goals with nets.
    for (const side of [0, 1]) {
      const gx = side === 0 ? ox : ox + PITCH.w * scale;
      const top = oy + (PITCH.h / 2 - PITCH.goalH / 2) * scale;
      const gh = PITCH.goalH * scale;
      const depth = (side === 0 ? -1 : 1) * PITCH.goalDepth * scale * 0.6;
      ctx.fillStyle = 'rgba(255,255,255,0.16)';
      ctx.fillRect(Math.min(gx, gx + depth), top, Math.abs(depth), gh);
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(gx, top);
      ctx.lineTo(gx + depth, top);
      ctx.lineTo(gx + depth, top + gh);
      ctx.lineTo(gx, top + gh);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255,255,255,0.35)';
      ctx.lineWidth = 1;
      for (let i = 1; i < 6; i += 1) {
        ctx.beginPath();
        ctx.moveTo(gx + (depth * i) / 6, top);
        ctx.lineTo(gx + (depth * i) / 6, top + gh);
        ctx.stroke();
      }
      for (let i = 1; i < 8; i += 1) {
        ctx.beginPath();
        ctx.moveTo(gx, top + (gh * i) / 8);
        ctx.lineTo(gx + depth, top + (gh * i) / 8);
        ctx.stroke();
      }
    }
  }

  function drawCrowd(energy) {
    for (const fan of crowd) {
      const jump = energy > 0 ? Math.sin(performance.now() / 90 + fan.x) * energy * 7 : 0;
      ctx.fillStyle = fan.c;
      ctx.beginPath();
      ctx.arc(fan.x, fan.y - Math.max(0, jump), fan.r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function drawBall(ball) {
    const p = toCanvas(ball.x, ball.y);
    const speed = Math.hypot(ball.vx, ball.vy);
    if (speed > 260 && lastBall) {
      ctx.strokeStyle = 'rgba(255,255,255,0.45)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(lastBall.x, lastBall.y);
      ctx.lineTo(p.x, p.y);
      ctx.stroke();
    }
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    ctx.beginPath();
    ctx.ellipse(p.x + 3, p.y + 4, 9, 4, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(p.x, p.y, 8, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#222222';
    ctx.beginPath();
    ctx.arc(p.x, p.y, 3, 0, Math.PI * 2);
    ctx.fill();
    lastBall = p;
  }

  function drawPlayer(p, selected, hasBall, charging) {
    const pos = toCanvas(p.x, p.y);
    const team = TEAMS[p.team];
    const r = 15;
    // Shadow.
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    ctx.beginPath();
    ctx.ellipse(pos.x + 2, pos.y + 3, r, r * 0.45, 0, 0, Math.PI * 2);
    ctx.fill();
    // Kit.
    ctx.fillStyle = team.color;
    ctx.beginPath();
    ctx.arc(pos.x, pos.y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = team.dark;
    ctx.stroke();
    // Number.
    ctx.fillStyle = team.text;
    ctx.font = 'bold 13px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(p.num), pos.x, pos.y + 0.5);
    // Selection ring and marker.
    if (selected) {
      ctx.strokeStyle = '#ffd23e';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(pos.x, pos.y, r + 5, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = '#ffd23e';
      ctx.beginPath();
      ctx.moveTo(pos.x, pos.y - r - 14);
      ctx.lineTo(pos.x - 6, pos.y - r - 4);
      ctx.lineTo(pos.x + 6, pos.y - r - 4);
      ctx.closePath();
      ctx.fill();
      // Stamina bar under the controlled player.
      const w = 40;
      ctx.fillStyle = 'rgba(0,0,0,0.55)';
      roundRect(pos.x - w / 2, pos.y + r + 6, w, 6, 3);
      ctx.fill();
      ctx.fillStyle = p.stamina > 25 ? '#7fe0a4' : '#ff8a5a';
      roundRect(pos.x - w / 2 + 1, pos.y + r + 7, (w - 2) * (p.stamina / 100), 4, 2);
      ctx.fill();
    }
    // Shot-charge bar above the carrier while charging.
    if (hasBall && charging > 0) {
      const w = 46;
      ctx.fillStyle = 'rgba(0,0,0,0.6)';
      roundRect(pos.x - w / 2, pos.y - r - 22, w, 7, 3);
      ctx.fill();
      ctx.fillStyle = charging > 0.65 ? '#ff5a5a' : '#ffd23e';
      roundRect(pos.x - w / 2 + 1, pos.y - r - 21, (w - 2) * charging, 5, 2);
      ctx.fill();
    }
  }

  function drawScoreboard(state) {
    const mins = Math.floor(state.clockGame / 60);
    const secs = Math.floor(state.clockGame % 60);
    const clock = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
    const half = state.half === 1 ? '1st Half' : '2nd Half';
    const w = 480;
    const x = (VIEW_W - w) / 2;
    const y = 12;
    ctx.fillStyle = 'rgba(10,20,14,0.85)';
    roundRect(x, y, w, 44, 10);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.25)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.textBaseline = 'middle';
    ctx.font = 'bold 15px sans-serif';
    ctx.textAlign = 'left';
    ctx.fillStyle = '#e8e8e8';
    ctx.fillText(clock, x + 14, y + 23);
    ctx.textAlign = 'right';
    ctx.fillText(half, x + w - 14, y + 23);
    ctx.font = 'bold 22px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = TEAMS.home.color;
    ctx.fillText(TEAMS.home.short, x + 108, y + 23);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(`${state.score.home} - ${state.score.away}`, x + w / 2, y + 23);
    ctx.fillStyle = TEAMS.away.color;
    ctx.fillText(TEAMS.away.short, x + w - 108, y + 23);
    ctx.textAlign = 'center';
  }

  function overlay(title, lines, accent = '#ffffff') {
    ctx.fillStyle = 'rgba(8,16,11,0.62)';
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = accent;
    ctx.font = 'bold 64px sans-serif';
    ctx.fillText(title, VIEW_W / 2, VIEW_H / 2 - 70);
    ctx.fillStyle = '#ffffff';
    ctx.font = '22px sans-serif';
    lines.forEach((line, i) => {
      ctx.fillText(line, VIEW_W / 2, VIEW_H / 2 - 8 + i * 32);
    });
  }

  function draw(state, screen, ui) {
    ctx.save();
    if (shake > 0.5) {
      ctx.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);
      shake *= 0.86;
    }
    drawPitch();
    drawCrowd(ui.crowdEnergy || 0);
    const carrier = state.players.find((p) => p.id === state.ball.carrier) || null;
    for (const p of state.players) {
      drawPlayer(p, ui.selectedId === p.id, carrier === p, carrier === p ? p.charge : 0);
    }
    drawBall(state.ball);
    // Pass target: a faint line from the carrier toward the mouse while the
    // human holds the ball.
    if (ui.mousePitch && carrier && carrier.team === 'home' && ui.selectedId === carrier.id) {
      const from = toCanvas(carrier.x, carrier.y);
      const to = toCanvas(ui.mousePitch.x, ui.mousePitch.y);
      ctx.strokeStyle = 'rgba(255,210,62,0.5)';
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 6]);
      ctx.beginPath();
      ctx.moveTo(from.x, from.y);
      ctx.lineTo(to.x, to.y);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = 'rgba(255,210,62,0.85)';
      ctx.beginPath();
      ctx.arc(to.x, to.y, 5, 0, Math.PI * 2);
      ctx.fill();
    }
    drawScoreboard(state);
    if (ui.restartLabel) {
      ctx.textAlign = 'center';
      ctx.font = 'bold 20px sans-serif';
      ctx.fillStyle = '#ffd23e';
      ctx.fillText(ui.restartLabel, VIEW_W / 2, 78);
    }
    if (ui.muted) {
      ctx.textAlign = 'right';
      ctx.font = '14px sans-serif';
      ctx.fillStyle = 'rgba(255,255,255,0.7)';
      ctx.fillText('Muted (M)', VIEW_W - 16, VIEW_H - 14);
    }
    // Confetti.
    if (confetti.length > 0) {
      confetti = confetti.filter((c) => c.life > 0);
      for (const c of confetti) {
        c.x += c.vx;
        c.y += c.vy;
        c.vy += 0.12;
        c.life -= 1;
        ctx.globalAlpha = Math.max(0, c.life / 90);
        ctx.fillStyle = c.color;
        ctx.fillRect(c.x, c.y, 6, 9);
      }
      ctx.globalAlpha = 1;
    }
    ctx.restore();

    // Overlays sit above the shake so text stays readable.
    if (screen === SCREEN_TITLE) {
      overlay('MEADOW CUP', [
        'Meadow FC  vs  Brookside — 5-a-side, 3 real minutes',
        'WASD / arrows to move · Shift to sprint · Space to shoot (hold to charge)',
        'X or click to pass · P pause · M mute',
        'Press Enter to kick off',
      ], '#ffd23e');
    } else if (screen === SCREEN_GOAL && ui.banner) {
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#ffd23e';
      ctx.font = 'bold 84px sans-serif';
      ctx.fillText('GOAL!', VIEW_W / 2, VIEW_H / 2 - 40);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 28px sans-serif';
      ctx.fillText(ui.banner, VIEW_W / 2, VIEW_H / 2 + 30);
    } else if (screen === SCREEN_HALFTIME) {
      overlay('HALF TIME', [
        `${TEAMS.home.short} ${state.score.home} - ${state.score.away} ${TEAMS.away.short}`,
        'Second half — ends swap',
      ], '#ffd23e');
    } else if (screen === SCREEN_FULLTIME) {
      const s = state.stats;
      const posH = Math.round((s.home.possession / Math.max(1, s.home.possession + s.away.possession)) * 100);
      const posA = 100 - posH;
      const winner = state.score.home > state.score.away
        ? `${TEAMS.home.name} win!`
        : state.score.away > state.score.home
          ? `${TEAMS.away.name} win!`
          : 'A draw!';
      overlay('FULL TIME', [
        `${TEAMS.home.name} ${state.score.home} - ${state.score.away} ${TEAMS.away.name}  ·  ${winner}`,
        `Shots  ${s.home.shots} - ${s.away.shots}    On target  ${s.home.onTarget} - ${s.away.onTarget}`,
        `Possession  ${posH}% - ${posA}%`,
        'Press Enter to play again',
      ], '#ffd23e');
    } else if (screen === SCREEN_PAUSED) {
      overlay('PAUSED', ['Press P to resume'], '#ffffff');
    }
  }

  return {
    draw,
    toCanvas,
    toPitch,
    celebrate() {
      shake = 14;
      for (let i = 0; i < 130; i += 1) {
        confetti.push({
          x: VIEW_W / 2 + (Math.random() - 0.5) * 500,
          y: 60 + Math.random() * 80,
          vx: (Math.random() - 0.5) * 4,
          vy: 1 + Math.random() * 3,
          color: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
          life: 70 + Math.random() * 50,
        });
      }
    },
    addShake(amount) {
      shake = Math.max(shake, amount);
    },
  };
}
