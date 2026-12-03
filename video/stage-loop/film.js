// GOT Talent stage loop: a seamless 20 s background for the /stage projector page on the
// 1520x640 LED. Pure function of time; no text of its own (the app draws the act on top).
// ?mock=1 overlays a stand-in of the /stage act card, for legibility checks only.
import * as M from './lib/motion.js';
import * as G from './lib/gl.js';
import { stageSet } from './sets/stage.js';

const { W, H } = M;
const MOCK = new URLSearchParams(location.search).get('mock') === '1';
let STAGE = null;

function vignette(ctx) {
  // pull the corners and the top band down so the header and the act name sit on dark
  const g = ctx.createRadialGradient(W / 2, H * 0.52, H * 0.25, W / 2, H * 0.52, W * 0.62);
  g.addColorStop(0, 'rgba(14,0,0,0)'); g.addColorStop(1, 'rgba(14,0,0,0.72)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  const top = ctx.createLinearGradient(0, 0, 0, H * 0.2);
  top.addColorStop(0, 'rgba(14,0,0,0.55)'); top.addColorStop(1, 'rgba(14,0,0,0)');
  ctx.fillStyle = top; ctx.fillRect(0, 0, W, H * 0.2);
}

function mock(ctx) {
  ctx.save();
  ctx.textAlign = 'left'; ctx.fillStyle = '#FBF3E7';
  ctx.font = '900 20px "DejaVu Sans", sans-serif';
  ctx.fillText('NOURISH GOT TALENT', 48, 52);
  ctx.fillStyle = '#E6A341'; ctx.beginPath(); ctx.roundRect(W - 200, 30, 152, 34, 17); ctx.fill();
  ctx.fillStyle = '#210100'; ctx.font = '900 15px "DejaVu Sans", sans-serif'; ctx.fillText('● ON STAGE', W - 180, 53);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#E6A341'; ctx.font = '900 22px "DejaVu Sans", sans-serif'; ctx.fillText('A C T   1', W / 2, 232);
  ctx.font = '900 128px "DejaVu Sans", sans-serif';
  ctx.fillStyle = '#8C0902'; ctx.fillText('I GEDE ANDROZZ', W / 2 + 5, 375);
  ctx.fillStyle = '#FBF3E7'; ctx.fillText('I GEDE ANDROZZ', W / 2, 370);
  ctx.font = '600 32px "DejaVu Sans", sans-serif';
  const pills = ['NOURISH UNGASAN', 'SING', 'SOLO'];
  const ws = pills.map((p) => ctx.measureText(p).width + 56);
  let x = W / 2 - (ws.reduce((a, b) => a + b, 0) + 16 * 2) / 2;
  pills.forEach((p, i) => {
    ctx.fillStyle = 'rgba(255,255,255,0.08)'; ctx.strokeStyle = 'rgba(255,255,255,0.15)';
    ctx.beginPath(); ctx.roundRect(x, 430, ws[i], 56, 28); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#FBF3E7'; ctx.fillText(p, x + ws[i] / 2, 470);
    x += ws[i] + 16;
  });
  ctx.restore();
}

M.film({
  samples: 1,
  async init() { await G.initGL({ exposure: 1.05 }); STAGE = stageSet(); },
  draw(ctx, u, t) {
    M.fill(ctx, '#0a0000');
    G.renderSet(ctx, STAGE, t, u);
  },
  post(ctx) {
    vignette(ctx);
    if (MOCK) mock(ctx);
  },
});
