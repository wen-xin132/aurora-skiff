// Aurora Skiff — night mail over the fjords.
// A hand-built pseudo-3D flight game: no libraries, no network, one canvas.
// Fly a little seaplane down a moonlit fjord, thread the lantern rings the
// villages hang for the mail plane, and set her down on the home buoy.

const W = 1280, H = 720;
const canvas = document.getElementById('sky');
const ctx = canvas.getContext('2d');
const briefing = document.getElementById('briefing');
const debrief = document.getElementById('debrief');
const pausedEl = document.getElementById('paused');

const ROUTES = [
  {
    name: 'Aurora Mail', rings: 8, fuel: 100, wind: 0.6, rain: 0,
    sky: ['#040818', '#0a1e3e', '#14506b', '#2a8a7d'],
    aurora: ['rgba(64,255,190,', 'rgba(90,200,255,', 'rgba(190,120,255,'],
    moon: 0.78, eclipse: false, fog: 'rgba(16,44,70,',
    blurb: 'Calm air under a green sky.',
  },
  {
    name: 'Storm Lanterns', rings: 10, fuel: 95, wind: 2.6, rain: 1,
    sky: ['#060a16', '#10203a', '#1d3d5c', '#33657f'],
    aurora: ['rgba(90,230,200,', 'rgba(110,180,255,', 'rgba(150,140,255,'],
    moon: 0.2, eclipse: false, fog: 'rgba(24,48,74,',
    blurb: 'Rain squalls roll off the ridges.',
  },
  {
    name: 'Eclipse Run', rings: 12, fuel: 78, wind: 1.4, rain: 0,
    sky: ['#0a0618', '#241238', '#5c2440', '#c96a3a'],
    aurora: ['rgba(255,170,110,', 'rgba(255,110,150,', 'rgba(170,110,255,'],
    moon: 0.88, eclipse: true, fog: 'rgba(52,30,52,',
    blurb: 'Dawn, with a black sun over the water.',
  },
];

// ---- deterministic noise -------------------------------------------------
function hash2(x, z) {
  let n = Math.sin(x * 127.1 + z * 311.7) * 43758.5453;
  return n - Math.floor(n);
}
function smoothNoise(x, z) {
  const xi = Math.floor(x), zi = Math.floor(z);
  const xf = x - xi, zf = z - zi;
  const u = xf * xf * (3 - 2 * xf), v = zf * zf * (3 - 2 * zf);
  const a = hash2(xi, zi), b = hash2(xi + 1, zi);
  const c = hash2(xi, zi + 1), d = hash2(xi + 1, zi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function fbm(x, z) {
  return smoothNoise(x, z) * 0.55
       + smoothNoise(x * 2.13 + 7, z * 2.13 + 3) * 0.3
       + smoothNoise(x * 4.7 + 13, z * 4.7 + 9) * 0.15;
}
// The fjord channel wanders; water inside it, ridges climbing away from it.
function channelX(z) { return Math.sin(z * 0.0016) * 210 + Math.sin(z * 0.00043 + 2) * 140; }
function terrainH(x, z) {
  const d = Math.abs(x - channelX(z));
  if (d < 150) return 0; // open water
  const rise = Math.min(1, (d - 150) / 420);
  const ridge = Math.pow(rise, 1.55) * 215;
  const detail = fbm(x * 0.006, z * 0.006) * 95 * rise;
  const shore = Math.min(1, (d - 150) / 52) * 8;
  return shore + ridge + detail;
}
function isWater(x, z) { return Math.abs(x - channelX(z)) < 150; }

// ---- game state ----------------------------------------------------------
const S = {
  mode: 'menu', // menu | flying | landing | done | crashed
  route: 0, time: 0, paused: false, muted: false, camera: 0,
  px: 0, py: 120, pz: 0, vx: 0, vy: 0, speed: 0, throttle: 0.62,
  bank: 0, pitch: 0, fuel: 100, hull: 100,
  score: 0, combo: 1, bestCombo: 1, ringsHit: 0, rings: [],
  stars: [], spires: [], particles: [], floaters: [],
  message: '', messageT: 0, shake: 0, skimT: 0, finished: false,
  windPhase: 0, propAngle: 0, splash: 0,
};
const keys = new Set();
let mouse = null;

function buildRoute(idx) {
  const r = ROUTES[idx];
  S.rings = []; S.stars = []; S.spires = []; S.particles = []; S.floaters = [];
  let z = 900;
  for (let i = 0; i < r.rings; i++) {
    const cx = channelX(z);
    S.rings.push({
      x: cx + (hash2(i * 3.7, idx * 9.1) - 0.5) * 190,
      y: 62 + hash2(i * 7.3, idx * 4.7) * 150,
      z, r: 34, hit: false, missed: false, pulse: hash2(i, idx) * 6.28,
    });
    // a trail of star-lanterns between rings rewards the racing line
    for (let s = 0; s < 3; s++) {
      const sz = z + 150 + s * 130;
      S.stars.push({
        x: channelX(sz) + (hash2(sz, s) - 0.5) * 150,
        y: 55 + hash2(s, sz) * 130, z: sz, got: false,
      });
    }
    z += 780 + hash2(i, 17) * 260;
  }
  S.homeZ = z + 500;
  for (let i = 0; i < 26; i++) {
    const sz = 700 + i * 430 + hash2(i, 31) * 200;
    const side = i % 2 ? 1 : -1;
    S.spires.push({
      x: channelX(sz) + side * (168 + hash2(i, 7) * 70),
      z: sz, h: 58 + hash2(i, 13) * 96, w: 15 + hash2(i, 19) * 14,
    });
  }
}

function startRoute(idx) {
  S.route = idx;
  const r = ROUTES[idx];
  buildRoute(idx);
  S.mode = 'flying'; S.paused = false; S.finished = false;
  S.px = channelX(0); S.py = 96; S.pz = 0;
  S.vx = 0; S.vy = 0; S.speed = 62; S.throttle = 0.62;
  S.bank = 0; S.pitch = 0; S.fuel = r.fuel; S.hull = 100;
  S.score = 0; S.combo = 1; S.bestCombo = 1; S.ringsHit = 0;
  S.message = r.name + ' — thread the lantern rings';
  S.messageT = 3.4; S.shake = 0; S.splash = 0;
  briefing.classList.add('hidden');
  debrief.classList.add('hidden');
  ensureAudio();
}

function say(text, secs = 2.2) { S.message = text; S.messageT = secs; }
function floater(text, x, y, colour = '#ffd98a') {
  S.floaters.push({ text, x, y, colour, t: 0 });
}

// ---- input ---------------------------------------------------------------
addEventListener('keydown', (e) => {
  const k = e.key.toLowerCase();
  keys.add(k);
  if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) e.preventDefault();
  if (k === 'p' && (S.mode === 'flying' || S.mode === 'landing')) {
    S.paused = !S.paused;
    pausedEl.classList.toggle('hidden', !S.paused);
  }
  if (k === 'm') S.muted = !S.muted;
  if (k === 'c') S.camera = (S.camera + 1) % 3;
  if (k === 'r' && S.mode !== 'menu') startRoute(S.route);
  if (k === 'enter' && S.mode === 'menu') startRoute(S.route);
});
addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
canvas.addEventListener('pointermove', (e) => {
  const rect = canvas.getBoundingClientRect();
  mouse = {
    x: (e.clientX - rect.left) / rect.width * 2 - 1,
    y: (e.clientY - rect.top) / rect.height * 2 - 1,
  };
});
canvas.addEventListener('pointerleave', () => { mouse = null; });

document.querySelectorAll('.route').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.route').forEach((b) => b.classList.remove('chosen'));
    btn.classList.add('chosen');
    S.route = Number(btn.dataset.route);
    buildRoute(S.route);
  });
});
document.getElementById('launch').addEventListener('click', () => startRoute(S.route));
document.getElementById('again').addEventListener('click', () => startRoute(S.route));
document.getElementById('tomenu').addEventListener('click', () => {
  S.mode = 'menu';
  debrief.classList.add('hidden');
  briefing.classList.remove('hidden');
});

