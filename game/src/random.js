// Seeded randomness for Lantern Labyrinth (mulberry32): the same seed always
// generates the same mazes, the same lantern placements and the same warden
// patrols, which is what makes the screenshot scenes repeatable and the
// headless test able to assert determinism. Nothing in the game calls
// Math.random for gameplay; every random choice flows through here.

export function createRandom(seed) {
  let a = seed | 0;
  return function random() {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Integer in [0, n). */
export function randomInt(random, n) {
  return Math.floor(random() * n);
}

/** Pick one element of a non-empty array. */
export function pick(random, list) {
  return list[randomInt(random, list.length)];
}

/** Fisher-Yates shuffle in place, driven by the seeded generator. */
export function shuffle(random, list) {
  for (let i = list.length - 1; i > 0; i -= 1) {
    const j = randomInt(random, i + 1);
    const tmp = list[i];
    list[i] = list[j];
    list[j] = tmp;
  }
  return list;
}

/** A stable 32-bit hash of a tile coordinate, for per-tile visual variation. */
export function tileHash(x, y) {
  let h = (x * 374761393 + y * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
