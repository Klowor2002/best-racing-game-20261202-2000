'use strict';
/*
 * main.js — the Loop-8 Grand Prix itself: field, grid, countdown, race
 * loop, lap and progress bookkeeping, collisions, particles, input, and
 * the deterministic ?shot= states the screenshots are taken from.
 *
 * Modes: title -> countdown -> race -> finish. Three laps, six cars,
 * one figure-8. The player's progress is tracked as continuous arc
 * length (never raw angle), so the bridge crossing can never fake a lap.
 */

const TOTAL_LAPS = 3;
const FIELD = [
  { name: 'VERA VOLT', type: 'wedge', color: '#2e7fd9', trim: '#dff1ff', number: 3 },
  { name: 'SABLE FINN', type: 'fin', color: '#9b59d0', trim: '#f2e3ff', number: 11 },
  { name: 'YOU', type: 'dart', color: '#e0483c', trim: '#ffffff', number: 7, isPlayer: true },
  { name: 'MILO MARSH', type: 'bug', color: '#37b24d', trim: '#eaffea', number: 5 },
  { name: 'COLE CLASSIC', type: 'classic', color: '#e8c832', trim: '#4a3b00', number: 21 },
  { name: 'OTTO HAUL', type: 'hauler', color: '#f08c1e', trim: '#33200a', number: 44 },
];
const DRIVER_PROFILES = {
  'VERA VOLT': { lineOffset: -0.3, cornerCare: 0.75, nerve: 0.72, aggression: 0.55, wanderPhase: 1.3 },
  'SABLE FINN': { lineOffset: 0.35, cornerCare: 0.5, nerve: 0.9, aggression: 0.88, wanderPhase: 4.1 },
  'MILO MARSH': { lineOffset: 0.1, cornerCare: 0.9, nerve: 0.6, aggression: 0.35, wanderPhase: 2.2 },
  'COLE CLASSIC': { lineOffset: -0.15, cornerCare: 0.65, nerve: 0.66, aggression: 0.45, wanderPhase: 5.4 },
  'OTTO HAUL': { lineOffset: 0.25, cornerCare: 0.8, nerve: 0.52, aggression: 0.3, wanderPhase: 0.6 },
};

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
canvas.width = Track.WORLD_W;
canvas.height = Track.WORLD_H;
const statusLine = document.getElementById('status');

const params = new URLSearchParams(location.search);
const SHOT = params.get('shot');
const SEED = Number(params.get('seed') || 1);

const keys = new Set();
let mode = 'title';
let cars = [];
let drivers = [];
let player = null;
let raceTime = 0;
let countdownT = 0;
let lightsLit = 0;
let goFlashT = 0;
let finishDelayT = 0;
let message = '';
let messageSub = '';
let messageT = 0;
let tyreMarks = [];
let smoke = [];
let muted = false;
let thudCooldown = 0;
let statusCooldown = 0;

function placeOnGrid() {
  cars = FIELD.map(spec => createCar(spec));
  player = cars.find(c => c.isPlayer);
  drivers = cars.filter(c => !c.isPlayer).map(car => createDriver(car, DRIVER_PROFILES[car.name]));
  cars.forEach((car, i) => {
    const row = Math.floor(i / 2);
    const col = i % 2;
    const s = Track.START_S - 42 - row * 62;
    const p = Track.pointAt(s);
    const lat = (col === 0 ? -1 : 1) * (Track.HALF_WIDTH - 20);
    car.x = p.x + p.nx * lat;
    car.y = p.y + p.ny * lat;
    car.angle = p.angle;
    car.vx = 0; car.vy = 0;
    const near = Track.nearest(car.x, car.y, -1);
    car.hintIndex = near.index;
    car.progress = wrapDelta(near.s - Track.START_S);
    car.prevS = near.s;
    car.lap = 1;
    car.lapStart = 0;
    car.lastLap = 0;
    car.bestLap = 0;
    car.finished = false;
  });
}

function wrapDelta(d) {
  const L = Track.LENGTH;
  d %= L;
  if (d > L / 2) d -= L;
  if (d < -L / 2) d += L;
  return d;
}

function startRace() {
  placeOnGrid();
  tyreMarks = [];
  smoke = [];
  raceTime = 0;
  countdownT = 0;
  lightsLit = 0;
  goFlashT = 0;
  finishDelayT = 0;
  message = '';
  messageT = 0;
  mode = 'countdown';
  Sound.ensure();
}

