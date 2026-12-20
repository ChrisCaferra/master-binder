// Shared building blocks for icon + share image concepts (original artwork, no Nintendo/TPC marks)
const fs = require('fs');
const FONT = p => 'data:font/ttf;base64,' + fs.readFileSync('/tmp/fonts/' + p).toString('base64');
const fontCSS = `
@font-face{font-family:Brico;src:url(${FONT('Bricolage.ttf')});font-weight:200 800;font-stretch:75% 100%}
@font-face{font-family:Inst;src:url(${FONT('Instrument.ttf')});font-weight:400 700;font-stretch:75% 100%}
@font-face{font-family:Mono;src:url(${FONT('Spline.ttf')});font-weight:300 700}`;

const TYPES = {
  fire: { body: '#f2a07c', a: '#ff6a2b', b: '#ffd35a', deep: '#9c2a10' },
  water: { body: '#93c3ef', a: '#2b78e4', b: '#9ff0ff', deep: '#0d3a8a' },
  grass: { body: '#a6d68a', a: '#2fa457', b: '#e2f57a', deep: '#11602c' },
  lightning: { body: '#f6df72', a: '#ffb400', b: '#fff7b0', deep: '#a06b00' },
  psychic: { body: '#c8a4e8', a: '#8b45dc', b: '#ffa3ea', deep: '#4a1a8a' },
  fighting: { body: '#d8a476', a: '#bb5f27', b: '#f6cd90', deep: '#6b2c0c' },
};
const FOIL = 'conic-gradient(from 210deg at 50% 50%,#ff8fd2,#c7a4ff,#88ebff,#adf6c8,#ffe07a,#ff9f7a,#ff8fd2)';

