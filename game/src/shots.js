// The screenshot scenes behind ?shot=start|play|map|end. Each one plays the
// real rules forward from a fresh world, steered by a BFS autopilot that
// routes around wardens, detours to light lanterns, fetches the brass key and
// heads for the exit — so every frame is what a short real game looks like,
// and the same seed always gives the same frame. The autopilot is exported
// for verify-maze.mjs, which proves it can finish every maze it is given.
import { STEP } from './config.js';
import { bfsDistances, bfsPath, safePath, tileIndex } from './maze.js';
import {
  EVENT_LEVEL_CLEAR, EVENT_OVER, EVENT_WIN,
} from './world.js';
import { SCREEN_PLAY, SCREEN_TITLE, SCREEN_WIN } from './render.js';

const IDLE = { dirX: 0, dirY: 0, sprint: false };

function gateBlocked(state, pretendOpenWithKey) {
  if (!state.gate || state.gate.open) return null;
  if (pretendOpenWithKey && state.hasKey) return null;
  return new Set([tileIndex(state.maze, state.gate.x, state.gate.y)]);
}

/** Extra path cost near wardens: the autopilot prefers corridors they are not in. */
function dangerMap(state) {
  const danger = new Map();
  const blocked = gateBlocked(state, false);
  for (const warden of state.wardens) {
    const dist = bfsDistances(state.maze, warden.tile.x, warden.tile.y, blocked);
    for (let y = 0; y < state.maze.height; y += 1) {
      for (let x = 0; x < state.maze.width; x += 1) {
        const d = dist[tileIndex(state.maze, x, y)];
        if (d < 0 || d > 3) continue;
        const index = tileIndex(state.maze, x, y);
        danger.set(index, (danger.get(index) ?? 0) + (4 - d) * 9 + (d === 0 ? 60 : 0));
      }
    }
  }
  return danger;
}

function nearestWardenDistance(state) {
  const p = state.player.tile;
  const dist = bfsDistances(state.maze, p.x, p.y, gateBlocked(state, false));
  let best = Infinity;
  for (const warden of state.wardens) {
    const d = dist[tileIndex(state.maze, warden.tile.x, warden.tile.y)];
    if (d >= 0 && d < best) best = d;
  }
  return best;
}

/** Where the autopilot wants to go next, by mode. */
function chooseTarget(state, mode, lanternTarget) {
  if (mode === 'seek') {
    // Walk toward the nearest warden: staging for a frame with danger in view.
    const p = state.player.tile;
    const dist = bfsDistances(state.maze, p.x, p.y, gateBlocked(state, true));
    let best = null;
    let bestD = Infinity;
    for (const warden of state.wardens) {
      const d = dist[tileIndex(state.maze, warden.tile.x, warden.tile.y)];
      if (d >= 0 && d < bestD) {
        bestD = d;
        best = warden.tile;
      }
    }
    if (best) return { x: best.x, y: best.y };
  }
  if (state.gate && !state.gate.open && !state.hasKey && state.key && !state.key.taken) {
    return { x: state.key.x, y: state.key.y };
  }
  if (mode === 'tour' && state.lanternsLit < lanternTarget) {
    const p = state.player.tile;
    const dist = bfsDistances(state.maze, p.x, p.y, gateBlocked(state, true));
    let best = null;
    let bestD = Infinity;
    for (const lantern of state.lanterns) {
      if (lantern.lit) continue;
      const d = dist[tileIndex(state.maze, lantern.x, lantern.y)];
      if (d >= 0 && d < bestD) {
        bestD = d;
        best = lantern;
      }
    }
    if (best) return { x: best.x, y: best.y };
  }
  return { x: state.maze.exit.x, y: state.maze.exit.y };
}

/**
 * One step of autopilot steering: {dirX, dirY, sprint} for world.step.
 * Routes with safePath (warden-aware Dijkstra); sprints when a warden is close.
 */
export function autopilotInput(world, mode = 'win', lanternTarget = 0) {
  const state = world.state;
  if (state.won || state.over) return IDLE;
  const target = chooseTarget(state, mode, lanternTarget);
  const p = state.player.tile;
  if (p.x === target.x && p.y === target.y) return IDLE;
  // 'bold' and 'seek' take the plain shortest route with no warden avoidance,
  // the way a hurried player does; the other modes route around danger.
  const path = (mode === 'bold' || mode === 'seek')
    ? bfsPath(state.maze, p.x, p.y, target.x, target.y, gateBlocked(state, true))
    : safePath(state.maze, p.x, p.y, target.x, target.y, gateBlocked(state, true), dangerMap(state));
  if (!path || path.length < 2) return IDLE;
  const next = path[1];
  const sprint = mode !== 'bold' && mode !== 'seek'
    && nearestWardenDistance(state) <= 5 && state.stamina > 12;
  return {
    dirX: Math.sign(next.x - p.x),
    dirY: Math.sign(next.y - p.y),
    sprint,
  };
}

