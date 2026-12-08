'use strict';
// Seven small drawings, one per day, made in code.
// All markup here is fixed drawing code. Nothing a person typed ever goes into it.

const WORLD_SVG = 'http://www.w3.org/2000/svg';

// Small drawings, one per day. viewBox is 120 x 112.
const LANDMARKS = [
  // 1 · a cottage whose window holds the twelve months (panes are added from your moods)
  '<path class="wall" d="M26 52h68v48H26z"/><path class="roof" d="M16 56L60 18l44 38-6 6-38-32-38 32z"/><path class="wood" d="M80 24h9v20l-9-8z"/><path class="frame" d="M35 56h50v38H35z"/>',
  // 2 · a balance beam
  '<path class="wood" d="M56 30h8v70h-8zM38 96h44v5H38z"/><path class="line" d="M20 44L100 30"/><path class="line thin" d="M20 44L8 68M20 44l12 24M100 30L88 54M100 30l12 24"/><path class="wall" d="M5 68h30q-3 12-15 12T5 68zM85 54h30q-3 12-15 12T85 54z"/><circle class="warm" cx="60" cy="37" r="6"/><path class="card-art" d="M13 58h13v10H13zM96 45h9v9h-9z"/>',
  // 3 · rain gauges
  '<path class="glass" d="M22 40h18v54q0 6-9 6t-9-6zM51 22h18v72q0 6-9 6t-9-6zM80 50h18v44q0 6-9 6t-9-6z"/><path class="water" d="M24 70h14v24q0 4-7 4t-7-4zM53 46h14v48q0 4-7 4t-7-4zM82 82h14v12q0 4-7 4t-7-4z"/><path class="line thin" d="M32 50h8M32 60h8M61 32h8M61 42h8M90 60h8M90 70h8"/><path class="line" d="M19 40h24M48 22h24M77 50h24"/>',
  // 4 · two tide posts, then and now
  '<ellipse class="pond" cx="60" cy="92" rx="54" ry="13"/><path class="wood" d="M30 44h7v50h-7zM84 28h7v66h-7z"/><path class="wall" d="M37 46h18l-5 7 5 7H37z"/><path class="warm" d="M91 30h20l-6 8 6 8H91z"/><path class="ripple" d="M14 92q8-5 16 0t16 0M60 96q8-5 16 0t16 0M44 87q6-4 12 0t12 0"/>',
  // 5 · a weather vane on a barn roof
  '<path class="wall" d="M34 78h52v22H34z"/><path class="roof" d="M26 82l34-24 34 24-5 5-29-20-29 20z"/><path class="line" d="M60 58V20M46 40h28M46 36v8M74 36v8"/><path class="line" d="M36 24h46"/><path class="warm" d="M92 24L78 16v16z"/><path class="wall" d="M36 24l-10-9v18z"/><circle class="warm" cx="60" cy="17" r="4"/><path class="wood" d="M52 86h16v14H52z"/>',
  // 6 · three pots to pour into
  '<path class="clay" d="M14 66h30l-4 34H18zM45 54h32l-4 46H49zM80 72h28l-4 28H84z"/><path class="wood" d="M12 62h34v6H12zM43 50h36v6H43zM78 68h32v6H78z"/><circle class="warm" cx="55" cy="46" r="5"/><circle class="water" cx="66" cy="44" r="5"/><circle class="wall" cx="62" cy="35" r="5"/><circle class="gold" cx="26" cy="58" r="5"/><circle class="wall" cx="34" cy="59" r="4"/><circle class="water" cx="94" cy="64" r="5"/>',
  // 7 · a post box with the letter in it
  '<path class="wood" d="M56 66h9v34h-9z"/><path class="clay" d="M24 40q0-16 18-16h44q16 0 16 16v28H24z"/><path class="roof" d="M24 40q0-16 18-16t18 16v28H24z"/><path class="wall" d="M60 44h34v22H60z"/><path class="line thin" d="M60 44l17 13 17-13"/><circle class="warm" cx="77" cy="57" r="4"/><path class="line" d="M96 30V12"/><path class="gold" d="M96 12h16v10H96z"/>'
];

function drawLandmark(i, months) {
  const svg = document.createElementNS(WORLD_SVG, 'svg');
  svg.setAttribute('viewBox', '0 0 120 112');
  svg.setAttribute('class', 'landmark');
  svg.setAttribute('aria-hidden', 'true');
  svg.innerHTML = LANDMARKS[i];
  if (i === 0) months.forEach((m, k) => {
    const pane = document.createElementNS(WORLD_SVG, 'rect');
    pane.setAttribute('x', 37 + (k % 4) * 12); pane.setAttribute('y', 58 + Math.floor(k / 4) * 12);
    pane.setAttribute('width', 10); pane.setAttribute('height', 10); pane.setAttribute('rx', 1.5);
    pane.setAttribute('class', m.mood ? 'mood' + m.mood : 'dim');
    svg.append(pane);
  });
  return svg;
}
