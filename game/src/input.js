// Keyboard and mouse input. One job: turn raw events into a control object
// the world reads each step, plus edge-triggered actions (pass, pause, ...).
// Mouse position is reported in canvas pixels; main.js maps it to pitch
// coordinates for click-to-pass and shot aiming.
import { KEYS } from './config.js';

const ACTION_PASS = 1;
const ACTION_PAUSE = 2;
const ACTION_MUTE = 4;
const ACTION_CONFIRM = 8;

export { ACTION_PASS, ACTION_PAUSE, ACTION_MUTE, ACTION_CONFIRM };

export function createInput(canvas) {
  const down = new Set();
  let actions = 0;
  let mouse = { x: 0, y: 0, inside: false, clicked: null };
  let shootHeld = false;

  function key(e) {
    return e.code;
  }

  function onKeyDown(e) {
    const c = key(e);
    if (KEYS.up.includes(c) || KEYS.down.includes(c) || KEYS.left.includes(c) || KEYS.right.includes(c) || KEYS.shoot.includes(c)) {
      e.preventDefault();
    }
    if (e.repeat) return;
    down.add(c);
    if (KEYS.pass.includes(c)) actions |= ACTION_PASS;
    if (KEYS.pause.includes(c)) actions |= ACTION_PAUSE;
    if (KEYS.mute.includes(c)) actions |= ACTION_MUTE;
    if (KEYS.confirm.includes(c)) actions |= ACTION_CONFIRM;
    if (KEYS.shoot.includes(c)) shootHeld = true;
  }

  function onKeyUp(e) {
    const c = key(e);
    down.delete(c);
    if (KEYS.shoot.includes(c)) shootHeld = false;
  }

  function onMouseMove(e) {
    const r = canvas.getBoundingClientRect();
    mouse.x = ((e.clientX - r.left) / r.width) * canvas.width;
    mouse.y = ((e.clientY - r.top) / r.height) * canvas.height;
    mouse.inside = true;
  }

  function onMouseDown(e) {
    onMouseMove(e);
    mouse.clicked = { x: mouse.x, y: mouse.y, at: performance.now() };
  }

  function onBlur() {
    down.clear();
    shootHeld = false;
  }

  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  canvas.addEventListener('mousemove', onMouseMove);
  canvas.addEventListener('mousedown', onMouseDown);
  window.addEventListener('blur', onBlur);

  function held(list) {
    return list.some((c) => down.has(c));
  }

  return {
    // Movement vector (-1..1 each axis) from WASD or the arrow keys.
    move() {
      let x = 0;
      let y = 0;
      if (held(KEYS.left)) x -= 1;
      if (held(KEYS.right)) x += 1;
      if (held(KEYS.up)) y -= 1;
      if (held(KEYS.down)) y += 1;
      if (x !== 0 && y !== 0) {
        const s = 1 / Math.SQRT2;
        x *= s;
        y *= s;
      }
      return { x, y };
    },
    sprint() {
      return held(KEYS.sprint);
    },
    isShootHeld() {
      return shootHeld;
    },
    mouse() {
      return mouse;
    },
    // Edge-triggered actions since the last call; each fires once.
    takeActions() {
      const a = actions;
      actions = 0;
      const clicked = mouse.clicked;
      mouse.clicked = null;
      return { actions: a, clicked };
    },
  };
}
