const { vortex, starPath, sparkle, FOIL } = require('./lib');
const S = 1024, C = 512;
const box = (inner, bg, k = 1) => `<div style="position:relative;width:${S}px;height:${S}px;overflow:hidden">${bg}
<div style="position:absolute;inset:0;transform:scale(${k});transform-origin:50% 50%">${inner}</div></div>`;
const navyBg = (glow = 'rgba(255,213,74,.2)') => `<div style="position:absolute;inset:0;background:radial-gradient(circle at 50% 46%,${glow} 0,rgba(0,0,0,0) 48%),radial-gradient(circle at 50% 40%,#1c2140,#0d0f1a 70%)"></div>`;

// generic split sphere. top/bottom are fill refs, band colour, button markup
function ball(id, { R = 330, top, bottom, band = '#141726', bandH = 54, button = '', extraDefs = '', over = '', glow = 'rgba(255,90,90,.35)' }) {
  return `<svg viewBox="0 0 1024 1024" width="1024" height="1024" style="position:absolute;inset:0">
<defs>${extraDefs}
<clipPath id="${id}c"><circle cx="${C}" cy="${C}" r="${R}"/></clipPath>
<radialGradient id="${id}sh" cx=".38" cy=".3" r=".85"><stop offset=".55" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".42"/></radialGradient>
<filter id="${id}gl" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="34"/></filter>
</defs>
<circle cx="${C}" cy="${C + 10}" r="${R + 6}" fill="${glow}" filter="url(#${id}gl)"/>
<g clip-path="url(#${id}c)">
 <rect x="0" y="0" width="1024" height="${C}" fill="${top}"/>
 <rect x="0" y="${C}" width="1024" height="${C}" fill="${bottom}"/>
 <circle cx="${C}" cy="${C}" r="${R}" fill="url(#${id}sh)"/>
 <rect x="0" y="${C - bandH / 2}" width="1024" height="${bandH}" fill="${band}"/>
 <rect x="0" y="${C - bandH / 2}" width="1024" height="6" fill="#fff" opacity=".08"/>
</g>
<circle cx="${C}" cy="${C}" r="${R}" fill="none" stroke="${band}" stroke-width="18"/>
${button}
<ellipse cx="${C - 120}" cy="${C - 190}" rx="135" ry="58" fill="#fff" opacity=".42" transform="rotate(-32 ${C - 120} ${C - 190})"/>
<ellipse cx="${C - 205}" cy="${C - 92}" rx="22" ry="14" fill="#fff" opacity=".35" transform="rotate(-50 ${C - 205} ${C - 92})"/>
${over}
</svg>`;
}
const btn = (outer, inner, star) => `<circle cx="${C}" cy="${C}" r="100" fill="${outer}"/><circle cx="${C}" cy="${C}" r="70" fill="${inner}" stroke="#000" stroke-opacity=".18" stroke-width="6"/>
${star ? `<path d="${starPath(C, C + 4, 44)}" fill="${star}" stroke="${star}" stroke-width="6" stroke-linejoin="round"/>` : `<circle cx="${C}" cy="${C}" r="40" fill="none" stroke="#000" stroke-opacity=".12" stroke-width="5"/>`}`;
const redDefs = id => `<linearGradient id="${id}r" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ff5a52"/><stop offset="1" stop-color="#d8212b"/></linearGradient>
<linearGradient id="${id}w" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="#d9dcec"/></linearGradient>
<radialGradient id="${id}g" cx=".4" cy=".3" r=".8"><stop offset="0" stop-color="#fff6c2"/><stop offset=".45" stop-color="#ffd54a"/><stop offset="1" stop-color="#d89400"/></radialGradient>`;
const foilDefs = id => `<linearGradient id="${id}f" x1="0" y1="0" x2="1" y2=".6"><stop offset="0" stop-color="#ff8fd2"/><stop offset=".25" stop-color="#c7a4ff"/><stop offset=".5" stop-color="#88ebff"/><stop offset=".75" stop-color="#adf6c8"/><stop offset="1" stop-color="#ffe07a"/></linearGradient>
<pattern id="${id}p" width="26" height="26" patternUnits="userSpaceOnUse" patternTransform="rotate(28)"><rect width="26" height="26" fill="url(#${id}f)"/><rect width="6" height="26" fill="#fff" opacity=".22"/></pattern>
<linearGradient id="${id}n" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2a3160"/><stop offset="1" stop-color="#121633"/></linearGradient>
<radialGradient id="${id}g" cx=".4" cy=".3" r=".8"><stop offset="0" stop-color="#fff6c2"/><stop offset=".45" stop-color="#ffd54a"/><stop offset="1" stop-color="#d89400"/></radialGradient>`;