// ---- synthesised audio ---------------------------------------------------
let audio = null;
function ensureAudio() {
  if (audio || typeof AudioContext === 'undefined') return;
  try {
    const ac = new AudioContext();
    const engineOsc = ac.createOscillator();
    engineOsc.type = 'sawtooth';
    const engineFilter = ac.createBiquadFilter();
    engineFilter.type = 'lowpass'; engineFilter.frequency.value = 420;
    const engineGain = ac.createGain(); engineGain.gain.value = 0.0;
    engineOsc.connect(engineFilter).connect(engineGain).connect(ac.destination);
    engineOsc.start();
    const windSrc = ac.createBufferSource();
    const buf = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    windSrc.buffer = buf; windSrc.loop = true;
    const windFilter = ac.createBiquadFilter();
    windFilter.type = 'bandpass'; windFilter.frequency.value = 700;
    const windGain = ac.createGain(); windGain.gain.value = 0.0;
    windSrc.connect(windFilter).connect(windGain).connect(ac.destination);
    windSrc.start();
    audio = { ac, engineOsc, engineGain, windGain };
  } catch { audio = null; }
}
function chime(freq, dur = 0.35, gain = 0.12) {
  if (!audio || S.muted) return;
  const { ac } = audio;
  const osc = ac.createOscillator(); osc.type = 'sine'; osc.frequency.value = freq;
  const g = ac.createGain();
  g.gain.setValueAtTime(gain, ac.currentTime);
  g.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + dur);
  osc.connect(g).connect(ac.destination);
  osc.start(); osc.stop(ac.currentTime + dur);
}
function thud() {
  if (!audio || S.muted) return;
  const { ac } = audio;
  const osc = ac.createOscillator(); osc.type = 'triangle';
  osc.frequency.setValueAtTime(90, ac.currentTime);
  osc.frequency.exponentialRampToValueAtTime(38, ac.currentTime + 0.4);
  const g = ac.createGain();
  g.gain.setValueAtTime(0.25, ac.currentTime);
  g.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + 0.45);
  osc.connect(g).connect(ac.destination);
  osc.start(); osc.stop(ac.currentTime + 0.5);
}

