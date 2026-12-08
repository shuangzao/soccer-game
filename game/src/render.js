// Riverside Cup — canvas rendering. One draw per frame: the arena, the
// crowd, the pitch, the players and the ball, then the scoreboard and the
// overlays (title, half time, GOAL!, full time, pause). Pure drawing: all
// match state lives in world.js.

import { CFG as C } from './config.js';
import { mulberry32, clamp } from './random.js';

const CY = C.pitchH / 2;
const HOME = { name: 'Riverside FC', short: 'RIV', kit: '#2563eb', trim: '#dbeafe', gk: '#f59e0b' };
const AWAY = { name: 'Northgate', short: 'NOR', kit: '#dc2626', trim: '#fee2e2', gk: '#7c3aed' };

// Logical canvas size; the page scales the canvas to the window.
export const VIEW_W = 1280;
export const VIEW_H = 800;

const SCALE = 0.94;
const OX = (VIEW_W - C.pitchW * SCALE) / 2;
const OY = 76;
const PW = C.pitchW * SCALE;
const PH = C.pitchH * SCALE;

function px(x) { return OX + x * SCALE; }
function py(y) { return OY + y * SCALE; }

export function teamInfo(team) {
  return team === 0 ? HOME : AWAY;
}

// Convert logical canvas pixels back to pitch units (for click-to-pass).
export function screenToPitch(sx, sy) {
  return { x: (sx - OX) / SCALE, y: (sy - OY) / SCALE };
}

