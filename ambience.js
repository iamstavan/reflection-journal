'use strict';
// Weather you can hear, made in the browser. No audio files. Silent unless sound is switched on.

function createAmbience() {
  let ctx, master, noise, layer = null, birds = 0, mood = 0, on = false;

  function setup() {
    if (ctx) return;
    ctx = new AudioContext();
    master = ctx.createGain(); master.gain.value = 1; master.connect(ctx.destination);
    noise = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate);
    const data = noise.getChannelData(0);
    let low = 0;
    for (let i = 0; i < data.length; i++) { low = (low + (Math.random() * 2 - 1) * .08) / 1.02; data[i] = low * 2.2 + (Math.random() * 2 - 1) * .18; }
  }

  // filtered noise with a slow swell: wind or water
  function bed(out, type, frequency, level, swell, speed) {
    const src = ctx.createBufferSource(), filter = ctx.createBiquadFilter(), gain = ctx.createGain();
    src.buffer = noise; src.loop = true;
    filter.type = type; filter.frequency.value = frequency; filter.Q.value = .6;
    gain.gain.value = level;
    src.connect(filter).connect(gain).connect(out);
    src.start(0, Math.random() * 2);
    const nodes = [src];
    if (swell) {
      const lfo = ctx.createOscillator(), depth = ctx.createGain();
      lfo.frequency.value = speed; depth.gain.value = level * swell;
      lfo.connect(depth).connect(gain.gain); lfo.start(); nodes.push(lfo);
    }
    return nodes;
  }

  function note(out, from, to, level, length, delay = 0) {
    const t = ctx.currentTime + delay, osc = ctx.createOscillator(), gain = ctx.createGain();
    osc.frequency.setValueAtTime(from, t); osc.frequency.exponentialRampToValueAtTime(to, t + length);
    gain.gain.setValueAtTime(0, t); gain.gain.linearRampToValueAtTime(level, t + length * .2);
    gain.gain.exponentialRampToValueAtTime(.0001, t + length);
    osc.connect(gain).connect(out); osc.start(t); osc.stop(t + length + .05);
  }

  function play() {
    const old = layer;
    if (old) {
      clearTimeout(birds);
      old.out.gain.setTargetAtTime(0, ctx.currentTime, .25);
      setTimeout(() => { old.nodes.forEach(n => n.stop()); old.out.disconnect(); }, 1200);
      layer = null;
    }
    if (!on) return;
    const out = ctx.createGain(); out.gain.value = 0; out.connect(master);
    out.gain.setTargetAtTime(1, ctx.currentTime, .4);
    const nodes = [];
    if (mood === 0) nodes.push(...bed(out, 'lowpass', 260, .09, .6, .07));
    if (mood === 1) nodes.push(...bed(out, 'bandpass', 380, .13, .9, .23), ...bed(out, 'lowpass', 220, .14, .5, .09));
    if (mood === 2) nodes.push(...bed(out, 'lowpass', 520, .14, .8, .11));
    if (mood === 3) nodes.push(...bed(out, 'bandpass', 640, .12, .9, .18));
    if (mood === 4) nodes.push(...bed(out, 'lowpass', 340, .06, .6, .08));
    if (mood === 5) {
      nodes.push(...bed(out, 'lowpass', 300, .04, .5, .06));
      for (const f of [196, 294.3]) { const osc = ctx.createOscillator(), g = ctx.createGain(); osc.frequency.value = f; g.gain.value = .008; osc.connect(g).connect(out); osc.start(); nodes.push(osc); }
    }
    layer = {out, nodes};
    if (mood >= 3) chirp(out);
  }

  // an occasional bird on calm and fair days, a water drop on calm ones
  function chirp(out) {
    birds = setTimeout(() => {
      if (!document.hidden) {
        if (mood === 3) note(out, 900, 520, .025, .5);
        else for (let i = 0; i < 2 + Math.floor(Math.random() * 3); i++) note(out, 2400 + Math.random() * 600, 3300 + Math.random() * 500, .018, .09, i * .13);
      }
      chirp(out);
    }, 2200 + Math.random() * 3800);
  }

  function wake() { if (ctx && on && !document.hidden) ctx.resume(); }
  addEventListener('pointerdown', wake);
  addEventListener('keydown', wake);
  document.addEventListener('visibilitychange', () => { if (!ctx) return; document.hidden ? ctx.suspend() : wake(); });

  return {
    set(nextMood, nextOn) {
      if (nextMood === mood && nextOn === on && (layer || !nextOn)) return;
      mood = nextMood; on = nextOn;
      if (!on && !ctx) return;
      setup(); if (on) ctx.resume();
      play();
    }
  };
}
