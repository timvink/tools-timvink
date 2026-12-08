// PokeAttack: a short, joyful full-screen canvas effect per Pokémon type.
// PokeAttack.play(type, {canvas, from, to, shakeEl}) -> Promise; PokeAttack.stop()
(() => {
  'use strict';
  const TAU = Math.PI * 2, PI = Math.PI;
  const rnd = (a, b) => a + Math.random() * (b - a);
  const pick = a => a[Math.random() * a.length | 0];
  // In particle specs, [min, max] numbers mean "random in range"; arrays of strings mean "pick one".
  const val = v => Array.isArray(v) ? (typeof v[0] === 'number' ? rnd(v[0], v[1]) : pick(v)) : v;
  const clamp01 = k => Math.max(0, Math.min(1, k));
  const ease = k => 1 - (1 - k) ** 3;
  const easeIO = k => k < 0.5 ? 4 * k ** 3 : 1 - (2 - 2 * k) ** 3 / 2;

  // Darker than the app's type colours, so effects read on the pastel family bands.
  const COL = {
    fire: ['#FFD43B', '#FF922B', '#F76707', '#E03131'], water: ['#1971C2', '#1C7ED6', '#339AF0', '#4DABF7'],
    purple: ['#862E9C', '#9C36B5', '#AE3EC9', '#BE4BDB'], pink: ['#F06595', '#E64980', '#F783AC', '#D6336C'],
    dust: ['#C8A165', '#B88B4A', '#D9BC86', '#A87D45'], wisp: ['#5F3DC4', '#3B1F5C', '#7950F2', '#2B1A40'],
    violet: ['#5F3DC4', '#7048E8', '#845EF7'], blue: ['#1C7ED6', '#339AF0', '#4C6EF5'],
  };
  const DEFAULTS = {x: 0, y: 0, vx: 0, vy: 0, g: 0, drag: 0, age: 0, life: 1, s: 6, grow: 0, a: 1, fo: 0.3,
    rot: 0, vr: 0, lw: 2, sy: 1, n: 5, in: 0.45, len: 12, k: 'dot', c: '#fff'};

  // Emoji are drawn once with fillText into padded sprites, then blitted.
  const sprites = {};
  function sprite(ch) {
    if (sprites[ch]) return sprites[ch];
    const s = sprites[ch] = document.createElement('canvas'), x = s.getContext('2d');
    s.width = s.height = 240;
    x.font = '160px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif';
    x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(ch, 120, 128);
    return s;
  }

  function starPath(c, x, y, n, R, r, rot = -PI / 2) {
    c.beginPath();
    for (let i = 0; i < n * 2; i++) c.lineTo(x + Math.cos(rot + i * PI / n) * (i % 2 ? r : R), y + Math.sin(rot + i * PI / n) * (i % 2 ? r : R));
    c.closePath();
  }

  function drawP(c, p, dpr) {
    const k = p.age / p.life, A = p.a * clamp01(Math.min(k / 0.06, (1 - k) / p.fo));
    let s = p.s * (1 + p.grow * k);
    if (p.pop) s *= k < 0.15 ? 0.3 + 6.3 * k : 1 + 0.25 * clamp01(1 - (k - 0.15) / 0.2);
    if (p.pulse) s *= 1 + 0.2 * Math.sin(p.age * 8 + p.ph);
    if (A <= 0 || !(s > 0)) return;
    const co = Math.cos(p.rot) * dpr, si = Math.sin(p.rot) * dpr;
    c.setTransform(co, si, -si, co, p.x * dpr, p.y * dpr);
    c.globalAlpha = A; c.fillStyle = p.c; c.strokeStyle = p.o || p.c; c.lineWidth = p.lw;
    c.beginPath();
    switch (p.k) {
      case 'emoji': c.drawImage(sprite(p.ch), -s * 0.75, -s * 0.75, s * 1.5, s * 1.5); return;
      case 'ring': c.ellipse(0, 0, s, s * p.sy, 0, 0, TAU); c.lineWidth = p.lw * (1 - 0.6 * k); c.stroke(); return;
      case 'streak': // a line trailing the motion, with an optional outline
        c.moveTo(-p.len, 0); c.lineTo(0, 0);
        if (p.o) { c.lineWidth = p.lw + 3; c.stroke(); c.lineWidth = p.lw; c.strokeStyle = p.c; }
        c.stroke(); return;
      case 'bubble':
        c.arc(0, 0, s, 0, TAU); c.globalAlpha = A * 0.3; c.fill(); c.globalAlpha = A; c.lineWidth = Math.max(1.5, s * 0.18); c.stroke();
        c.beginPath(); c.arc(-s * 0.35, -s * 0.35, s * 0.22, 0, TAU); c.fillStyle = '#fff'; c.fill(); return;
      case 'drop': // a teardrop with its tail towards -x
        c.arc(0, 0, s, -PI / 2, PI / 2); c.quadraticCurveTo(-s * 1.2, s * 0.7, -s * 2.6, 0); c.quadraticCurveTo(-s * 1.2, -s * 0.7, 0, -s); break;
      case 'star': starPath(c, 0, 0, p.n, s, s * p.in); break; // with in ≈ 0.75 it makes a pebble
      default: c.arc(0, 0, s, 0, TAU);
    }
    c.fill();
    if (p.o) c.stroke();
  }

  // Each recipe gets the effect API `e` (twice, so it can destructure), schedules
  // particles and layers on it, and returns its duration in seconds.
  const FX = {
    fire(e, {to} = e) {
      const flame = (T, o) => ({...e.aim(T, 70), ...o, life: T * 1.25, fo: 0.35});
      e.emit(0, 1.0, 85, () => flame(rnd(0.5, 0.7), {k: 'drop', rot: PI / 2 + rnd(-0.3, 0.3), g: -80, s: [6, 11], grow: 1.3, c: COL.fire, a: 0.9}));
      e.emit(0.05, 0.9, 8, () => flame(0.65, {k: 'emoji', ch: '🔥', s: [28, 42], grow: 0.3}));
      e.emit(0.45, 1.5, 45, () => ({x: to.x + rnd(-45, 45), y: to.y + rnd(-20, 20), vx: [-40, 40], vy: [-170, -60], g: -40, s: [2.5, 5], c: COL.fire, life: [0.7, 1.2]}));
      e.at(0.6, () => e.spray(to.x, to.y, 4, {k: 'emoji', ch: '🔥', sp: [30, 90], a0: PI * 1.2, a1: PI * 1.8, g: -60, s: [38, 56], grow: 0.3, life: [0.9, 1.1]}));
      return 1.8;
    },
    water(e, {to} = e) {
      const lob = o => ({...e.lob(rnd(0.6, 0.75)), face: 1, fo: 0.08, ...o});
      e.emit(0, 0.9, 70, () => lob({k: 'drop', s: [4, 8], c: COL.water}));
      e.emit(0, 0.9, 12, () => lob({k: 'bubble', s: [6, 11], c: '#1C7ED6', face: 0}));
      e.emit(0.05, 0.8, 5, () => lob({k: 'emoji', ch: '💧', s: [24, 34], face: 0}));
      e.emit(0.62, 1.55, 55, () => ({x: to.x + rnd(-20, 20), y: to.y, vx: [-210, 210], vy: [-430, -180], g: 1300, k: 'drop', face: 1, s: [3, 6], c: COL.water, life: [0.4, 0.7]}));
      [0.65, 0.95, 1.25].forEach(t => e.at(t, () => e.add({x: to.x, y: to.y + 10, k: 'ring', s: 12, grow: 6, sy: 0.4, lw: 4, c: '#228BE6', life: 0.7, fo: 0.6})));
      return 1.9;
    },
    grass(e, {to} = e) {
      const leaves = ['🍃', '🍃', '🌿'], swirl = o => ({life: [0.9, 1.1], fo: 0.15, r: [25, 60], spin: rnd(5, 8) * pick([-1, 1]), ...o, f(p, k) {
        const q = e.pt(ease(k), 0.2), a = p.ph + k * p.spin, d = p.r * (0.3 + Math.sin(PI * k));
        p.x = q.x + Math.cos(a) * d; p.y = q.y + Math.sin(a) * d;
      }});
      e.emit(0, 1.0, 20, () => swirl({k: 'emoji', ch: leaves, s: [24, 36], vr: [-5, 5]}));
      e.emit(0, 1.0, 45, () => swirl({s: [3, 6], c: ['#2B8A3E', '#37B24D', '#51CF66']}));
      e.at(1.05, () => e.spray(to.x, to.y, 16, {k: 'emoji', ch: leaves, sp: [120, 320], drag: 2.2, g: 90, vr: [-5, 5], s: [24, 38], life: [0.8, 1.0]}));
      return 2.0;
    },
    electric(e, {from, to} = e) {
      const zig = (ax, ay, bx, by, n, amp) => { // a jagged line with uneven kinks
        const L = Math.hypot(bx - ax, by - ay) || 1, px = (ay - by) / L, py = (bx - ax) / L;
        return Array.from({length: n + 1}, (_, i) => {
          const mid = i > 0 && i < n, k = (i + (mid ? rnd(-0.3, 0.3) : 0)) / n, j = mid ? rnd(-1, 1) * amp * Math.min(L, 400) : 0;
          return [ax + (bx - ax) * k + px * j, ay + (by - ay) * k + py * j];
        });
      };
      const bolt = (t0, ox, oy) => { // shaped once, with a fork; fades in and out softly
        const bx = to.x + rnd(-25, 25), by = to.y + rnd(-25, 25), main = zig(from.x + ox, from.y + oy, bx, by, 10, 0.09);
        const [mx, my] = main[pick([4, 5, 6])], a = Math.atan2(by - my, bx - mx) + pick([-0.8, 0.8]), fl = e.dist * 0.25;
        const paths = [[main, 1], [zig(mx, my, mx + Math.cos(a) * fl, my + Math.sin(a) * fl, 4, 0.15), 0.6]];
        e.layer((c, t) => {
          c.globalAlpha = clamp01(Math.min((t - t0) / 0.06, (t0 + 0.55 - t) / 0.3)); c.lineJoin = c.lineCap = 'round';
          paths.forEach(([pts, w]) => {
            c.beginPath(); pts.forEach(([x, y]) => c.lineTo(x, y));
            [['#E67700', 11], ['#FFD43B', 6], ['#FFF9DB', 2.5]].forEach(([s, lw]) => { c.strokeStyle = s; c.lineWidth = lw * w; c.stroke(); });
          });
        });
        e.at(t0 + 0.04, () => {
          e.spray(bx, by, 14, {k: 'streak', face: 1, sp: [150, 380], drag: 4, len: [8, 16], lw: 3, c: ['#FAB005', '#FFD43B'], o: '#E67700', life: [0.3, 0.5]});
          e.add({x: bx, y: by, k: 'ring', s: 8, grow: 5, lw: 5, c: '#FAB005', life: 0.4});
        });
      };
      bolt(0.05, 0, 0); bolt(0.38, -25, -15); bolt(0.72, 25, -10);
      e.flash('#FFF3BF', 0.38);
      e.at(0.1, () => e.spray(to.x, to.y, 4, {k: 'emoji', ch: '⚡', sp: [60, 160], drag: 2, s: [30, 44], vr: [-2, 2], life: [0.9, 1.2]}));
      return 1.6;
    },
    ice(e, {to} = e) {
      const T = 0.85;
      e.emit(0, 0.9, 16, () => e.glide({k: 'emoji', ch: '❄️', s: [22, 36], life: [0.8, 1.0], vr: [-3, 3]}, 0.1, 16));
      e.emit(0, 0.9, 45, () => ({...e.aim(rnd(0.6, 0.8), 60), s: [2, 4], c: '#D0EBFF', o: '#1971C2', lw: 1.5}));
      e.layer((c, t) => { // a frosty glint at the target
        const k = (t - T) / 0.9, R = 70 * ease(clamp01(k * 2.5));
        if (k < 0 || k > 1) return;
        const g = c.createRadialGradient(to.x, to.y, 0, to.x, to.y, R * 1.6);
        g.addColorStop(0, 'rgba(231,245,255,.95)'); g.addColorStop(0.5, 'rgba(116,192,252,.5)'); g.addColorStop(1, 'rgba(116,192,252,0)');
        c.globalAlpha = Math.min(1, (1 - k) * 2.5); c.fillStyle = g; c.beginPath(); c.arc(to.x, to.y, R * 1.6, 0, TAU); c.fill();
        starPath(c, to.x, to.y, 4, R * 0.9, R * 0.13, k * 1.5); c.fillStyle = '#fff'; c.fill(); c.strokeStyle = '#4DABF7'; c.lineWidth = 2.5; c.stroke();
      });
      e.at(T, () => e.spray(to.x, to.y, 16, {k: 'star', n: 4, in: 0.3, s: [6, 11], c: '#E7F5FF', o: '#339AF0', sp: [80, 240], drag: 2.5, vr: [-3, 3], life: [0.7, 1.0]}));
      e.emit(T, 1.5, 10, () => ({k: 'emoji', ch: '❄️', x: to.x + rnd(-90, 90), y: to.y + rnd(-90, -20), vx: [-20, 20], vy: [20, 60], s: [16, 26], vr: [-2, 2], life: [0.7, 1.0]}));
      return 1.9;
    },
    fighting(e, {from, to} = e) {
      [[0.15, -30, -20], [0.5, 35, 10], [0.85, 0, -5]].forEach(([t, ox, oy]) => {
        const x = to.x + ox, y = to.y + oy;
        e.at(t - 0.15, () => e.add({k: 'emoji', ch: '🥊', x: from.x, y: from.y, vx: (x - from.x) / 0.15, vy: (y - from.y) / 0.15, s: 50, life: 0.15, fo: 0.01}));
        e.at(t, () => {
          e.add({k: 'emoji', ch: '💥', x, y, s: 84, pop: 1, life: 0.65, rot: rnd(-0.3, 0.3)});
          e.add({k: 'ring', x, y, s: 18, grow: 4, lw: 7, c: '#F76707', life: 0.4});
          e.spray(x, y, 12, {k: 'streak', face: 1, sp: [250, 500], drag: 5, len: [12, 22], lw: 4, c: ['#E03131', '#F76707', '#FAB005'], life: [0.3, 0.45]});
          e.shake(5, 180);
        });
      });
      return 1.6;
    },
    poison(e, {to} = e) {
      const bubble = (x, y) => ({k: 'bubble', x, y, x0: x, vy: rnd(-120, -50), s: [6, 15], grow: 0.4, c: COL.purple, life: [0.6, 1.0], fo: 0.04,
        f(p, k, dt) { p.y += p.vy * dt; p.x = p.x0 + Math.sin(p.age * 7 + p.ph) * 8; },
        end(p) { // pop
          e.add({k: 'ring', x: p.x, y: p.y, s: p.s * 1.4, grow: 0.8, lw: 2.5, c: p.c, life: 0.22, fo: 0.9});
          e.spray(p.x, p.y, 4, {sp: [60, 140], drag: 3, s: [1.5, 3], c: p.c, life: [0.25, 0.4]});
        }});
      e.emit(0, 0.8, 30, k => { const q = e.pt(k); return bubble(q.x + rnd(-15, 15), q.y + rnd(-15, 15)); });
      e.emit(0.5, 1.5, 40, () => bubble(to.x + rnd(-60, 60), to.y + rnd(-30, 30)));
      return 2.0;
    },
    ground(e, {to} = e) {
      const rock = {k: 'star', in: 0.75, c: ['#8B5E34', '#A47148', '#6F4518'], o: '#4A2C0F', lw: 1.5, vr: [-6, 6]};
      e.emit(0, 0.45, 30, () => ({...e.lob(rnd(0.5, 0.65), 30), ...rock, s: [5, 10], fo: 0.08}));
      e.emit(0.5, 1.2, 50, () => ({x: to.x + rnd(-25, 25), y: to.y + rnd(0, 25), vx: [-200, 200], vy: [-60, 10], drag: 2.5, s: [12, 22], grow: 1.6, c: COL.dust, a: 0.55, life: [0.8, 1.2]}));
      e.at(0.55, () => { e.spray(to.x, to.y, 10, {...rock, sp: [100, 260], a0: PI, a1: TAU, g: 900, s: [4, 8], life: [0.5, 0.8]}); e.shake(8, 450); });
      return 1.9;
    },
    flying(e, {from, to, ux, uy, nx, ny} = e) {
      const d = Math.max(e.dist, 250), wind = {k: 'streak', face: 1, c: '#fff', o: '#748FFC'};
      e.emit(0, 1.0, 45, () => {
        const off = rnd(-70, 70), st = rnd(-0.1, 0.4) * d, sp = rnd(1.4, 2) * d;
        return {...wind, x: from.x + ux * st + nx * off, y: from.y + uy * st + ny * off, vx: ux * sp, vy: uy * sp, len: [50, 110], lw: [3, 5], life: [0.35, 0.5], fo: 0.4};
      });
      e.emit(0.1, 0.8, 7, () => ({k: 'emoji', ch: '🪶', s: [28, 38], life: [1.1, 1.3], fo: 0.25, f(p, k) { // glide over, then drift down
        const q = e.pt(ease(Math.min(1, k * 1.6)), 0.25), sw = Math.sin(p.age * 5 + p.ph);
        p.x = q.x + sw * 18; p.y = q.y + Math.max(0, k - 0.6) * 140; p.rot = sw * 0.6;
      }}));
      e.at(0.55, () => e.spray(to.x, to.y, 10, {...wind, lw: 3, len: [20, 40], sp: [200, 380], drag: 3, life: [0.35, 0.5]}));
      return 1.7;
    },
    psychic(e, {to} = e) {
      const cols = ['#E64980', '#9C36B5', '#F06595', '#7950F2'];
      for (let i = 0; i < 7; i++) e.at(i * 0.1, () => e.add({...e.aim(0.75), k: 'ring', s: 10, grow: 3.5, lw: 5, c: cols[i % 4], fo: 0.3}));
      for (let i = 0; i < 4; i++) e.at(0.75 + i * 0.18, () => e.add({x: to.x, y: to.y, k: 'ring', s: 14, grow: 6, lw: 6, c: cols[i], life: 0.8, fo: 0.6}));
      e.emit(0.7, 1.5, 40, () => ({c: cols, s: [2.5, 4.5], r: [40, 90], life: 0.7, f(p, k) {
        const a = p.ph + k * 5, d = p.r * (1 - 0.6 * k);
        p.x = to.x + Math.cos(a) * d; p.y = to.y + Math.sin(a) * d * 0.8;
      }}));
      return 1.9;
    },
    bug(e, {from} = e) {
      e.emit(0, 0.25, 280, () => ({x: from.x, y: from.y, s: [2.5, 4], c: ['#5C940D', '#66A80F', '#2B8A3E', '#364F12', '#82C91E'], life: [1.45, 1.65], fo: 0.2,
        r: [12, 55], w: rnd(7, 13) * pick([-1, 1]), bend: [-0.3, 0.3], f(p) { // fly over as a swarm, buzzing in little circles
          const q = e.pt(ease(Math.min(1, p.age / 0.85)), p.bend), a = p.ph + p.age * p.w, d = p.r * (0.55 + 0.45 * Math.sin(p.age * 3 + p.ph));
          p.x = q.x + Math.cos(a) * d; p.y = q.y + Math.sin(a) * d * 0.7;
        }}));
      return 1.9;
    },
    rock(e, {to} = e) {
      const thud = (x, y) => {
        e.spray(x, y + 12, 8, {sp: [60, 180], a0: PI, a1: TAU, drag: 3, s: [8, 14], grow: 1.2, c: COL.dust, a: 0.6, life: [0.5, 0.8]});
        e.spray(x, y, 5, {k: 'star', in: 0.75, c: ['#868E96', '#6C757D', '#ADB5BD'], o: '#343A40', lw: 1.5, sp: [120, 260], a0: PI * 1.1, a1: PI * 1.9, g: 900, s: [3, 6], vr: [-8, 8], life: [0.4, 0.7]});
      };
      [[0.05, -55], [0.22, 45], [0.4, -5], [0.56, 70], [0.7, -40]].forEach(([t0, ox], i) => e.at(t0, () => e.add({
        k: 'emoji', ch: '🪨', top: 1, x: to.x + ox, y: to.y - rnd(320, 400), vy: 250, s: [40, 58], life: 1.75 - t0, fo: 0.2, vr: [-1, 1], land: to.y + rnd(-10, 25),
        f(p, k, dt) { // fall, bounce once, settle
          p.vy += 2200 * dt; p.y = Math.min(p.land, p.y + p.vy * dt);
          if (p.y < p.land) return;
          if (p.vy < 300) { p.vy = p.vr = 0; return; }
          if (!p.hit) { p.hit = 1; thud(p.x, p.y); if (!i) e.shake(6, 300); }
          p.vy *= -0.3;
        }})));
      return 1.8;
    },
    ghost(e, {to} = e) {
      const T0 = 0.1, T1 = 1.05, wisp = {s: [6, 12], grow: 1.3, c: COL.wisp, a: 0.55, life: [0.5, 0.8]};
      const ball = t => e.pt(easeIO(clamp01((t - T0) / (T1 - T0))), 0.18);
      e.layer((c, t) => { // the shadow ball; it swells and fades on impact
        const hit = clamp01((t - T1) / 0.45), q = ball(t);
        if (t < T0 || hit >= 1) return;
        const R = (30 + 4 * Math.sin(t * 9)) * Math.min(1, (t - T0) / 0.15) * (1 + 1.5 * hit), g = c.createRadialGradient(q.x, q.y, R * 0.1, q.x, q.y, R);
        g.addColorStop(0, '#1B0F2E'); g.addColorStop(0.6, '#3B1F5C'); g.addColorStop(0.85, 'rgba(132,94,247,.8)'); g.addColorStop(1, 'rgba(132,94,247,0)');
        c.globalAlpha = 1 - hit; c.fillStyle = g; c.beginPath(); c.arc(q.x, q.y, R, 0, TAU); c.fill();
      });
      e.emit(T0, T1, 70, () => { const q = ball(e.t); return {...wisp, x: q.x + rnd(-14, 14), y: q.y + rnd(-14, 14), vx: [-30, 30], vy: [-70, -20], drag: 1}; });
      e.emit(0.3, 1.0, 4, () => { const q = ball(e.t); return {k: 'emoji', ch: '👻', x: q.x, y: q.y, vx: [-50, 50], vy: [-90, -40], s: [24, 32], life: [0.8, 1.0]}; });
      e.at(T1, () => {
        e.spray(to.x, to.y, 30, {...wisp, sp: [60, 200], drag: 2.5});
        e.spray(to.x, to.y, 5, {k: 'emoji', ch: '👻', sp: [60, 150], a0: PI * 1.1, a1: PI * 1.9, drag: 1.5, g: -20, s: [28, 40], life: [0.8, 1.0]});
      });
      return 2.1;
    },
    dragon(e, {to, nx, ny} = e) {
      const all = [...COL.violet, ...COL.blue];
      e.emit(0, 1.0, 90, () => { // two twisting ribbons, purple and blue
        const b = Math.random() < 0.5;
        return {c: b ? COL.blue : COL.violet, s0: [5, 9], life: 0.75, fo: 0.25, ph: b ? PI : 0, f(p, k) {
          const q = e.pt(k), w = p.ph + k * 3 * PI + e.t * 5, d = 44 * Math.sin(PI * k) * Math.sin(w);
          p.x = q.x + nx * d; p.y = q.y + ny * d; p.s = p.s0 * (1 + 0.45 * Math.cos(w));
        }};
      });
      e.emit(0.7, 1.6, 70, () => ({c: all, s: [3, 6], r: [50, 95], life: [0.6, 0.9], f(p, k) { // a vortex into the target
        const a = p.ph + k * 7, d = p.r * (1 - k);
        p.x = to.x + Math.cos(a) * d; p.y = to.y + Math.sin(a) * d * 0.75;
      }}));
      e.at(1.45, () => e.spray(to.x, to.y, 24, {c: all, sp: [150, 330], drag: 3, s: [3, 6], life: [0.4, 0.6]}));
      return 2.0;
    },
    dark(e, {to} = e) {
      [[0.12, -0.7, -10, -15], [0.42, 0.75, 12, -5], [0.72, -0.12, 0, 18]].forEach(([t0, ang, ox, oy]) => {
        const ca = Math.cos(ang), sa = Math.sin(ang), cx = to.x + ox, cy = to.y + oy, L = 80;
        e.layer((c, t) => { // a crescent that wipes across, then fades
          const w = clamp01((t - t0) / 0.12), ax = cx - ca * L, ay = cy - sa * L, bx = ax + ca * 2 * L * w, by = ay + sa * 2 * L * w, mx = (ax + bx) / 2, my = (ay + by) / 2;
          c.globalAlpha = clamp01((t0 + 0.8 - t) / 0.4) * (w > 0); c.beginPath(); c.moveTo(ax, ay);
          c.quadraticCurveTo(mx - sa * 30 * w, my + ca * 30 * w, bx, by); c.quadraticCurveTo(mx - sa * 8 * w, my + ca * 8 * w, ax, ay);
          c.fillStyle = '#1F1530'; c.fill(); c.strokeStyle = '#B197FC'; c.lineWidth = 2; c.stroke();
        });
        e.at(t0 + 0.08, () => e.spray(cx, cy, 10, {k: 'star', n: 4, in: 0.3, s: [4, 8], c: '#2B2140', o: '#9775FA', lw: 1.5, sp: [80, 220], drag: 3, vr: [-4, 4], life: [0.4, 0.7]}));
      });
      return 1.7;
    },
    steel(e, {to} = e) {
      const silver = {k: 'streak', face: 1, c: ['#495057', '#868E96', '#ADB5BD'], lw: 3, len: [10, 20]};
      e.emit(0, 0.55, 60, () => ({...e.aim(rnd(0.35, 0.5), 40), ...silver, fo: 0.15}));
      e.emit(0, 0.55, 14, () => ({...e.aim(rnd(0.4, 0.55), 50), k: 'star', n: 4, in: 0.3, s: [5, 9], c: '#fff', o: '#868E96', lw: 1.5, vr: [-4, 4], fo: 0.15}));
      e.at(0.5, () => {
        e.add({k: 'emoji', ch: '⚙️', x: to.x, y: to.y, s: 64, pop: 1, vr: 2.5, life: 1.15, fo: 0.25});
        e.spray(to.x, to.y, 22, {...silver, sp: [200, 450], g: 700, drag: 1.5, life: [0.4, 0.7]});
      });
      e.layer((c, t) => { // a shine sweeping across the gear
        const k = (t - 0.8) / 0.35, x = -60 + 120 * k, g = c.createLinearGradient(x - 18, 0, x + 18, 0);
        if (k < 0 || k > 1) return;
        g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(0.5, 'rgba(255,255,255,.9)'); g.addColorStop(1, 'rgba(255,255,255,0)');
        c.translate(to.x, to.y); c.beginPath(); c.arc(0, 0, 36, 0, TAU); c.clip(); c.rotate(-0.6); c.fillStyle = g; c.fillRect(x - 18, -60, 36, 120);
      }, true);
      e.at(1.0, () => e.add({k: 'star', n: 4, in: 0.25, x: to.x + 34, y: to.y - 34, s: 18, pop: 1, c: '#fff', o: '#868E96', lw: 2, life: 0.55}));
      return 1.7;
    },
    fairy(e, {to} = e) {
      e.emit(0, 1.0, 16, () => e.glide({k: 'emoji', ch: ['✨', '💖'], s: [20, 32], pulse: 1}, 0.3, 20));
      e.emit(0, 1.0, 50, () => e.glide({s: [2, 4], c: COL.pink}, 0.3, 20));
      e.at(0.95, () => {
        e.spray(to.x, to.y, 10, {k: 'emoji', ch: ['💖', '💖', '✨'], sp: [80, 220], a0: PI, a1: TAU, drag: 2, g: -30, s: [24, 38], pulse: 1, life: [0.9, 1.05]});
        e.spray(to.x, to.y, 18, {k: 'star', n: 4, in: 0.35, c: '#FFF0F6', o: '#E64980', s: [5, 10], sp: [100, 260], drag: 3, vr: [-3, 3], life: [0.6, 0.9]});
      });
      return 2.0;
    },
    normal(e, {to} = e) {
      const T = 0.35;
      e.add({...e.aim(T), s: 11, c: '#FFF3BF', o: '#F59F00', lw: 3, fo: 0.02});
      e.emit(0, T, 70, k => ({...e.pt(k), s: [3, 6], c: ['#FFE066', '#FFF3BF'], o: '#F59F00', lw: 1.5, life: 0.35}));
      e.at(T, () => {
        e.add({k: 'star', x: to.x, y: to.y, s: 62, pop: 1, c: '#FFD43B', o: '#E67700', lw: 4, vr: 1.2, life: 0.95, fo: 0.35});
        e.add({k: 'ring', x: to.x, y: to.y, s: 20, grow: 4, lw: 6, c: '#FAB005', life: 0.45});
        e.spray(to.x, to.y, 7, {k: 'emoji', ch: '⭐', sp: [150, 300], drag: 3, s: [22, 32], vr: [-3, 3], life: [0.7, 0.9]});
        e.shake(4, 200);
      });
      return 1.5;
    },
  };

  let cur = null, lastFlash = -Infinity; // the running effect; when the last flash was scheduled

  function stop() {
    const r = cur;
    if (!r) return;
    cur = null;
    cancelAnimationFrame(r.raf);
    r.anims.forEach(a => a.cancel());
    r.ctx.setTransform(1, 0, 0, 1, 0, 0); r.ctx.clearRect(0, 0, r.canvas.width, r.canvas.height);
    r.resolve();
  }

  function play(type, {canvas, from, to, shakeEl} = {}) {
    stop();
    const ctx = canvas && canvas.getContext('2d');
    if (!ctx) return Promise.resolve();
    const reduce = !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
    const dens = reduce ? 0.4 : 1, speed = reduce ? 1.3 : 1, cap = reduce ? 60 : 150;
    const dpr = Math.min(window.devicePixelRatio || 1, 2), W = canvas.clientWidth, H = canvas.clientHeight;
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    from = from || {x: W / 2, y: H * 0.65}; to = to || {x: W / 2, y: H * 0.3};
    const dx = to.x - from.x, dy = to.y - from.y, dist = Math.hypot(dx, dy) || 1;
    const side = dx < 0 ? -1 : 1, nx = side * dy / dist, ny = -side * dx / dist; // the normal that points up
    const parts = [], tickers = [], under = [], over = [], r = cur = {canvas, ctx, anims: [], raf: 0};
    const done = new Promise(res => { r.resolve = res; });
    let flash = null, D, t0 = null, last = 0;

    const add = o => {
      if (parts.length >= cap) return;
      const p = {...DEFAULTS, ph: rnd(0, TAU)};
      for (const key in o) p[key] = val(o[key]);
      parts.push(p);
    };
    const e = {
      from, to, dist, nx, ny, ux: dx / dist, uy: dy / dist, t: 0, add,
      at: (t, fn) => tickers.push(now => { if (fn && now >= t) { fn(); fn = null; } }),
      emit: (t0, t1, rate, make, acc = 0) => tickers.push((t, dt) => { // `rate` particles per second during [t0, t1]
        if (t >= t0 && t <= t1) for (acc += rate * dens * dt; acc >= 1; acc--) add(make((t - t0) / (t1 - t0)));
      }),
      spray: (x, y, n, o) => { // n particles from (x, y), angle in [a0, a1], speed sp
        for (let i = Math.max(1, Math.round(n * dens)); i--;) {
          const a = rnd(o.a0 ?? 0, o.a1 ?? TAU), sp = val(o.sp);
          add({...o, x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp});
        }
      },
      layer: (fn, top) => (top ? over : under).push(fn),
      flash: (c, t) => { // at most one per effect, and none within 2 s of the last (fast repeated taps)
        if (performance.now() - lastFlash > 2000) { lastFlash = performance.now(); flash = {c, t}; }
      },
      shake: (px, ms) => {
        if (reduce || !shakeEl || !shakeEl.animate) return;
        const d = Math.min(px, 12), frames = [0, d, -0.7 * d, 0.45 * d, -0.2 * d, 0].map((v, i) => ({transform: `translate(${v}px, ${(i % 2 ? 0.3 : -0.2) * v}px)`}));
        r.anims.push(shakeEl.animate(frames, {duration: ms, easing: 'ease-out', composite: 'add'}));
      },
      pt: (k, bend = 0) => { // a point along from→to, bowed upwards by bend × distance
        const b = Math.sin(PI * k) * bend * dist;
        return {x: from.x + dx * k + nx * b, y: from.y + dy * k + ny * b};
      },
      glide: (o, bend, amp) => ({fo: 0.15, life: [0.85, 1.0], ...o, f(p, k) { // follow pt() with a gentle wobble
        const q = e.pt(ease(k), bend);
        p.x = q.x + Math.sin(k * 8 + p.ph) * amp; p.y = q.y + Math.cos(k * 6 + p.ph) * amp;
      }}),
      aim: (T, spread = 0) => { // a straight shot that reaches `to` after T seconds
        const sp = rnd(-spread, spread);
        return {x: from.x + rnd(-8, 8), y: from.y + rnd(-8, 8), vx: dx / T + nx * sp, vy: dy / T + ny * sp, life: T};
      },
      lob: (T, j = 20) => { // a ballistic arc that lands near `to` after T seconds
        const h = Math.max(80, dist * 0.35), g = 8 * h / (T * T), x = from.x + rnd(-8, 8), y = from.y + rnd(-8, 8);
        return {x, y, vx: (to.x + rnd(-j, j) - x) / T, vy: (to.y + rnd(-j, j) * 0.6 - y) / T - g * T / 2, g, life: T};
      },
    };

    const drawLayers = (list, t) => list.forEach(fn => { ctx.save(); ctx.setTransform(dpr, 0, 0, dpr, 0, 0); fn(ctx, t); ctx.restore(); });
    const fill = (alpha, style) => { ctx.globalAlpha = alpha; ctx.fillStyle = style; ctx.fillRect(0, 0, canvas.width, canvas.height); };
    const frame = now => {
      if (cur !== r) return;
      try {
        if (t0 === null) t0 = last = now;
        const t = e.t = (now - t0) / 1000 * speed, dt = Math.min(0.05, (now - last) / 1000) * speed;
        last = now;
        tickers.forEach(fn => fn(t, dt));
        for (let i = parts.length; i--;) {
          const p = parts[i], px = p.x, py = p.y, d = Math.exp(-p.drag * dt);
          p.age += dt;
          if (p.f) p.f(p, Math.min(1, p.age / p.life), dt);
          else { p.vx *= d; p.vy = p.vy * d + p.g * dt; p.x += p.vx * dt; p.y += p.vy * dt; }
          p.rot = p.face && (p.x !== px || p.y !== py) ? Math.atan2(p.y - py, p.x - px) : p.rot + p.vr * dt;
          if (p.age >= p.life) { parts.splice(i, 1); if (p.end) p.end(p); }
        }
        ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1; ctx.clearRect(0, 0, canvas.width, canvas.height);
        drawLayers(under, t);
        parts.forEach(p => p.top || drawP(ctx, p, dpr));
        parts.forEach(p => p.top && drawP(ctx, p, dpr));
        drawLayers(over, t);
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        const fk = flash ? t - flash.t : -1; // the soft flash: up to 0.4 in 80 ms, then fades over 400 ms
        if (fk > 0 && fk < 0.48) fill(0.4 * Math.min(fk / 0.08, 1 - (fk - 0.08) / 0.4), flash.c);
        if (D - t < 0.3) { // fade everything out over the last 0.3 s
          ctx.globalCompositeOperation = 'destination-out'; fill(clamp01(1 - (D - t) / 0.3), '#000'); ctx.globalCompositeOperation = 'source-over';
        }
        if (t >= D) return stop();
        r.raf = requestAnimationFrame(frame);
      } catch (err) { console.error(err); stop(); }
    };

    try {
      const key = String(type).toLowerCase();
      D = FX[Object.prototype.hasOwnProperty.call(FX, key) ? key : 'normal'](e, e);
      r.raf = requestAnimationFrame(frame);
    } catch (err) { console.error(err); stop(); }
    return done;
  }

  window.PokeAttack = {play, stop, types: Object.keys(FX)};
})();