// ---- simulation ----------------------------------------------------------
function update(dt) {
  S.time += dt;
  S.propAngle += dt * (14 + S.throttle * 46);
  if (S.messageT > 0) S.messageT -= dt;
  for (const f of S.floaters) f.t += dt;
  S.floaters = S.floaters.filter((f) => f.t < 1.6);
  for (const p of S.particles) {
    p.t += dt; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
  }
  S.particles = S.particles.filter((p) => p.t < p.life);

  if (S.mode === 'menu') {
    // slow cinematic drift down the fjord behind the briefing panel
    S.pz += dt * 46;
    S.px += (channelX(S.pz + 500) - S.px) * dt * 0.35;
    S.py = 118 + Math.sin(S.time * 0.24) * 16;
    S.bank = Math.sin(S.time * 0.24 + 1.2) * 0.16;
    S.speed = 46;
    return;
  }
  if (S.mode !== 'flying' && S.mode !== 'landing') {
    S.speed = Math.max(0, S.speed - dt * 26);
    S.pz += S.speed * dt;
    if (audio) { audio.engineGain.gain.value = 0; audio.windGain.gain.value = 0; }
    return;
  }

  const route = ROUTES[S.route];
  // steering: keyboard axes, mouse as a gentle stick
  let rollIn = 0, pitchIn = 0;
  if (keys.has('arrowleft') || keys.has('a')) rollIn -= 1;
  if (keys.has('arrowright') || keys.has('d')) rollIn += 1;
  if (keys.has('arrowup') || keys.has('w')) pitchIn += 1;
  if (keys.has('arrowdown') || keys.has('s')) pitchIn -= 1;
  if (mouse && rollIn === 0 && pitchIn === 0) {
    rollIn = Math.max(-1, Math.min(1, mouse.x * 1.5));
    pitchIn = Math.max(-1, Math.min(1, -mouse.y * 1.3));
  }
  if (keys.has('shift')) S.throttle = Math.min(1, S.throttle + dt * 0.55);
  if (keys.has('control')) S.throttle = Math.max(0.08, S.throttle - dt * 0.55);

  S.windPhase += dt;
  const gust = route.wind * (Math.sin(S.windPhase * 0.7) + Math.sin(S.windPhase * 1.9 + 2) * 0.6);
  const targetBank = rollIn * 0.85;
  S.bank += (targetBank - S.bank) * Math.min(1, dt * 4.2);
  S.pitch += (pitchIn * 0.5 - S.pitch) * Math.min(1, dt * 3.6);

  const flare = keys.has(' ') ? 1 : 0;
  const targetSpeed = 34 + S.throttle * 86 - Math.max(0, S.pitch) * 26 - flare * 16;
  S.speed += (targetSpeed - S.speed) * Math.min(1, dt * 0.9);
  S.vx = S.bank * S.speed * 0.92 + gust * 7;
  const lift = (S.speed - 52) * 0.55;
  S.vy = S.pitch * 58 + lift * 0.32 - (S.fuel <= 0 ? 26 : 0) + flare * 9;

  const prevZ = S.pz;
  S.px += S.vx * dt;
  S.py += S.vy * dt;
  S.pz += S.speed * dt;
  S.py = Math.min(S.py, 340);
  S.fuel = Math.max(0, S.fuel - dt * (0.55 + S.throttle * 1.15));
  if (S.fuel <= 0 && S.mode === 'flying') say('Tank dry — glide her home!', 3);

  // wingtip vapour + spray when skimming
  if (Math.random() < 0.75) {
    S.particles.push({
      x: S.px + (Math.random() < 0.5 ? -17 : 17), y: S.py - 1, z: S.pz - 4,
      vx: -S.vx * 0.12, vy: -3, vz: -S.speed * 0.25,
      t: 0, life: 0.9, size: 2.2, colour: '210,240,255',
    });
  }

  // rings
  for (const ring of S.rings) {
    if (ring.hit || ring.missed) continue;
    if (prevZ < ring.z && S.pz >= ring.z) {
      const dx = S.px - ring.x, dy = S.py - ring.y;
      const dist = Math.hypot(dx, dy);
      if (dist < ring.r) {
        ring.hit = true; S.ringsHit++;
        const centred = dist < ring.r * 0.38;
        S.combo = centred ? Math.min(8, S.combo + 1) : 1;
        S.bestCombo = Math.max(S.bestCombo, S.combo);
        const pts = (centred ? 200 : 120) * S.combo;
        S.score += pts;
        floater((centred ? 'DEAD CENTRE +' : 'RING +') + pts, W / 2, H * 0.34,
          centred ? '#7df0c8' : '#ffd98a');
        chime(centred ? 880 : 660, 0.4, 0.14);
        if (centred) setTimeout(() => chime(1320, 0.5, 0.1), 90);
        burst(ring.x, ring.y, ring.z, centred ? '125,240,200' : '255,217,138');
        if (S.ringsHit === S.rings.length) {
          S.mode = 'landing';
          say('All mail away — descend to the home buoy and flare (Space)', 4.5);
        } else {
          say(`Ring ${S.ringsHit} of ${S.rings.length}` +
            (S.combo > 1 ? ` · combo ×${S.combo}` : ''), 1.8);
        }
      } else {
        ring.missed = true;
        S.combo = 1;
        floater('MISSED', W / 2, H * 0.34, '#ff9d8a');
        chime(220, 0.35, 0.09);
        if (S.rings.every((r) => r.hit || r.missed) && S.mode === 'flying') {
          S.mode = 'landing';
          say('Bring her home to the buoy — flare with Space', 4);
        }
      }
    }
  }
  // star lanterns
  for (const star of S.stars) {
    if (star.got) continue;
    if (Math.abs(star.z - S.pz) < 16 &&
        Math.hypot(S.px - star.x, S.py - star.y) < 26) {
      star.got = true;
      S.score += 40 * S.combo;
      S.fuel = Math.min(100, S.fuel + 1.6);
      floater('+' + 40 * S.combo, W / 2 + 90, H * 0.42, '#bfe9ff');
      chime(1175, 0.25, 0.07);
      burst(star.x, star.y, star.z, '160,220,255');
    }
  }
  // rock spires
  for (const spire of S.spires) {
    if (Math.abs(spire.z - S.pz) < 13 &&
        Math.abs(S.px - spire.x) < spire.w && S.py < spire.h) {
      damage(34, 'Rock! The hull groans…');
      S.px += (S.px < spire.x ? -1 : 1) * 26;
      S.py = spire.h + 14;
    }
  }
  // skim bonus: low over open water, fast
  const ground = terrainH(S.px, S.pz);
  const agl = S.py - ground;
  if (isWater(S.px, S.pz) && agl > 3 && agl < 17 && S.speed > 74 && S.mode === 'flying') {
    S.skimT += dt;
    if (S.skimT > 1.1) {
      S.skimT = 0;
      S.score += 75;
      floater('WATER SKIM +75', W / 2, H * 0.6, '#8fe3ff');
      chime(990, 0.2, 0.06);
    }
    if (Math.random() < 0.9) {
      S.particles.push({
        x: S.px + (Math.random() - 0.5) * 22, y: 1, z: S.pz - 8,
        vx: (Math.random() - 0.5) * 14, vy: 16 + Math.random() * 18, vz: -S.speed * 0.4,
        t: 0, life: 0.7, size: 2.6, colour: '190,235,255',
      });
    }
  } else S.skimT = 0;

  // touchdown / crash
  if (S.py <= ground + 2.5) {
    if (isWater(S.px, S.pz) && S.mode === 'landing' && S.vy > -34 && S.speed < 118) {
      land();
    } else if (isWater(S.px, S.pz) && S.vy > -16 && S.speed > 60) {
      // a bounce off the water: costly, not fatal
      S.py = ground + 9; S.vy = 12;
      damage(12, 'Bounced off the fjord!');
      S.splash = 1;
    } else {
      crash(isWater(S.px, S.pz)
        ? 'She dug a pontoon in and cartwheeled across the fjord.'
        : 'The ridge rose faster than the little Skiff could climb.');
    }
  }
  if (S.mode === 'landing' && S.pz > S.homeZ + 2600) {
    say('You overshot the buoy — circle back is not an option; set her down anywhere calm.', 3);
    S.homeZ = S.pz + 4000;
  }
  S.shake = Math.max(0, S.shake - dt * 2.4);
  S.splash = Math.max(0, S.splash - dt * 1.4);

  if (audio && !S.muted) {
    audio.engineOsc.frequency.value = 52 + S.throttle * 74 + S.speed * 0.22;
    audio.engineGain.gain.value = 0.028 + S.throttle * 0.03;
    audio.windGain.gain.value = Math.min(0.05, S.speed / 2600);
  } else if (audio) {
    audio.engineGain.gain.value = 0; audio.windGain.gain.value = 0;
  }
}

function burst(x, y, z, colour) {
  for (let i = 0; i < 26; i++) {
    const a = (i / 26) * Math.PI * 2;
    S.particles.push({
      x, y, z,
      vx: Math.cos(a) * (16 + Math.random() * 22),
      vy: Math.sin(a) * (16 + Math.random() * 22),
      vz: (Math.random() - 0.5) * 18,
      t: 0, life: 0.85, size: 2.8, colour,
    });
  }
}
function damage(amount, text) {
  S.hull -= amount;
  S.shake = Math.min(1, S.shake + 0.65);
  S.combo = 1;
  thud();
  if (S.hull <= 0) crash('The airframe gave up over the black water.');
  else say(text, 2.4);
}
function grade() {
  const total = S.rings.length;
  const frac = total ? S.ringsHit / total : 0;
  if (frac === 1 && S.hull > 70) return 'S — Postmaster of the North';
  if (frac >= 0.85) return 'A — First-class mail pilot';
  if (frac >= 0.6) return 'B — Reliable night courier';
  if (frac >= 0.35) return 'C — The villages forgive you';
  return 'D — Mostly postcards, mostly wet';
}
function showDebrief(eyebrow, title, body) {
  document.getElementById('debrief-eyebrow').textContent = eyebrow;
  document.getElementById('debrief-title').textContent = title;
  document.getElementById('debrief-body').textContent = body;
  document.getElementById('debrief-stats').innerHTML =
    `<div><b>${S.score}</b><span>SCORE</span></div>` +
    `<div><b>${S.ringsHit}/${S.rings.length}</b><span>LANTERN RINGS</span></div>` +
    `<div><b>×${S.bestCombo}</b><span>BEST COMBO</span></div>` +
    `<div><b>${Math.max(0, Math.round(S.hull))}%</b><span>HULL</span></div>` +
    `<div><b>${Math.round(S.fuel)}%</b><span>FUEL LEFT</span></div>` +
    `<div><b>${grade().split(' — ')[0]}</b><span>${grade().split(' — ')[1].toUpperCase()}</span></div>`;
  debrief.classList.remove('hidden');
}
function land() {
  S.mode = 'done'; S.finished = true; S.py = 2.5; S.splash = 1;
  const gentle = S.vy > -13;
  const bonus = gentle ? 300 : 120;
  S.score += bonus;
  floater((gentle ? 'FEATHER TOUCHDOWN +' : 'SPLASHDOWN +') + bonus, W / 2, H * 0.4, '#7df0c8');
  chime(784, 0.5, 0.13); setTimeout(() => chime(1047, 0.7, 0.12), 140);
  setTimeout(() => showDebrief('MAIL DELIVERED', 'The villages have their letters',
    `${ROUTES[S.route].name} complete. ${gentle ? 'A feather touchdown on the buoy — the harbourmaster applauds.' : 'A wet but honest arrival.'} Grade: ${grade()}.`), 900);
}
function crash(body) {
  if (S.mode === 'crashed' || S.mode === 'done') return;
  S.mode = 'crashed'; S.shake = 1; S.splash = 1;
  thud();
  setTimeout(() => showDebrief('ROUTE ABANDONED', 'The fjord keeps the mail tonight',
    body + ` You threaded ${S.ringsHit} of ${S.rings.length} rings. Grade: ${grade()}.`), 900);
}

