// The rules of Lantern Labyrinth, with no drawing and no browser in it: maze
// levels, the lantern-bearer, patrolling wardens, lanterns to light, gems, a
// key and its gate, the countdown, lives, score and the explored map that
// fills in as you walk. step() advances one fixed step and returns what
// happened as bit flags, so the caller can play sounds and switch screens
// without the world knowing about either.
//
// Movement is tile-to-tile with smooth interpolation: an entity stands on a
// tile, then glides to the next. The move counter ticks once per tile entered,
// the timer counts down every step, and every tile the lantern light reaches
// is written into the explored map the minimap draws.
import {
  EXTRA_LIFE_EVERY, LANTERN_TIME_BONUS, LEVELS, LIVES, MAX_LIVES, PLAYER,
  SCORE, TIMEOUT_REFILL, WARDEN, PARTICLE_POOL, FLOATER_POOL,
} from './config.js';
import { createRandom, pick, shuffle } from './random.js';
import {
  bfsDistances, bfsPath, generateMaze, isFloor, tileIndex, visibleTiles,
} from './maze.js';

export const EVENT_LANTERN = 1;
export const EVENT_GEM = 2;
export const EVENT_KEY = 4;
export const EVENT_GATE = 8;
export const EVENT_HIT = 16;
export const EVENT_TIMEOUT = 32;
export const EVENT_LEVEL_CLEAR = 64;
export const EVENT_WIN = 128;
export const EVENT_OVER = 256;
export const EVENT_EXTRA_LIFE = 512;

const DIRS = [
  { x: 1, y: 0 },
  { x: -1, y: 0 },
  { x: 0, y: 1 },
  { x: 0, y: -1 },
];

function makeWalker(x, y) {
  return {
    tile: { x, y },       // tile the walker is heading into (or standing on)
    from: { x, y },       // tile the current glide started from
    t: 1,                 // glide progress 0..1; 1 means standing on `tile`
    dir: { x: 1, y: 0 },  // facing, for drawing
    px: x, py: y,         // interpolated position in tile coordinates
  };
}

