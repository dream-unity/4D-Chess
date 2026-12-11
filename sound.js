// Procedural physical acoustics & micro-haptics for weighted stone, wood, and brass chessmen.
// Zero external audio assets; initializes lazily on first user gesture.

const PIECE_MASS_FREQ = [0, 275, 225, 210, 185, 162, 145];

export function createSoundEngine() {
  let ctx = null;
  let muted = false;
  let noiseBuffer = null;

  function ensureContext() {
    if (muted || typeof window === 'undefined') return null;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    if (!ctx) {
      try {
        ctx = new AudioCtx();
      } catch {
        return null;
      }
    }
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    if (!noiseBuffer && ctx) {
      const len = Math.floor(ctx.sampleRate * 0.14);
      noiseBuffer = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = noiseBuffer.getChannelData(0);
      for (let i = 0; i < len; i++) {
        data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (len * 0.18));
      }
    }
    return ctx;
  }

  function vibrate(pattern) {
    if (!muted && typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      try {
        navigator.vibrate(pattern);
      } catch {}
    }
  }

  function playPickup(pieceType = 1) {
    const ac = ensureContext();
    vibrate(6);
    if (!ac) return;
    const now = ac.currentTime;
    const base = PIECE_MASS_FREQ[Math.abs(pieceType)] || 220;

    // Subtle felt-off-slate release + woody tap
    const osc = ac.createOscillator();
    const gain = ac.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(base * 1.45, now);
    osc.frequency.exponentialRampToValueAtTime(base * 2.1, now + 0.045);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.075, now + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.065);
    osc.connect(gain).connect(ac.destination);
    osc.start(now);
    osc.stop(now + 0.07);
  }

  function playHoverTick() {
    const ac = ensureContext();
    if (!ac) return;
    const now = ac.currentTime;
    const osc = ac.createOscillator();
    const gain = ac.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(980 + Math.random() * 80, now);
    osc.frequency.exponentialRampToValueAtTime(640, now + 0.022);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.022, now + 0.003);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.026);
    osc.connect(gain).connect(ac.destination);
    osc.start(now);
    osc.stop(now + 0.03);
  }

  function playPlace(pieceType = 1, isCapture = false) {
    const ac = ensureContext();
    vibrate(isCapture ? [12, 22, 16] : 10);
    if (!ac) return;
    const now = ac.currentTime;
    const base = (PIECE_MASS_FREQ[Math.abs(pieceType)] || 210) * (0.96 + Math.random() * 0.08);

    // Weighted body thock (fundamental + woody overtone)
    const body = ac.createOscillator();
    const bodyGain = ac.createGain();
    body.type = 'sine';
    body.frequency.setValueAtTime(base * 1.18, now);
    body.frequency.exponentialRampToValueAtTime(base * 0.62, now + 0.085);
    bodyGain.gain.setValueAtTime(0.0001, now);
    bodyGain.gain.linearRampToValueAtTime(isCapture ? 0.19 : 0.145, now + 0.004);
    bodyGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.11);
    body.connect(bodyGain).connect(ac.destination);
    body.start(now);
    body.stop(now + 0.12);

    // Contact click (filtered noise transient simulating marble/stone meeting slate)
    if (noiseBuffer) {
      const noise = ac.createBufferSource();
      noise.buffer = noiseBuffer;
      const filter = ac.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(isCapture ? 1550 : 1120, now);
      filter.Q.value = 1.9;
      const nGain = ac.createGain();
      nGain.gain.setValueAtTime(isCapture ? 0.18 : 0.11, now);
      nGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.055);
      noise.connect(filter).connect(nGain).connect(ac.destination);
      noise.start(now);
    }

    if (isCapture) {
      // Secondary crisp stone-on-stone clack as captured piece sweeps off
      const clack = ac.createOscillator();
      const cGain = ac.createGain();
      clack.type = 'triangle';
      clack.frequency.setValueAtTime(520, now + 0.028);
      clack.frequency.exponentialRampToValueAtTime(240, now + 0.11);
      cGain.gain.setValueAtTime(0.0001, now + 0.028);
      cGain.gain.linearRampToValueAtTime(0.095, now + 0.034);
      cGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.125);
      clack.connect(cGain).connect(ac.destination);
      clack.start(now + 0.028);
      clack.stop(now + 0.13);
    }
  }

  function playCheck() {
    const ac = ensureContext();
    vibrate([14, 30, 14]);
    if (!ac) return;
    const now = ac.currentTime;
    const freqs = [392, 587.33]; // G4 + D5 resonant brass interval
    for (const [idx, freq] of freqs.entries()) {
      const osc = ac.createOscillator();
      const gain = ac.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.045);
      gain.gain.setValueAtTime(0.0001, now + idx * 0.045);
      gain.gain.linearRampToValueAtTime(0.065, now + idx * 0.045 + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.045 + 0.42);
      osc.connect(gain).connect(ac.destination);
      osc.start(now + idx * 0.045);
      osc.stop(now + idx * 0.045 + 0.45);
    }
  }

  function playGameOver(victory = true) {
    const ac = ensureContext();
    if (!ac) return;
    const now = ac.currentTime;
    const notes = victory ? [293.66, 369.99, 440, 587.33] : [293.66, 261.63, 220];
    notes.forEach((freq, i) => {
      const t = now + i * 0.11;
      const osc = ac.createOscillator();
      const gain = ac.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(0.07, t + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.65);
      osc.connect(gain).connect(ac.destination);
      osc.start(t);
      osc.stop(t + 0.7);
    });
  }

  function playMorph() {
    const ac = ensureContext();
    if (!ac) return;
    const now = ac.currentTime;
    const osc = ac.createOscillator();
    const gain = ac.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(160, now);
    osc.frequency.exponentialRampToValueAtTime(240, now + 0.18);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.032, now + 0.04);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.22);
    osc.connect(gain).connect(ac.destination);
    osc.start(now);
    osc.stop(now + 0.24);
  }

  return {
    playPickup,
    playHoverTick,
    playPlace,
    playCheck,
    playGameOver,
    playMorph,
    setMuted(value) { muted = Boolean(value); },
    isMuted() { return muted; },
  };
}
