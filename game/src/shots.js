// The screenshot scenes behind ?shot=start|play|goal|end. Each one plays the
// real rules forward from a fresh world for a fixed stretch, steered by the
// same AI that plays the game, so the frame is what a real match looks like
// and the same seed always gives the same frame.
import { STEP } from './config.js';
import {
  PHASE_FULLTIME, PHASE_GOAL, PHASE_PLAY, PHASE_KICKOFF,
} from './world.js';
import {
  SCREEN_FULLTIME, SCREEN_GOAL, SCREEN_PLAY, SCREEN_TITLE,
} from './render.js';

const START_STEPS = Math.round(0.4 / STEP); // still at the kickoff spots
const PLAY_SECONDS = 30;
const GOAL_LIMIT_SECONDS = 180;
const END_LIMIT_SECONDS = 700;

/** One autopilot step: both teams play themselves, then the world advances. */
function autopilotStep(world, ai) {
  ai.decide(world, 'home', null);
  ai.decide(world, 'away', null);
  return world.step(STEP);
}

function playUntil(world, ai, seconds, stop) {
  const steps = Math.round(seconds / STEP);
  for (let i = 0; i < steps; i += 1) {
    const events = autopilotStep(world, ai);
    if (stop && stop(events)) return true;
  }
  return false;
}

/**
 * Set `world` to the named scene (start, play, goal or end; any other name
 * is start) and return the screen to draw and the banner to show over it.
 */
export function stageShot(name, world, ai) {
  world.reset();
  if (name === 'play') {
    playUntil(world, ai, PLAY_SECONDS);
    return { screen: SCREEN_PLAY, banner: null };
  }
  if (name === 'goal') {
    const scored = playUntil(world, ai, GOAL_LIMIT_SECONDS, (events) => events.some((e) => e.type === 'goal'));
    if (!scored) {
      // No goal in the window: fall back to a live-play frame.
      return { screen: SCREEN_PLAY, banner: null };
    }
    const scorer = world.state.goalTeam;
    const s = world.state.score;
    return {
      screen: SCREEN_GOAL,
      banner: `${scorer === 'home' ? 'Meadow FC' : 'Brookside'} score!  ${s.home} - ${s.away}`,
    };
  }
  if (name === 'end') {
    playUntil(world, ai, END_LIMIT_SECONDS, () => world.state.phase === PHASE_FULLTIME);
    return { screen: SCREEN_FULLTIME, banner: null };
  }
  for (let i = 0; i < START_STEPS; i += 1) world.step(STEP);
  return { screen: SCREEN_TITLE, banner: null };
}