// ---- rendering -----------------------------------------------------------
// Camera sits behind and above the plane; world +z is down the fjord.
function camera() {
  const back = [64, 96, 0][S.camera];
  const up = [30, 52, 14][S.camera];
  return { x: S.px - S.vx * 0.14, y: S.py + up, z: S.pz - back };
}
function project(cam, x, y, z) {
  const dz = z - cam.z;
  if (dz < 6) return null;
  const f = 620;
  return {
    x: W / 2 + (x - cam.x) * f / dz,
    y: H * 0.52 - (y - cam.y) * f / dz,
    s: f / dz, dz,
  };
}

function drawSky(route) {
  const g = ctx.createLinearGradient(0, 0, 0, H * 0.72);
  g.addColorStop(0, route.sky[0]);
  g.addColorStop(0.42, route.sky[1]);
  g.addColorStop(0.74, route.sky[2]);
  g.addColorStop(1, route.sky[3]);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);

  // stars, parallaxed by heading drift
  for (let i = 0; i < 210; i++) {
    const sx = ((hash2(i, 3) * (W + 240) - (S.px * 0.22) % (W + 240)) + W + 240) % (W + 240) - 120;
    const sy = hash2(i, 5) * H * 0.52;
    const tw = 0.35 + 0.65 * Math.abs(Math.sin(S.time * (0.6 + hash2(i, 7)) + i));
    ctx.fillStyle = `rgba(230,244,255,${(0.75 * tw * (1 - sy / (H * 0.62))).toFixed(3)})`;
    const r = hash2(i, 11) > 0.92 ? 1.9 : 1.05;
    ctx.beginPath(); ctx.arc(sx, sy, r, 0, 6.29); ctx.fill();
  }

  // moon (or black eclipse sun) with halo
  const mx = W * (0.24 + route.moon * 0.55), my = H * 0.17;
  const halo = ctx.createRadialGradient(mx, my, 8, mx, my, 105);
  halo.addColorStop(0, route.eclipse ? 'rgba(255,150,80,0.5)' : 'rgba(210,235,255,0.42)');
  halo.addColorStop(1, 'rgba(210,235,255,0)');
  ctx.fillStyle = halo;
  ctx.fillRect(mx - 115, my - 115, 230, 230);
  if (route.eclipse) {
    ctx.fillStyle = '#ffdfae';
    ctx.beginPath(); ctx.arc(mx, my, 34, 0, 6.29); ctx.fill();
    ctx.fillStyle = '#140a20';
    ctx.beginPath(); ctx.arc(mx, my, 31, 0, 6.29); ctx.fill();
    ctx.strokeStyle = 'rgba(255,190,120,0.9)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(mx, my, 33, 0, 6.29); ctx.stroke();
  } else {
    ctx.fillStyle = '#f4f8ff';
    ctx.beginPath(); ctx.arc(mx, my, 30, 0, 6.29); ctx.fill();
    ctx.fillStyle = 'rgba(180,205,235,0.5)';
    for (const [ox, oy, r] of [[-9, -6, 6], [8, 9, 4.5], [12, -11, 3.4], [-14, 11, 3]]) {
      ctx.beginPath(); ctx.arc(mx + ox, my + oy, r, 0, 6.29); ctx.fill();
    }
  }

  drawAurora(route);
}

function drawAurora(route) {
  // Vertical curtain streaks hanging from a wavy hem — the classic aurora.
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (let band = 0; band < 3; band++) {
    const baseY = H * (0.16 + band * 0.09);
    for (let x = -30; x < W + 30; x += 7) {
      const wave = Math.sin(x * 0.0038 + S.time * 0.3 + band * 1.9) * 42
        + Math.sin(x * 0.0105 - S.time * 0.17 + band) * 15;
      const hemY = baseY + wave;
      const len = 120 + band * 46 + Math.sin(x * 0.006 + S.time * 0.42 + band * 2.4) * 34;
      const flicker = 0.55 + 0.45 * Math.sin(x * 0.045 + S.time * 1.3 + band * 3.1);
      const alpha = (0.23 - band * 0.05) * flicker;
      if (alpha <= 0.012) continue;
      const grad = ctx.createLinearGradient(0, hemY - len, 0, hemY + 26);
      grad.addColorStop(0, route.aurora[band] + '0)');
      grad.addColorStop(0.78, route.aurora[band] + alpha.toFixed(3) + ')');
      grad.addColorStop(1, route.aurora[band] + '0)');
      ctx.fillStyle = grad;
      const lean = Math.sin(x * 0.004 + S.time * 0.25) * 16;
      ctx.beginPath();
      ctx.moveTo(x, hemY + 26);
      ctx.lineTo(x + lean, hemY - len);
      ctx.lineTo(x + lean + 7, hemY - len);
      ctx.lineTo(x + 7, hemY + 26);
      ctx.closePath();
      ctx.fill();
    }
  }
  ctx.restore();
}

function terrainColour(h, x, z, route) {
  if (h <= 0.5) {
    // fjord water: deep teal with a moonlit shimmer lane
    const shimmer = smoothNoise(x * 0.016, z * 0.004 - S.time * 0.35);
    const lane = Math.max(0, 1 - Math.abs(x - channelX(z) - 40) / 130);
    const r = 8 + shimmer * 4 + lane * 18;
    const g = 40 + shimmer * 8 + lane * 34;
    const b = 64 + shimmer * 10 + lane * 42;
    return `rgb(${r | 0},${g | 0},${b | 0})`;
  }
  const snow = Math.max(0, Math.min(1, (h - 248) / 90));
  const rock = Math.max(0, Math.min(1, (h - 128) / 130));
  const pine = fbm(x * 0.008 + 4, z * 0.008);
  let r = 16 + pine * 14, g = 52 + pine * 26, b = 40 + pine * 16;
  r += (86 - r) * rock; g += (92 - g) * rock; b += (108 - b) * rock;
  r += (232 - r) * snow; g += (242 - g) * snow; b += (255 - b) * snow;
  if (route.eclipse) { r = r * 0.92 + 26; g *= 0.78; b = b * 0.9 + 10; }
  return `rgb(${r | 0},${g | 0},${b | 0})`;
}

