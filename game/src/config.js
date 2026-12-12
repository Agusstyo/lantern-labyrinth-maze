// Lantern Labyrinth — every tuning number and colour in one place.
// The playfield is a fixed 1280x720 logical area; the renderer scales it to the
// window, so no rule below depends on the screen size. World logic reads only
// these constants, which keeps the simulation identical in the browser, in the
// screenshot scenes and in the headless Node test (verify-maze.mjs).

export const FIELD = { width: 1280, height: 720 };

/** The simulation's fixed step, in seconds: 60 updates a second whatever the display's rate. */
export const STEP = 1 / 60;

/** Layout of the logical screen: HUD bar on top, maze viewport left, map sidebar right. */
export const LAYOUT = {
  hudHeight: 64,
  view: { x: 16, y: 80, width: 880, height: 600 },
  sidebar: { x: 912, y: 80, width: 352, height: 600 },
  hintY: 700,
  tile: 44, // pixels per maze tile inside the viewport
};

/**
 * The five levels. Each maze grows, gains wardens and lanterns, and from level 2
 * a brass key locks the gate that blocks the way to the exit.
 * cols/rows are maze cells; the tile grid is (2*cols+1) x (2*rows+1).
 */
export const LEVELS = [
  { cols: 13, rows: 9,  wardens: 1, lanterns: 4, gems: 5, time: 95,  key: false, braid: 0.10 },
  { cols: 15, rows: 11, wardens: 1, lanterns: 5, gems: 6, time: 110, key: true,  braid: 0.12 },
  { cols: 17, rows: 11, wardens: 2, lanterns: 6, gems: 7, time: 125, key: true,  braid: 0.12 },
  { cols: 19, rows: 13, wardens: 2, lanterns: 7, gems: 8, time: 140, key: true,  braid: 0.14 },
  { cols: 21, rows: 13, wardens: 3, lanterns: 8, gems: 9, time: 155, key: true,  braid: 0.14 },
];

export const PLAYER = {
  speed: 6.2,        // tiles per second, walking
  sprintSpeed: 9.2,  // tiles per second with Shift held
  staminaMax: 100,
  staminaDrain: 30,  // per second while sprinting
  staminaRegen: 24,  // per second while not sprinting
  invulnerable: 2.0, // seconds of safety after a warden hit
  lightRadius: 4.6,  // tiles the lantern reveals around the player
  lightPerLantern: 0.25, // extra radius per lantern lit this level
  lightMaxBonus: 2.0,
};

export const WARDEN = {
  speed: 3.5,         // tiles per second; slower than the player, so flight works
  speedPerLevel: 0.15,
  chaseRange: 15,     // BFS distance at which a warden starts hunting
  repathEvery: 0.45,  // seconds between path recomputations
  stunAfterHit: 1.6,  // seconds a warden pauses after landing a hit
};

export const LIVES = 3;
export const MAX_LIVES = 5;
export const EXTRA_LIFE_EVERY = 2000; // score milestone that grants a life

export const SCORE = {
  gem: 50,
  lantern: 150,
  key: 100,
  gate: 50,
  levelClear: 400,
  perSecondLeft: 8,
  perLifeLeft: 50,
};

/** Lighting a lantern buys time back: the route you choose changes the clock. */
export const LANTERN_TIME_BONUS = 4;
/** Running out of time costs a life and refills the clock by this much. */
export const TIMEOUT_REFILL = 40;

/** Final grades by total score across all five levels. */
export const GRADES = [
  { grade: 'S', min: 7000 },
  { grade: 'A', min: 5500 },
  { grade: 'B', min: 4000 },
  { grade: 'C', min: 2500 },
  { grade: 'D', min: 0 },
];

export function gradeFor(score) {
  for (const row of GRADES) if (score >= row.min) return row.grade;
  return 'D';
}

/** Particle and floating-text pools, allocated once at boot. */
export const PARTICLE_POOL = 260;
export const FLOATER_POOL = 24;

export const PALETTE = {
  backdrop: '#0a0d12',
  panel: '#141a23',
  panelEdge: '#2b3646',
  floor: '#1c222c',
  floorAlt: '#202834',
  wall: '#33565e',
  wallTop: '#4a7d84',
  wallShadow: '#10151d',
  fog: '#05070a',
  dim: 'rgba(4,6,10,0.55)',
  playerCloak: '#e8a33d',
  playerTrim: '#8a5a1d',
  lanternGlow: '#ffca6a',
  exit: '#ffd94d',
  exitDeep: '#b8860b',
  gem: '#5fe3c0',
  key: '#ffd94d',
  gate: '#7a5a2e',
  warden: '#23202e',
  wardenEye: '#ff5a4d',
  text: '#f2ead8',
  muted: '#9aa7b5',
  danger: '#ff6b5e',
  good: '#7fe0a8',
  mapFloor: '#3d6a72',
  mapWall: '#141c26',
  mapDark: '#070a0f',
};

export const FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif';

/** Where the best score is kept between visits (this browser only). */
export const BEST_KEY = 'lantern-labyrinth.best';
