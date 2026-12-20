const { chromium } = require('playwright');
const fs = require('fs');
const { fontCSS, vortex, card, sparkle, FOIL } = require('./lib');
const out = '/tmp/brand/out';
const W = 1200, H = 630;
const balls = require('./balls');
const icon = k => 'data:image/png;base64,' + fs.readFileSync(`${out}/icon-${k}.png`).toString('base64');

const css = `${fontCSS}
body{margin:0}
.f{position:relative;width:${W}px;height:${H}px;overflow:hidden;font-family:Inst;color:#f6f2e7}
.brand{position:absolute;display:flex;align-items:center;gap:14px;font:700 20px Mono;letter-spacing:.14em;text-transform:uppercase}
.brand img{width:52px;height:52px;border-radius:13px;box-shadow:0 4px 14px rgba(0,0,0,.45)}
h1{margin:0;font:800 76px/0.98 Brico;letter-spacing:-.035em;font-stretch:92%}
.sub{font:500 26px/1.35 Inst;color:#cfd3ea}
.bar{height:12px;border-radius:8px;background:rgba(255,255,255,.1);overflow:hidden}
.bar i{display:block;height:100%;border-radius:8px;background:linear-gradient(90deg,#ff8fd2,#c7a4ff,#88ebff,#adf6c8,#ffe07a)}
.pill{display:inline-flex;align-items:center;gap:8px;padding:8px 14px;border-radius:99px;background:rgba(255,213,74,.12);border:1.5px solid rgba(255,213,74,.45);color:#ffe27e;font:700 18px Mono;letter-spacing:.04em}
`;

