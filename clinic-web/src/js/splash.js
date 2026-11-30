// The app's splash (Splash.kt), same timeline: outlines draw (0 to 3s), colour fills in, the logo breathes, the name fades in.
import { PIECES } from './logo.js';
const NS = 'http://www.w3.org/2000/svg';
const ease = (x) => { x = Math.max(0, Math.min(1, x)); return x * x * (3 - 2 * x); };
const clamp = (x) => Math.max(0, Math.min(1, x));
export function runSplash() {
  return new Promise((resolve) => {
    const root = document.getElementById('splash');
    root.className = 'splash';
    root.innerHTML = '';
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '190 300 690 440'); svg.setAttribute('class', 'splash-logo');
    const defs = document.createElementNS(NS, 'defs'); svg.append(defs);
    const fills = [], strokes = [];
    PIECES.forEach((p, i) => {
      const g = document.createElementNS(NS, 'linearGradient');
      g.setAttribute('id', 'sg' + i); g.setAttribute('gradientUnits', 'userSpaceOnUse');
      ['x1', 'y1', 'x2', 'y2'].forEach((a, k) => g.setAttribute(a, p.g[k]));
      p.s.forEach(([o, c]) => { const s = document.createElementNS(NS, 'stop'); s.setAttribute('offset', o); s.setAttribute('stop-color', '#' + c); g.append(s); });
      defs.append(g);
      const f = document.createElementNS(NS, 'path'); f.setAttribute('d', p.d); f.setAttribute('fill', `url(#sg${i})`); f.setAttribute('opacity', '0');
      const s = document.createElementNS(NS, 'path'); s.setAttribute('d', p.d); s.setAttribute('fill', 'none'); s.setAttribute('stroke', '#3EF0B5');
      s.setAttribute('stroke-width', '5'); s.setAttribute('stroke-linecap', 'round'); s.setAttribute('pathLength', '1'); s.setAttribute('stroke-dasharray', '1 1'); s.setAttribute('stroke-dashoffset', '1');
      svg.append(f, s); fills.push(f); strokes.push(s);
    });
    const name = document.createElement('div'); name.className = 'splash-name'; name.dir = 'ltr'; name.textContent = 'MediCare';
    const skip = document.createElement('div'); skip.className = 'splash-skip'; skip.textContent = 'اضغط في أي مكان للتخطي';
    root.append(svg, name, skip);
    let done = false, raf = 0;
    const finish = () => { if (done) return; done = true; cancelAnimationFrame(raf); root.classList.add('out'); setTimeout(() => { root.className = ''; root.innerHTML = ''; resolve(); }, 350); };
    root.addEventListener('click', finish); window.addEventListener('keydown', finish, { once: true });
    const start = performance.now();
    const frame = (now) => {
      const t = (now - start) / 1000;
      PIECES.forEach((_, i) => {
        const fill = clamp((t - (2.4 + i * 0.12)) / 0.9), draw = clamp((t - i * 0.28) / 1.6);
        fills[i].setAttribute('opacity', fill.toFixed(3));
        strokes[i].setAttribute('stroke-dashoffset', (1 - ease(draw)).toFixed(4));
        strokes[i].setAttribute('opacity', (draw > 0 ? 1 - fill : 0).toFixed(3));
      });
      const n = clamp((t - 4.2) / 0.8);
      name.style.opacity = n; name.style.transform = `translateY(${((1 - n) * 14).toFixed(1)}px)`;
      const br = t > 4 ? 1 + 0.03 * (1 - Math.cos((t - 4) * Math.PI)) : 1;
      svg.style.transform = `scale(${br.toFixed(3)})`;
      if (t >= 6.15) return finish();
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
  });
}