// Spiral "vortex" background in SVG (nod to a card back, not a copy of one)
function vortex(w, h, { cx = w / 2, cy = h / 2, arms = 9, scale = 1, base = ['#2a5ad6', '#0e2170', '#040820'], arm = '#7aa6ff', op = .34, id = 'vx' } = {}) {
  let paths = '';
  for (let k = 0; k < arms; k++) {
    const off = k * 2 * Math.PI / arms, pts1 = [], pts2 = [];
    for (let t = 0; t <= 11; t += .08) {
      const r = 16 * scale * Math.exp(.33 * t), d = .55 + t * .02;
      pts1.push([cx + r * Math.cos(t + off), cy + r * Math.sin(t + off)]);
      pts2.push([cx + r * Math.cos(t + off + d), cy + r * Math.sin(t + off + d)]);
    }
    const d = 'M' + pts1.map(p => p.map(n => n.toFixed(1)).join(' ')).join('L') + 'L' + pts2.reverse().map(p => p.map(n => n.toFixed(1)).join(' ')).join('L') + 'Z';
    paths += `<path d="${d}" fill="${arm}" fill-opacity="${k % 2 ? op * .45 : op}"/>`;
  }
  return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" xmlns="http://www.w3.org/2000/svg" style="position:absolute;inset:0">
<defs><radialGradient id="${id}g" cx="${cx / w}" cy="${cy / h}" r="${Math.max(w, h) * .75 / Math.min(w, h)}" gradientUnits="objectBoundingBox">
<stop offset="0" stop-color="${base[0]}"/><stop offset=".45" stop-color="${base[1]}"/><stop offset="1" stop-color="${base[2]}"/></radialGradient>
<filter id="${id}b" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="${4 * scale}"/></filter></defs>
<rect width="${w}" height="${h}" fill="url(#${id}g)"/><g filter="url(#${id}b)">${paths}</g></svg>`;
}

const starPath = (cx, cy, R, r = R * .46, rot = -90) => {
  let d = '';
  for (let i = 0; i < 10; i++) {
    const a = (rot + i * 36) * Math.PI / 180, rr = i % 2 ? r : R;
    d += (i ? 'L' : 'M') + (cx + rr * Math.cos(a)).toFixed(1) + ' ' + (cy + rr * Math.sin(a)).toFixed(1);
  }
  return d + 'Z';
};
// rounded-ish star via stroke-linejoin round
const starSVG = (size, { fill = '#fff', stroke = 'none', sw = 0, glow = 0 } = {}) =>
  `<svg viewBox="0 0 100 100" width="${size}" height="${size}" style="overflow:visible;${glow ? `filter:drop-shadow(0 0 ${glow}px rgba(255,230,140,.9))` : ''}"><path d="${starPath(50, 53, 48)}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}" stroke-linejoin="round"/></svg>`;

const sparkle = (x, y, s, c = '#fff', o = 1) => `<svg style="position:absolute;left:${x - s / 2}px;top:${y - s / 2}px;opacity:${o}" width="${s}" height="${s}" viewBox="-50 -50 100 100"><path d="M0 -50Q6 -6 50 0Q6 6 0 50Q-6 6 -50 0Q-6 -6 0 -50Z" fill="${c}"/></svg>`;

// A generic trading card in the classic yellow-frame layout, with abstract art (no creatures)
function card(w, type = 'fire', { holo = false, glare = true, rarity = true, cls = '' } = {}) {
  const T = TYPES[type], u = w / 100;
  const art = holo
    ? `background:repeating-linear-gradient(115deg,rgba(255,255,255,0) 0 ${2.2 * u}px,rgba(255,255,255,.16) ${2.2 * u}px ${3 * u}px),linear-gradient(115deg,rgba(255,255,255,0) 30%,rgba(255,255,255,.55) 45%,rgba(255,255,255,0) 60%),radial-gradient(circle at 62% 42%,rgba(255,255,255,.9) 0,rgba(255,255,255,0) 22%),${FOIL}`
    : `background:radial-gradient(circle at 64% 40%,${T.b} 0,${T.b} ${7 * u}px,rgba(0,0,0,0) ${16 * u}px),linear-gradient(170deg,${T.b} 0%,${T.a} 55%,${T.deep} 100%)`;
  const hills = holo ? '' : `<div style="position:absolute;left:-10%;right:-10%;bottom:-${18 * u}px;height:${34 * u}px;border-radius:50%;background:${T.deep};opacity:.55"></div>`;
  return `<div class="tc ${cls}" style="width:${w}px;height:${w * 88 / 63}px;border-radius:${4.6 * u}px;padding:${4.2 * u}px;
background:linear-gradient(140deg,#fff3a8 0%,#f7cd2a 22%,#e6ad0c 50%,#ffe46e 78%,#d99d06 100%);
box-shadow:0 ${2 * u}px ${6 * u}px rgba(0,0,0,.45),inset 0 0 0 ${.5 * u}px rgba(120,80,0,.35);position:relative;flex:none">
<div style="position:absolute;inset:${4.2 * u}px;border-radius:${2.2 * u}px;background:linear-gradient(180deg,${T.body},${shade(T.body)});overflow:hidden">
  <div style="position:absolute;left:${5 * u}px;top:${3.2 * u}px;width:${42 * u}px;height:${3.6 * u}px;border-radius:${2 * u}px;background:rgba(20,16,10,.72)"></div>
  <div style="position:absolute;right:${5 * u}px;top:${2.6 * u}px;width:${8 * u}px;height:${8 * u}px;border-radius:50%;background:radial-gradient(circle at 35% 30%,${T.b},${T.a} 60%,${T.deep});box-shadow:0 0 0 ${.6 * u}px rgba(0,0,0,.25)"></div>
  <div style="position:absolute;left:${5 * u}px;right:${5 * u}px;top:${12 * u}px;height:${58 * u}px;border-radius:${1.4 * u}px;overflow:hidden;${art};
    box-shadow:0 0 0 ${1.1 * u}px #e8e4da,0 0 0 ${1.6 * u}px rgba(0,0,0,.25)">${hills}</div>
  <div style="position:absolute;left:${7 * u}px;top:${80 * u}px;width:${56 * u}px;height:${3 * u}px;border-radius:${2 * u}px;background:rgba(20,16,10,.5)"></div>
  <div style="position:absolute;left:${7 * u}px;top:${87 * u}px;width:${70 * u}px;height:${2.4 * u}px;border-radius:${2 * u}px;background:rgba(20,16,10,.28)"></div>
  <div style="position:absolute;left:${7 * u}px;top:${93 * u}px;width:${48 * u}px;height:${2.4 * u}px;border-radius:${2 * u}px;background:rgba(20,16,10,.28)"></div>
  <div style="position:absolute;left:${7 * u}px;top:${106 * u}px;width:${30 * u}px;height:${2.4 * u}px;border-radius:${2 * u}px;background:rgba(20,16,10,.22)"></div>
  ${rarity ? `<div style="position:absolute;right:${5 * u}px;bottom:${3.6 * u}px;line-height:0">${starSVG(5 * u, { fill: '#1a140a' })}</div>` : ''}
</div>
${glare ? `<div style="position:absolute;inset:0;border-radius:inherit;background:linear-gradient(125deg,rgba(255,255,255,.28) 0%,rgba(255,255,255,0) 32%,rgba(255,255,255,0) 70%,rgba(255,255,255,.12) 100%);pointer-events:none"></div>` : ''}
</div>`;
}
function shade(hex) { const n = parseInt(hex.slice(1), 16); const f = v => Math.max(0, Math.round(v * .82)); return '#' + [f(n >> 16), f(n >> 8 & 255), f(n & 255)].map(v => v.toString(16).padStart(2, '0')).join(''); }

module.exports = { fontCSS, TYPES, FOIL, vortex, starPath, starSVG, sparkle, card };
