// Maze generation and pathfinding for Lantern Labyrinth.
//
// A maze is a grid of tiles: TILE_WALL (solid stone) or TILE_FLOOR (walkable).
// Generation carves passages between cells with a recursive backtracker, then
// "braids" the maze by knocking through a few extra walls so routes loop
// instead of ending in quite so many dead ends — loops are what let a player
// shake a warden off. The exit is the floor tile farthest from the start by
// walking distance, so the way out is always worth finding.
//
// Everything here is pure: no DOM, no clock, no Math.random. The same seed
// builds the same maze in the browser and in the Node test.
import { pick, shuffle } from './random.js';

export const TILE_WALL = 0;
export const TILE_FLOOR = 1;

const DIRS = [
  { x: 1, y: 0 },
  { x: -1, y: 0 },
  { x: 0, y: 1 },
  { x: 0, y: -1 },
];

export function tileIndex(maze, x, y) {
  return y * maze.width + x;
}

export function inBounds(maze, x, y) {
  return x >= 0 && y >= 0 && x < maze.width && y < maze.height;
}

export function isFloor(maze, x, y) {
  return inBounds(maze, x, y) && maze.tiles[tileIndex(maze, x, y)] === TILE_FLOOR;
}

/**
 * Generate a maze of cols x rows cells. Returns the tile grid plus the start,
 * the exit, the solution path (start to exit), every dead end and every floor
 * tile — the raw material world.js uses to place lanterns, gems and wardens.
 */
export function generateMaze(cols, rows, random, braid) {
  const width = cols * 2 + 1;
  const height = rows * 2 + 1;
  const tiles = new Uint8Array(width * height); // all wall to begin with
  const maze = { width, height, tiles, cols, rows };

  // Recursive backtracker over cells. Cell (cx, cy) lives at tile (2cx+1, 2cy+1);
  // the wall tile between two cells is carved when the walk passes through.
  const visited = new Uint8Array(cols * rows);
  const stack = [{ cx: 0, cy: 0 }];
  visited[0] = 1;
  tiles[tileIndex(maze, 1, 1)] = TILE_FLOOR;
  while (stack.length > 0) {
    const cell = stack[stack.length - 1];
    const options = [];
    for (const d of DIRS) {
      const nx = cell.cx + d.x;
      const ny = cell.cy + d.y;
      if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
      if (visited[ny * cols + nx]) continue;
      options.push({ nx, ny, dx: d.x, dy: d.y });
    }
    if (options.length === 0) {
      stack.pop();
      continue;
    }
    const next = pick(random, options);
    tiles[tileIndex(maze, cell.cx * 2 + 1 + next.dx, cell.cy * 2 + 1 + next.dy)] = TILE_FLOOR;
    tiles[tileIndex(maze, next.nx * 2 + 1, next.ny * 2 + 1)] = TILE_FLOOR;
    visited[next.ny * cols + next.nx] = 1;
    stack.push({ cx: next.nx, cy: next.ny });
  }

  // Braiding: remove a fraction of the remaining interior walls that separate
  // two floor tiles, creating loops. Border walls are never touched.
  const braidWalls = [];
  for (let y = 1; y < height - 1; y += 1) {
    for (let x = 1; x < width - 1; x += 1) {
      if (tiles[tileIndex(maze, x, y)] !== TILE_WALL) continue;
      const horizontal = isFloor(maze, x - 1, y) && isFloor(maze, x + 1, y);
      const vertical = isFloor(maze, x, y - 1) && isFloor(maze, x, y + 1);
      if (horizontal !== vertical) braidWalls.push({ x, y });
    }
  }
  shuffle(random, braidWalls);
  const toRemove = Math.floor(braidWalls.length * braid);
  for (let i = 0; i < toRemove; i += 1) {
    tiles[tileIndex(maze, braidWalls[i].x, braidWalls[i].y)] = TILE_FLOOR;
  }

  const start = { x: 1, y: 1 };
  const distances = bfsDistances(maze, start.x, start.y, null);
  // The exit is the farthest reachable floor tile: the longest walk in the maze.
  let exit = { x: width - 2, y: height - 2 };
  let best = -1;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const d = distances[tileIndex(maze, x, y)];
      if (d > best) {
        best = d;
        exit = { x, y };
      }
    }
  }

  const solution = bfsPath(maze, start.x, start.y, exit.x, exit.y, null) ?? [];
  const deadEnds = [];
  const floors = [];
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (!isFloor(maze, x, y)) continue;
      floors.push({ x, y });
      let neighbours = 0;
      for (const d of DIRS) if (isFloor(maze, x + d.x, y + d.y)) neighbours += 1;
      if (neighbours === 1 && !(x === start.x && y === start.y) && !(x === exit.x && y === exit.y)) {
        deadEnds.push({ x, y });
      }
    }
  }

  return { ...maze, start, exit, solution, deadEnds, floors, distances };
}

/**
 * Breadth-first distances from (sx, sy) over floor tiles. `blocked` is an
 * optional Set of tile indexes treated as walls (a locked gate, for example).
 * Unreachable tiles keep distance -1.
 */
export function bfsDistances(maze, sx, sy, blocked) {
  const dist = new Int32Array(maze.width * maze.height).fill(-1);
  if (!isFloor(maze, sx, sy)) return dist;
  const queue = [tileIndex(maze, sx, sy)];
  dist[queue[0]] = 0;
  let head = 0;
  while (head < queue.length) {
    const index = queue[head];
    head += 1;
    const x = index % maze.width;
    const y = (index - x) / maze.width;
    for (const d of DIRS) {
      const nx = x + d.x;
      const ny = y + d.y;
      if (!isFloor(maze, nx, ny)) continue;
      const ni = tileIndex(maze, nx, ny);
      if (dist[ni] !== -1) continue;
      if (blocked && blocked.has(ni)) continue;
      dist[ni] = dist[index] + 1;
      queue.push(ni);
    }
  }
  return dist;
}