const S = {
  // 1: binder page in perspective, app navy
  binder: () => {
    const types = ['fire', 'water', 'grass', 'psychic', null, 'lightning', 'fighting', 'water', 'fire'];
    const cells = types.map((t, i) => i === 4
      ? card(118, 'psychic', { holo: true })
      : i === 7 ? `<div style="width:118px;height:165px;border-radius:7px;border:3px dashed rgba(196,206,255,.3);flex:none"></div>`
        : card(118, t)).join('');
    return `<div class="f" style="background:radial-gradient(circle at 78% 46%,rgba(255,213,74,.16),rgba(0,0,0,0) 40%),radial-gradient(circle at 70% 50%,#1c2140,#0d0f1a 72%)">
<div class="brand" style="left:70px;top:64px"><img src="${icon('A')}">Master Binder</div>
<div style="position:absolute;left:70px;top:178px;width:520px"><h1>Take a look<br>at my binder</h1>
<p class="sub" style="margin:22px 0 0">Cards, versions and values in AUD.</p></div>
<div style="position:absolute;left:70px;bottom:70px;width:420px">
<div style="display:flex;justify-content:space-between;font:700 18px Mono;color:#a6aac2;margin-bottom:10px"><span>MASTER SET</span><span style="color:#ffe27e">87%</span></div>
<div class="bar"><i style="width:87%"></i></div></div>
<div style="position:absolute;left:690px;top:24px;perspective:1400px">
 <div style="transform:rotateY(-16deg) rotateX(5deg) rotateZ(2deg);transform-origin:0 50%;padding:26px 26px 26px 54px;border-radius:22px;background:linear-gradient(180deg,#232846,#171b30);box-shadow:0 30px 60px rgba(0,0,0,.6),inset 0 1px 0 rgba(255,255,255,.08);position:relative">
  ${[80, 260, 440].map(y => `<div style="position:absolute;left:16px;top:${y}px;width:18px;height:18px;border-radius:50%;background:#0b0d18;box-shadow:inset 0 2px 3px rgba(0,0,0,.8),0 1px 0 rgba(255,255,255,.08)"></div>`).join('')}
  <div style="display:grid;grid-template-columns:repeat(3,118px);gap:14px">${cells}</div>
 </div></div>
${sparkle(905, 330, 46, '#fff')}${sparkle(1135, 120, 30, '#ffe07a')}
</div>`;
  },

  // 2: holo hero card on the blue vortex
  holo: () => `<div class="f">${vortex(W, H, { cx: 900, cy: 330, scale: 1.6, id: 's2' })}
<div style="position:absolute;inset:0;background:linear-gradient(90deg,rgba(4,8,32,.85) 0%,rgba(4,8,32,.55) 38%,rgba(4,8,32,0) 62%)"></div>
<div class="brand" style="left:70px;top:64px"><img src="${icon('C')}">Master Binder</div>
<div style="position:absolute;left:70px;top:178px;width:540px"><h1>Take a look<br>at my binder</h1>
<p class="sub" style="margin:22px 0 28px">Cards, versions and values in AUD.</p>
<span class="pill">★ Tap to open</span></div>
<div style="position:absolute;left:910px;top:322px;width:0;height:0">
 <div style="position:absolute;transform:translate(-50%,-50%) rotate(-19deg) translate(-150px,30px)">${card(220, 'water')}</div>
 <div style="position:absolute;transform:translate(-50%,-50%) rotate(17deg) translate(150px,30px)">${card(220, 'fire')}</div>
 <div style="position:absolute;transform:translate(-50%,-50%) rotate(-3deg);filter:drop-shadow(0 0 40px rgba(255,213,74,.45))">${card(290, 'psychic', { holo: true })}</div>
</div>
${sparkle(1105, 110, 54, '#fff')}${sparkle(735, 520, 34, '#ffe07a')}${sparkle(1060, 560, 26, '#fff', .8)}
</div>`,

  // 3: fan of type cards rising from the bottom, warm glow
  fan: () => {
    const t = ['grass', 'water', 'fire', 'lightning', 'psychic', 'fighting'];
    const fan = t.map((ty, i) => {
      const a = -30 + i * 12;
      return `<div style="position:absolute;left:0;top:0;transform:rotate(${a}deg) translate(-50%,-560px)">${card(205, ty, { holo: ty === 'lightning' })}</div>`;
    }).join('');
    return `<div class="f" style="background:radial-gradient(ellipse at 74% 100%,rgba(255,170,60,.32),rgba(0,0,0,0) 55%),radial-gradient(circle at 50% 30%,#1c2140,#0d0f1a 75%)">
<div class="brand" style="left:70px;top:64px"><img src="${icon('B')}">Master Binder</div>
<div style="position:absolute;left:70px;top:178px;width:470px"><h1>Take a look<br>at my binder</h1>
<p class="sub" style="margin:22px 0 0">Cards, versions and values in AUD.</p></div>
<div style="position:absolute;left:880px;top:990px">${fan}</div>
${sparkle(1110, 80, 44, '#ffe07a')}${sparkle(640, 120, 28, '#fff', .8)}
</div>`;
  },
// 4: big ball in front of fanned cards on the vortex
  ball: () => `<div class="f">${vortex(W, H, { cx: 900, cy: 330, scale: 1.6, id: 's4' })}
<div style="position:absolute;inset:0;background:linear-gradient(90deg,rgba(4,8,32,.85) 0%,rgba(4,8,32,.55) 38%,rgba(4,8,32,0) 62%)"></div>
<div class="brand" style="left:70px;top:64px"><img src="${icon(process.env.MARK || 'H')}">Master Binder</div>
<div style="position:absolute;left:70px;top:178px;width:540px"><h1>Take a look<br>at my binder</h1>
<p class="sub" style="margin:22px 0 28px">Cards, versions and values in AUD.</p>
<span class="pill">★ Tap to open</span></div>
<div style="position:absolute;left:905px;top:300px;width:0;height:0">
 <div style="position:absolute;transform:translate(-50%,-50%) rotate(-24deg) translate(-120px,-10px)">${card(200, 'water')}</div>
 <div style="position:absolute;transform:translate(-50%,-50%) rotate(22deg) translate(120px,-10px)">${card(200, 'fire')}</div>
 <div style="position:absolute;transform:translate(-50%,-50%) rotate(-2deg)">${card(210, 'psychic', { holo: true })}</div>
 <div style="position:absolute;left:-512px;top:-512px;width:1024px;height:1024px;transform:translate(10px,70px) scale(.4)">${balls[process.env.MARK || 'H'](1).replace(/<svg width="1024" height="1024" viewBox="0 0 1024 1024"[\s\S]*?<\/svg>/, '').replace(/background:radial-gradient\(circle at 50% 46%[^"]*"/, 'display:none"')}</div>
</div>
</div>`,

};

(async () => {
  const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
  for (const [k, f] of Object.entries(S)) {
    await p.setContent(`<html><head><style>${css}</style></head><body>${f()}</body></html>`);
    await p.waitForTimeout(150);
    await p.screenshot({ path: `${out}/share-${k}.png` });
  }
  await b.close();
})();
