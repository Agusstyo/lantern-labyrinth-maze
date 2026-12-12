// Keyboard and mouse input for Lantern Labyrinth. Held keys give a steering
// direction (the most recently pressed direction wins, so turns feel instant);
// one-shot presses (confirm, pause, map, restart) are queued as bit flags and
// taken once by the loop. A mouse click is queued with its position so the
// shell can turn it into a walk-to waypoint: keyboard and mouse both play.

export const ACTION_CONFIRM = 1;
export const ACTION_PAUSE = 2;
export const ACTION_MAP = 4;
export const ACTION_RESTART = 8;

const DIRS = new Map([
  ['ArrowUp', { x: 0, y: -1 }], ['KeyW', { x: 0, y: -1 }],
  ['ArrowDown', { x: 0, y: 1 }], ['KeyS', { x: 0, y: 1 }],
  ['ArrowLeft', { x: -1, y: 0 }], ['KeyA', { x: -1, y: 0 }],
  ['ArrowRight', { x: 1, y: 0 }], ['KeyD', { x: 1, y: 0 }],
]);
const CONFIRM = new Set(['Space', 'Enter']);
const PAUSE = new Set(['KeyP', 'Escape']);
const SPRINT = new Set(['ShiftLeft', 'ShiftRight']);

export function createInput(target) {
  const held = []; // direction codes in press order; the last one steers
  let sprint = false;
  let actions = 0;
  let click = null;

  window.addEventListener('keydown', (event) => {
    if (DIRS.has(event.code)) {
      if (!held.includes(event.code)) held.push(event.code);
    } else if (SPRINT.has(event.code)) {
      sprint = true;
    } else if (CONFIRM.has(event.code)) {
      if (!event.repeat) actions |= ACTION_CONFIRM;
    } else if (PAUSE.has(event.code)) {
      if (!event.repeat) actions |= ACTION_PAUSE;
    } else if (event.code === 'KeyM') {
      if (!event.repeat) actions |= ACTION_MAP;
    } else if (event.code === 'KeyR') {
      if (!event.repeat) actions |= ACTION_RESTART;
    } else return;
    event.preventDefault();
  });
  window.addEventListener('keyup', (event) => {
    const at = held.indexOf(event.code);
    if (at !== -1) held.splice(at, 1);
    if (SPRINT.has(event.code)) sprint = false;
  });
  // A key released while the tab is hidden never sends keyup: let go of everything.
  window.addEventListener('blur', () => {
    held.length = 0;
    sprint = false;
  });
  target.addEventListener('pointerdown', (event) => {
    actions |= ACTION_CONFIRM;
    click = { x: event.clientX, y: event.clientY };
  });

  return {
    /** Current steering: {dirX, dirY, sprint} for the world step. */
    steering() {
      const dir = held.length > 0 ? DIRS.get(held[held.length - 1]) : { x: 0, y: 0 };
      return { dirX: dir.x, dirY: dir.y, sprint };
    },
    /** The one-shot presses since the last call, as ACTION_* flags. */
    takeActions() {
      const taken = actions;
      actions = 0;
      return taken;
    },
    /** The last click since the previous call: {x, y} client coords, or null. */
    takeClick() {
      const taken = click;
      click = null;
      return taken;
    },
  };
}