/**
 * Shortest path from (sx, sy) to (gx, gy) as a list of tiles including both
 * ends, or null when no route exists. `blocked` works as in bfsDistances.
 */
export function bfsPath(maze, sx, sy, gx, gy, blocked) {
  if (!isFloor(maze, sx, sy) || !isFloor(maze, gx, gy)) return null;
  const goal = tileIndex(maze, gx, gy);
  if (blocked && blocked.has(goal)) return null;
  const prev = new Int32Array(maze.width * maze.height).fill(-2);
  const startIndex = tileIndex(maze, sx, sy);
  prev[startIndex] = -1;
  const queue = [startIndex];
  let head = 0;
  while (head < queue.length) {
    const index = queue[head];
    head += 1;
    if (index === goal) break;
    const x = index % maze.width;
    const y = (index - x) / maze.width;
    for (const d of DIRS) {
      const nx = x + d.x;
      const ny = y + d.y;
      if (!isFloor(maze, nx, ny)) continue;
      const ni = tileIndex(maze, nx, ny);
      if (prev[ni] !== -2) continue;
      if (blocked && blocked.has(ni)) continue;
      prev[ni] = index;
      queue.push(ni);
    }
  }
  if (prev[goal] === -2) return null;
  const path = [];
  let cursor = goal;
  while (cursor !== -1) {
    path.push({ x: cursor % maze.width, y: Math.floor(cursor / maze.width) });
    cursor = prev[cursor];
  }
  path.reverse();
  return path;
}

/**
 * A warden-aware route: Dijkstra over floor tiles where stepping near a warden
 * costs extra, so the autopilot (and the mouse waypoint) prefer safe corridors.
 * `danger` maps tile index -> extra cost. Returns a path like bfsPath.
 */
export function safePath(maze, sx, sy, gx, gy, blocked, danger) {
  if (!isFloor(maze, sx, sy) || !isFloor(maze, gx, gy)) return null;
  const goal = tileIndex(maze, gx, gy);
  if (blocked && blocked.has(goal)) return null;
  const size = maze.width * maze.height;
  const cost = new Float64Array(size).fill(Infinity);
  const prev = new Int32Array(size).fill(-2);
  const startIndex = tileIndex(maze, sx, sy);
  cost[startIndex] = 0;
  prev[startIndex] = -1;
  // Small grid (at most ~1200 tiles): a simple open list with linear min-scan is fine.
  const open = [startIndex];
  const closed = new Uint8Array(size);
  while (open.length > 0) {
    let bestAt = 0;
    for (let i = 1; i < open.length; i += 1) if (cost[open[i]] < cost[open[bestAt]]) bestAt = i;
    const index = open.splice(bestAt, 1)[0];
    if (closed[index]) continue;
    closed[index] = 1;
    if (index === goal) break;
    const x = index % maze.width;
    const y = (index - x) / maze.width;
    for (const d of DIRS) {
      const nx = x + d.x;
      const ny = y + d.y;
      if (!isFloor(maze, nx, ny)) continue;
      const ni = tileIndex(maze, nx, ny);
      if (closed[ni]) continue;
      if (blocked && blocked.has(ni)) continue;
      const stepCost = 1 + (danger ? danger.get(ni) ?? 0 : 0);
      if (cost[index] + stepCost < cost[ni]) {
        cost[ni] = cost[index] + stepCost;
        prev[ni] = index;
        open.push(ni);
      }
    }
  }
  if (prev[goal] === -2) return null;
  const path = [];
  let cursor = goal;
  while (cursor !== -1) {
    path.push({ x: cursor % maze.width, y: Math.floor(cursor / maze.width) });
    cursor = prev[cursor];
  }
  path.reverse();
  return path;
}

/** Tiles within `radius` of (cx, cy) that have line of sight: walls block the view. */
export function visibleTiles(maze, cx, cy, radius, out) {
  out.fill(0);
  const r = Math.ceil(radius);
  for (let y = cy - r; y <= cy + r; y += 1) {
    for (let x = cx - r; x <= cx + r; x += 1) {
      if (!inBounds(maze, x, y)) continue;
      const dx = x - cx;
      const dy = y - cy;
      if (dx * dx + dy * dy > radius * radius) continue;
      if (hasLineOfSight(maze, cx, cy, x, y)) out[tileIndex(maze, x, y)] = 1;
    }
  }
  return out;
}

/** Bresenham line from (x0, y0) to (x1, y1); the target wall itself counts as seen. */
export function hasLineOfSight(maze, x0, y0, x1, y1) {
  let x = x0;
  let y = y0;
  const dx = Math.abs(x1 - x0);
  const dy = Math.abs(y1 - y0);
  const stepX = x0 < x1 ? 1 : -1;
  const stepY = y0 < y1 ? 1 : -1;
  let err = dx - dy;
  for (;;) {
    if (x === x1 && y === y1) return true;
    if (!(x === x0 && y === y0) && !isFloor(maze, x, y)) return false;
    const e2 = 2 * err;
    if (e2 > -dy) {
      err -= dy;
      x += stepX;
    }
    if (e2 < dx) {
      err += dx;
      y += stepY;
    }
  }
}

/** A short fingerprint of a maze, for the determinism check in the Node test. */
export function mazeHash(maze) {
  let h = 2166136261;
  for (let i = 0; i < maze.tiles.length; i += 1) {
    h ^= maze.tiles[i] + i;
    h = Math.imul(h, 16777619);
  }
  h ^= maze.exit.x * 131 + maze.exit.y * 17 + maze.width;
  return (h >>> 0).toString(16).padStart(8, '0');
}