export function createRenderer(canvas) {
  const ctx = canvas.getContext('2d');
  const crowd = [];
  {
    const rng = mulberry32(99);
    // A ring of supporters around the pitch, denser behind the goals.
    for (let i = 0; i < 300; i++) {
      const side = Math.floor(rng() * 4);
      let x, y;
      if (side === 0) { x = 8 + rng() * 1264; y = 66 + rng() * 6; }
      else if (side === 1) { x = 8 + rng() * 1264; y = 706 + rng() * 84; }
      else if (side === 2) { x = 8 + rng() * 130; y = 66 + rng() * 640; }
      else { x = 1142 + rng() * 130; y = 66 + rng() * 640; }
      crowd.push({
        x, y,
        hue: rng(),
        phase: rng() * Math.PI * 2,
        size: 3 + rng() * 3.5,
      });
    }
  }
  const confetti = [];
  const trail = [];
  const state = {
    cheer: 0,
    shake: 0,
    crowd,
    confetti,
    trail,
  };

  function spawnConfetti(x, y, n = 140) {
    for (let i = 0; i < n; i++) {
      confetti.push({
        x, y,
        vx: (Math.random() - 0.5) * 420,
        vy: -Math.random() * 380 - 60,
        g: 520,
        rot: Math.random() * Math.PI * 2,
        vr: (Math.random() - 0.5) * 12,
        w: 5 + Math.random() * 6,
        h: 3 + Math.random() * 5,
        color: ['#2563eb', '#dc2626', '#f59e0b', '#ffffff', '#22c55e'][i % 5],
        life: 2.4 + Math.random() * 1.4,
      });
    }
  }

  function drawPitch(t) {
    // Mowing stripes.
    for (let i = 0; i < 13; i++) {
      ctx.fillStyle = i % 2 === 0 ? '#2f9e44' : '#2a8f3d';
      ctx.fillRect(OX + (i * PW) / 13, OY, PW / 13 + 1, PH);
    }
    // Touchlines and markings.
    ctx.strokeStyle = 'rgba(255,255,255,0.9)';
    ctx.lineWidth = 2.5;
    ctx.strokeRect(OX, OY, PW, PH);
    ctx.beginPath();
    ctx.moveTo(OX + PW / 2, OY);
    ctx.lineTo(OX + PW / 2, OY + PH);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(OX + PW / 2, OY + PH / 2, 62 * SCALE, 0, Math.PI * 2);
    ctx.stroke();
    // Penalty boxes.
    const boxW = 150 * SCALE, boxH = 300 * SCALE;
    ctx.strokeRect(OX, OY + (PH - boxH) / 2, boxW, boxH);
    ctx.strokeRect(OX + PW - boxW, OY + (PH - boxH) / 2, boxW, boxH);
    const sixW = 62 * SCALE, sixH = 170 * SCALE;
    ctx.strokeRect(OX, OY + (PH - sixH) / 2, sixW, sixH);
    ctx.strokeRect(OX + PW - sixW, OY + (PH - sixH) / 2, sixW, sixH);
    // Penalty spots.
    ctx.fillStyle = 'rgba(255,255,255,0.9)';
    ctx.beginPath(); ctx.arc(OX + 108 * SCALE, OY + PH / 2, 3, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(OX + PW - 108 * SCALE, OY + PH / 2, 3, 0, Math.PI * 2); ctx.fill();
    // Corner arcs.
    ctx.lineWidth = 2;
    for (const [cx, cy, a0] of [
      [OX, OY, 0], [OX + PW, OY, Math.PI / 2],
      [OX + PW, OY + PH, Math.PI], [OX, OY + PH, -Math.PI / 2],
    ]) {
      ctx.beginPath();
      ctx.arc(cx, cy, 14, a0, a0 + Math.PI / 2);
      ctx.stroke();
    }
    void t;
  }

  function drawGoals() {
    for (const end of [0, 1]) {
      const gx = end === 0 ? OX : OX + PW;
      const dir = end === 0 ? -1 : 1;
      const top = OY + PH / 2 - C.goalHalf * SCALE;
      const bot = OY + PH / 2 + C.goalHalf * SCALE;
      // Net.
      ctx.fillStyle = 'rgba(255,255,255,0.10)';
      ctx.fillRect(gx + (dir < 0 ? -C.goalDepth * SCALE : 0), top, C.goalDepth * SCALE, bot - top);
      ctx.strokeStyle = 'rgba(255,255,255,0.35)';
      ctx.lineWidth = 1;
      for (let i = 1; i < 4; i++) {
        const ny = top + ((bot - top) * i) / 4;
        ctx.beginPath(); ctx.moveTo(gx, ny); ctx.lineTo(gx + dir * C.goalDepth * SCALE, ny); ctx.stroke();
      }
      for (let i = 1; i < 3; i++) {
        const nx = gx + dir * (C.goalDepth * SCALE * i) / 3;
        ctx.beginPath(); ctx.moveTo(nx, top); ctx.lineTo(nx, bot); ctx.stroke();
      }
      // Posts and crossbar.
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(gx, top); ctx.lineTo(gx + dir * C.goalDepth * SCALE, top);
      ctx.lineTo(gx + dir * C.goalDepth * SCALE, bot); ctx.lineTo(gx, bot);
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.arc(gx, top, 5, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(gx, bot, 5, 0, Math.PI * 2); ctx.fill();
    }
  }

  function drawPlayer(p, world, view) {
    const info = teamInfo(p.team);
    const x = px(p.x), y = py(p.y);
    const r = C.playerR * SCALE;
    // Shadow.
    ctx.fillStyle = 'rgba(0,0,0,0.30)';
    ctx.beginPath(); ctx.ellipse(x + 3, y + 5, r * 0.95, r * 0.55, 0, 0, Math.PI * 2); ctx.fill();
    // Controlled player: a bright ring and a YOU tag.
    if (view.controlled === p.i) {
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(x, y, r + 5, 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 11px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('YOU', x, y - r - 9);
    }
    // Kit.
    ctx.fillStyle = p.role === 'GK' ? info.gk : info.kit;
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.35)';
    ctx.lineWidth = 2;
    ctx.stroke();
    // Facing tick.
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + p.fx * (r + 4), y + p.fy * (r + 4));
    ctx.stroke();
    // Number.
    ctx.fillStyle = '#ffffff';
    ctx.font = `bold ${Math.round(r * 0.95)}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(p.num), x, y + 0.5);
    ctx.textBaseline = 'alphabetic';
    // Stagger flash: a tackled player blinks.
    if (p.stagger > 0 && Math.floor(p.stagger * 12) % 2 === 0) {
      ctx.fillStyle = 'rgba(255,255,255,0.45)';
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
    }
  }

  function drawBall(world) {
    const b = world.ball;
    trail.push({ x: px(b.x), y: py(b.y) });
    if (trail.length > 7) trail.shift();
    ctx.fillStyle = 'rgba(0,0,0,0.28)';
    ctx.beginPath(); ctx.ellipse(px(b.x) + 3, py(b.y) + 5, 9, 5, 0, 0, Math.PI * 2); ctx.fill();
    // Motion trail.
    for (let i = 0; i < trail.length - 1; i++) {
      ctx.fillStyle = `rgba(255,255,255,${0.05 + (i / trail.length) * 0.16})`;
      ctx.beginPath(); ctx.arc(trail[i].x, trail[i].y, 3 + i * 0.5, 0, Math.PI * 2); ctx.fill();
    }
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.arc(px(b.x), py(b.y), C.ballR * SCALE, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#1f2937';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.fillStyle = '#1f2937';
    ctx.beginPath(); ctx.arc(px(b.x) - 2, py(b.y) - 1, 2.2, 0, Math.PI * 2); ctx.fill();
  }

  function drawScoreboard(world, view) {
    ctx.fillStyle = '#101828';
    ctx.fillRect(0, 0, VIEW_W, 64);
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    ctx.fillRect(0, 62, VIEW_W, 2);
    const cy = 32;
    // Home chip.
    ctx.fillStyle = HOME.kit;
    roundRect(24, 14, 300, 36, 8); ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 17px system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('RIV  Riverside FC', 36, cy + 6);
    // Away chip.
    ctx.fillStyle = AWAY.kit;
    roundRect(VIEW_W - 324, 14, 300, 36, 8); ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.textAlign = 'right';
    ctx.fillText('Northgate  NOR', VIEW_W - 36, cy + 6);
    // Score + clock in the middle.
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 26px system-ui, sans-serif';
    ctx.textAlign = 'center';
    const clock = world.phase === 'title' ? '0:00' : clockTextOf(world);
    ctx.fillText(`${world.score[0]}  –  ${world.score[1]}`, VIEW_W / 2, cy - 2);
    ctx.font = 'bold 15px system-ui, sans-serif';
    ctx.fillStyle = '#fbbf24';
    const halfLabel = world.phase === 'fulltime' ? 'FULL TIME' : world.half === 1 ? '1ST HALF' : '2ND HALF';
    ctx.fillText(`${clock}  ·  ${halfLabel}`, VIEW_W / 2, cy + 18);
    if (view.muted) {
      ctx.font = 'bold 15px system-ui, sans-serif';
      ctx.fillStyle = '#9ca3af';
      ctx.textAlign = 'right';
      ctx.fillText('MUTED (M)', VIEW_W - 340, cy + 6);
      ctx.textAlign = 'center';
    }
  }

  function clockTextOf(world) {
    const m = Math.min(90, Math.floor(world.time * 0.5));
    const s = Math.floor((world.time * 0.5 - m) * 60);
    return `${m}:${String(s).padStart(2, '0')}`;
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

  function overlayPanel(title, lines, accent = '#ffffff') {
    ctx.fillStyle = 'rgba(8,12,20,0.62)';
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    ctx.textAlign = 'center';
    ctx.fillStyle = accent;
    ctx.font = 'bold 64px system-ui, sans-serif';
    ctx.fillText(title, VIEW_W / 2, 300);
    ctx.fillStyle = '#e5e7eb';
    ctx.font = '22px system-ui, sans-serif';
    lines.forEach((line, i) => ctx.fillText(line, VIEW_W / 2, 350 + i * 34));
  }

  function drawBottomBar(world, view) {
    // A solid strip so the hint text never fights the crowd behind it.
    ctx.fillStyle = '#0d1f14';
    ctx.fillRect(0, 700, VIEW_W, 100);
    const y = 724;
    ctx.textAlign = 'left';
    ctx.fillStyle = '#9ca3af';
    ctx.font = '15px system-ui, sans-serif';
    ctx.fillText('WASD / arrows move   ·   Shift sprint   ·   Space hold to shoot   ·   X / click pass   ·   P pause   ·   M mute', 24, y + 6);
    ctx.fillText('Riverside Cup — 3 minutes, 90 game minutes, 5-a-side', 24, y + 30);
    // Stamina + shot charge for the controlled player.
    const p = world.players[view.controlled];
    if (p && world.phase === 'play') {
      const bx = 900;
      ctx.fillStyle = '#1f2937';
      roundRect(bx, y - 6, 180, 12, 6); ctx.fill();
      ctx.fillStyle = p.stamina < 25 ? '#ef4444' : '#22c55e';
      roundRect(bx, y - 6, 180 * clamp(p.stamina / 100, 0, 1), 12, 6); ctx.fill();
      ctx.fillStyle = '#e5e7eb';
      ctx.font = 'bold 13px system-ui, sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText('STAMINA', bx, y + 26);
      if (p.charge > 0) {
        ctx.fillStyle = '#1f2937';
        roundRect(bx, y + 32, 180, 12, 6); ctx.fill();
        ctx.fillStyle = '#f59e0b';
        roundRect(bx, y + 32, 180 * p.charge, 12, 6); ctx.fill();
        ctx.fillStyle = '#fbbf24';
        ctx.fillText('SHOT POWER', bx, y + 58);
      }
    }
  }

  function drawFullTime(world) {
    overlayPanel('FULL TIME', [], '#ffffff');
    const s = world.stats;
    const posH = Math.round((s.possession[0] / Math.max(1, s.possession[0] + s.possession[1])) * 100);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 44px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`Riverside FC  ${world.score[0]} – ${world.score[1]}  Northgate`, VIEW_W / 2, 392);
    const rows = [
      ['Shots', s.shots[0], s.shots[1]],
      ['On target', s.onTarget[0], s.onTarget[1]],
      ['Possession', `${posH}%`, `${100 - posH}%`],
      ['Passes', s.passes[0], s.passes[1]],
      ['Tackles', s.tackles[0], s.tackles[1]],
      ['Corners', s.corners[0], s.corners[1]],
      ['Saves', s.saves[0], s.saves[1]],
    ];
    ctx.font = '20px system-ui, sans-serif';
    const top = 440;
    rows.forEach(([label, h, a], i) => {
      const y = top + i * 30;
      ctx.fillStyle = '#9ca3af';
      ctx.textAlign = 'center';
      ctx.fillText(label, VIEW_W / 2, y);
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'right';
      ctx.fillText(String(h), VIEW_W / 2 - 130, y);
      ctx.textAlign = 'left';
      ctx.fillText(String(a), VIEW_W / 2 + 130, y);
    });
    ctx.fillStyle = '#fbbf24';
    ctx.font = 'bold 22px system-ui, sans-serif';
    ctx.textAlign = 'center';
    const winner = world.score[0] === world.score[1] ? 'A hard-fought draw at Riverside Park.' :
      world.score[0] > world.score[1] ? 'Riverside FC take the Riverside Cup!' : 'Northgate steal it at Riverside Park!';
    ctx.fillText(winner, VIEW_W / 2, top + rows.length * 30 + 18);
    ctx.fillStyle = '#e5e7eb';
    ctx.font = '20px system-ui, sans-serif';
    ctx.fillText('Press Enter to play again', VIEW_W / 2, top + rows.length * 30 + 52);
  }

  function draw(world, view, dt, tNow) {
    // Events feed the crowd, the shake and the confetti.
    for (const ev of world.events) {
      if (ev.type === 'goal') {
        state.cheer = 1;
        state.shake = 14;
        spawnConfetti(px(world.ball.x), py(world.ball.y), 200);
      } else if (ev.type === 'post') {
        state.shake = 6;
      } else if (ev.type === 'save') {
        state.cheer = Math.max(state.cheer, 0.55);
      }
    }
    state.cheer = Math.max(0, state.cheer - dt * 0.25);
    state.shake = Math.max(0, state.shake - dt * 26);

    ctx.clearRect(0, 0, VIEW_W, VIEW_H);
    ctx.fillStyle = '#0d1f14';
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);

    // Crowd stands.
    ctx.fillStyle = '#16281c';
    ctx.fillRect(0, 64, VIEW_W, VIEW_H - 64);
    const bounce = state.cheer;
    for (const c of crowd) {
      const jump = bounce * Math.abs(Math.sin(tNow * 9 + c.phase)) * 5;
      const g = 0.55 + c.hue * 0.45;
      ctx.fillStyle = `hsl(${Math.floor(c.hue * 360)}, 55%, ${Math.floor(45 + g * 25)}%)`;
      ctx.beginPath();
      ctx.arc(c.x, c.y - jump, c.size, 0, Math.PI * 2);
      ctx.fill();
    }
    // Floodlight glow at the corners.
    const glow = ctx.createRadialGradient(60, 90, 10, 60, 90, 260);
    glow.addColorStop(0, 'rgba(255,255,220,0.10)');
    glow.addColorStop(1, 'rgba(255,255,220,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 64, 320, 320);

    ctx.save();
    if (state.shake > 0.3) {
      ctx.translate((Math.random() - 0.5) * state.shake, (Math.random() - 0.5) * state.shake);
    }
    drawPitch(tNow);
    drawGoals();
    for (const p of world.players) drawPlayer(p, world, view);
    drawBall(world);
    ctx.restore();

    // Confetti.
    for (let i = confetti.length - 1; i >= 0; i--) {
      const cf = confetti[i];
      cf.life -= dt;
      if (cf.life <= 0) { confetti.splice(i, 1); continue; }
      cf.vy += cf.g * dt;
      cf.x += cf.vx * dt;
      cf.y += cf.vy * dt;
      cf.rot += cf.vr * dt;
      ctx.save();
      ctx.translate(cf.x, cf.y);
      ctx.rotate(cf.rot);
      ctx.globalAlpha = Math.min(1, cf.life);
      ctx.fillStyle = cf.color;
      ctx.fillRect(-cf.w / 2, -cf.h / 2, cf.w, cf.h);
      ctx.restore();
    }
    ctx.globalAlpha = 1;

    drawScoreboard(world, view);
    drawBottomBar(world, view);

    if (world.phase === 'title') {
      overlayPanel('RIVERSIDE CUP', [
        '5-a-side football  ·  Riverside FC vs Northgate',
        'Three minutes on the clock, ninety on the board.',
        '',
        'Press Enter or click to kick off',
      ], '#ffffff');
      ctx.fillStyle = '#fbbf24';
      ctx.font = 'bold 22px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('WASD move  ·  Shift sprint  ·  Space hold to shoot  ·  X pass', VIEW_W / 2, 520);
    } else if (world.phase === 'halftime') {
      overlayPanel('HALF TIME', [
        `Riverside FC ${world.score[0]} – ${world.score[1]} Northgate`,
        'Second half kicks off in a moment…',
      ], '#fbbf24');
    } else if (world.phase === 'goal') {
      const info = teamInfo(world.lastScorer ?? 0);
      ctx.fillStyle = 'rgba(8,12,20,0.45)';
      ctx.fillRect(0, 260, VIEW_W, 150);
      ctx.textAlign = 'center';
      ctx.fillStyle = '#fbbf24';
      ctx.font = 'bold 84px system-ui, sans-serif';
      ctx.fillText('GOAL!', VIEW_W / 2, 340);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 30px system-ui, sans-serif';
      ctx.fillText(`${info.name} score!   ${world.score[0]} – ${world.score[1]}`, VIEW_W / 2, 388);
    } else if (world.phase === 'fulltime') {
      drawFullTime(world);
    }
    if (view.paused && world.phase === 'play') {
      overlayPanel('PAUSED', ['Press P to resume'], '#ffffff');
    }
  }

  return { draw, state, spawnConfetti };
}