/** Run the autopilot until `done(state)` holds or the step budget runs out.
 * With advance=false a level clear stops the run instead of building the next
 * maze (the play scene must stay mid-run on its level). */
function runUntil(world, mode, lanternTarget, done, maxSteps, advance = true) {
  let steps = 0;
  while (steps < maxSteps) {
    if (done(world.state)) break;
    const events = world.step(STEP, autopilotInput(world, mode, lanternTarget));
    steps += 1;
    if (events & EVENT_OVER) break;
    if ((events & EVENT_LEVEL_CLEAR) && !(events & EVENT_WIN)) {
      if (!advance) break;
      world.advanceLevel();
    }
    if (events & EVENT_WIN) break;
  }
  return steps;
}

/** True when a warden is close AND on explored ground, so the frame shows it. */
function wardenInView(state) {
  const p = state.player.tile;
  const dist = bfsDistances(state.maze, p.x, p.y, gateBlocked(state, false));
  for (const warden of state.wardens) {
    const index = tileIndex(state.maze, warden.tile.x, warden.tile.y);
    if (dist[index] >= 0 && dist[index] <= 6 && state.explored[index]) return true;
  }
  return false;
}

/** Walking distance from the player to the exit tile. */
function exitDistance(state) {
  const p = state.player.tile;
  const dist = bfsDistances(state.maze, p.x, p.y, gateBlocked(state, true));
  const d = dist[tileIndex(state.maze, state.maze.exit.x, state.maze.exit.y)];
  return d < 0 ? Infinity : d;
}

function settleCamera(world, steps = 14) {
  for (let i = 0; i < steps; i += 1) world.step(STEP, IDLE);
}

/**
 * Set `world` to the named scene (start, play, map or end; any other name is
 * start) and return the screen to draw over it, the best score to show, and
 * whether the big map overlay is up.
 */
export function stageShot(name, world) {
  world.reset();
  if (name === 'play') {
    // Mid-run on level 1: three lanterns lit, the map about half filled, the
    // exit near and a warden in view — never so far as to clear the level.
    runUntil(world, 'tour', 3,
      (s) => (s.lanternsLit >= 3 && world.exploredShare() >= 0.40) || exitDistance(s) <= 7,
      60 * 120, false);
    runUntil(world, 'bold', 3,
      (s) => wardenInView(s) || exitDistance(s) <= 7 || world.exploredShare() >= 0.62,
      60 * 45, false);
    if (!wardenInView(world.state) && exitDistance(world.state) > 4) {
      runUntil(world, 'seek', 3,
        (s) => wardenInView(s) || nearestWardenDistance(s) <= 3 || exitDistance(s) <= 4,
        60 * 30, false);
    }
    settleCamera(world, 4);
    return { screen: SCREEN_PLAY, best: world.state.score, minimapBig: false };
  }
  if (name === 'map') {
    // Late run with the big map open: most of the labyrinth revealed.
    runUntil(world, 'tour', 4,
      () => world.exploredShare() >= 0.68,
      60 * 200);
    settleCamera(world, 8);
    return { screen: SCREEN_PLAY, best: world.state.score, minimapBig: true };
  }
  if (name === 'end') {
    // The autopilot plays the whole game by the real rules to the win screen,
    // detouring to light two lanterns per level on the way.
    runUntil(world, 'tour', 2, (s) => s.won, 60 * 1500);
    settleCamera(world, 6);
    return {
      screen: world.state.won ? SCREEN_WIN : SCREEN_PLAY,
      best: world.state.score,
      minimapBig: false,
    };
  }
  // start: the title over a living maze — a short tour so the map has begun to fill.
  runUntil(world, 'tour', 2,
    (s) => s.lanternsLit >= 2 || world.exploredShare() >= 0.22,
    60 * 40);
  settleCamera(world, 10);
  return { screen: SCREEN_TITLE, best: 0, minimapBig: false };
}