export function createWorld(seed) {
  const state = {
    seed,
    levelIndex: 0,
    level: null,          // the LEVELS row in play
    maze: null,
    player: makeWalker(1, 1),
    wardens: [],
    lanterns: [],         // {x, y, lit}
    gems: [],             // {x, y, taken}
    key: null,            // {x, y, taken} or null
    gate: null,           // {x, y, open} or null
    hasKey: false,
    explored: null,       // Uint8Array: tiles the lantern has ever reached
    visible: null,        // Uint8Array: tiles in sight right now
    exploredCount: 0,
    floorCount: 0,
    score: 0,
    lives: LIVES,
    nextLifeAt: EXTRA_LIFE_EVERY,
    moves: 0,             // tiles entered this run — the "counted" in timed and counted
    levelMoves: 0,
    elapsed: 0,           // seconds this run
    levelElapsed: 0,
    timeLeft: 0,          // countdown for the level in play
    lanternsLit: 0,
    totalLanternsLit: 0,
    gemsTaken: 0,
    stamina: PLAYER.staminaMax,
    invulnerable: 0,
    waypoint: null,       // {x, y, path} set by a mouse click
    camera: { x: 1, y: 1 }, // viewport centre in tile coordinates
    particles: [],
    floaters: [],
    banner: { text: '', t: 0 },
    shake: 0,
    clearBonus: 0,        // bonus breakdown of the last level cleared
    clearTimeBonus: 0,
    won: false,
    over: false,
    levelCleared: false,  // set for one step when the exit is reached
    random: createRandom(seed),
  };
  for (let i = 0; i < PARTICLE_POOL; i += 1) {
    state.particles.push({ active: false, x: 0, y: 0, vx: 0, vy: 0, life: 0, maxLife: 1, color: '#fff', size: 2 });
  }
  for (let i = 0; i < FLOATER_POOL; i += 1) {
    state.floaters.push({ active: false, x: 0, y: 0, text: '', life: 0, color: '#fff' });
  }

  function setBanner(text, seconds = 2.4) {
    state.banner.text = text;
    state.banner.t = seconds;
  }

  function burst(x, y, color, count, speed = 3.2) {
    let spawned = 0;
    for (const p of state.particles) {
      if (p.active) continue;
      const angle = state.random() * Math.PI * 2;
      const v = speed * (0.35 + state.random() * 0.85);
      p.active = true;
      p.x = x; p.y = y;
      p.vx = Math.cos(angle) * v;
      p.vy = Math.sin(angle) * v - 1.2;
      p.maxLife = 0.5 + state.random() * 0.7;
      p.life = p.maxLife;
      p.color = color;
      p.size = 1.6 + state.random() * 2.6;
      spawned += 1;
      if (spawned >= count) break;
    }
  }

  function floater(x, y, text, color) {
    for (const f of state.floaters) {
      if (f.active) continue;
      f.active = true;
      f.x = x; f.y = y; f.text = text; f.color = color; f.life = 1.15;
      return;
    }
  }

  function addScore(points, x, y, label) {
    state.score += points;
    if (label) floater(x, y - 0.4, label, '#ffd94d');
    if (state.score >= state.nextLifeAt && state.lives < MAX_LIVES) {
      state.lives += 1;
      state.nextLifeAt += EXTRA_LIFE_EVERY;
      floater(state.player.px, state.player.py - 1, 'EXTRA LIFE', '#7fe0a8');
      setBanner('An extra lantern flares to life — +1 life');
      return EVENT_EXTRA_LIFE;
    }
    if (state.score >= state.nextLifeAt) state.nextLifeAt += EXTRA_LIFE_EVERY;
    return 0;
  }

  /** Tiles a walker may enter: floor, plus the gate once it stands open. */
  function passable(x, y) {
    if (!isFloor(state.maze, x, y)) return false;
    if (state.gate && !state.gate.open && state.gate.x === x && state.gate.y === y) return false;
    return true;
  }

  function blockedSet() {
    if (!state.gate || state.gate.open) return null;
    return new Set([tileIndex(state.maze, state.gate.x, state.gate.y)]);
  }

  /** Light radius grows with every lantern lit this level. */
  function lightRadius() {
    const bonus = Math.min(PLAYER.lightMaxBonus, state.lanternsLit * PLAYER.lightPerLantern);
    return PLAYER.lightRadius + bonus;
  }

  function refreshVision() {
    const p = state.player.tile;
    visibleTiles(state.maze, p.x, p.y, lightRadius() + 0.6, state.visible);
    for (let i = 0; i < state.visible.length; i += 1) {
      if (state.visible[i] && !state.explored[i]) {
        state.explored[i] = 1;
        state.exploredCount += 1;
      }
    }
  }

  /**
   * Place the key and gate for a keyed level. The gate sits on the solution
   * path about three-fifths along; the key hides at a dead end (or far tile)
   * that stays reachable with the gate shut, so the level is always solvable.
   * If no such pair exists for this maze, the level simply has no gate.
   */
  function placeKeyAndGate(level) {
    state.key = null;
    state.gate = null;
    state.hasKey = false;
    if (!level.key) return;
    const maze = state.maze;
    const solution = maze.solution;
    if (solution.length < 12) return;
    const gateAt = solution[Math.floor(solution.length * 0.6)];
    const blocked = new Set([tileIndex(maze, gateAt.x, gateAt.y)]);
    const reach = bfsDistances(maze, maze.start.x, maze.start.y, blocked);
    // The gate must truly block the exit, or it is decoration.
    if (reach[tileIndex(maze, maze.exit.x, maze.exit.y)] !== -1) return;
    const candidates = maze.deadEnds.filter((t) => reach[tileIndex(maze, t.x, t.y)] > 6);
    let keyTile = null;
    if (candidates.length > 0) {
      keyTile = pick(state.random, candidates);
    } else {
      let bestD = 8;
      for (const t of maze.floors) {
        const d = reach[tileIndex(maze, t.x, t.y)];
        if (d > bestD && !(t.x === gateAt.x && t.y === gateAt.y)) {
          bestD = d;
          keyTile = t;
        }
      }
    }
    if (!keyTile) return;
    state.gate = { x: gateAt.x, y: gateAt.y, open: false };
    state.key = { x: keyTile.x, y: keyTile.y, taken: false };
  }

  /** Scatter lanterns at dead ends first (worth the detour), gems anywhere far. */
  function placePickups(level) {
    const maze = state.maze;
    const taken = new Set([
      tileIndex(maze, maze.start.x, maze.start.y),
      tileIndex(maze, maze.exit.x, maze.exit.y),
    ]);
    if (state.key) taken.add(tileIndex(maze, state.key.x, state.key.y));
    if (state.gate) taken.add(tileIndex(maze, state.gate.x, state.gate.y));

    const ends = shuffle(state.random, [...maze.deadEnds]);
    const far = shuffle(state.random, maze.floors.filter(
      (t) => maze.distances[tileIndex(maze, t.x, t.y)] >= 8,
    ));
    const lanternSpots = [];
    for (const t of [...ends, ...far]) {
      if (lanternSpots.length >= level.lanterns) break;
      const i = tileIndex(maze, t.x, t.y);
      if (taken.has(i)) continue;
      taken.add(i);
      lanternSpots.push(t);
    }
    state.lanterns = lanternSpots.map((t) => ({ x: t.x, y: t.y, lit: false }));

    const gemSpots = [];
    for (const t of far) {
      if (gemSpots.length >= level.gems) break;
      const i = tileIndex(maze, t.x, t.y);
      if (taken.has(i)) continue;
      taken.add(i);
      gemSpots.push(t);
    }
    state.gems = gemSpots.map((t) => ({ x: t.x, y: t.y, taken: false }));
  }

  /** Wardens spawn far from the start, spread apart, ready to patrol. */
  function placeWardens(level) {
    const maze = state.maze;
    const far = shuffle(state.random, maze.floors.filter(
      (t) => maze.distances[tileIndex(maze, t.x, t.y)] >= 14,
    ));
    state.wardens = [];
    for (const t of far) {
      if (state.wardens.length >= level.wardens) break;
      const tooClose = state.wardens.some(
        (w) => Math.abs(w.tile.x - t.x) + Math.abs(w.tile.y - t.y) < 8,
      );
      if (tooClose) continue;
      const w = makeWalker(t.x, t.y);
      w.path = null;
      w.repath = state.random() * WARDEN.repathEvery;
      w.patrol = null;
      w.stun = 0;
      w.hunting = false;
      state.wardens.push(w);
    }
  }

  function loadLevel(index) {
    state.levelIndex = index;
    const level = LEVELS[index];
    state.level = level;
    // Each level gets its own stream from the run seed: same run, same mazes.
    const levelRandom = createRandom((state.seed ^ Math.imul(index + 1, 2654435761)) | 0);
    state.maze = generateMaze(level.cols, level.rows, levelRandom, level.braid);
    state.random = levelRandom;
    const size = state.maze.width * state.maze.height;
    state.explored = new Uint8Array(size);
    state.visible = new Uint8Array(size);
    state.exploredCount = 0;
    state.floorCount = state.maze.floors.length;
    state.player = makeWalker(state.maze.start.x, state.maze.start.y);
    state.timeLeft = level.time;
    state.levelElapsed = 0;
    state.levelMoves = 0;
    state.lanternsLit = 0;
    state.waypoint = null;
    state.invulnerable = 0;
    state.stamina = PLAYER.staminaMax;
    state.levelCleared = false;
    state.camera.x = state.maze.start.x;
    state.camera.y = state.maze.start.y;
    for (const p of state.particles) p.active = false;
    for (const f of state.floaters) f.active = false;
    placeKeyAndGate(level);
    placePickups(level);
    placeWardens(level);
    refreshVision();
    if (state.gate) setBanner(`Level ${index + 1} — find the brass key, then reach the EXIT`);
    else setBanner(`Level ${index + 1} — light lanterns, reach the EXIT`);
  }

  function reset() {
    state.score = 0;
    state.lives = LIVES;
    state.nextLifeAt = EXTRA_LIFE_EVERY;
    state.moves = 0;
    state.elapsed = 0;
    state.totalLanternsLit = 0;
    state.gemsTaken = 0;
    state.won = false;
    state.over = false;
    state.clearBonus = 0;
    state.clearTimeBonus = 0;
    loadLevel(0);
  }

  /** Mouse control: walk to a clicked tile along the shortest route. With the
   * key in hand the gate counts as passable for routing — it opens on arrival. */
  function setWaypoint(tx, ty) {
    if (!passable(tx, ty) && !(state.hasKey && state.gate && state.gate.x === tx && state.gate.y === ty)) return false;
    const p = state.player.tile;
    const blocked = state.hasKey ? null : blockedSet();
    const path = bfsPath(state.maze, p.x, p.y, tx, ty, blocked);
    if (!path || path.length < 2) return false;
    state.waypoint = { x: tx, y: ty, path };
    return true;
  }

  function beginGlide(walker, dx, dy) {
    walker.from.x = walker.tile.x;
    walker.from.y = walker.tile.y;
    walker.tile.x += dx;
    walker.tile.y += dy;
    walker.t = 0;
    walker.dir.x = dx;
    walker.dir.y = dy;
  }

  function glide(walker, dt, speed) {
    if (walker.t >= 1) return false;
    walker.t = Math.min(1, walker.t + speed * dt);
    walker.px = walker.from.x + (walker.tile.x - walker.from.x) * walker.t;
    walker.py = walker.from.y + (walker.tile.y - walker.from.y) * walker.t;
    return walker.t >= 1;
  }

  /** Everything that happens the moment the player arrives on a new tile. */
  function onPlayerTile() {
    let events = 0;
    const { x, y } = state.player.tile;
    state.moves += 1;
    state.levelMoves += 1;
    refreshVision();

    for (const lantern of state.lanterns) {
      if (!lantern.lit && lantern.x === x && lantern.y === y) {
        lantern.lit = true;
        state.lanternsLit += 1;
        state.totalLanternsLit += 1;
        state.timeLeft += LANTERN_TIME_BONUS;
        burst(x, y, '#ffca6a', 16);
        floater(x, y - 0.5, `+${SCORE.lantern}  +${LANTERN_TIME_BONUS}s`, '#ffca6a');
        events |= addScore(SCORE.lantern, x, y, null);
        events |= EVENT_LANTERN;
        refreshVision(); // the wider light reveals more of the map at once
      }
    }
    for (const gem of state.gems) {
      if (!gem.taken && gem.x === x && gem.y === y) {
        gem.taken = true;
        state.gemsTaken += 1;
        burst(x, y, '#5fe3c0', 10, 2.4);
        events |= addScore(SCORE.gem, x, y, `+${SCORE.gem}`);
        events |= EVENT_GEM;
      }
    }
    if (state.key && !state.key.taken && state.key.x === x && state.key.y === y) {
      state.key.taken = true;
      state.hasKey = true;
      burst(x, y, '#ffd94d', 18);
      floater(x, y - 0.5, 'BRASS KEY!', '#ffd94d');
      setBanner('Key in hand — the gate will open. Head for the EXIT');
      events |= addScore(SCORE.key, x, y, null);
      events |= EVENT_KEY;
    }
    if (state.gate && !state.gate.open && state.hasKey) {
      const nearGate = Math.abs(state.gate.x - x) + Math.abs(state.gate.y - y) <= 1;
      if (nearGate) {
        state.gate.open = true;
        burst(state.gate.x, state.gate.y, '#c9a35f', 20);
        floater(state.gate.x, state.gate.y - 0.5, 'GATE OPEN', '#ffd94d');
        setBanner('The gate grinds open — the way out is clear');
        events |= addScore(SCORE.gate, state.gate.x, state.gate.y, null);
        events |= EVENT_GATE;
      }
    }
    if (x === state.maze.exit.x && y === state.maze.exit.y) {
      events |= clearLevel();
    }
    return events;
  }

  function clearLevel() {
    state.clearTimeBonus = Math.round(state.timeLeft) * SCORE.perSecondLeft;
    state.clearBonus = SCORE.levelClear + state.clearTimeBonus + state.lives * SCORE.perLifeLeft;
    state.score += state.clearBonus;
    burst(state.maze.exit.x, state.maze.exit.y, '#ffd94d', 42, 4.2);
    if (state.levelIndex >= LEVELS.length - 1) {
      state.won = true;
      return EVENT_WIN | EVENT_LEVEL_CLEAR;
    }
    state.levelCleared = true;
    return EVENT_LEVEL_CLEAR;
  }

  /** Called by the shell after the level-clear screen: build the next maze. */
  function advanceLevel() {
    if (state.won || state.over) return;
    loadLevel(state.levelIndex + 1);
  }

  function loseLife(cause) {
    state.lives -= 1;
    state.shake = 0.45;
    if (state.lives <= 0) {
      state.over = true;
      return EVENT_OVER;
    }
    if (cause === 'timeout') {
      state.timeLeft = TIMEOUT_REFILL;
      setBanner(`Time ran out — a lantern gutters. ${state.lives} ${state.lives === 1 ? 'life' : 'lives'} left, +${TIMEOUT_REFILL}s`);
      return EVENT_TIMEOUT;
    }
    setBanner(`A warden snuffs your light! ${state.lives} ${state.lives === 1 ? 'life' : 'lives'} left`);
    return EVENT_HIT;
  }

  function stepPlayer(dt, input) {
    let events = 0;
    const player = state.player;
    if (state.invulnerable > 0) state.invulnerable = Math.max(0, state.invulnerable - dt);

    // Stamina: sprinting is a tool with a cost, not a free gear.
    const wantSprint = input.sprint && state.stamina > 1;
    if (wantSprint && player.t < 1) state.stamina = Math.max(0, state.stamina - PLAYER.staminaDrain * dt);
    else state.stamina = Math.min(PLAYER.staminaMax, state.stamina + PLAYER.staminaRegen * dt);
    const speed = wantSprint ? PLAYER.sprintSpeed : PLAYER.speed;

    if (player.t >= 1) {
      // Standing on a tile: choose the next step. A held direction cancels a
      // mouse waypoint; otherwise the waypoint path steers.
      let dx = input.dirX;
      let dy = input.dirY;
      if (dx !== 0 || dy !== 0) {
        state.waypoint = null;
      } else if (state.waypoint) {
        const path = state.waypoint.path;
        // Drop path tiles already reached (the glide target is path[1] style).
        while (path.length > 0 && path[0].x === player.tile.x && path[0].y === player.tile.y) path.shift();
        if (path.length === 0) {
          state.waypoint = null;
        } else {
          dx = Math.sign(path[0].x - player.tile.x);
          dy = Math.sign(path[0].y - player.tile.y);
        }
      }
      if ((dx !== 0 || dy !== 0) && passable(player.tile.x + dx, player.tile.y + dy)) {
        beginGlide(player, dx, dy);
      } else if (dx !== 0 || dy !== 0) {
        player.dir.x = dx;
        player.dir.y = dy; // face the wall: a dead end you can feel coming
        if (state.waypoint && !passable(player.tile.x + dx, player.tile.y + dy)) state.waypoint = null;
      }
    }
    if (glide(player, dt, speed)) events |= onPlayerTile();
    return events;
  }

  function stepWarden(warden, dt) {
    if (warden.stun > 0) {
      warden.stun = Math.max(0, warden.stun - dt);
      return;
    }
    const speed = WARDEN.speed + WARDEN.speedPerLevel * state.levelIndex;
    warden.repath -= dt;
    if (warden.t >= 1) {
      if (warden.repath <= 0 || !warden.path || warden.path.length === 0) {
        warden.repath = WARDEN.repathEvery;
        const p = state.player.tile;
        const toPlayer = bfsPath(state.maze, warden.tile.x, warden.tile.y, p.x, p.y, blockedSet());
        const dist = toPlayer ? toPlayer.length - 1 : Infinity;
        warden.hunting = dist <= WARDEN.chaseRange;
        if (warden.hunting) {
          warden.path = toPlayer;
        } else {
          // Patrol: drift to a random far floor tile, then choose another.
          if (!warden.patrol || (warden.patrol.x === warden.tile.x && warden.patrol.y === warden.tile.y)) {
            warden.patrol = pick(state.random, state.maze.floors);
          }
          warden.path = bfsPath(state.maze, warden.tile.x, warden.tile.y, warden.patrol.x, warden.patrol.y, blockedSet());
        }
      }
      if (warden.path && warden.path.length > 1) {
        const next = warden.path[1];
        const dx = Math.sign(next.x - warden.tile.x);
        const dy = Math.sign(next.y - warden.tile.y);
        if (passable(warden.tile.x + dx, warden.tile.y + dy)) {
          beginGlide(warden, dx, dy);
          warden.path.shift();
        } else {
          warden.path = null;
          warden.repath = 0;
        }
      }
    }
    glide(warden, dt, speed);
  }

  function checkWardenTouch() {
    if (state.invulnerable > 0 || state.won || state.over) return 0;
    const p = state.player;
    for (const w of state.wardens) {
      const dx = w.px - p.px;
      const dy = w.py - p.py;
      if (dx * dx + dy * dy < 0.42) {
        state.invulnerable = PLAYER.invulnerable;
        w.stun = WARDEN.stunAfterHit;
        w.path = null;
        burst(p.px, p.py, '#ff6b5e', 18, 3.6);
        // Knock the player back to the tile they came from: a wrong turn costs ground.
        p.tile.x = p.from.x;
        p.tile.y = p.from.y;
        p.t = 1;
        p.px = p.tile.x;
        p.py = p.tile.y;
        state.waypoint = null;
        refreshVision();
        return loseLife('warden');
      }
    }
    return 0;
  }

  function stepParticles(dt) {
    for (const p of state.particles) {
      if (!p.active) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += 2.2 * dt; // gentle gravity, sparks settle
      p.vx *= 0.985;
    }
    for (const f of state.floaters) {
      if (!f.active) continue;
      f.life -= dt;
      f.y -= 0.9 * dt;
      if (f.life <= 0) f.active = false;
    }
  }

  /**
   * One fixed step. `input` is {dirX, dirY, sprint}; a mouse waypoint, when
   * set, steers whenever no direction is held. Returns EVENT_* flags.
   */
  function step(dt, input) {
    let events = 0;
    state.levelCleared = false;
    if (state.banner.t > 0) state.banner.t = Math.max(0, state.banner.t - dt);
    if (state.shake > 0) state.shake = Math.max(0, state.shake - dt);
    stepParticles(dt);
    if (state.won || state.over) return events;

    state.elapsed += dt;
    state.levelElapsed += dt;
    state.timeLeft -= dt;
    if (state.timeLeft <= 0) {
      state.timeLeft = 0;
      events |= loseLife('timeout');
      if (state.over) return events;
    }

    events |= stepPlayer(dt, input);
    if (state.won || state.levelCleared) return events;
    for (const w of state.wardens) stepWarden(w, dt);
    events |= checkWardenTouch();

    // The camera eases after the player inside the simulation, so screenshot
    // scenes frame exactly what a played game frames.
    const ease = Math.min(1, dt * 7);
    state.camera.x += (state.player.px - state.camera.x) * ease;
    state.camera.y += (state.player.py - state.camera.y) * ease;
    return events;
  }

  /** Explored share of the maze's floor tiles, 0..1 — the map filling up. */
  function exploredShare() {
    if (!state.maze) return 0;
    let floorsSeen = 0;
    for (const t of state.maze.floors) {
      if (state.explored[tileIndex(state.maze, t.x, t.y)]) floorsSeen += 1;
    }
    return state.floorCount === 0 ? 0 : floorsSeen / state.floorCount;
  }

  reset();
  return { state, reset, step, setWaypoint, advanceLevel, exploredShare, passable };
}
