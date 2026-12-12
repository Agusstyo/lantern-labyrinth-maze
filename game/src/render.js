// Drawing only: the world's state and the current screen in, pixels out.
// The 1280x720 playfield is scaled to fit the window and centred. Inside it:
// a HUD bar (level, countdown, moves, score, lives), the maze viewport with
// the camera following the lantern-bearer, and a sidebar whose minimap fills
// in tile by tile as the lantern explores. The exit is a gold portal with a
// beacon and an EXIT label; when it is off-screen a compass arrow at the
// viewport edge points the way, so the way out is always marked.
import { FIELD, FONT, LAYOUT, LEVELS, MAX_LIVES, PALETTE, PLAYER, gradeFor } from './config.js';
import { tileHash } from './random.js';
import { TILE_FLOOR, tileIndex } from './maze.js';

export const SCREEN_TITLE = 'title';
export const SCREEN_PLAY = 'play';
export const SCREEN_PAUSED = 'paused';
export const SCREEN_CLEAR = 'clear';
export const SCREEN_WIN = 'win';
export const SCREEN_OVER = 'over';

const TILE = LAYOUT.tile;
const VIEW = LAYOUT.view;
const SIDE = LAYOUT.sidebar;

function formatTime(seconds) {
  const s = Math.max(0, Math.ceil(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

function formatElapsed(seconds) {
  const s = Math.floor(seconds);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export function createRenderer(canvas) {
  const context = canvas.getContext('2d');
  const view = { scale: 1, x: 0, y: 0 };
  const fonts = new Map();

  function resize() {
    const ratio = window.devicePixelRatio || 1;
    const width = Math.round(window.innerWidth * ratio);
    const height = Math.round(window.innerHeight * ratio);
    canvas.width = width;
    canvas.height = height;
    view.scale = Math.min(width / FIELD.width, height / FIELD.height);
    view.x = (width - FIELD.width * view.scale) / 2;
    view.y = (height - FIELD.height * view.scale) / 2;
  }

  function text(value, x, y, size, color, align = 'left', weight = '') {
    const key = `${weight}|${size}`;
    if (!fonts.has(key)) fonts.set(key, `${weight ? `${weight} ` : ''}${size}px ${FONT}`);
    context.font = fonts.get(key);
    context.fillStyle = color;
    context.textAlign = align;
    context.fillText(value, x, y);
  }

  function panel(x, y, w, h, fill = PALETTE.panel, edge = PALETTE.panelEdge) {
    context.fillStyle = fill;
    context.fillRect(x, y, w, h);
    context.strokeStyle = edge;
    context.lineWidth = 2;
    context.strokeRect(x + 1, y + 1, w - 2, h - 2);
  }

  /** World tile -> viewport pixel (top-left of the tile), camera centred. */
  function tileToPx(state, tx, ty) {
    const camX = state.camera.x * TILE + TILE / 2;
    const camY = state.camera.y * TILE + TILE / 2;
    return {
      x: VIEW.x + VIEW.width / 2 + tx * TILE - camX,
      y: VIEW.y + VIEW.height / 2 + ty * TILE - camY,
    };
  }

  function drawFloorTile(px, py, tx, ty) {
    context.fillStyle = (tx + ty) % 2 === 0 ? PALETTE.floor : PALETTE.floorAlt;
    context.fillRect(px, py, TILE, TILE);
    // Stone speckle: a few deterministic dots per tile.
    context.fillStyle = 'rgba(255,255,255,0.05)';
    const h = tileHash(tx, ty);
    context.fillRect(px + 6 + h * 26, py + 8 + ((h * 7) % 1) * 24, 3, 3);
    context.fillRect(px + 10 + ((h * 13) % 1) * 22, py + 26 + ((h * 3) % 1) * 10, 2, 2);
  }

  function drawWallTile(px, py, tx, ty, maze) {
    // Drop shadow first, then the block, then a beveled top face.
    context.fillStyle = PALETTE.wallShadow;
    context.fillRect(px + 3, py + 6, TILE, TILE);
    const shade = 0.92 + tileHash(tx * 3 + 1, ty * 5 + 2) * 0.16;
    context.fillStyle = shadeColor(PALETTE.wall, shade);
    context.fillRect(px, py, TILE, TILE);
    context.fillStyle = shadeColor(PALETTE.wallTop, shade);
    context.fillRect(px + 3, py + 3, TILE - 6, 10);
    context.fillRect(px + 3, py + 3, 6, TILE - 6);
    context.fillStyle = 'rgba(0,0,0,0.22)';
    context.fillRect(px + 3, py + TILE - 7, TILE - 6, 4);
    // A wall whose south neighbour is floor gets a lit ledge: corridors read instantly.
    if (ty + 1 < maze.height && maze.tiles[tileIndex(maze, tx, ty + 1)] === TILE_FLOOR) {
      context.fillStyle = 'rgba(255,202,106,0.16)';
      context.fillRect(px, py + TILE - 3, TILE, 3);
    }
  }

  function shadeColor(hex, factor) {
    const n = parseInt(hex.slice(1), 16);
    const r = Math.min(255, Math.round(((n >> 16) & 255) * factor));
    const g = Math.min(255, Math.round(((n >> 8) & 255) * factor));
    const b = Math.min(255, Math.round((n & 255) * factor));
    return `rgb(${r},${g},${b})`;
  }

  function drawLanternPost(px, py, lit, time) {
    const cx = px + TILE / 2;
    const cy = py + TILE / 2;
    context.fillStyle = '#3a2f22';
    context.fillRect(cx - 2, cy + 2, 4, 14);
    context.fillStyle = lit ? '#ffca6a' : '#5a5148';
    context.fillRect(cx - 6, cy - 10, 12, 12);
    context.strokeStyle = '#241c12';
    context.lineWidth = 2;
    context.strokeRect(cx - 6, cy - 10, 12, 12);
    context.fillStyle = lit ? '#fff3c4' : '#2c2822';
    context.fillRect(cx - 3, cy - 7, 6, 6);
    if (lit) {
      const flicker = 0.85 + 0.15 * Math.sin(time * 7 + cx);
      const glow = context.createRadialGradient(cx, cy - 4, 2, cx, cy - 4, 52 * flicker);
      glow.addColorStop(0, 'rgba(255,202,106,0.35)');
      glow.addColorStop(1, 'rgba(255,202,106,0)');
      context.fillStyle = glow;
      context.fillRect(cx - 56, cy - 60, 112, 112);
    }
  }

  function drawGem(px, py, time, seed) {
    const cx = px + TILE / 2;
    const cy = py + TILE / 2 + Math.sin(time * 3 + seed) * 2.5;
    context.fillStyle = PALETTE.gem;
    context.beginPath();
    context.moveTo(cx, cy - 9);
    context.lineTo(cx + 7, cy);
    context.lineTo(cx, cy + 10);
    context.lineTo(cx - 7, cy);
    context.closePath();
    context.fill();
    context.fillStyle = 'rgba(255,255,255,0.65)';
    context.beginPath();
    context.moveTo(cx, cy - 9);
    context.lineTo(cx + 3.5, cy - 1);
    context.lineTo(cx, cy + 2);
    context.lineTo(cx - 3.5, cy - 1);
    context.closePath();
    context.fill();
  }

  function drawKey(px, py, time) {
    const cx = px + TILE / 2;
    const cy = py + TILE / 2 + Math.sin(time * 2.6) * 2;
    context.strokeStyle = PALETTE.key;
    context.lineWidth = 4;
    context.beginPath();
    context.arc(cx - 6, cy, 6, 0, Math.PI * 2);
    context.stroke();
    context.beginPath();
    context.moveTo(cx, cy);
    context.lineTo(cx + 13, cy);
    context.moveTo(cx + 9, cy);
    context.lineTo(cx + 9, cy + 6);
    context.moveTo(cx + 13, cy);
    context.lineTo(cx + 13, cy + 7);
    context.stroke();
    const glow = context.createRadialGradient(cx, cy, 2, cx, cy, 34);
    glow.addColorStop(0, 'rgba(255,217,77,0.4)');
    glow.addColorStop(1, 'rgba(255,217,77,0)');
    context.fillStyle = glow;
    context.fillRect(cx - 34, cy - 34, 68, 68);
  }

  function drawGate(px, py, open) {
    context.fillStyle = '#241a10';
    context.fillRect(px + 2, py + 2, TILE - 4, TILE - 4);
    if (open) {
      context.fillStyle = 'rgba(255,217,77,0.14)';
      context.fillRect(px + 4, py + 4, TILE - 8, TILE - 8);
      return;
    }
    context.fillStyle = PALETTE.gate;
    for (let i = 0; i < 4; i += 1) context.fillRect(px + 7 + i * 9, py + 5, 5, TILE - 10);
    context.fillRect(px + 4, py + 10, TILE - 8, 5);
    context.fillRect(px + 4, py + TILE - 15, TILE - 8, 5);
    context.fillStyle = PALETTE.key;
    context.beginPath();
    context.arc(px + TILE / 2, py + TILE / 2, 6, 0, Math.PI * 2);
    context.fill();
    context.fillStyle = '#241a10';
    context.fillRect(px + TILE / 2 - 1.5, py + TILE / 2 - 1, 3, 6);
  }

  function drawExit(px, py, time) {
    const cx = px + TILE / 2;
    const cy = py + TILE / 2;
    // Beacon pillar: a column of light so the way out reads from across the room.
    const beam = context.createLinearGradient(cx, py - 90, cx, py + TILE);
    beam.addColorStop(0, 'rgba(255,217,77,0)');
    beam.addColorStop(1, 'rgba(255,217,77,0.30)');
    context.fillStyle = beam;
    context.fillRect(cx - 9, py - 90, 18, 90 + TILE);
    // Portal ring, slowly turning.
    context.save();
    context.translate(cx, cy);
    context.rotate(time * 0.9);
    context.strokeStyle = PALETTE.exit;
    context.lineWidth = 5;
    context.beginPath();
    context.arc(0, 0, 15, 0, Math.PI * 2);
    context.stroke();
    context.strokeStyle = PALETTE.exitDeep;
    context.lineWidth = 3;
    for (let i = 0; i < 4; i += 1) {
      const a = (i * Math.PI) / 2;
      context.beginPath();
      context.moveTo(Math.cos(a) * 15, Math.sin(a) * 15);
      context.lineTo(Math.cos(a) * 21, Math.sin(a) * 21);
      context.stroke();
    }
    context.restore();
    const core = context.createRadialGradient(cx, cy, 1, cx, cy, 15);
    core.addColorStop(0, '#fff6c9');
    core.addColorStop(1, 'rgba(255,217,77,0.15)');
    context.fillStyle = core;
    context.beginPath();
    context.arc(cx, cy, 14, 0, Math.PI * 2);
    context.fill();
    // The word EXIT, so the goal is unmistakable even in a thumbnail.
    context.fillStyle = 'rgba(10,8,2,0.72)';
    context.fillRect(cx - 24, py - 22, 48, 18);
    context.textBaseline = 'middle';
    text('EXIT', cx, py - 12, 14, PALETTE.exit, 'center', 'bold');
    context.textBaseline = 'alphabetic';
  }

  function drawPlayer(state, time) {
    const p = state.player;
    const pos = tileToPx(state, p.px, p.py);
    const cx = pos.x + TILE / 2;
    const cy = pos.y + TILE / 2;
    const blink = state.invulnerable > 0 && Math.floor(state.invulnerable * 12) % 2 === 0;
    if (blink) return;
    // Warm pool of light under the bearer.
    const radius = (PLAYER.lightRadius + Math.min(PLAYER.lightMaxBonus, state.lanternsLit * PLAYER.lightPerLantern)) * TILE;
    const glow = context.createRadialGradient(cx, cy, 8, cx, cy, radius);
    glow.addColorStop(0, 'rgba(255,202,106,0.20)');
    glow.addColorStop(0.55, 'rgba(255,170,60,0.08)');
    glow.addColorStop(1, 'rgba(255,170,60,0)');
    context.fillStyle = glow;
    context.fillRect(cx - radius, cy - radius, radius * 2, radius * 2);
    // Shadow, cloak, hood, and the lantern swinging at the bearer's side.
    context.fillStyle = 'rgba(0,0,0,0.35)';
    context.beginPath();
    context.ellipse(cx, cy + 15, 13, 5, 0, 0, Math.PI * 2);
    context.fill();
    const bob = p.t < 1 ? Math.sin(time * 16) * 1.6 : 0;
    context.fillStyle = PALETTE.playerCloak;
    context.beginPath();
    context.moveTo(cx, cy - 13 + bob);
    context.lineTo(cx + 12, cy + 15 + bob);
    context.lineTo(cx - 12, cy + 15 + bob);
    context.closePath();
    context.fill();
    context.fillStyle = PALETTE.playerTrim;
    context.beginPath();
    context.moveTo(cx, cy - 13 + bob);
    context.lineTo(cx + 5, cy + 15 + bob);
    context.lineTo(cx - 5, cy + 15 + bob);
    context.closePath();
    context.fill();
    context.fillStyle = '#f5d7a8';
    context.beginPath();
    context.arc(cx, cy - 8 + bob, 6.5, 0, Math.PI * 2);
    context.fill();
    context.fillStyle = PALETTE.playerTrim;
    context.beginPath();
    context.arc(cx, cy - 10 + bob, 7.5, Math.PI * 1.05, Math.PI * 1.95);
    context.fill();
    const swing = Math.sin(time * 5) * 3;
    const lx = cx + p.dir.x * 13 + (p.dir.y !== 0 ? swing * 0.4 : 0);
    const ly = cy + 4 + p.dir.y * 8 + bob;
    context.fillStyle = '#ffca6a';
    context.fillRect(lx - 4, ly - 5, 8, 9);
    context.strokeStyle = '#241c12';
    context.lineWidth = 1.5;
    context.strokeRect(lx - 4, ly - 5, 8, 9);
  }

  function drawWarden(state, warden, time) {
    const pos = tileToPx(state, warden.px, warden.py);
    const cx = pos.x + TILE / 2;
    const cy = pos.y + TILE / 2 + Math.sin(time * 4 + warden.tile.x) * 1.8;
    context.fillStyle = 'rgba(0,0,0,0.4)';
    context.beginPath();
    context.ellipse(cx, cy + 15, 12, 4.5, 0, 0, Math.PI * 2);
    context.fill();
    context.fillStyle = PALETTE.warden;
    context.beginPath();
    context.moveTo(cx, cy - 15);
    context.lineTo(cx + 13, cy + 16);
    context.lineTo(cx - 13, cy + 16);
    context.closePath();
    context.fill();
    context.strokeStyle = '#3d3654';
    context.lineWidth = 2;
    context.stroke();
    // Hood shadow with two red eyes; brighter when hunting.
    context.fillStyle = '#0c0a12';
    context.beginPath();
    context.arc(cx, cy - 7, 7, 0, Math.PI * 2);
    context.fill();
    context.fillStyle = warden.hunting ? '#ff8a7a' : PALETTE.wardenEye;
    const ex = warden.dir.x * 2;
    context.fillRect(cx - 4 + ex, cy - 8, 2.6, 2.6);
    context.fillRect(cx + 1.6 + ex, cy - 8, 2.6, 2.6);
    if (warden.hunting) {
      context.fillStyle = 'rgba(255,90,77,0.14)';
      context.beginPath();
      context.arc(cx, cy, 24, 0, Math.PI * 2);
      context.fill();
    }
  }

  function drawMaze(state, time) {
    const maze = state.maze;
    context.save();
    context.beginPath();
    context.rect(VIEW.x, VIEW.y, VIEW.width, VIEW.height);
    context.clip();
    context.fillStyle = PALETTE.fog;
    context.fillRect(VIEW.x, VIEW.y, VIEW.width, VIEW.height);

    const shakeX = state.shake > 0 ? Math.sin(time * 90) * state.shake * 14 : 0;
    const shakeY = state.shake > 0 ? Math.cos(time * 77) * state.shake * 11 : 0;
    context.translate(shakeX, shakeY);

    // Tile range intersecting the viewport.
    const tl = tileToPx(state, 0, 0);
    const startX = Math.max(0, Math.floor((VIEW.x - tl.x) / TILE) - 1);
    const startY = Math.max(0, Math.floor((VIEW.y - tl.y) / TILE) - 1);
    const endX = Math.min(maze.width - 1, startX + Math.ceil(VIEW.width / TILE) + 3);
    const endY = Math.min(maze.height - 1, startY + Math.ceil(VIEW.height / TILE) + 3);

    for (let ty = startY; ty <= endY; ty += 1) {
      for (let tx = startX; tx <= endX; tx += 1) {
        const index = tileIndex(maze, tx, ty);
        if (!state.explored[index]) continue; // fog: the map has not filled here yet
        const pos = tileToPx(state, tx, ty);
        if (maze.tiles[index] === TILE_FLOOR) drawFloorTile(pos.x, pos.y, tx, ty);
        else drawWallTile(pos.x, pos.y, tx, ty, maze);
      }
    }

    // Exit beacon shows faintly through fog: the way out is worth finding.
    const exitPos = tileToPx(state, maze.exit.x, maze.exit.y);
    const exitIndex = tileIndex(maze, maze.exit.x, maze.exit.y);
    if (!state.explored[exitIndex]) {
      const cx = exitPos.x + TILE / 2;
      const cy = exitPos.y + TILE / 2;
      const pulse = 0.35 + 0.2 * Math.sin(time * 2.4);
      const glow = context.createRadialGradient(cx, cy, 2, cx, cy, 60);
      glow.addColorStop(0, `rgba(255,217,77,${pulse})`);
      glow.addColorStop(1, 'rgba(255,217,77,0)');
      context.fillStyle = glow;
      context.fillRect(cx - 60, cy - 60, 120, 120);
    } else {
      drawExit(exitPos.x, exitPos.y, time);
    }

    if (state.gate) {
      const pos = tileToPx(state, state.gate.x, state.gate.y);
      if (state.explored[tileIndex(maze, state.gate.x, state.gate.y)]) drawGate(pos.x, pos.y, state.gate.open);
    }
    if (state.key && !state.key.taken) {
      const pos = tileToPx(state, state.key.x, state.key.y);
      if (state.explored[tileIndex(maze, state.key.x, state.key.y)]) drawKey(pos.x, pos.y, time);
    }
    for (const lantern of state.lanterns) {
      const pos = tileToPx(state, lantern.x, lantern.y);
      if (state.explored[tileIndex(maze, lantern.x, lantern.y)]) drawLanternPost(pos.x, pos.y, lantern.lit, time);
    }
    state.gems.forEach((gem, i) => {
      if (gem.taken) return;
      const pos = tileToPx(state, gem.x, gem.y);
      if (state.explored[tileIndex(maze, gem.x, gem.y)]) drawGem(pos.x, pos.y, time, i * 1.7);
    });

    // Waypoint marker and dotted route for mouse control.
    if (state.waypoint) {
      context.fillStyle = 'rgba(127,224,168,0.5)';
      for (const stepTile of state.waypoint.path) {
        const pos = tileToPx(state, stepTile.x, stepTile.y);
        context.beginPath();
        context.arc(pos.x + TILE / 2, pos.y + TILE / 2, 3, 0, Math.PI * 2);
        context.fill();
      }
      const pos = tileToPx(state, state.waypoint.x, state.waypoint.y);
      context.strokeStyle = PALETTE.good;
      context.lineWidth = 2.5;
      context.beginPath();
      context.arc(pos.x + TILE / 2, pos.y + TILE / 2, 12 + Math.sin(time * 6) * 2, 0, Math.PI * 2);
      context.stroke();
    }

    for (const warden of state.wardens) {
      const index = tileIndex(maze, warden.tile.x, warden.tile.y);
      if (state.visible[index] || state.explored[index]) drawWarden(state, warden, time);
    }
    drawPlayer(state, time);

    // Dim explored tiles that are out of sight: memory, not eyesight.
    for (let ty = startY; ty <= endY; ty += 1) {
      for (let tx = startX; tx <= endX; tx += 1) {
        const index = tileIndex(maze, tx, ty);
        if (!state.explored[index] || state.visible[index]) continue;
        const pos = tileToPx(state, tx, ty);
        context.fillStyle = PALETTE.dim;
        context.fillRect(pos.x, pos.y, TILE, TILE);
      }
    }

    // Particles and floating score text.
    for (const p of state.particles) {
      if (!p.active) continue;
      const pos = tileToPx(state, p.x, p.y);
      context.globalAlpha = Math.max(0, p.life / p.maxLife);
      context.fillStyle = p.color;
      context.fillRect(pos.x + TILE / 2 - p.size / 2, pos.y + TILE / 2 - p.size / 2, p.size, p.size);
    }
    context.globalAlpha = 1;
    context.textBaseline = 'middle';
    for (const f of state.floaters) {
      if (!f.active) continue;
      const pos = tileToPx(state, f.x, f.y);
      context.globalAlpha = Math.min(1, f.life * 1.6);
      text(f.text, pos.x + TILE / 2, pos.y + TILE / 2, 17, f.color, 'center', 'bold');
    }
    context.globalAlpha = 1;
    context.textBaseline = 'alphabetic';

    context.restore();

    // Viewport frame and the compass arrow to the exit.
    context.strokeStyle = PALETTE.panelEdge;
    context.lineWidth = 2;
    context.strokeRect(VIEW.x + 1, VIEW.y + 1, VIEW.width - 2, VIEW.height - 2);
    drawCompass(state, time);
  }

  function drawCompass(state, time) {
    const exitPos = tileToPx(state, state.maze.exit.x, state.maze.exit.y);
    const ex = exitPos.x + TILE / 2;
    const ey = exitPos.y + TILE / 2;
    const inside = ex > VIEW.x + 30 && ex < VIEW.x + VIEW.width - 30 && ey > VIEW.y + 30 && ey < VIEW.y + VIEW.height - 30;
    if (inside) return;
    const cx = VIEW.x + VIEW.width / 2;
    const cy = VIEW.y + VIEW.height / 2;
    const angle = Math.atan2(ey - cy, ex - cx);
    const ax = cx + Math.cos(angle) * (VIEW.width / 2 - 34);
    const ay = cy + Math.sin(angle) * (VIEW.height / 2 - 34);
    const pulse = 1 + Math.sin(time * 4) * 0.08;
    context.save();
    context.translate(ax, ay);
    context.rotate(angle);
    context.scale(pulse, pulse);
    context.fillStyle = PALETTE.exit;
    context.beginPath();
    context.moveTo(16, 0);
    context.lineTo(-8, -9);
    context.lineTo(-3, 0);
    context.lineTo(-8, 9);
    context.closePath();
    context.fill();
    context.restore();
    context.fillStyle = 'rgba(10,8,2,0.75)';
    context.fillRect(ax - 24, ay + 12, 48, 17);
    context.textBaseline = 'middle';
    text('EXIT', ax, ay + 21, 12, PALETTE.exit, 'center', 'bold');
    context.textBaseline = 'alphabetic';
  }

  function drawHud(state, exploredShare) {
    panel(0, 0, FIELD.width, LAYOUT.hudHeight, '#10151f');
    context.textBaseline = 'alphabetic';
    const items = [
      { label: 'LEVEL', value: `${state.levelIndex + 1} / ${LEVELS.length}`, x: 24 },
      { label: 'TIME LEFT', value: formatTime(state.timeLeft), x: 190, danger: state.timeLeft < 15 },
      { label: 'MOVES', value: String(state.moves), x: 380 },
      { label: 'SCORE', value: state.score.toLocaleString('en-US'), x: 540 },
      { label: 'LANTERNS', value: `${state.lanternsLit} / ${state.lanterns.length}`, x: 740 },
      { label: 'MAP', value: `${Math.round(exploredShare * 100)}%`, x: 920 },
    ];
    for (const item of items) {
      text(item.label, item.x, 22, 13, PALETTE.muted, 'left', 'bold');
      text(item.value, item.x, 52, 27, item.danger ? PALETTE.danger : PALETTE.text, 'left', 'bold');
    }
    // Lives as little lanterns, top right.
    text('LIVES', FIELD.width - 24, 22, 13, PALETTE.muted, 'right', 'bold');
    for (let i = 0; i < MAX_LIVES; i += 1) {
      const lx = FIELD.width - 24 - (MAX_LIVES - i) * 26;
      const alive = i < state.lives;
      context.fillStyle = alive ? '#ffca6a' : '#39424f';
      context.fillRect(lx, 30, 14, 17);
      context.strokeStyle = alive ? '#241c12' : '#232a35';
      context.lineWidth = 1.5;
      context.strokeRect(lx, 30, 14, 17);
      if (alive) {
        context.fillStyle = '#fff3c4';
        context.fillRect(lx + 4, 34, 6, 9);
      }
    }
    // Stamina bar under the HUD labels, left.
    context.fillStyle = '#232a35';
    context.fillRect(24, 56, 120, 5);
    context.fillStyle = state.stamina > 25 ? PALETTE.good : PALETTE.danger;
    context.fillRect(24, 56, (120 * state.stamina) / PLAYER.staminaMax, 5);
    if (state.hasKey) {
      text('KEY HELD', 1040, 52, 17, PALETTE.key, 'left', 'bold');
    }
  }

  function drawMinimap(state, x, y, w, h, big) {
    const maze = state.maze;
    const cell = Math.min(w / maze.width, h / maze.height);
    const ox = x + (w - cell * maze.width) / 2;
    const oy = y + (h - cell * maze.height) / 2;
    context.fillStyle = PALETTE.mapDark;
    context.fillRect(x, y, w, h);
    for (let ty = 0; ty < maze.height; ty += 1) {
      for (let tx = 0; tx < maze.width; tx += 1) {
        const index = tileIndex(maze, tx, ty);
        if (!state.explored[index]) continue;
        context.fillStyle = maze.tiles[index] === TILE_FLOOR ? PALETTE.mapFloor : PALETTE.mapWall;
        context.fillRect(ox + tx * cell, oy + ty * cell, Math.ceil(cell), Math.ceil(cell));
      }
    }
    const dot = (tx, ty, color, r) => {
      context.fillStyle = color;
      context.beginPath();
      context.arc(ox + (tx + 0.5) * cell, oy + (ty + 0.5) * cell, r, 0, Math.PI * 2);
      context.fill();
    };
    for (const lantern of state.lanterns) {
      if (state.explored[tileIndex(maze, lantern.x, lantern.y)]) {
        dot(lantern.x, lantern.y, lantern.lit ? '#ffca6a' : '#7a6a4a', Math.max(2, cell * 0.32));
      }
    }
    if (state.key && !state.key.taken && state.explored[tileIndex(maze, state.key.x, state.key.y)]) {
      dot(state.key.x, state.key.y, PALETTE.key, Math.max(2.4, cell * 0.38));
    }
    if (state.gate && state.explored[tileIndex(maze, state.gate.x, state.gate.y)]) {
      dot(state.gate.x, state.gate.y, state.gate.open ? '#5a7a4a' : '#c9a35f', Math.max(2.4, cell * 0.38));
    }
    for (const warden of state.wardens) {
      if (state.explored[tileIndex(maze, warden.tile.x, warden.tile.y)]) {
        dot(warden.tile.x, warden.tile.y, PALETTE.wardenEye, Math.max(2.2, cell * 0.34));
      }
    }
    // The exit star: gold once the map has reached it.
    if (state.explored[tileIndex(maze, maze.exit.x, maze.exit.y)]) {
      const ex = ox + (maze.exit.x + 0.5) * cell;
      const ey = oy + (maze.exit.y + 0.5) * cell;
      context.fillStyle = PALETTE.exit;
      context.beginPath();
      for (let i = 0; i < 8; i += 1) {
        const a = (i * Math.PI) / 4;
        const r = i % 2 === 0 ? cell * 0.85 : cell * 0.4;
        const px = ex + Math.cos(a) * r;
        const py = ey + Math.sin(a) * r;
        if (i === 0) context.moveTo(px, py);
        else context.lineTo(px, py);
      }
      context.closePath();
      context.fill();
    }
    // Player dot with a soft ring.
    const px = ox + (state.player.px + 0.5) * cell;
    const py = oy + (state.player.py + 0.5) * cell;
    context.strokeStyle = 'rgba(255,202,106,0.55)';
    context.lineWidth = 2;
    context.beginPath();
    context.arc(px, py, Math.max(5, cell * 0.8), 0, Math.PI * 2);
    context.stroke();
    context.fillStyle = '#ffd94d';
    context.beginPath();
    context.arc(px, py, Math.max(3, cell * 0.45), 0, Math.PI * 2);
    context.fill();
    if (big) {
      context.textBaseline = 'middle';
      text('EXIT', ox + (maze.exit.x + 0.5) * cell, oy + maze.exit.y * cell - 8, 13, PALETTE.exit, 'center', 'bold');
      context.textBaseline = 'alphabetic';
    }
  }

  function drawSidebar(state, exploredShare) {
    panel(SIDE.x, SIDE.y, SIDE.width, SIDE.height);
    text('MAP — FILLS AS YOU EXPLORE', SIDE.x + 16, SIDE.y + 28, 15, PALETTE.text, 'left', 'bold');
    text(`${Math.round(exploredShare * 100)}%`, SIDE.x + SIDE.width - 16, SIDE.y + 28, 15, PALETTE.exit, 'right', 'bold');
    drawMinimap(state, SIDE.x + 12, SIDE.y + 40, SIDE.width - 24, 262, false);
    context.strokeStyle = PALETTE.panelEdge;
    context.lineWidth = 1.5;
    context.strokeRect(SIDE.x + 12, SIDE.y + 40, SIDE.width - 24, 262);

    const oy = SIDE.y + 330;
    text('OBJECTIVE', SIDE.x + 16, oy, 14, PALETTE.muted, 'left', 'bold');
    const objective = state.gate && !state.gate.open
      ? (state.hasKey ? 'Open the gate, then reach the gold EXIT' : 'Find the brass key — it opens the gate')
      : 'Reach the gold EXIT portal';
    text(objective, SIDE.x + 16, oy + 24, 16, PALETTE.text, 'left');
    text(`Lanterns lit buy +4s each · gems +50`, SIDE.x + 16, oy + 48, 14, PALETTE.muted, 'left');
    text(`Elapsed ${formatElapsed(state.elapsed)} · Level time ${formatElapsed(state.levelElapsed)}`, SIDE.x + 16, oy + 72, 14, PALETTE.muted, 'left');

    const ly = oy + 104;
    text('LEGEND', SIDE.x + 16, ly, 14, PALETTE.muted, 'left', 'bold');
    const legend = [
      ['#ffd94d', 'You · gold star = EXIT'],
      ['#ffca6a', 'Lantern (light it: +150, +4s)'],
      ['#5fe3c0', 'Gem (+50)'],
      ['#ff5a4d', 'Warden — costs a life on touch'],
    ];
    legend.forEach(([color, label], i) => {
      context.fillStyle = color;
      context.beginPath();
      context.arc(SIDE.x + 24, ly + 20 + i * 24, 5, 0, Math.PI * 2);
      context.fill();
      text(label, SIDE.x + 38, ly + 25 + i * 24, 14, PALETTE.text, 'left');
    });

    const cy = ly + 132;
    text('CONTROLS', SIDE.x + 16, cy, 14, PALETTE.muted, 'left', 'bold');
    const controls = [
      'WASD / arrows — move · Shift — sprint',
      'Click a tile — walk there · M — big map',
      'P / Esc — pause · R — restart run',
    ];
    controls.forEach((line, i) => text(line, SIDE.x + 16, cy + 24 + i * 22, 14, PALETTE.muted, 'left'));
  }

  function drawBanner(state) {
    if (state.banner.t <= 0 || !state.banner.text) return;
    const alpha = Math.min(1, state.banner.t);
    context.globalAlpha = alpha;
    const w = 560;
    const x = VIEW.x + (VIEW.width - w) / 2;
    const y = VIEW.y + 14;
    context.fillStyle = 'rgba(10,13,18,0.88)';
    context.fillRect(x, y, w, 38);
    context.strokeStyle = PALETTE.exitDeep;
    context.lineWidth = 1.5;
    context.strokeRect(x, y, w, 38);
    context.textBaseline = 'middle';
    text(state.banner.text, VIEW.x + VIEW.width / 2, y + 20, 17, PALETTE.text, 'center', 'bold');
    context.textBaseline = 'alphabetic';
    context.globalAlpha = 1;
  }

  function drawBigMap(state, exploredShare) {
    context.fillStyle = 'rgba(4,6,10,0.82)';
    context.fillRect(0, 0, FIELD.width, FIELD.height);
    const w = 760;
    const h = 520;
    const x = (FIELD.width - w) / 2;
    const y = (FIELD.height - h) / 2;
    panel(x, y, w, h);
    text(`LABYRINTH MAP — ${Math.round(exploredShare * 100)}% EXPLORED`, x + w / 2, y + 34, 20, PALETTE.text, 'center', 'bold');
    drawMinimap(state, x + 24, y + 48, w - 48, h - 110, true);
    text('Press M to return to the maze', x + w / 2, y + h - 22, 15, PALETTE.muted, 'center');
  }

  function drawPanelBox(title, lines, prompt, accent = PALETTE.exit) {
    const w = 620;
    const h = 150 + lines.length * 30;
    const x = (FIELD.width - w) / 2;
    const y = (FIELD.height - h) / 2;
    context.fillStyle = 'rgba(8,11,16,0.92)';
    context.fillRect(x, y, w, h);
    context.strokeStyle = accent;
    context.lineWidth = 2.5;
    context.strokeRect(x + 1, y + 1, w - 2, h - 2);
    context.textBaseline = 'alphabetic';
    text(title, FIELD.width / 2, y + 62, 42, PALETTE.text, 'center', 'bold');
    lines.forEach((line, i) => {
      const isStat = line.includes(':');
      text(line, FIELD.width / 2, y + 104 + i * 30, isStat ? 20 : 18, isStat ? PALETTE.text : PALETTE.muted, 'center');
    });
    text(prompt, FIELD.width / 2, y + h - 28, 20, accent, 'center', 'bold');
  }

  function drawTitle(state, best, time) {
    context.fillStyle = 'rgba(4,6,10,0.45)';
    context.fillRect(0, 0, FIELD.width, FIELD.height);
    const lines = [
      'Carry the lantern through five stone labyrinths.',
      'Light lanterns for time, dodge the wardens, find the EXIT.',
      'WASD / arrows move · Shift sprint · Click to walk',
      'M big map · P pause · R restart',
      `Best score: ${best.toLocaleString('en-US')}`,
    ];
    const pulse = 0.75 + 0.25 * Math.sin(time * 3);
    context.globalAlpha = pulse;
    drawPanelBox('LANTERN LABYRINTH', lines, 'Press Space or click to start');
    context.globalAlpha = 1;
  }

  function statsLines(state, best) {
    return [
      `Score: ${state.score.toLocaleString('en-US')}   Best: ${best.toLocaleString('en-US')}`,
      `Time: ${formatElapsed(state.elapsed)}   Moves: ${state.moves}`,
      `Lanterns lit: ${state.totalLanternsLit}   Gems: ${state.gemsTaken}   Lives left: ${Math.max(0, state.lives)}`,
    ];
  }

  /** Paint one frame: maze, HUD, sidebar, then the screen's panel on top. */
  function draw(state, screen, best, opts = {}) {
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.fillStyle = PALETTE.backdrop;
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.setTransform(view.scale, 0, 0, view.scale, view.x, view.y);
    const time = state.elapsed;
    const share = exploredShareOf(state);
    drawMaze(state, time);
    drawHud(state, share);
    drawSidebar(state, share);
    drawBanner(state);
    text('Lantern Labyrinth — light the way out. The map fills as you explore; the gold EXIT is always marked.', FIELD.width / 2, LAYOUT.hintY, 14, PALETTE.muted, 'center');
    if (opts.minimapBig && screen === SCREEN_PLAY) drawBigMap(state, share);
    if (screen === SCREEN_TITLE) drawTitle(state, best, time);
    else if (screen === SCREEN_PAUSED) {
      drawPanelBox('Paused', ['The wardens wait in the dark.', 'WASD move · Shift sprint · Click to walk · M map'], 'Press P or Space to resume');
    } else if (screen === SCREEN_CLEAR) {
      drawPanelBox(`Level ${state.levelIndex + 1} clear!`, [
        `Clear bonus: +${state.clearBonus} (time bonus +${state.clearTimeBonus})`,
        `Score: ${state.score.toLocaleString('en-US')}   Moves so far: ${state.moves}`,
        `Next: a bigger maze${state.levelIndex + 1 >= 1 ? ', a key and a gate' : ''} awaits.`,
      ], 'Press Space for the next level');
    } else if (screen === SCREEN_WIN) {
      drawPanelBox('LABYRINTH CLEARED!', [
        `Grade: ${gradeFor(state.score)}`,
        ...statsLines(state, best),
        'Five labyrinths crossed, wardens outrun. Well carried.',
      ], 'Press Space or R to play again', PALETTE.good);
    } else if (screen === SCREEN_OVER) {
      drawPanelBox('THE LANTERNS WENT DARK', [
        `Reached level ${state.levelIndex + 1} of ${LEVELS.length}`,
        ...statsLines(state, best),
      ], 'Press Space or R to try again', PALETTE.danger);
    }
  }

  function exploredShareOf(state) {
    if (!state.maze || !state.explored) return 0;
    let seen = 0;
    for (const t of state.maze.floors) if (state.explored[tileIndex(state.maze, t.x, t.y)]) seen += 1;
    return state.floorCount === 0 ? 0 : seen / state.floorCount;
  }

  /** Convert a mouse click to a maze tile, or null when outside the viewport. */
  function toTile(clientX, clientY, state) {
    const rect = canvas.getBoundingClientRect();
    const ratio = window.devicePixelRatio || 1;
    const px = ((clientX - rect.left) / rect.width) * canvas.width / ratio;
    const py = ((clientY - rect.top) / rect.height) * canvas.height / ratio;
    const lx = (px * ratio - view.x) / view.scale;
    const ly = (py * ratio - view.y) / view.scale;
    if (lx < VIEW.x || lx > VIEW.x + VIEW.width || ly < VIEW.y || ly > VIEW.y + VIEW.height) return null;
    const tl = tileToPx(state, 0, 0);
    const tx = Math.floor((lx - tl.x) / TILE);
    const ty = Math.floor((ly - tl.y) / TILE);
    if (tx < 0 || ty < 0 || tx >= state.maze.width || ty >= state.maze.height) return null;
    return { x: tx, y: ty };
  }

  resize();
  window.addEventListener('resize', resize);
  return { draw, toTile };
}
