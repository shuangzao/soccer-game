// Riverside Cup — the browser entry point: the animation loop, the human
// player's intent, the pause/mute keys, and the `window.__riversideCup`
// handle the play test and the screenshot driver use.

import { CFG as C } from './config.js';
import { createWorld, startMatch, step } from './world.js';
import { aiIntents } from './ai.js';
import { createRenderer, VIEW_W, VIEW_H, screenToPitch } from './render.js';
import { createAudio } from './audio.js';
import { createInput, readIntent, consumeEdges } from './input.js';
import { stageShot } from './shots.js';

const canvas = document.getElementById('game');
canvas.width = VIEW_W;
canvas.height = VIEW_H;
const statusEl = document.getElementById('status');

const params = new URLSearchParams(location.search);
const seed = Number(params.get('seed') || 7);
const shot = params.get('shot');

const world = createWorld(seed);
const renderer = createRenderer(canvas);
const audio = createAudio();
const input = createInput(canvas);
input.ensureAudio = () => audio.ensure();

const view = {
  controlled: 3, // the home forward who takes the kickoff
  paused: false,
  muted: false,
};

let lastStatus = '';

if (shot) {
  stageShot(world, shot, seed);
  if (world.phase === 'play') view.controlled = pickControlled(world);
} else {
  world.phase = 'title';
}

// The human drives the home outfield player nearest the ball; the choice
// follows the ball, and never jumps while the player has the ball.
function pickControlled(w) {
  const b = w.ball;
  if (b.carrier >= 0 && world.players[b.carrier].team === 0) return b.carrier;
  let best = 3;
  let bestD = Infinity;
  for (const p of w.players) {
    if (p.team !== 0 || p.role === 'GK') continue;
    const d = Math.hypot(p.x - b.x, p.y - b.y);
    if (d < bestD) { bestD = d; best = p.i; }
  }
  // Let the keeper take over only when the ball is right on top of them.
  const gk = w.players[0];
  if (Math.hypot(gk.x - b.x, gk.y - b.y) < 70) return 0;
  return best;
}

function humanIntent() {
  const it = readIntent(input);
  // A click during play is a pass toward the clicked spot.
  if (input.click && world.phase === 'play' && !view.paused) {
    const rect = canvas.getBoundingClientRect();
    const sx = (input.click.x / rect.width) * VIEW_W;
    const sy = (input.click.y / rect.height) * VIEW_H;
    const pt = screenToPitch(sx, sy);
    it.pass = true;
    it.passX = pt.x;
    it.passY = pt.y;
  }
  return it;
}

function playEventSounds() {
  for (const ev of world.events) {
    if (ev.type === 'goal') { audio.cheer(true); audio.whistle('start'); }
    else if (ev.type === 'post') audio.post();
    else if (ev.type === 'shoot') audio.kick();
    else if (ev.type === 'pass') audio.pass();
    else if (ev.type === 'tackle') audio.tackle();
    else if (ev.type === 'save') audio.cheer(false);
    else if (ev.type === 'whistle') audio.whistle(ev.kind);
  }
}

function updateStatus() {
  const text = world.phase === 'title'
    ? 'Riverside Cup. Press Enter to kick off.'
    : world.phase === 'fulltime'
      ? `Full time. Riverside FC ${world.score[0]}, Northgate ${world.score[1]}. Press Enter to play again.`
      : `Riverside FC ${world.score[0]}, Northgate ${world.score[1]}. ${Math.floor(world.time * 0.5)} minutes played.`;
  if (text !== lastStatus) {
    lastStatus = text;
    statusEl.textContent = text;
  }
}

let last = performance.now();
let acc = 0;
let controlT = 0;
const DT = 1 / 60;

function frame(now) {
  requestAnimationFrame(frame);
  let dt = (now - last) / 1000;
  last = now;
  if (dt > 0.1) dt = 0.1;
  acc += dt;

  // Edge-triggered keys.
  if (input.pressed.has('enter')) {
    if (world.phase === 'title' || world.phase === 'fulltime') {
      audio.ensure();
      audio.click();
      startMatch(world);
      view.controlled = pickControlled(world);
      view.paused = false;
    }
  }
  if (input.pressed.has('pause') && world.phase === 'play') {
    view.paused = !view.paused;
    audio.click();
  }
  if (input.pressed.has('mute')) {
    view.muted = audio.toggleMute();
  }
  if (input.click && world.phase === 'title') {
    audio.ensure();
    audio.click();
    startMatch(world);
    view.controlled = pickControlled(world);
  } else if (input.click && world.phase === 'fulltime') {
    audio.ensure();
    startMatch(world);
    view.controlled = pickControlled(world);
  }

  while (acc >= DT) {
    acc -= DT;
    if (world.phase === 'play' && !view.paused) {
      const controlled = new Array(10).fill(false);
      controlled[view.controlled] = true;
      const intents = aiIntents(world, controlled);
      intents[view.controlled] = humanIntent();
      step(world, DT, intents);
      playEventSounds();
      controlT += DT;
      if (controlT > 0.5) {
        controlT = 0;
        view.controlled = pickControlled(world);
      }
    } else if (world.phase === 'goal' || world.phase === 'halftime') {
      step(world, DT, new Array(10).fill(null));
      playEventSounds();
    }
  }

  audio.crowdBed(renderer.state.cheer);
  renderer.draw(world, view, dt, now / 1000);
  updateStatus();
  consumeEdges(input);
}

requestAnimationFrame(frame);

// Debug handle for the play test and the screenshot driver.
window.__riversideCup = {
  world,
  view,
  start: () => { startMatch(world); view.controlled = pickControlled(world); },
  state: () => ({
    phase: world.phase,
    time: world.time,
    score: [...world.score],
    half: world.half,
    controlled: view.controlled,
    carrier: world.ball.carrier,
    ball: { x: Math.round(world.ball.x), y: Math.round(world.ball.y) },
    stats: JSON.parse(JSON.stringify(world.stats)),
  }),
};
