// Riverside Cup — keyboard, mouse and touch input. The game reads this each
// tick and turns it into one intent for the human-controlled player.

export function createInput(canvas) {
  const keys = new Set();
  const input = {
    keys,
    click: null, // { x, y } in canvas CSS pixels, consumed by main.js
    touchMove: null, // { x, y } virtual-stick direction, -1..1
    touchShoot: false,
    touchPass: false,
    pressed: new Set(), // keys pressed since the last tick (edge-triggered)
  };

  const KEYMAP = {
    KeyW: 'up', ArrowUp: 'up',
    KeyS: 'down', ArrowDown: 'down',
    KeyA: 'left', ArrowLeft: 'left',
    KeyD: 'right', ArrowRight: 'right',
    ShiftLeft: 'sprint', ShiftRight: 'sprint',
    Space: 'shoot',
    KeyX: 'pass',
    KeyP: 'pause',
    KeyM: 'mute',
    Enter: 'enter',
  };

  window.addEventListener('keydown', (e) => {
    const action = KEYMAP[e.code];
    if (!action) return;
    if (['up', 'down', 'left', 'right', 'shoot', 'sprint'].includes(action)) e.preventDefault();
    if (!e.repeat) input.pressed.add(action);
    keys.add(action);
    if (action === 'shoot') input.ensureAudio?.();
  });
  window.addEventListener('keyup', (e) => {
    const action = KEYMAP[e.code];
    if (action) keys.delete(action);
  });
  window.addEventListener('blur', () => keys.clear());

  canvas.addEventListener('pointerdown', (e) => {
    input.ensureAudio?.();
    const rect = canvas.getBoundingClientRect();
    input.click = { x: e.clientX - rect.left, y: e.clientY - rect.top };
  });

  // Touch: drag on the left half to run, tap the right half to pass,
  // hold the right half to charge a shot. Simple, and it never fights the
  // mouse path above.
  let touchStart = null;
  canvas.addEventListener('touchstart', (e) => {
    e.preventDefault();
    input.ensureAudio?.();
    const t = e.changedTouches[0];
    touchStart = { x: t.clientX, y: t.clientY, id: t.identifier };
  }, { passive: false });
  canvas.addEventListener('touchmove', (e) => {
    e.preventDefault();
    for (const t of e.changedTouches) {
      if (touchStart && t.identifier === touchStart.id) {
        const dx = (t.clientX - touchStart.x) / 60;
        const dy = (t.clientY - touchStart.y) / 60;
        input.touchMove = { x: Math.max(-1, Math.min(1, dx)), y: Math.max(-1, Math.min(1, dy)) };
      }
    }
  }, { passive: false });
  canvas.addEventListener('touchend', (e) => {
    for (const t of e.changedTouches) {
      if (touchStart && t.identifier === touchStart.id) {
        const moved = Math.hypot(t.clientX - touchStart.x, t.clientY - touchStart.y);
        if (moved < 12) input.touchPass = true; // a tap is a pass
        touchStart = null;
        input.touchMove = null;
      }
    }
  });

  return input;
}

// Turn the raw input state into a movement/shoot/pass intent. `aimY` is the
// vertical aim (-1 top .. 1 bottom) used when a shot is released.
export function readIntent(input) {
  let mx = 0, my = 0;
  if (input.keys.has('left')) mx -= 1;
  if (input.keys.has('right')) mx += 1;
  if (input.keys.has('up')) my -= 1;
  if (input.keys.has('down')) my += 1;
  if (input.touchMove) { mx = input.touchMove.x; my = input.touchMove.y; }
  const len = Math.hypot(mx, my);
  if (len > 1) { mx /= len; my /= len; }
  return {
    mx, my,
    sprint: input.keys.has('sprint'),
    shoot: input.keys.has('shoot') || input.touchShoot,
    pass: input.pressed.has('pass') || input.touchPass,
    aimY: my, // shooting while pushing up/down aims for that side
  };
}

export function consumeEdges(input) {
  input.pressed.clear();
  input.touchPass = false;
  input.click = null;
}