function playerInput() {
  const up = keys.has('ArrowUp') || keys.has('KeyW');
  const down = keys.has('ArrowDown') || keys.has('KeyS');
  const left = keys.has('ArrowLeft') || keys.has('KeyA');
  const right = keys.has('ArrowRight') || keys.has('KeyD');
  return {
    throttle: up ? 1 : (down ? -1 : 0),
    steer: (right ? 1 : 0) - (left ? 1 : 0),
    drift: keys.has('Space'),
  };
}

function updateProgress(car) {
  const near = Track.nearest(car.x, car.y, car.hintIndex);
  car.hintIndex = near.index;
  car.progress += wrapDelta(near.s - car.prevS);
  car.prevS = near.s;
  const lapNow = Math.floor(car.progress / Track.LENGTH) + 1;
  if (lapNow > car.lap && car.lap >= 1 && !car.finished) {
    const lapTime = raceTime - car.lapStart;
    if (car.progress > Track.LENGTH * 0.5) {
      car.lastLap = lapTime;
      if (!car.bestLap || lapTime < car.bestLap) car.bestLap = lapTime;
      if (car.isPlayer) {
        Sound.lapChime();
        if (lapNow === TOTAL_LAPS) showMessage('FINAL LAP', 'Best ' + Hud.formatTime(car.bestLap));
        else showMessage('LAP ' + lapNow, 'Lap ' + Hud.formatTime(lapTime));
      }
    }
    car.lapStart = raceTime;
  }
  car.lap = Math.max(1, lapNow);
  if (!car.finished && car.progress >= TOTAL_LAPS * Track.LENGTH) {
    car.finished = true;
    car.finishTime = raceTime;
    if (car.isPlayer) {
      Sound.finishJingle();
      showMessage('FINISH!', 'P' + currentPosition() + ' — ' + Hud.formatTime(raceTime));
      finishDelayT = 1.4;
    }
  }
}

function standings() {
  return [...cars].sort((a, b) => {
    if (a.finished && b.finished) return a.finishTime - b.finishTime;
    if (a.finished) return -1;
    if (b.finished) return 1;
    return b.progress - a.progress;
  });
}

function currentPosition() {
  return standings().indexOf(player) + 1;
}

function showMessage(text, sub) {
  message = text;
  messageSub = sub || '';
  messageT = 2.4;
}

function spawnSmoke(car) {
  const cos = Math.cos(car.angle);
  const sin = Math.sin(car.angle);
  smoke.push({
    x: car.x - cos * 12 + (Math.random() - 0.5) * 8,
    y: car.y - sin * 12 + (Math.random() - 0.5) * 8,
    vx: -cos * 22 + (Math.random() - 0.5) * 16,
    vy: -sin * 22 + (Math.random() - 0.5) * 16,
    life: 0.65,
    maxLife: 0.65,
  });
}

function stepRace(dt) {
  raceTime += dt;
  const input = playerInput();
  for (const driver of drivers) driverThink(driver, cars, player, raceTime, dt);
  for (const car of cars) {
    const carInput = car.isPlayer ? input : drivers.find(d => d.car === car).input;
    stepCar(car, carInput, dt, tyreMarks);
    if (car.drifting && Math.random() < 0.75) spawnSmoke(car);
  }
  for (let i = 0; i < cars.length; i++) {
    for (let j = i + 1; j < cars.length; j++) {
      if (collideCars(cars[i], cars[j])) {
        const involvesPlayer = cars[i].isPlayer || cars[j].isPlayer;
        if (involvesPlayer && thudCooldown <= 0) {
          Sound.thud();
          thudCooldown = 0.25;
        }
      }
    }
  }
  for (const car of cars) updateProgress(car);
  if (tyreMarks.length > 2400) tyreMarks.splice(0, tyreMarks.length - 2400);
  for (const p of smoke) {
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.life -= dt;
  }
  smoke = smoke.filter(p => p.life > 0);
  if (player.finished && finishDelayT > 0) {
    finishDelayT -= dt;
    if (finishDelayT <= 0) mode = 'finish';
  }
}

