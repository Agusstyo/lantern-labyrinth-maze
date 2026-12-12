// Headless logic test for Lantern Labyrinth (Node, no browser).
// For seeds 1..20 across all five levels it asserts:
//   1. the exit is reachable from the start (BFS over the generated maze);
//   2. key/gate levels are solvable: the key is reachable with the gate shut,
//      the exit is not, and the exit opens up once the gate does;
//   3. the screenshot autopilot, playing by the real rules (wardens, timer,
//      lives all live), reaches the exit within its move budget;
//   4. generation is deterministic: the same seed builds the same maze hash.
// Run: node verify-maze.mjs   (exit code 0 = all checks pass)
import { LEVELS, STEP } from './game/src/config.js';
import { createRandom } from './game/src/random.js';
import { bfsDistances, bfsPath, generateMaze, mazeHash, tileIndex } from './game/src/maze.js';
import { createWorld, EVENT_LEVEL_CLEAR, EVENT_OVER, EVENT_WIN } from './game/src/world.js';
import { autopilotInput } from './game/src/shots.js';

let checks = 0;
let failures = 0;

function check(ok, label) {
  checks += 1;
  if (!ok) {
    failures += 1;
    console.log(`  FAIL ${label}`);
  }
  return ok;
}

function levelRandom(seed, levelIndex) {
  return createRandom((seed ^ Math.imul(levelIndex + 1, 2654435761)) | 0);
}

for (let seed = 1; seed <= 20; seed += 1) {
  for (let levelIndex = 0; levelIndex < LEVELS.length; levelIndex += 1) {
    const level = LEVELS[levelIndex];
    const tag = `seed ${seed} level ${levelIndex + 1}`;

    // 1 + 4: reachability and determinism straight from the generator.
    const mazeA = generateMaze(level.cols, level.rows, levelRandom(seed, levelIndex), level.braid);
    const mazeB = generateMaze(level.cols, level.rows, levelRandom(seed, levelIndex), level.braid);
    check(mazeHash(mazeA) === mazeHash(mazeB), `${tag}: determinism (same seed, same maze)`);
    const toExit = bfsPath(mazeA, mazeA.start.x, mazeA.start.y, mazeA.exit.x, mazeA.exit.y, null);
    check(toExit !== null && toExit.length > 1, `${tag}: exit reachable (solution ${toExit ? toExit.length - 1 : 'none'} steps)`);

    // 2 + 3: the world as the game builds it, played by the autopilot.
    const world = createWorld(seed);
    // Jump straight to the level under test without disturbing its maze stream.
    while (world.state.levelIndex < levelIndex) world.advanceLevel();
    const state = world.state;
    if (state.gate) {
      const blocked = new Set([tileIndex(state.maze, state.gate.x, state.gate.y)]);
      const shut = bfsDistances(state.maze, state.maze.start.x, state.maze.start.y, blocked);
      check(shut[tileIndex(state.maze, state.key.x, state.key.y)] >= 0, `${tag}: key reachable with gate shut`);
      check(shut[tileIndex(state.maze, state.maze.exit.x, state.maze.exit.y)] === -1, `${tag}: gate truly blocks the exit`);
      const open = bfsPath(state.maze, state.maze.start.x, state.maze.start.y, state.maze.exit.x, state.maze.exit.y, null);
      check(open !== null, `${tag}: exit reachable once the gate opens`);
    }

    const solutionSteps = state.maze.solution.length - 1;
    const moveBudget = solutionSteps * 4 + 320;
    const maxSteps = 60 * 420;
    let steps = 0;
    let cleared = false;
    while (steps < maxSteps) {
      const events = world.step(STEP, autopilotInput(world, 'win', 0));
      steps += 1;
      if (events & (EVENT_LEVEL_CLEAR | EVENT_WIN)) {
        cleared = true;
        break;
      }
      if (events & EVENT_OVER) break;
      if (state.levelMoves > moveBudget) break;
    }
    check(cleared, `${tag}: autopilot reaches exit (moves ${state.levelMoves}/${moveBudget}, lives ${Math.max(0, state.lives)}, ${(steps / 60).toFixed(1)}s sim)`);
  }
  console.log(`seed ${seed}: levels 1-${LEVELS.length} checked (${checks} checks so far, ${failures} failures)`);
}

console.log('');
if (failures === 0) {
  console.log(`VERIFY-MAZE: ALL ${checks} CHECKS PASSED (seeds 1-20 x ${LEVELS.length} levels)`);
} else {
  console.log(`VERIFY-MAZE: ${failures} of ${checks} CHECKS FAILED`);
  process.exitCode = 1;
}