function drawTerrain(cam, route) {
  const rows = [];
  for (let dz = 36; dz < 3400; dz *= 1.12) rows.push(dz);
  const half = 1150, step = 48;
  for (let ri = rows.length - 2; ri >= 0; ri--) {
    const z0 = cam.z + rows[ri], z1 = cam.z + rows[ri + 1];
    for (let x = cam.x - half; x < cam.x + half; x += step) {
      const corners = [
        [x, z0], [x + step, z0], [x + step, z1], [x, z1],
      ].map(([wx, wz]) => {
        const h = terrainH(wx, wz);
        return { p: project(cam, wx, h, wz), h, wx, wz };
      });
      if (corners.some((c) => !c.p)) continue;
      const midH = corners.reduce((a, c) => a + c.h, 0) / 4;
      ctx.fillStyle = terrainColour(midH, x + step / 2, z0, route);
      ctx.beginPath();
      ctx.moveTo(corners[0].p.x, corners[0].p.y);
      for (let i = 1; i < 4; i++) ctx.lineTo(corners[i].p.x, corners[i].p.y);
      ctx.closePath(); ctx.fill();
      ctx.strokeStyle = ctx.fillStyle; ctx.lineWidth = 1; ctx.stroke();
    }
  }
}

function drawScatter(cam) {
  // pines, cabins with lit windows, and a lighthouse on the shore
  const zStart = Math.floor((cam.z + 60) / 55) * 55;
  const items = [];
  for (let z = zStart; z < cam.z + 2300; z += 55) {
    for (let k = 0; k < 3; k++) {
      const side = hash2(z, k * 3) > 0.5 ? 1 : -1;
      const x = channelX(z) + side * (118 + hash2(z, k) * 330);
      const h = terrainH(x, z);
      if (h < 4 || h > 190) continue;
      items.push({ x, z: z + hash2(k, z) * 40, h, cabin: hash2(z, k * 7) > 0.86 });
    }
  }
  items.sort((a, b) => b.z - a.z);
  for (const it of items) {
    const p = project(cam, it.x, it.h, it.z);
    if (!p || p.x < -60 || p.x > W + 60 || p.y > H + 40) continue;
    if (it.cabin) {
      const w = 15 * p.s, hh = 9 * p.s;
      ctx.fillStyle = '#2a1e2e';
      ctx.fillRect(p.x - w / 2, p.y - hh, w, hh);
      ctx.fillStyle = '#4a2432';
      ctx.beginPath();
      ctx.moveTo(p.x - w * 0.62, p.y - hh);
      ctx.lineTo(p.x, p.y - hh - 6 * p.s);
      ctx.lineTo(p.x + w * 0.62, p.y - hh);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = 'rgba(255,196,96,0.95)';
      ctx.fillRect(p.x - w * 0.28, p.y - hh * 0.68, Math.max(1.4, 2.6 * p.s), Math.max(1.4, 2.6 * p.s));
      ctx.fillRect(p.x + w * 0.12, p.y - hh * 0.68, Math.max(1.4, 2.6 * p.s), Math.max(1.4, 2.6 * p.s));
    } else {
      const th = (15 + hash2(it.x, it.z) * 13) * p.s;
      ctx.fillStyle = hash2(it.z, it.x) > 0.5 ? '#0d2f28' : '#123a2e';
      for (let tier = 0; tier < 3; tier++) {
        const tw = th * (0.52 - tier * 0.13);
        const ty = p.y - tier * th * 0.3;
        ctx.beginPath();
        ctx.moveTo(p.x - tw / 2, ty);
        ctx.lineTo(p.x, ty - th * 0.52);
        ctx.lineTo(p.x + tw / 2, ty);
        ctx.closePath(); ctx.fill();
      }
    }
  }
  // lighthouse near the home buoy, sweeping beam
  const lhZ = S.homeZ || 6000;
  const lhX = channelX(lhZ) + 128;
  const lp = project(cam, lhX, terrainH(lhX, lhZ), lhZ);
  if (lp && lp.dz < 3200) {
    const lh = 74 * lp.s;
    ctx.fillStyle = '#e8e2d4';
    ctx.fillRect(lp.x - 4.5 * lp.s, lp.y - lh, 9 * lp.s, lh);
    ctx.fillStyle = '#c9453c';
    ctx.fillRect(lp.x - 4.5 * lp.s, lp.y - lh * 0.72, 9 * lp.s, lh * 0.16);
    ctx.fillRect(lp.x - 4.5 * lp.s, lp.y - lh * 0.4, 9 * lp.s, lh * 0.16);
    const beamA = Math.sin(S.time * 0.55) * 0.9;
    const grad = ctx.createRadialGradient(lp.x, lp.y - lh, 2, lp.x, lp.y - lh, 190 * lp.s);
    grad.addColorStop(0, 'rgba(255,230,160,0.75)');
    grad.addColorStop(1, 'rgba(255,230,160,0)');
    ctx.save();
    ctx.translate(lp.x, lp.y - lh);
    ctx.rotate(beamA);
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(190 * lp.s, -17 * lp.s);
    ctx.lineTo(190 * lp.s, 17 * lp.s);
    ctx.closePath(); ctx.fill();
    ctx.restore();
    ctx.fillStyle = '#ffe9a8';
    ctx.beginPath(); ctx.arc(lp.x, lp.y - lh, Math.max(2, 4.6 * lp.s), 0, 6.29); ctx.fill();
  }
}

