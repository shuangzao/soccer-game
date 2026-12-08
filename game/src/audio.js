// Riverside Cup — every sound is synthesized with WebAudio. No audio files.
// The context is created on the first user gesture; headless runs (no
// gesture) simply stay silent and never throw.

export function createAudio() {
  const audio = {
    ctx: null,
    muted: false,
    master: null,
    cheerLevel: 0,
    cheerNodes: null,
  };

  function ensure() {
    if (audio.ctx) {
      if (audio.ctx.state === 'suspended') audio.ctx.resume().catch(() => {});
      return audio.ctx;
    }
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return null;
      audio.ctx = new Ctx();
      audio.master = audio.ctx.createGain();
      audio.master.gain.value = 0.5;
      audio.master.connect(audio.ctx.destination);
    } catch {
      audio.ctx = null;
    }
    return audio.ctx;
  }

  function tone(freq, dur, type = 'sine', vol = 0.3, slideTo = null, delay = 0) {
    const ctx = ensure();
    if (!ctx || audio.muted) return;
    const t0 = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
    gain.gain.setValueAtTime(0, t0);
    gain.gain.linearRampToValueAtTime(vol, t0 + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
    osc.connect(gain);
    gain.connect(audio.master);
    osc.start(t0);
    osc.stop(t0 + dur + 0.05);
  }

  function noise(dur, vol, filterFreq, delay = 0) {
    const ctx = ensure();
    if (!ctx || audio.muted) return;
    const t0 = ctx.currentTime + delay;
    const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
    const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = filterFreq;
    filter.Q.value = 0.7;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(vol, t0);
    gain.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(audio.master);
    src.start(t0);
    src.stop(t0 + dur);
  }

  return {
    ensure,
    get muted() { return audio.muted; },
    toggleMute() {
      audio.muted = !audio.muted;
      if (audio.master) audio.master.gain.value = audio.muted ? 0 : 0.5;
      return audio.muted;
    },
    kick() { tone(150, 0.09, 'sine', 0.5, 55); noise(0.05, 0.15, 900); },
    pass() { tone(220, 0.06, 'sine', 0.25, 110); },
    post() {
      // A metallic clang: a square wave plus a high ping.
      tone(1244, 0.35, 'square', 0.12, 1180);
      tone(2093, 0.28, 'sine', 0.16, 1900);
      noise(0.08, 0.1, 3200);
    },
    tackle() { noise(0.09, 0.22, 500); },
    whistle(kind = 'start') {
      ensure();
      if (kind === 'full') {
        tone(2350, 0.22, 'square', 0.14); tone(2350, 0.22, 'square', 0.14, null, 0.3);
        tone(2350, 0.55, 'square', 0.14, null, 0.6);
      } else if (kind === 'half') {
        tone(2350, 0.3, 'square', 0.14); tone(2350, 0.3, 'square', 0.14, null, 0.38);
      } else {
        tone(2350, 0.45, 'square', 0.14);
      }
    },
    cheer(big = false) {
      noise(big ? 2.6 : 1.2, big ? 0.5 : 0.28, 1100);
      noise(big ? 2.2 : 0.9, 0.3, 2400, 0.08);
      if (big) { tone(523, 0.5, 'sine', 0.08, 784, 0.1); tone(659, 0.5, 'sine', 0.08, 880, 0.15); }
    },
    click() { tone(660, 0.05, 'sine', 0.18); },
    // A soft crowd bed that swells after a goal; call every frame with the
    // current excitement 0..1.
    crowdBed(level) {
      const ctx = audio.ctx;
      if (!ctx || audio.muted || level <= 0.02) {
        if (audio.cheerNodes) {
          try { audio.cheerNodes.gain.gain.setTargetAtTime(0, ctx.currentTime, 0.2); } catch { /* noop */ }
        }
        return;
      }
      if (!audio.cheerNodes) {
        const len = ctx.sampleRate * 2;
        const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
        const data = buffer.getChannelData(0);
        for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
        const src = ctx.createBufferSource();
        src.buffer = buffer;
        src.loop = true;
        const filter = ctx.createBiquadFilter();
        filter.type = 'bandpass';
        filter.frequency.value = 1000;
        filter.Q.value = 0.5;
        const gain = ctx.createGain();
        gain.gain.value = 0;
        src.connect(filter);
        filter.connect(gain);
        gain.connect(audio.master);
        src.start();
        audio.cheerNodes = { gain };
      }
      audio.cheerNodes.gain.gain.setTargetAtTime(level * 0.16, ctx.currentTime, 0.4);
    },
  };
}
