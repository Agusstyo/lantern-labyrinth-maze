// Small WebAudio synth for Lantern Labyrinth: no audio files, just oscillators
// shaped into pickup chimes, a warden thud, a gate grind and a win arpeggio.
// The context is created on the first user interaction (browsers require a
// gesture), so the game is silent until the player first presses or clicks.

export function createAudio() {
  let ctx = null;
  let master = null;

  function ensure() {
    if (ctx) {
      if (ctx.state === 'suspended') ctx.resume();
      return true;
    }
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = 0.22;
      master.connect(ctx.destination);
      return true;
    } catch {
      return false;
    }
  }

  function tone(freq, at, duration, type = 'sine', volume = 1, slideTo = null) {
    if (!ctx) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const start = ctx.currentTime + at;
    osc.type = type;
    osc.frequency.setValueAtTime(freq, start);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, start + duration);
    gain.gain.setValueAtTime(0, start);
    gain.gain.linearRampToValueAtTime(volume, start + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.001, start + duration);
    osc.connect(gain);
    gain.connect(master);
    osc.start(start);
    osc.stop(start + duration + 0.05);
  }

  return {
    /** Call on any key press or click; harmless when audio is unavailable. */
    unlock() {
      ensure();
    },
    lantern() {
      if (!ensure()) return;
      tone(660, 0, 0.16, 'sine', 0.8);
      tone(990, 0.07, 0.22, 'sine', 0.7);
    },
    gem() {
      if (!ensure()) return;
      tone(1320, 0, 0.12, 'triangle', 0.6);
    },
    key() {
      if (!ensure()) return;
      tone(523, 0, 0.12, 'square', 0.35);
      tone(784, 0.08, 0.16, 'square', 0.35);
      tone(1047, 0.16, 0.24, 'square', 0.3);
    },
    gate() {
      if (!ensure()) return;
      tone(110, 0, 0.4, 'sawtooth', 0.5, 55);
      tone(220, 0.05, 0.3, 'triangle', 0.4, 160);
    },
    hit() {
      if (!ensure()) return;
      tone(180, 0, 0.25, 'sawtooth', 0.8, 60);
      tone(90, 0.02, 0.3, 'sine', 0.9, 45);
    },
    timeout() {
      if (!ensure()) return;
      tone(440, 0, 0.15, 'square', 0.4);
      tone(440, 0.2, 0.15, 'square', 0.4);
      tone(330, 0.4, 0.3, 'square', 0.4);
    },
    clear() {
      if (!ensure()) return;
      [523, 659, 784].forEach((f, i) => tone(f, i * 0.09, 0.22, 'triangle', 0.7));
    },
    win() {
      if (!ensure()) return;
      [523, 659, 784, 1047, 784, 1047, 1319].forEach((f, i) => tone(f, i * 0.11, 0.3, 'triangle', 0.75));
    },
    over() {
      if (!ensure()) return;
      [392, 330, 262, 196].forEach((f, i) => tone(f, i * 0.16, 0.3, 'sine', 0.7));
    },
    click() {
      if (!ensure()) return;
      tone(880, 0, 0.06, 'triangle', 0.4);
    },
  };
}