function drawRing(cam, ring, isNext) {
  const p = project(cam, ring.x, ring.y, ring.z);
  if (!p || p.dz > 3200) return;
  const r = ring.r * p.s * (1 + Math.sin(S.time * 3 + ring.pulse) * 0.03);
  if (r < 2) return;
  const colour = ring.hit ? '125,240,200' : ring.missed ? '255,120,100'
    : isNext ? '255,205,92' : '255,170,80';
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const glow = ctx.createRadialGradient(p.x, p.y, r * 0.55, p.x, p.y, r * 1.75);
  glow.addColorStop(0, `rgba(${colour},0)`);
  glow.addColorStop(0.72, `rgba(${colour},${isNext ? 0.34 : 0.18})`);
  glow.addColorStop(1, `rgba(${colour},0)`);
  ctx.fillStyle = glow;
  ctx.beginPath(); ctx.arc(p.x, p.y, r * 1.75, 0, 6.29); ctx.fill();
  ctx.restore();
  ctx.strokeStyle = `rgba(${colour},0.96)`;
  ctx.lineWidth = Math.max(1.6, 3.4 * p.s);
  ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, 6.29); ctx.stroke();
  ctx.strokeStyle = 'rgba(255,250,230,0.9)';
  ctx.lineWidth = Math.max(1, 1.5 * p.s);
  ctx.beginPath(); ctx.arc(p.x, p.y, r * 0.93, 0, 6.29); ctx.stroke();
  // lanterns hung around the rim
  const lanterns = 10;
  for (let i = 0; i < lanterns; i++) {
    const a = (i / lanterns) * Math.PI * 2 + S.time * 0.25;
    const lx = p.x + Math.cos(a) * r, ly = p.y + Math.sin(a) * r;
    ctx.fillStyle = `rgba(${colour},0.98)`;
    ctx.beginPath(); ctx.arc(lx, ly, Math.max(1.3, 2.7 * p.s), 0, 6.29); ctx.fill();
  }
  if (isNext && p.dz > 130) {
    ctx.fillStyle = 'rgba(255,233,180,0.95)';
    ctx.font = `700 ${Math.max(12, 15 * p.s)}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText(`${Math.round(p.dz)} m`, p.x, p.y - r - 12);
  }
}

function drawObjects(cam) {
  const next = S.rings.find((r) => !r.hit && !r.missed);
  const drawables = [];
  for (const ring of S.rings) drawables.push({ z: ring.z, fn: () => drawRing(cam, ring, ring === next) });
  for (const star of S.stars) {
    if (star.got) continue;
    drawables.push({ z: star.z, fn: () => {
      const p = project(cam, star.x, star.y, star.z);
      if (!p || p.dz > 2400) return;
      const r = Math.max(2, 7 * p.s) * (1 + Math.sin(S.time * 4 + star.z) * 0.18);
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const glow = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, r * 3.4);
      glow.addColorStop(0, 'rgba(170,225,255,0.85)');
      glow.addColorStop(1, 'rgba(170,225,255,0)');
      ctx.fillStyle = glow;
      ctx.beginPath(); ctx.arc(p.x, p.y, r * 3.4, 0, 6.29); ctx.fill();
      ctx.restore();
      ctx.fillStyle = '#eaf7ff';
      ctx.beginPath();
      for (let i = 0; i < 8; i++) {
        const a = i * Math.PI / 4 + S.time * 0.8;
        const rr = i % 2 ? r * 0.42 : r;
        const sx = p.x + Math.cos(a) * rr, sy = p.y + Math.sin(a) * rr;
        if (i === 0) ctx.moveTo(sx, sy); else ctx.lineTo(sx, sy);
      }
      ctx.closePath(); ctx.fill();
    } });
  }
  for (const spire of S.spires) {
    drawables.push({ z: spire.z, fn: () => {
      const base = project(cam, spire.x, 0, spire.z);
      const top = project(cam, spire.x, spire.h, spire.z);
      if (!base || !top || base.dz > 3000) return;
      const w = spire.w * base.s;
      const grad = ctx.createLinearGradient(base.x - w, 0, base.x + w, 0);
      grad.addColorStop(0, '#1c2739'); grad.addColorStop(0.5, '#43536e'); grad.addColorStop(1, '#141d2c');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(base.x - w, base.y);
      ctx.lineTo(top.x - w * 0.14, top.y);
      ctx.lineTo(top.x + w * 0.2, top.y + 4 * base.s);
      ctx.lineTo(base.x + w, base.y);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = 'rgba(235,245,255,0.92)';
      ctx.beginPath();
      ctx.moveTo(top.x - w * 0.14, top.y);
      ctx.lineTo(top.x + w * 0.2, top.y + 4 * base.s);
      ctx.lineTo(top.x + w * 0.1, top.y + 15 * base.s);
      ctx.lineTo(top.x - w * 0.2, top.y + 13 * base.s);
      ctx.closePath(); ctx.fill();
    } });
  }
  // home buoy: a ring of harbour lights on the water
  if (S.homeZ) {
    drawables.push({ z: S.homeZ, fn: () => {
      const bx = channelX(S.homeZ);
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2;
        const p = project(cam, bx + Math.cos(a) * 74, 2, S.homeZ + Math.sin(a) * 74);
        if (!p) continue;
        ctx.fillStyle = i % 2 ? '#7df0c8' : '#ffd98a';
        ctx.beginPath(); ctx.arc(p.x, p.y, Math.max(1.6, 3.4 * p.s), 0, 6.29); ctx.fill();
      }
      const c = project(cam, bx, 26, S.homeZ);
      if (c && S.mode === 'landing') {
        ctx.fillStyle = 'rgba(234,247,255,0.95)';
        ctx.font = '700 15px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('HOME BUOY — set her down inside the lights', c.x, c.y - 26);
      }
    } });
  }
  drawables.sort((a, b) => b.z - a.z);
  for (const d of drawables) d.fn();

  // particles
  for (const p of S.particles) {
    const pr = project(cam, p.x, p.y, p.z);
    if (!pr) continue;
    const alpha = Math.max(0, 0.4 * (1 - p.t / p.life));
    ctx.fillStyle = `rgba(${p.colour},${alpha.toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(pr.x, pr.y, Math.min(15, Math.max(0.8, p.size * pr.s * (1 + p.t * 1.6))), 0, 6.29);
    ctx.fill();
  }
}

function drawPlane() {
  if (S.camera === 2) return; // nose camera: HUD only
  const scale = S.camera === 1 ? 0.72 : 1;
  const cx = W / 2 + S.bank * 26 + (S.mode === 'menu' ? 215 : 0);
  const cy = H * 0.66 - S.pitch * 34 + Math.sin(S.time * 2.1) * 2.4;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(S.bank * 0.82);
  ctx.scale(scale, scale);

  // lantern glow under the wings
  const glow = ctx.createRadialGradient(0, 8, 4, 0, 8, 190);
  glow.addColorStop(0, 'rgba(255,205,120,0.30)');
  glow.addColorStop(1, 'rgba(255,205,120,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(-200, -120, 400, 260);

  // tailplane + fin
  ctx.fillStyle = '#b8452f';
  ctx.beginPath();
  ctx.moveTo(-58, 26); ctx.lineTo(58, 26); ctx.lineTo(44, 40); ctx.lineTo(-44, 40);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#d95436';
  ctx.beginPath();
  ctx.moveTo(-7, 34); ctx.lineTo(0, -6); ctx.lineTo(9, 34);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#fdf6e3';
  ctx.font = '700 11px Georgia, serif'; ctx.textAlign = 'center';
  ctx.fillText('✉', 1, 26);

  // main wing (high-wing seaplane, seen from behind-above)
  const wingGrad = ctx.createLinearGradient(-215, 0, 215, 0);
  wingGrad.addColorStop(0, '#8f3524');
  wingGrad.addColorStop(0.5, '#e0643c');
  wingGrad.addColorStop(1, '#8f3524');
  ctx.fillStyle = wingGrad;
  ctx.beginPath();
  ctx.moveTo(-218, -16 + Math.abs(S.bank) * -6);
  ctx.quadraticCurveTo(-110, -30, -26, -24);
  ctx.lineTo(26, -24);
  ctx.quadraticCurveTo(110, -30, 218, -16 + Math.abs(S.bank) * -6);
  ctx.lineTo(206, 2);
  ctx.quadraticCurveTo(100, -8, 24, -6);
  ctx.lineTo(-24, -6);
  ctx.quadraticCurveTo(-100, -8, -206, 2);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = 'rgba(253,246,227,0.92)';
  ctx.fillRect(-218, -18, 30, 5);
  ctx.fillRect(188, -18, 30, 5);
  // navigation lights
  ctx.fillStyle = '#ff5a4e';
  ctx.beginPath(); ctx.arc(-214, -13, 4, 0, 6.29); ctx.fill();
  ctx.fillStyle = '#4eff9a';
  ctx.beginPath(); ctx.arc(214, -13, 4, 0, 6.29); ctx.fill();

  // fuselage
  const bodyGrad = ctx.createLinearGradient(-30, 0, 30, 0);
  bodyGrad.addColorStop(0, '#c8a06a');
  bodyGrad.addColorStop(0.5, '#fdf0d2');
  bodyGrad.addColorStop(1, '#b98d54');
  ctx.fillStyle = bodyGrad;
  ctx.beginPath();
  ctx.moveTo(0, -58);
  ctx.quadraticCurveTo(27, -44, 29, -6);
  ctx.quadraticCurveTo(28, 30, 12, 46);
  ctx.lineTo(-12, 46);
  ctx.quadraticCurveTo(-28, 30, -29, -6);
  ctx.quadraticCurveTo(-27, -44, 0, -58);
  ctx.closePath(); ctx.fill();
  // cheatline
  ctx.fillStyle = '#1d7a6e';
  ctx.beginPath();
  ctx.moveTo(-28, 12); ctx.quadraticCurveTo(0, 20, 28, 12);
  ctx.lineTo(27, 22); ctx.quadraticCurveTo(0, 30, -27, 22);
  ctx.closePath(); ctx.fill();
  // canopy with pilot silhouette
  const canopy = ctx.createLinearGradient(0, -52, 0, -8);
  canopy.addColorStop(0, '#bfe9ff');
  canopy.addColorStop(1, '#2a5a86');
  ctx.fillStyle = canopy;
  ctx.beginPath();
  ctx.moveTo(0, -52);
  ctx.quadraticCurveTo(19, -44, 19, -22);
  ctx.quadraticCurveTo(19, -8, 0, -6);
  ctx.quadraticCurveTo(-19, -8, -19, -22);
  ctx.quadraticCurveTo(-19, -44, 0, -52);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = 'rgba(16,32,52,0.88)';
  ctx.beginPath(); ctx.arc(0, -26, 8.5, 0, 6.29); ctx.fill();
  ctx.fillRect(-8, -20, 16, 12);
  ctx.fillStyle = 'rgba(255,255,255,0.55)';
  ctx.beginPath(); ctx.ellipse(-7, -38, 4.5, 10, 0.35, 0, 6.29); ctx.fill();

  // pontoons + struts
  ctx.strokeStyle = '#5a4632'; ctx.lineWidth = 3.4;
  for (const sx of [-1, 1]) {
    ctx.beginPath(); ctx.moveTo(sx * 16, 26); ctx.lineTo(sx * 44, 58); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(sx * 20, 2); ctx.lineTo(sx * 44, 52); ctx.stroke();
    const pont = ctx.createLinearGradient(sx * 30, 0, sx * 58, 0);
    pont.addColorStop(0, '#8f3524'); pont.addColorStop(0.5, '#e0643c'); pont.addColorStop(1, '#7c2d1e');
    ctx.fillStyle = pont;
    ctx.beginPath();
    ctx.ellipse(sx * 46, 62, 13, 30, sx * 0.06, 0, 6.29);
    ctx.fill();
    ctx.fillStyle = 'rgba(253,246,227,0.85)';
    ctx.beginPath(); ctx.ellipse(sx * 46, 40, 9, 7, 0, 0, 6.29); ctx.fill();
  }

  // propeller blur disc + spinner, ahead of the nose
  ctx.save();
  ctx.translate(0, -60);
  ctx.fillStyle = 'rgba(220,235,250,0.13)';
  ctx.beginPath(); ctx.ellipse(0, 0, 44, 13, 0, 0, 6.29); ctx.fill();
  ctx.strokeStyle = 'rgba(240,248,255,0.35)';
  ctx.lineWidth = 2;
  for (let i = 0; i < 3; i++) {
    const a = S.propAngle + i * (Math.PI * 2 / 3);
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * -42, Math.sin(a) * 11);
    ctx.lineTo(Math.cos(a) * 42, Math.sin(a) * -11);
    ctx.stroke();
  }
  ctx.fillStyle = '#d95436';
  ctx.beginPath(); ctx.arc(0, 0, 6.5, 0, 6.29); ctx.fill();
  ctx.restore();
  ctx.restore();

  // splash / spray veil
  if (S.splash > 0.02) {
    ctx.fillStyle = `rgba(200,238,255,${(S.splash * 0.28).toFixed(3)})`;
    ctx.fillRect(0, H * 0.55, W, H * 0.45);
  }
}

function pill(x, y, w, h, alpha = 0.72) {
  ctx.fillStyle = `rgba(6,16,34,${alpha})`;
  ctx.strokeStyle = 'rgba(125,240,200,0.4)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 12);
  ctx.fill(); ctx.stroke();
}
function bar(x, y, w, frac, colour) {
  ctx.fillStyle = 'rgba(255,255,255,0.14)';
  ctx.beginPath(); ctx.roundRect(x, y, w, 8, 4); ctx.fill();
  ctx.fillStyle = colour;
  ctx.beginPath(); ctx.roundRect(x, y, Math.max(0, w * Math.min(1, frac)), 8, 4); ctx.fill();
}

function drawHUD(route) {
  if (S.mode === 'menu') return;
  ctx.textAlign = 'left';
  // top-left: route + score
  pill(18, 16, 252, 76);
  ctx.fillStyle = '#7df0c8';
  ctx.font = '700 11px system-ui, sans-serif';
  ctx.fillText(route.name.toUpperCase() + ' · NORTHLIGHT MAIL', 34, 38);
  ctx.fillStyle = '#fdf6e3';
  ctx.font = '700 30px Georgia, serif';
  ctx.fillText(String(S.score), 34, 72);
  ctx.font = '600 13px system-ui, sans-serif';
  ctx.fillStyle = S.combo > 1 ? '#7df0c8' : '#9db8d8';
  ctx.fillText(S.combo > 1 ? `COMBO ×${S.combo}` : 'combo ×1', 150, 70);

  // top-centre: ring progress as lantern dots
  const total = S.rings.length;
  const dotW = Math.min(30, 420 / Math.max(1, total));
  const startX = W / 2 - (total * dotW) / 2;
  pill(startX - 16, 16, total * dotW + 32, 52);
  S.rings.forEach((ring, i) => {
    const x = startX + i * dotW + dotW / 2, y = 42;
    ctx.fillStyle = ring.hit ? '#7df0c8' : ring.missed ? '#ff7a66' : 'rgba(255,205,92,0.9)';
    ctx.beginPath(); ctx.arc(x, y, ring.hit || ring.missed ? 6 : 5, 0, 6.29); ctx.fill();
    if (!ring.hit && !ring.missed && i === S.rings.findIndex((r) => !r.hit && !r.missed)) {
      ctx.strokeStyle = 'rgba(255,233,180,0.95)'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(x, y, 10 + Math.sin(S.time * 4) * 1.6, 0, 6.29); ctx.stroke();
    }
  });

  // top-right: fuel + hull
  pill(W - 252, 16, 234, 76);
  ctx.font = '700 11px system-ui, sans-serif';
  ctx.fillStyle = '#9db8d8';
  ctx.fillText('FUEL', W - 234, 38);
  ctx.fillText('HULL', W - 234, 66);
  bar(W - 192, 30, 150, S.fuel / 100, S.fuel < 22 ? '#ff7a66' : '#ffd98a');
  bar(W - 192, 58, 150, S.hull / 100, S.hull < 35 ? '#ff7a66' : '#7df0c8');

  // bottom-left: flight instruments
  pill(18, H - 104, 300, 86);
  const knots = Math.round(S.speed * 1.55);
  const feet = Math.max(0, Math.round((S.py - terrainH(S.px, S.pz)) * 6.2));
  ctx.fillStyle = '#fdf6e3';
  ctx.font = '700 26px Georgia, serif';
  ctx.fillText(`${knots}`, 36, H - 62);
  ctx.fillText(`${feet}`, 150, H - 62);
  ctx.font = '700 10px system-ui, sans-serif';
  ctx.fillStyle = '#9db8d8';
  ctx.fillText('KNOTS', 36, H - 42);
  ctx.fillText('FEET AGL', 150, H - 42);
  ctx.fillText('THROTTLE', 232, H - 42);
  bar(232, H - 72, 66, S.throttle, '#8fe3ff');
  // attitude ball
  ctx.save();
  ctx.beginPath(); ctx.arc(272, H - 84, 17, 0, 6.29); ctx.clip();
  ctx.translate(272, H - 84); ctx.rotate(-S.bank * 0.85);
  ctx.fillStyle = '#2a6a9e'; ctx.fillRect(-20, -20 + S.pitch * 14, 40, 20);
  ctx.fillStyle = '#6a4a2c'; ctx.fillRect(-20, S.pitch * 14, 40, 20);
  ctx.restore();
  ctx.strokeStyle = 'rgba(253,246,227,0.9)'; ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(258, H - 84); ctx.lineTo(268, H - 84);
  ctx.moveTo(276, H - 84); ctx.lineTo(286, H - 84);
  ctx.stroke();

  // bottom-right: route ribbon minimap
  pill(W - 218, H - 104, 200, 86);
  ctx.font = '700 10px system-ui, sans-serif';
  ctx.fillStyle = '#9db8d8';
  ctx.fillText('FJORD CHART', W - 200, H - 82);
  const mapX = (z) => W - 200 + Math.min(1, z / (S.homeZ || 8000)) * 164;
  const mapY = (x, z) => H - 52 + Math.max(-1, Math.min(1, (x - channelX(z)) / 260)) * 20;
  ctx.strokeStyle = 'rgba(110,200,235,0.75)'; ctx.lineWidth = 5;
  ctx.beginPath();
  for (let z = 0; z <= (S.homeZ || 8000); z += 260) {
    const x = mapX(z), y = mapY(channelX(z), z);
    if (z === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.stroke();
  for (const ring of S.rings) {
    ctx.fillStyle = ring.hit ? '#7df0c8' : ring.missed ? '#ff7a66' : '#ffd98a';
    ctx.beginPath(); ctx.arc(mapX(ring.z), mapY(ring.x, ring.z), 3.4, 0, 6.29); ctx.fill();
  }
  ctx.fillStyle = '#ffffff';
  ctx.beginPath(); ctx.arc(mapX(S.pz), mapY(S.px, S.pz), 4.4, 0, 6.29); ctx.fill();

  // centre message + floaters
  if (S.messageT > 0 && S.message) {
    ctx.textAlign = 'center';
    ctx.font = '600 25px Georgia, serif';
    ctx.fillStyle = 'rgba(4,12,26,0.55)';
    const tw = ctx.measureText(S.message).width;
    ctx.beginPath(); ctx.roundRect(W / 2 - tw / 2 - 22, 92, tw + 44, 44, 14); ctx.fill();
    ctx.fillStyle = '#fdf6e3';
    ctx.fillText(S.message, W / 2, 122);
  }
  ctx.textAlign = 'center';
  for (const f of S.floaters) {
    ctx.globalAlpha = Math.max(0, 1 - f.t / 1.6);
    ctx.font = '800 27px system-ui, sans-serif';
    ctx.fillStyle = f.colour;
    ctx.fillText(f.text, f.x, f.y - f.t * 44);
    ctx.globalAlpha = 1;
  }
  // next-ring direction arrow at screen edge
  const next = S.rings.find((r) => !r.hit && !r.missed);
  if (next && S.mode === 'flying') {
    const dx = next.x - S.px, dy = next.y - S.py;
    const ang = Math.atan2(-dy, dx);
    const ax = W / 2 + Math.cos(ang) * 120, ay = H * 0.44 + Math.sin(ang) * 74;
    ctx.save();
    ctx.translate(ax, ay); ctx.rotate(ang);
    ctx.fillStyle = 'rgba(255,217,138,0.92)';
    ctx.beginPath();
    ctx.moveTo(13, 0); ctx.lineTo(-8, -7); ctx.lineTo(-4, 0); ctx.lineTo(-8, 7);
    ctx.closePath(); ctx.fill();
    ctx.restore();
  }
}

function drawRain(route) {
  if (!route.rain) return;
  ctx.strokeStyle = 'rgba(180,220,255,0.34)';
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  for (let i = 0; i < 150; i++) {
    const x = ((hash2(i, 41) * (W + 200) + S.time * (260 + S.speed * 2.2)) % (W + 200)) - 100;
    const y = (hash2(i, 43) * H + S.time * 620) % H;
    ctx.moveTo(x, y);
    ctx.lineTo(x - 9 - S.speed * 0.09, y + 21);
  }
  ctx.stroke();
  // squall vignette
  const vg = ctx.createRadialGradient(W / 2, H / 2, H * 0.36, W / 2, H / 2, H * 0.85);
  vg.addColorStop(0, 'rgba(6,14,30,0)');
  vg.addColorStop(1, 'rgba(6,14,30,0.42)');
  ctx.fillStyle = vg;
  ctx.fillRect(0, 0, W, H);
}

function render() {
  const route = ROUTES[S.route];
  ctx.save();
  if (S.shake > 0.01) {
    ctx.translate((Math.random() - 0.5) * S.shake * 15, (Math.random() - 0.5) * S.shake * 11);
  }
  drawSky(route);
  const cam = camera();
  drawTerrain(cam, route);
  drawScatter(cam);
  drawObjects(cam);
  drawPlane();
  drawRain(route);
  ctx.restore();
  drawHUD(route);
}

// ---- photo scenes for screenshots (?shot=aurora|storm|eclipse|menu) ------
const shot = new URLSearchParams(location.search).get('shot');
function setupShot(name) {
  if (name === 'menu') { buildRoute(0); S.mode = 'menu'; return; }
  const idx = name === 'storm' ? 1 : name === 'eclipse' ? 2 : 0;
  startRoute(idx);
  // pose mid-route: two rings banked, combo running, next ring dead ahead
  S.rings[0].hit = true; S.rings[1].hit = true;
  S.ringsHit = 2; S.combo = 3; S.bestCombo = 3; S.score = 1240;
  const ring = S.rings[2];
  S.pz = ring.z - 395;
  S.px = ring.x - 58; S.py = ring.y + 20;
  S.vx = 18; S.speed = 104; S.throttle = 0.78;
  S.bank = 0.34; S.pitch = 0.12; S.fuel = 76; S.hull = 92;
  S.message = 'Ring 2 of ' + S.rings.length + ' · combo ×3';
  S.messageT = 99;
  floater('DEAD CENTRE +600', W / 2, H * 0.34, '#7df0c8');
  S.time = 14.5;
}

buildRoute(0);
S.px = channelX(0); S.py = 118; S.pz = 0;
if (shot) setupShot(shot);

let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (!S.paused) update(shot ? dt * 0.12 : dt);
  render();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