function stepCountdown(dt) {
  countdownT += dt;
  const lit = countdownT < 0.7 ? 0 : countdownT < 1.5 ? 1 : countdownT < 2.3 ? 2 : 3;
  if (lit !== lightsLit) {
    lightsLit = lit;
    if (lit > 0) Sound.countdownBeep(false);
  }
  if (countdownT >= 3.1) {
    mode = 'race';
    goFlashT = 0.8;
    Sound.countdownBeep(true);
    for (const car of cars) car.lapStart = 0;
    raceTime = 0;
  }
}

function render() {
  Track.draw(ctx, tyreMarks);
  for (const car of cars) drawSpeedStreaks(ctx, car);
  for (const p of smoke) {
    const a = (p.life / p.maxLife) * 0.4;
    ctx.beginPath();
    ctx.arc(p.x, p.y, 9 + (1 - p.life / p.maxLife) * 13, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(235,235,235,' + a.toFixed(3) + ')';
    ctx.fill();
  }
  const order = [...cars].sort((a, b) => a.y - b.y);
  for (const car of order) drawCarBody(ctx, car);

  if (mode === 'title') {
    Hud.drawTitle(ctx);
    return;
  }
  Hud.drawRaceHud(ctx, {
    player,
    position: currentPosition(),
    totalCars: cars.length,
    totalLaps: TOTAL_LAPS,
    raceTime,
    cars,
    mode,
    muted,
  });
  if (mode === 'countdown') Hud.drawCountdown(ctx, lightsLit, false);
  if (mode === 'race' || mode === 'countdown') {
    const table = standings();
    const leader = table[0];
    Hud.drawStandings(ctx, table.map(car => ({
      color: car.color,
      shortName: car.name.split(' ')[0],
      isPlayer: car.isPlayer,
      gapText: car === leader
        ? 'LAP ' + Math.min(car.lap, TOTAL_LAPS)
        : '+' + Math.max(1, Math.round(leader.progress - car.progress)) + ' m',
    })));
  }
  if (mode === 'race' && goFlashT > 0) Hud.drawCountdown(ctx, 3, true);
  if (messageT > 0 && mode === 'race') Hud.drawMessage(ctx, message, messageSub);
  if (mode === 'finish') Hud.drawResults(ctx, standings(), currentPosition());
}

// --- deterministic screenshot states -------------------------------------
function placeCarAt(car, s, lateral, speed, angleOffset) {
  const p = Track.pointAt(s);
  car.x = p.x + p.nx * lateral;
  car.y = p.y + p.ny * lateral;
  car.angle = p.angle + (angleOffset || 0);
  car.vx = Math.cos(car.angle) * speed;
  car.vy = Math.sin(car.angle) * speed;
  car.speedKmh = Math.round(Math.abs(speed) * 0.62);
  const near = Track.nearest(car.x, car.y, -1);
  car.hintIndex = near.index;
  car.prevS = near.s;
}

function setupShot() {
  placeOnGrid();
  const L = Track.LENGTH;
  if (SHOT === 'start') {
    mode = 'countdown';
    lightsLit = 2;
    countdownT = 1.9;
  } else if (SHOT === 'race') {
    mode = 'race';
    raceTime = 91.35;
    // The pack spread across BOTH loops and the crossing, so one frame
    // shows the whole field racing the whole track.
    const spots = [
      { car: cars[0], prog: 1.955, lat: -12, speed: 270 },
      { car: cars[1], prog: 1.90, lat: 14, speed: 260 },
      { car: player, prog: 1.85, lat: -6, speed: 255 },
      { car: cars[3], prog: 1.78, lat: 12, speed: 244 },
      { car: cars[4], prog: 1.55, lat: -16, speed: 236 },
      { car: cars[5], prog: 1.42, lat: 8, speed: 228 },
    ];
    for (const s of spots) {
      placeCarAt(s.car, Track.START_S + s.prog * L, s.lat, s.speed, 0);
      s.car.progress = s.prog * L;
      s.car.lap = 2;
      s.car.lapStart = 48.4;
    }
    player.bestLap = 47.912;
    cars[0].bestLap = 47.655;
    cars[1].bestLap = 48.204;
    cars[3].bestLap = 48.733;
    cars[4].bestLap = 49.318;
    cars[5].bestLap = 50.044;
    showMessage('', '');
    messageT = 0;
  } else if (SHOT === 'drift') {
    mode = 'race';
    raceTime = 81.37;
    // Player sideways at the right hairpin tip (arc length just before
    // s = 0, the loop tip), smoke up, a long pair of marks laid behind.
    const tipBase = L - 150;
    placeCarAt(player, tipBase, -6, 198, 0.52);
    player.drifting = true;
    player.progress = L + wrapDelta(player.prevS - Track.START_S);
    player.lap = 2;
    player.lapStart = 33.1;
    player.bestLap = 48.266;
    const arc = Track.pointAt(tipBase);
    for (let k = 0; k < 46; k++) {
      const back = Track.pointAt(tipBase - 26 - k * 4.4);
      tyreMarks.push({ x: back.x + back.nx * -13, y: back.y + back.ny * -13 });
      tyreMarks.push({ x: back.x + back.nx * 3, y: back.y + back.ny * 3 });
    }
    for (let k = 0; k < 9; k++) {
      smoke.push({
        x: arc.x - 14 + (k % 3) * 11, y: arc.y + 6 - k * 2,
        vx: 0, vy: 0, life: 0.6, maxLife: 0.6,
      });
    }
    const pp = player.progress;
    placeCarAt(cars[0], tipBase + 120, 12, 238, 0);
    cars[0].progress = pp + 120; cars[0].lap = 2; cars[0].bestLap = 47.9;
    placeCarAt(cars[1], tipBase - 330, 16, 224, 0);
    cars[1].progress = pp - 330; cars[1].lap = 2; cars[1].bestLap = 48.4;
    placeCarAt(cars[3], tipBase - 560, -16, 214, 0);
    cars[3].progress = pp - 560; cars[3].lap = 2; cars[3].bestLap = 48.9;
    placeCarAt(cars[4], tipBase - 760, 10, 204, 0);
    cars[4].progress = pp - 760; cars[4].lap = 2; cars[4].bestLap = 49.5;
    placeCarAt(cars[5], tipBase - 980, -10, 196, 0);
    cars[5].progress = pp - 980; cars[5].lap = 2; cars[5].bestLap = 50.2;
  } else if (SHOT === 'finish') {
    mode = 'finish';
    raceTime = 146.508;
    const times = [146.508, 147.962, 149.87, 152.41, 155.03, 158.66];
    const order = [player, cars[0], cars[1], cars[3], cars[4], cars[5]];
    order.forEach((car, i) => {
      placeCarAt(car, Track.START_S + (2.06 - i * 0.035) * L, (i % 2 ? 14 : -12), 150 - i * 9, 0);
      car.finished = true;
      car.finishTime = times[i];
      car.progress = TOTAL_LAPS * L + (6 - i) * 30;
      car.lap = TOTAL_LAPS;
      car.bestLap = [47.912, 47.655, 48.204, 48.733, 49.318, 50.044][i];
    });
  }
}

// --- input ----------------------------------------------------------------
window.addEventListener('keydown', (e) => {
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
  Sound.ensure();
  keys.add(e.code);
  if (e.code === 'Enter' && mode === 'title') startRace();
  else if (e.code === 'KeyR' && mode !== 'countdown') startRace();
  else if (e.code === 'KeyM') muted = Sound.toggleMute();
});
window.addEventListener('keyup', (e) => keys.delete(e.code));
canvas.addEventListener('pointerdown', () => {
  Sound.ensure();
  if (mode === 'title' || mode === 'finish') startRace();
});
window.addEventListener('blur', () => keys.clear());

// --- boot ------------------------------------------------------------------
placeOnGrid();
if (SHOT) setupShot();
render();

let lastTs = 0;
function frame(ts) {
  requestAnimationFrame(frame);
  if (SHOT) return; // screenshot states are frozen single frames
  const dt = Math.min(0.033, lastTs ? (ts - lastTs) / 1000 : 0.016);
  lastTs = ts;
  if (mode === 'countdown') stepCountdown(dt);
  else if (mode === 'race') {
    stepRace(dt);
    if (goFlashT > 0) goFlashT -= dt;
    if (messageT > 0) messageT -= dt;
  }
  if (thudCooldown > 0) thudCooldown -= dt;
  Sound.update(player, mode === 'race');
  render();
  statusCooldown -= dt;
  if (statusCooldown <= 0 && mode === 'race') {
    statusCooldown = 1.5;
    statusLine.textContent = 'Position ' + currentPosition() + ' of ' + cars.length
      + ', lap ' + Math.min(player.lap, TOTAL_LAPS) + ' of ' + TOTAL_LAPS
      + ', speed ' + player.speedKmh + ' kilometres per hour.';
  }
}
requestAnimationFrame(frame);