const balls = {
  // E: holo top, navy bottom, gold star button (inspired, own colours)
  E: k => box(ball('e', { extraDefs: foilDefs('e') + '<clipPath id="eh"><path d="M182 503 A330 330 0 0 1 842 503 Z"/></clipPath>', top: 'url(#ef)', over: '<g clip-path="url(#ec)" opacity=".28">' + [140,300,460,620].map(x => `<rect x="${x}" y="-200" width="46" height="900" fill="#fff" transform="rotate(28 512 512)"/>`).join('') + '</g>', bottom: 'url(#en)', band: '#0d0f1a', glow: 'rgba(170,150,255,.45)', button: btn('#0d0f1a', 'url(#eg)', '#fff8dc') }) + sparkle(820, 220, 80, '#fff') + sparkle(220, 820, 50, '#ffe07a'),
    vortex(S, S, { scale: 1.35, id: 'ev' }), k),

  // F: ball inside a yellow-framed holo card
  F: k => {
    const w = 520, h = w * 88 / 63, u = w / 100;
    const inner = `<div style="position:absolute;left:${(S - w) / 2}px;top:${(S - h) / 2}px;width:${w}px;height:${h}px;transform:rotate(-8deg);border-radius:${6 * u}px;
background:linear-gradient(140deg,#fff3a8 0%,#f7cd2a 22%,#e6ad0c 50%,#ffe46e 78%,#d99d06 100%);box-shadow:0 ${4 * u}px ${10 * u}px rgba(0,0,0,.55),0 0 ${16 * u}px rgba(255,213,74,.35)">
<div style="position:absolute;inset:${6.5 * u}px;border-radius:${3 * u}px;overflow:hidden;background:repeating-linear-gradient(115deg,rgba(255,255,255,0) 0 14px,rgba(255,255,255,.16) 14px 19px),${FOIL}">
 <div style="position:absolute;left:50%;top:50%;width:1024px;height:1024px;transform:translate(-50%,-50%) scale(.6)">${ball('f', { extraDefs: redDefs('f'), top: 'url(#fr)', bottom: 'url(#fw)', glow: 'rgba(0,0,0,.35)', button: btn('#141726', 'url(#fw)', '#ffd54a') })}</div>
</div></div>`;
    return box(inner + sparkle(830, 200, 80, '#fff'), vortex(S, S, { scale: 1.35, id: 'fv' }), k);
  },

  // G: binder ball, band is a binder spine with three gold rings
  G: k => {
    const rings = [362, 512, 662].map(x => `<rect x="${x - 38}" y="${C - 84}" width="76" height="168" rx="38" fill="none" stroke="#000" stroke-opacity=".35" stroke-width="26" transform="translate(4 8)"/><rect x="${x - 38}" y="${C - 84}" width="76" height="168" rx="38" fill="none" stroke="url(#gg)" stroke-width="26"/>
<rect x="${x - 38}" y="${C - 84}" width="76" height="168" rx="38" fill="none" stroke="#fff" stroke-opacity=".5" stroke-width="5" transform="translate(-7 -6)"/>`).join('');
    return box(ball('g', { extraDefs: redDefs('g'), top: 'url(#gr)', bottom: 'url(#gw)', band: '#141726', bandH: 70, over: rings }) + sparkle(820, 210, 76, '#ffe07a'), navyBg('rgba(255,90,90,.18)'), k);
  },

  // H: near-literal classic ball with gloss, on the vortex. Closest to the trademark.
  H: k => box(ball('h', { extraDefs: redDefs('h'), top: 'url(#hr)', bottom: 'url(#hw)', band: '#111', glow: 'rgba(255,70,70,.4)', button: btn('#111', 'url(#hw)', null) }) + sparkle(830, 210, 80, '#fff'),
    vortex(S, S, { scale: 1.35, id: 'hv' }), k),
};
module.exports = balls;
