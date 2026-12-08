// Riverside Cup — screenshot staging. `?shot=start|play|goal|end&seed=N`
// puts the game in the exact state each dossier screenshot shows, by
// fast-forwarding the same AI-vs-AI simulation the balance test runs.
// Nothing here is a mock: every state is a real world state.

import { createWorld, startMatch, step } from './world.js';
import { aiIntents } from './ai.js';

const DT = 1 / 60;

function runAi(world, seconds) {
  const ticks = Math.round(seconds / DT);
  for (let i = 0; i < ticks; i++) {
    step(world, DT, aiIntents(world, new Array(10).fill(false)));
    if (world.phase === 'fulltime') break;
  }
}

function settleToPlay(world) {
  // After a goal celebration, step on until play resumes.
  let guard = 0;
  while (world.phase !== 'play' && world.phase !== 'fulltime' && guard < 600) {
    step(world, DT, aiIntents(world, new Array(10).fill(false)));
    guard++;
  }
}

// Stage `name` on `world` and return the world, ready to render.
export function stageShot(world, name, seed) {
  if (name === 'start') {
    // Title screen over the kickoff formation; nothing has kicked off.
    return world;
  }
  if (name === 'play') {
    startMatch(world);
    runAi(world, 62);
    settleToPlay(world);
    return world;
  }
  if (name === 'goal') {
    // Fast-forward AI-vs-AI matches until a goal is scored, then freeze
    // the celebration mid-banner.
    for (let attempt = 0; attempt < 5; attempt++) {
      const w = attempt === 0 ? world : createWorld(seed + attempt * 101);
      startMatch(w);
      let scored = false;
      for (let i = 0; i < 60 * 200 && !scored; i++) {
        step(w, DT, aiIntents(w, new Array(10).fill(false)));
        if (w.phase === 'goal') scored = true;
        if (w.phase === 'fulltime') break;
      }
      if (scored) {
        w.phaseT = 0; // the celebration starts when the page loads, so the
        // banner and confetti are still up when the driver captures it
        if (attempt > 0) {
          // Copy the scored world into the one we were given.
          Object.assign(world, w);
          world.players = w.players;
          world.ball = w.ball;
          world.stats = w.stats;
        }
        return world;
      }
    }
    // Fallback: a match that never scored still stages a live game.
    startMatch(world);
    runAi(world, 62);
    return world;
  }
  if (name === 'end') {
    startMatch(world);
    runAi(world, 200);
    return world;
  }
  return world;
}
