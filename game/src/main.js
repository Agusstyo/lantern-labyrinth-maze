// Boot and the one loop for Lantern Labyrinth: input is read every frame, the
// world advances in fixed 1/60 s steps (several in a slow frame, none in a
// fast one), and the renderer paints what is there. Screens: title, play,
// paused, level-clear, win and game over. Mouse clicks become walk-to
// waypoints; keyboard steering cancels them. Sounds are a small WebAudio
// synth, unlocked by the first interaction.
//
// ?seed=N fixes the mazes. ?shot=start|play|map|end (with &seed=N) stages
// that scene instead of running the loop, paints it twice and sets
// window.__shotReady for a screenshot.
import { BEST_KEY, STEP } from './config.js';
import { createWorld } from './world.js';
import {
  EVENT_GATE, EVENT_GEM, EVENT_HIT, EVENT_KEY, EVENT_LANTERN, EVENT_LEVEL_CLEAR,
  EVENT_OVER, EVENT_TIMEOUT, EVENT_WIN,
} from './world.js';
import {
  ACTION_CONFIRM, ACTION_MAP, ACTION_PAUSE, ACTION_RESTART, createInput,
} from './input.js';
import {
  createRenderer, SCREEN_CLEAR, SCREEN_OVER, SCREEN_PAUSED, SCREEN_PLAY, SCREEN_TITLE, SCREEN_WIN,
} from './render.js';
import { stageShot } from './shots.js';
import { createAudio } from './audio.js';

/** The longest frame the loop catches up on; a longer stall (a hidden tab) is dropped, not replayed. */
const MAX_FRAME = 0.25;
/** Seconds the level-clear screen lingers before the next maze (Space skips it). */
const CLEAR_SECONDS = 3.2;

const params = new URLSearchParams(window.location.search);
const shot = params.get('shot');
const seedParam = Number.parseInt(params.get('seed') ?? '', 10);
const seed = Number.isInteger(seedParam) ? seedParam : Math.floor(Math.random() * 4294967296);

const canvas = document.getElementById('game');
const status = document.getElementById('status');
const world = createWorld(seed);
const renderer = createRenderer(canvas);
const audio = createAudio();

function readBest() {
  try {
    return Number.parseInt(window.localStorage.getItem(BEST_KEY) ?? '0', 10) || 0;
  } catch {
    return 0;
  }
}

function saveBest(value) {
  try {
    window.localStorage.setItem(BEST_KEY, String(value));
  } catch {
    // Storage can be off (private windows): the best score then lasts this visit only.
  }
}

function runShot(name) {
  const scene = stageShot(name, world);
  let painted = 0;
  function paint() {
    renderer.draw(world.state, scene.screen, scene.best, { minimapBig: scene.minimapBig });
    painted += 1;
    if (painted < 2) requestAnimationFrame(paint);
    else window.__shotReady = true;
  }
  requestAnimationFrame(paint);
}

function runGame() {
  const input = createInput(canvas);
  let screen = SCREEN_TITLE;
  let best = readBest();
  let accumulator = 0;
  let last = performance.now();
  let minimapBig = false;
  let clearTimer = 0;

  // Screen readers (and anyone watching the page's text) hear the screen changes and each hit.
  function announce(message) {
    status.textContent = message;
  }

  function startGame() {
    world.reset();
    accumulator = 0;
    minimapBig = false;
    screen = SCREEN_PLAY;
    audio.click();
    announce('Playing. Light the lanterns and reach the exit.');
  }

  function finishRun(wonGame) {
    screen = wonGame ? SCREEN_WIN : SCREEN_OVER;
    if (world.state.score > best) {
      best = world.state.score;
      saveBest(best);
    }
    announce(wonGame
      ? `Labyrinth cleared. Score ${world.state.score}. Best ${best}.`
      : `Game over. Score ${world.state.score}. Best ${best}.`);
  }

  function handleEvents(events) {
    if (events & EVENT_LANTERN) audio.lantern();
    if (events & EVENT_GEM) audio.gem();
    if (events & EVENT_KEY) audio.key();
    if (events & EVENT_GATE) audio.gate();
    if (events & EVENT_HIT) {
      audio.hit();
      announce(world.state.lives === 1 ? 'Hit. 1 life left.' : `Hit. ${world.state.lives} lives left.`);
    }
    if (events & EVENT_TIMEOUT) audio.timeout();
    if (events & EVENT_WIN) {
      audio.win();
      finishRun(true);
    } else if (events & EVENT_OVER) {
      audio.over();
      finishRun(false);
    } else if (events & EVENT_LEVEL_CLEAR) {
      audio.clear();
      screen = SCREEN_CLEAR;
      clearTimer = CLEAR_SECONDS;
      announce(`Level ${world.state.levelIndex + 1} clear.`);
    }
  }

  function nextLevel() {
    world.advanceLevel();
    screen = SCREEN_PLAY;
    announce(`Level ${world.state.levelIndex + 1}.`);
  }

  function handleActions() {
    const actions = input.takeActions();
    const click = input.takeClick();
    if (actions !== 0 || click) audio.unlock();
    if (screen === SCREEN_PLAY && click && !(actions & ACTION_PAUSE)) {
      const tile = renderer.toTile(click.x, click.y, world.state);
      if (tile) world.setWaypoint(tile.x, tile.y);
    }
    if (actions & ACTION_RESTART && screen !== SCREEN_TITLE) {
      startGame();
      return;
    }
    if (actions & ACTION_CONFIRM && (screen === SCREEN_TITLE || screen === SCREEN_WIN || screen === SCREEN_OVER)) {
      startGame();
    } else if (actions & ACTION_CONFIRM && screen === SCREEN_CLEAR) {
      nextLevel();
    } else if (actions & ACTION_PAUSE && screen === SCREEN_PLAY) {
      screen = SCREEN_PAUSED;
      announce('Paused.');
    } else if (actions & (ACTION_PAUSE | ACTION_CONFIRM) && screen === SCREEN_PAUSED) {
      screen = SCREEN_PLAY;
      announce('Playing.');
    }
    if (actions & ACTION_MAP && screen === SCREEN_PLAY) minimapBig = !minimapBig;
  }

  function step() {
    const events = world.step(STEP, input.steering());
    handleEvents(events);
  }

  function frame(now) {
    requestAnimationFrame(frame);
    accumulator += Math.min((now - last) / 1000, MAX_FRAME);
    last = now;
    handleActions();
    if (screen === SCREEN_CLEAR) {
      clearTimer -= STEP;
      world.step(STEP, { dirX: 0, dirY: 0, sprint: false }); // particles keep drifting
      if (clearTimer <= 0) nextLevel();
    } else if (screen === SCREEN_PLAY) {
      while (accumulator >= STEP && screen === SCREEN_PLAY) {
        step();
        accumulator -= STEP;
      }
    } else {
      accumulator = 0;
    }
    renderer.draw(world.state, screen, best, { minimapBig });
  }

  // Leaving the tab pauses a running game rather than letting wardens hunt unseen.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && screen === SCREEN_PLAY) {
      screen = SCREEN_PAUSED;
      announce('Paused.');
    }
  });

  announce('Lantern Labyrinth. Press Space or click to start.');
  requestAnimationFrame(frame);
}

if (shot) runShot(shot);
else runGame();
