'use strict';
// The sky of the hour, drawn on canvas. Day 1 adds the weather of the month in front of you.
// Clouds travel, birds cross by day, and at night there are fireflies and shooting stars.
// With reduced motion on, it is one still picture.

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
  let mood = 0, phase = 'day', width = 0, height = 0, ratio = 1, still = false;
  let frame = 0, clock = 0, born = 0, asleep = true, last = 0, fadeFrom = 0, fadeFor = 0, clouds = [], stars = [], motes = [];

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
    const drift = Math.max(4, Math.round(width / 190));
    motes = many(phase === 'night' ? 22 : 16, () => spot(phase === 'night' ? .5 : .2, phase === 'night' ? .42 : .7));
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

  // a flock crosses every few seconds, turning round each time
  function birds(t) {
    const every = 22, n = Math.floor((t + 2) / every), p = ((t + 2) % every) / 14;
    if (p > 1) return;
    const back = n % 2 === 1, head = -80 + p * (width + 200), y = height * (.16 + .2 * ((n * .37) % 1));
    ctx.strokeStyle = phase === 'sunset' ? 'rgba(72,40,70,.75)' : 'rgba(40,66,92,.7)';
    ctx.lineWidth = 1.8; ctx.lineCap = 'round';
    for (let i = 0; i < 5; i++) {
      const along = head - i * 22 - (i % 2) * 8, x = back ? width - along : along;
      const by = y + (i % 2 ? 1 : -1) * i * 6 + Math.sin(t * 1.1 + i) * 2;
      const size = 9 - i * .6, flap = Math.sin(t * 5.5 + i * 1.3) * size * .6;
      ctx.beginPath(); ctx.moveTo(x - size, by - flap); ctx.quadraticCurveTo(x - size * .4, by - 3, x, by);
      ctx.quadraticCurveTo(x + size * .4, by - 3, x + size, by - flap); ctx.stroke();
    }
  }

  function shootingStar(t) {
    const every = 14, n = Math.floor((t + 4) / every), p = ((t + 4) % every) / 1.1;
    if (p > 1) return;
    const x = width * (.25 + .7 * ((n * .61) % 1)) - p * 240, y = height * (.06 + .24 * ((n * .43) % 1)) + p * 100;
    const tail = ctx.createLinearGradient(x, y, x + 90, y - 38);
    tail.addColorStop(0, `rgba(255,255,255,${Math.sin(p * Math.PI)})`); tail.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.strokeStyle = tail; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + 90, y - 38); ctx.stroke();
  }

  // seeds drifting up by day, fireflies wandering low at night
  function air(t) {
    const night = phase === 'night';
    for (const m of motes) {
      const x = (m.x + t * (night ? 0 : 4 * m.v) + Math.sin(t * .35 * m.v + m.o) * (night ? 34 : 18)) % width;
      const y = night ? m.y + Math.cos(t * .45 * m.v + m.o) * 14 : (m.y - t * 3 * m.v % height + height) % height;
      const glow = (1 + Math.sin(t * 1.2 * m.v + m.o)) / 2;
      if (night) {
        ctx.fillStyle = `rgba(255,226,130,${.08 + .18 * glow})`; ctx.beginPath(); ctx.arc(x, y, 7, 0, 7); ctx.fill();
        ctx.fillStyle = `rgba(255,240,170,${.35 + .65 * glow})`; ctx.beginPath(); ctx.arc(x, y, 2, 0, 7); ctx.fill();
      } else {
        ctx.fillStyle = `rgba(255,255,255,${.3 + .45 * glow})`; ctx.beginPath(); ctx.arc(x, y, m.s * 1.8, 0, 7); ctx.fill();
      }
    }
  }

  function rays(x, y, r, colour, t) {
    ctx.save(); ctx.translate(x, y); ctx.rotate(t * .05); ctx.fillStyle = colour;
    for (let i = 0; i < 12; i++) {
      const long = r * (2.1 + .5 * Math.sin(t * .6 + i * 2));
      ctx.rotate(Math.PI / 6); ctx.beginPath(); ctx.moveTo(r * 1.2, -r * .13); ctx.lineTo(long, 0); ctx.lineTo(r * 1.2, r * .13); ctx.fill();
    }
    ctx.restore();
  }

  function draw() {
    const t = clock / 1000, night = phase === 'night';
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(base, 0, 0);
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    for (const s of stars) {
      ctx.fillStyle = `rgba(255,255,255,${.15 + .8 * (1 + Math.sin(t * 1.1 * s.v + s.o)) / 2})`;
      ctx.beginPath(); ctx.arc(s.x, s.y, s.s * 1.1, 0, 7); ctx.fill();
    }
    if (night && !still && mood !== 1) shootingStar(t);

    // sun or moon sits to the right of the words, and climbs into place as the screen opens
    const rise = still ? 1 : 1 - Math.pow(1 - Math.min(1, (clock - born) / 1400), 3);
    const x = Math.min(width - 60, width / 2 + 360), big = mood === 5 ? 1.25 : 1;
    const y = height * (phase === 'sunset' ? .6 : .26) + (1 - rise) * 90 + Math.sin(t * .35) * 2;
    const breath = 1 + Math.sin(t * .7) * .03;
    const veil = mood === 1 ? .25 : mood === 2 ? .55 : 1;
    ctx.globalAlpha = veil * rise;
    if (phase === 'day') { rays(x, y, 28 * big, 'rgba(255,214,80,.4)', t); sun(x, y, 28 * big * breath, '#ffd84d', '255,226,120', .75); }
    if (phase === 'sunset') { rays(x, y, 36 * big, 'rgba(255,160,80,.3)', t); sun(x, y, 36 * big * breath, '#ff8a3d', '255,150,70', .75); }
    if (night) {
      const reach = 80 * big * (1 + Math.sin(t * .5) * .1);
      const glow = ctx.createRadialGradient(x, y, 8, x, y, reach);
      glow.addColorStop(0, 'rgba(250,240,200,.34)'); glow.addColorStop(1, 'rgba(250,240,200,0)');
      ctx.fillStyle = glow; ctx.fillRect(x - reach, y - reach, reach * 2, reach * 2);
      ctx.drawImage(crescent, x - 26 * big, y - 26 * big, 52 * big, 52 * big);
    }
    ctx.globalAlpha = 1;

    // clouds travel across and come round again; the bigger, nearer ones are quicker
    const soft = phase === 'sunset' ? peach : white;
    for (const c of clouds) {
      const w = mood === 3 ? width * .4 * c.s : (mood === 1 ? 280 : mood === 2 ? 240 : 170) * c.s;
      const speed = (6 + 13 * (c.s - .6)) * (mood === 1 ? 1.5 : mood === 3 ? .7 : 1);
      const cx = (c.x + w / 2 + t * speed) % (width + w) - w / 2;
      const cy = c.y + Math.sin(t * .22 * c.v + c.o) * 3;
      if (mood === 1) cloud(slate, cx, cy, w, night ? .5 : .55);
      else if (mood === 2) cloud(soft, cx, cy, w, night ? .2 : .6);
      else if (mood === 3) { ctx.globalAlpha = night ? .16 : .42; ctx.drawImage(white, cx - w / 2, cy, w, w * .07); ctx.globalAlpha = 1; }
      else cloud(soft, cx, cy, w, night ? .18 : .75);
    }
    if (!still && mood !== 1) { air(t); if (!night) birds(t); }
  }

  function loop(now) {
    frame = 0;
    if (!canvas.getClientRects().length) { asleep = true; return; }
    const step = Math.min(now - last, 100);
    if (step < 30) { frame = requestAnimationFrame(loop); return; }
    last = now;
    const fading = fadeFor && now - fadeFrom < fadeFor;
    if (!still) clock += step;
    draw();
    if (fading) {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalAlpha = 1 - (now - fadeFrom) / fadeFor; ctx.drawImage(previous, 0, 0); ctx.globalAlpha = 1;
    }
    if (fading || !still) frame = requestAnimationFrame(loop);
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
      if (asleep || state.phase !== phase) born = clock;   // coming into view: the sun climbs again
      asleep = false;
      mood = state.mood || 0; phase = state.phase; still = state.still;
      if (!resize() && changed && base.width) { paintBase(); seed(); }
      if (base.width) { if (!fadeFor) draw(); start(); }
    }
  };
}
