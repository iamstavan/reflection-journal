'use strict';
// The sky of the hour, drawn on canvas. Day 1 adds the weather of the month in front of you.
// It is the screen's single background movement and settles after a minute.

// [top, middle, horizon]
const TIME_SKY = {
  day: ['#7fc6f3', '#b8e0f7', '#fff0c4'],
  sunset: ['#8f94d6', '#ffab7d', '#ffd68c'],
  night: ['#0b1430', '#1c2957', '#3d4a7c']
};
const skyPhase = (hour = new Date().getHours()) => hour >= 6 && hour < 17 ? 'day' : hour >= 17 && hour < 19 ? 'sunset' : 'night';

function createSky(canvas) {
  const ctx = canvas.getContext('2d');
  const base = document.createElement('canvas'), previous = document.createElement('canvas');
  const LIFE = 60000;
  let mood = 0, phase = 'day', width = 0, height = 0, ratio = 1, still = false;
  let frame = 0, clock = 0, last = 0, fadeFrom = 0, fadeFor = 0, clouds = [], stars = [];

  function sprite(r, g, b) {                 // one soft cloud, drawn once and reused
    const c = document.createElement('canvas'); c.width = 320; c.height = 180;
    const x = c.getContext('2d');
    for (const [px, py, pr] of [[90,112,56],[145,88,66],[205,100,58],[245,120,40],[125,122,52],[185,124,54]]) {
      const grad = x.createRadialGradient(px, py, pr * .35, px, py, pr);
      grad.addColorStop(0, `rgba(${r},${g},${b},.85)`); grad.addColorStop(1, `rgba(${r},${g},${b},0)`);
      x.fillStyle = grad; x.beginPath(); x.arc(px, py, pr, 0, 7); x.fill();
    }
    return c;
  }
  const white = sprite(255, 255, 255), slate = sprite(86, 94, 116), peach = sprite(255, 214, 190);

  const crescent = document.createElement('canvas');
  crescent.width = crescent.height = 96;
  {
    const x = crescent.getContext('2d');
    x.fillStyle = '#fdf6d8'; x.beginPath(); x.arc(48, 48, 44, 0, 7); x.fill();
    x.globalCompositeOperation = 'destination-out'; x.beginPath(); x.arc(68, 36, 40, 0, 7); x.fill();
  }

  function paintBase() {
    base.width = canvas.width; base.height = canvas.height;
    const x = base.getContext('2d'), v = x.createLinearGradient(0, 0, 0, base.height);
    TIME_SKY[phase].forEach((colour, i) => v.addColorStop(i / 2, colour));
    x.fillStyle = v; x.fillRect(0, 0, base.width, base.height);
    if (mood === 1 || mood === 2) {          // heavy and grey weather dim the hour a little
      x.fillStyle = `rgba(90,100,125,${mood === 1 ? .32 : .18})`; x.fillRect(0, 0, base.width, base.height);
    }
  }

  function seed() {
    let n = 7;
    const rand = () => (n = (n * 16807) % 2147483647) / 2147483647;
    const spot = (top, span) => ({x: rand() * width, y: height * (top + rand() * span), s: .6 + rand() * .7, v: .5 + rand(), o: rand() * 6.3});
    const many = (count, make) => Array.from({length: count}, (_, k) => make(k));
    stars = phase === 'night' ? many(Math.round(width / 7), () => spot(.02, .78)) : [];
    const drift = Math.max(3, Math.round(width / 260));
    const spread = (count, top, span) => many(count, k => ({...spot(top, span), x: width * (k + .2 + rand() * .6) / count}));
    if (mood === 1) clouds = spread(Math.ceil(width / 150), .04, .34);
    else if (mood === 2) clouds = spread(Math.ceil(width / 130), .08, .6);
    else if (mood === 3) clouds = many(8, k => ({...spot(0, 0), y: height * (.12 + .7 * (k + .5) / 8)}));
    else if (mood === 5) clouds = [];
    else clouds = spread(drift, .16, .46);
  }

  function cloud(img, x, y, w, alpha) {
    ctx.globalAlpha = alpha; ctx.drawImage(img, x - w / 2, y - w * .28, w, w * .5625); ctx.globalAlpha = 1;
  }

  function sun(x, y, r, colour, glowColour, strength) {
    const reach = r * 5;
    const glow = ctx.createRadialGradient(x, y, r * .6, x, y, reach);
    glow.addColorStop(0, `rgba(${glowColour},${strength})`); glow.addColorStop(1, `rgba(${glowColour},0)`);
    ctx.fillStyle = glow; ctx.fillRect(x - reach, y - reach, reach * 2, reach * 2);
    ctx.fillStyle = colour; ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill();
  }

  function draw() {
    const t = clock / 1000;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(base, 0, 0);
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    for (const s of stars) {
      ctx.fillStyle = `rgba(255,255,255,${.25 + .6 * (1 + Math.sin(t * .8 * s.v + s.o)) / 2})`;
      ctx.beginPath(); ctx.arc(s.x, s.y, s.s * 1.1, 0, 7); ctx.fill();
    }
    // sun or moon sits to the right of the words
    const x = Math.min(width - 60, width / 2 + 360), y = height * .26, big = mood === 5 ? 1.25 : 1;
    ctx.globalAlpha = mood === 1 ? .25 : mood === 2 ? .55 : 1;
    if (phase === 'day') sun(x, y, 28 * big, '#ffd84d', '255,226,120', .75);
    if (phase === 'sunset') sun(x, height * .6, 36 * big, '#ff8a3d', '255,150,70', .75);
    if (phase === 'night') {
      const glow = ctx.createRadialGradient(x, y, 8, x, y, 80 * big);
      glow.addColorStop(0, 'rgba(250,240,200,.3)'); glow.addColorStop(1, 'rgba(250,240,200,0)');
      ctx.fillStyle = glow; ctx.fillRect(x - 100, y - 100, 200, 200);
      ctx.drawImage(crescent, x - 26 * big, y - 26 * big, 52 * big, 52 * big);
    }
    ctx.globalAlpha = 1;
    const night = phase === 'night', soft = phase === 'sunset' ? peach : white;
    for (const c of clouds) {
      const sway = c.x + Math.sin(t * .09 * c.v + c.o) * 24;
      if (mood === 1) cloud(slate, sway, c.y, 280 * c.s, night ? .5 : .55);
      else if (mood === 2) cloud(soft, sway, c.y, 240 * c.s, night ? .18 : .6);
      else if (mood === 3) {                 // thin, flat mist
        const w = width * .4 * c.s;
        ctx.globalAlpha = night ? .14 : .42; ctx.drawImage(white, sway - w / 2, c.y, w, w * .07); ctx.globalAlpha = 1;
      } else cloud(soft, sway, c.y, 160 * c.s, night ? .1 : .65);
    }
  }

  function loop(now) {
    frame = 0;
    if (!canvas.getClientRects().length) return;
    const step = Math.min(now - last, 100);
    if (step < 30) { frame = requestAnimationFrame(loop); return; }
    last = now;
    const fading = fadeFor && now - fadeFrom < fadeFor;
    if (!still && clock < LIFE) clock += step;
    draw();
    if (fading) {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalAlpha = 1 - (now - fadeFrom) / fadeFor; ctx.drawImage(previous, 0, 0); ctx.globalAlpha = 1;
    }
    if (fading || (!still && clock < LIFE)) frame = requestAnimationFrame(loop);
    else if (fadeFor) { fadeFor = 0; draw(); }
  }
  function start() { if (!frame) { last = performance.now() - 40; frame = requestAnimationFrame(loop); } }

  function resize() {
    const box = canvas.getBoundingClientRect();
    if (!box.width || !box.height) return false;
    ratio = Math.min(devicePixelRatio || 1, 1.5);
    const w = Math.round(box.width * ratio), h = Math.round(box.height * ratio);
    if (canvas.width === w && canvas.height === h && base.width === w) return false;
    width = box.width; height = box.height; canvas.width = w; canvas.height = h; fadeFor = 0;
    paintBase(); seed();
    return true;
  }
  new ResizeObserver(() => { if (resize()) { draw(); start(); } }).observe(canvas);

  return {
    set(state) {
      const changed = (state.mood || 0) !== mood || state.phase !== phase;
      if (changed && base.width && canvas.width) {
        previous.width = canvas.width; previous.height = canvas.height;
        previous.getContext('2d').drawImage(canvas, 0, 0);
        fadeFrom = performance.now(); fadeFor = state.still ? 150 : 400;
      }
      mood = state.mood || 0; phase = state.phase; still = state.still;
      clock = still ? 4000 : 0;          // a fresh minute of movement
      if (!resize() && changed && base.width) { paintBase(); seed(); }
      if (base.width) { if (!fadeFor) draw(); start(); }
    }
  };
}
