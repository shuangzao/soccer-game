// All sound is synthesized with WebAudio — no audio files. One AudioContext,
// created on the first user gesture, and a small helper for each effect.

export function createAudio() {
  let ctx = null;
  let muted = false;
  let cheerNodes = [];

  function ensure() {
    if (!ctx) {
      try {
        ctx = new (window.AudioContext || window.webkitAudioContext)();
      } catch {
        ctx = null;
      }
    }
    if (ctx && ctx.state === 'suspended') ctx.resume().catch(() => {});
    return ctx;
  }

  function tone(freq, dur, type, gain, slideTo) {
    const c = ensure();
    if (!c || muted) return;
    const t = c.currentTime;
    const osc = c.createOscillator();
    const g = c.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t + dur);
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    osc.connect(g).connect(c.destination);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  function noise(dur, gain, filterFreq, slideTo) {
    const c = ensure();
    if (!c || muted) return;
    const t = c.currentTime;
    const len = Math.max(1, Math.floor(c.sampleRate * dur));
    const buf = c.createBuffer(1, len, c.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i += 1) data[i] = Math.random() * 2 - 1;
    const src = c.createBufferSource();
    src.buffer = buf;
    const filter = c.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(filterFreq, t);
    if (slideTo) filter.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    filter.Q.value = 0.8;
    const g = c.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(filter).connect(g).connect(c.destination);
    src.start(t);
    src.stop(t + dur + 0.02);
  }

  return {
    unlock() {
      ensure();
    },
    setMuted(m) {
      muted = m;
      if (muted) {
        for (const n of cheerNodes) {
          try { n.stop(); } catch { /* already stopped */ }
        }
        cheerNodes = [];
      }
    },
    isMuted() {
      return muted;
    },
    // A kicked ball: low thump plus a short noise snap.
    kick(power = 0.5) {
      tone(150 + power * 60, 0.09, 'sine', 0.35 + power * 0.3, 60);
      noise(0.05, 0.12 + power * 0.1, 900);
    },
    // A pass: a soft tap.
    pass() {
      tone(220, 0.06, 'sine', 0.18, 110);
    },
    // Ball against the post: bright metallic clang.
    post() {
      tone(1180, 0.35, 'triangle', 0.22, 1150);
      tone(1780, 0.22, 'sine', 0.12, 1700);
      tone(790, 0.4, 'triangle', 0.1, 760);
    },
    // Referee whistle: two blasts, the second longer.
    whistle(long = false) {
      tone(2350, 0.16, 'square', 0.07);
      setTimeout(() => tone(2350, long ? 0.55 : 0.28, 'square', 0.07), 190);
    },
    // Crowd cheer: a swell of filtered noise that fades over two seconds.
    cheer() {
      const c = ensure();
      if (!c || muted) return;
      const t = c.currentTime;
      const len = Math.floor(c.sampleRate * 2.0);
      const buf = c.createBuffer(1, len, c.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i += 1) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
      const src = c.createBufferSource();
      src.buffer = buf;
      const filter = c.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = 750;
      filter.Q.value = 0.4;
      const g = c.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.5, t + 0.25);
      g.gain.exponentialRampToValueAtTime(0.001, t + 2.0);
      src.connect(filter).connect(g).connect(c.destination);
      src.start(t);
      cheerNodes.push(src);
      src.onended = () => {
        cheerNodes = cheerNodes.filter((n) => n !== src);
      };
    },
    // Menu click.
    click() {
      tone(660, 0.05, 'sine', 0.12, 520);
    },
  };
}
