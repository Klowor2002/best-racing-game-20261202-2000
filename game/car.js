'use strict';
/*
 * car.js — arcade car physics and drawing.
 *
 * Each car is a velocity split into forward and lateral parts. The tyres
 * bleed lateral velocity away (grip); steering at speed, or the drift
 * button, lowers that grip so the car slides and leaves marks. Cars differ
 * by silhouette, engine, grip and top speed, so the field is six different
 * machines, not six recolours.
 */

const CAR_TYPES = {
  dart:    { label: 'Dart',    engine: 305, topSpeed: 342, grip: 11.5, steer: 3.15, width: 19, length: 41 },
  wedge:   { label: 'Wedge',   engine: 288, topSpeed: 330, grip: 12.6, steer: 3.0,  width: 20, length: 38 },
  bug:     { label: 'Bug',     engine: 262, topSpeed: 306, grip: 13.4, steer: 3.35, width: 21, length: 34 },
  hauler:  { label: 'Hauler',  engine: 276, topSpeed: 312, grip: 10.6, steer: 2.75, width: 23, length: 46 },
  fin:     { label: 'Fin',     engine: 296, topSpeed: 336, grip: 11.9, steer: 3.05, width: 20, length: 41 },
  classic: { label: 'Classic', engine: 252, topSpeed: 298, grip: 12.2, steer: 2.9,  width: 20, length: 37 },
};

function createCar(spec) {
  const type = CAR_TYPES[spec.type];
  return {
    name: spec.name,
    typeName: spec.type,
    type,
    color: spec.color,
    trim: spec.trim,
    number: spec.number,
    isPlayer: !!spec.isPlayer,
    x: 0, y: 0, angle: 0,
    vx: 0, vy: 0,
    steerVisual: 0,
    drifting: false,
    offTrack: false,
    speedKmh: 0,
    // race bookkeeping, owned by main.js / ai.js
    hintIndex: -1,
    progress: 0,
    lap: 1,
    finished: false,
    finishTime: 0,
    lapStart: 0,
    lastLap: 0,
    bestLap: 0,
    skill: spec.skill || 1,
    aggression: spec.aggression || 0.5,
  };
}

function forwardSpeed(car) {
  return car.vx * Math.cos(car.angle) + car.vy * Math.sin(car.angle);
}

function lateralSpeed(car) {
  return -car.vx * Math.sin(car.angle) + car.vy * Math.cos(car.angle);
}

/*
 * Step one car. input = { throttle: -1..1, steer: -1..1, drift: bool }.
 * Returns nothing; writes skid-mark points into `marks` when sliding.
 */
function stepCar(car, input, dt, marks) {
  const t = car.type;
  const near = Track.nearest(car.x, car.y, car.hintIndex);
  car.hintIndex = near.index;
  car.offTrack = !near.onTrack;

  let fwd = forwardSpeed(car);
  let lat = lateralSpeed(car);

  // Engine, brakes, drag.
  if (input.throttle > 0) {
    fwd += t.engine * input.throttle * dt * (fwd < 0 ? 2.2 : 1);
  } else if (input.throttle < 0) {
    if (fwd > 12) fwd -= 380 * dt;                    // braking
    else fwd = Math.max(fwd + 130 * input.throttle * dt, -88); // reverse
  }
  const dragK = car.offTrack ? 0.0038 : 0.0011;
  fwd -= fwd * Math.abs(fwd) * dragK * dt * 60 * 0.016;
  fwd -= fwd * (car.offTrack ? 1.35 : 0.22) * dt;
  const top = car.offTrack ? t.topSpeed * 0.52 : t.topSpeed;
  if (fwd > top) fwd = Math.max(top, fwd - 260 * dt);
  if (fwd < -88) fwd = -88;

  // Steering bites harder at low speed, fades at very high speed.
  const steerAuthority = Math.min(1, Math.abs(fwd) / 60) * (1 - Math.min(0.35, Math.abs(fwd) / 1400));
  const steerRate = t.steer * steerAuthority * (fwd < 0 ? -1 : 1);
  car.angle += input.steer * steerRate * dt;
  car.steerVisual += (input.steer - car.steerVisual) * Math.min(1, dt * 10);

  // Grip: lateral velocity is killed at the grip rate; drifting halves it.
  const wantDrift = input.drift && Math.abs(fwd) > 90;
  let grip = t.grip;
  if (wantDrift) grip *= 0.34;
  if (car.offTrack) grip *= 0.8;
  lat -= lat * Math.min(1, grip * dt);
  car.drifting = Math.abs(lat) > 42 && Math.abs(fwd) > 60;

  const cos = Math.cos(car.angle);
  const sin = Math.sin(car.angle);
  car.vx = fwd * cos - lat * sin;
  car.vy = fwd * sin + lat * cos;
  car.x += car.vx * dt;
  car.y += car.vy * dt;
  car.speedKmh = Math.round(Math.abs(fwd) * 0.62);

  // Keep cars inside the world.
  car.x = Math.max(14, Math.min(Track.WORLD_W - 14, car.x));
  car.y = Math.max(14, Math.min(Track.WORLD_H - 14, car.y));

  if (car.drifting && marks) {
    const backX = car.x - cos * t.length * 0.36;
    const backY = car.y - sin * t.length * 0.36;
    marks.push({ x: backX - sin * 7, y: backY + cos * 7 });
    marks.push({ x: backX + sin * 7, y: backY - cos * 7 });
  }
  return near;
}

// Simple circle collision: nudge apart, trade a little velocity.
function collideCars(a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const d2 = dx * dx + dy * dy;
  const min = 37;
  if (d2 >= min * min || d2 === 0) return false;
  const d = Math.sqrt(d2);
  const push = (min - d) / 2;
  const ux = dx / d;
  const uy = dy / d;
  a.x -= ux * push; a.y -= uy * push;
  b.x += ux * push; b.y += uy * push;
  const av = a.vx * ux + a.vy * uy;
  const bv = b.vx * ux + b.vy * uy;
  const swap = (bv - av) * 0.55;
  a.vx += ux * swap; a.vy += uy * swap;
  b.vx -= ux * swap; b.vy -= uy * swap;
  return true;
}

function drawWheel(ctx, x, y, w, h) {
  ctx.fillStyle = '#101114';
  ctx.fillRect(x - w / 2, y - h / 2, w, h);
}

function drawCarBody(ctx, car) {
  const t = car.type;
  const L = t.length;
  const W = t.width;
  ctx.save();
  ctx.translate(car.x, car.y);
  ctx.rotate(car.angle);

  // Shadow.
  ctx.fillStyle = 'rgba(0,0,0,0.28)';
  ctx.beginPath();
  ctx.ellipse(2.5, 4, L * 0.55, W * 0.62, 0, 0, Math.PI * 2);
  ctx.fill();

  // Wheels (front pair turns with the steering).
  const wy = W / 2 + 1.5;
  drawWheel(ctx, -L * 0.32, -wy, 11, 6);
  drawWheel(ctx, -L * 0.32, wy, 11, 6);
  ctx.save();
  ctx.translate(L * 0.32, -wy);
  ctx.rotate(car.steerVisual * 0.4);
  drawWheel(ctx, 0, 0, 11, 6);
  ctx.restore();
  ctx.save();
  ctx.translate(L * 0.32, wy);
  ctx.rotate(car.steerVisual * 0.4);
  drawWheel(ctx, 0, 0, 11, 6);
  ctx.restore();

  // Body silhouette per type: six shapes that stay distinct even when a
  // screenshot is shrunk to a contact-sheet thumbnail — a needle-nosed
  // dart, a spoilered wedge, a round bug, a long box hauler, a fin-tailed
  // fin, and a fendered classic roadster.
  ctx.fillStyle = car.color;
  ctx.strokeStyle = 'rgba(0,0,0,0.45)';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  if (car.typeName === 'dart') {
    ctx.moveTo(L * 0.62, 0);
    ctx.lineTo(L * 0.05, -W * 0.5);
    ctx.lineTo(-L * 0.5, -W * 0.36);
    ctx.lineTo(-L * 0.5, W * 0.36);
    ctx.lineTo(L * 0.05, W * 0.5);
    ctx.closePath();
  } else if (car.typeName === 'wedge') {
    ctx.moveTo(L * 0.56, 0);
    ctx.lineTo(L * 0.18, -W * 0.5);
    ctx.lineTo(-L * 0.52, -W * 0.52);
    ctx.lineTo(-L * 0.52, W * 0.52);
    ctx.lineTo(L * 0.18, W * 0.5);
    ctx.closePath();
  } else if (car.typeName === 'bug') {
    ctx.ellipse(0, 0, L * 0.52, W * 0.56, 0, 0, Math.PI * 2);
  } else if (car.typeName === 'hauler') {
    ctx.rect(-L * 0.52, -W * 0.56, L * 1.04, W * 1.12);
  } else if (car.typeName === 'fin') {
    ctx.moveTo(L * 0.54, 0);
    ctx.lineTo(L * 0.05, -W * 0.5);
    ctx.lineTo(-L * 0.28, -W * 0.5);
    ctx.lineTo(-L * 0.56, -W * 0.82);
    ctx.lineTo(-L * 0.56, W * 0.82);
    ctx.lineTo(-L * 0.28, W * 0.5);
    ctx.lineTo(L * 0.05, W * 0.5);
    ctx.closePath();
  } else { // classic: narrow body, four fender bumps, spare wheel aft
    ctx.moveTo(L * 0.48, -W * 0.3);
    ctx.quadraticCurveTo(L * 0.56, 0, L * 0.48, W * 0.3);
    ctx.lineTo(L * 0.16, W * 0.42);
    ctx.lineTo(-L * 0.42, W * 0.42);
    ctx.quadraticCurveTo(-L * 0.54, 0, -L * 0.42, -W * 0.42);
    ctx.lineTo(L * 0.16, -W * 0.42);
    ctx.closePath();
  }
  ctx.fill();
  ctx.stroke();

  // Type furniture: the part of each car your eye catches first.
  ctx.fillStyle = car.trim;
  if (car.typeName === 'dart') {
    ctx.beginPath();
    ctx.moveTo(L * 0.6, 0);
    ctx.lineTo(L * 0.02, -3);
    ctx.lineTo(L * 0.02, 3);
    ctx.closePath();
    ctx.fill();
  } else if (car.typeName === 'wedge') {
    ctx.fillRect(-L * 0.56, -W * 0.62, 6, W * 1.24); // rear spoiler
  } else if (car.typeName === 'bug') {
    ctx.beginPath();
    ctx.ellipse(L * 0.08, 0, L * 0.3, W * 0.4, 0, 0, Math.PI * 2);
    ctx.fill();
  } else if (car.typeName === 'hauler') {
    ctx.fillRect(L * 0.18, -W * 0.56, L * 0.34, W * 1.12); // cab
    ctx.strokeStyle = 'rgba(0,0,0,0.3)';
    ctx.lineWidth = 2;
    for (let k = 0; k < 3; k++) {
      ctx.beginPath();
      ctx.moveTo(-L * 0.36 + k * L * 0.14, -W * 0.56);
      ctx.lineTo(-L * 0.36 + k * L * 0.14, W * 0.56);
      ctx.stroke();
    }
  } else if (car.typeName === 'fin') {
    ctx.fillRect(-L * 0.6, -W * 0.86, 6, W * 1.72); // tail wing
    ctx.fillRect(-L * 0.34, -2.6, L * 0.3, 5.2);   // dorsal fin stripe
  } else {
    ctx.beginPath();
    ctx.arc(-L * 0.52, 0, 5.6, 0, Math.PI * 2); // spare wheel
    ctx.fill();
    ctx.fillStyle = '#101114';
    ctx.beginPath();
    ctx.arc(L * 0.34, -W * 0.5, 4.6, 0, Math.PI * 2);
    ctx.arc(L * 0.34, W * 0.5, 4.6, 0, Math.PI * 2);
    ctx.arc(-L * 0.34, -W * 0.5, 4.6, 0, Math.PI * 2);
    ctx.arc(-L * 0.34, W * 0.5, 4.6, 0, Math.PI * 2);
    ctx.fill();
  }

  // Cockpit (the bug's dome is its trim, drawn above, so it skips this).
  if (car.typeName !== 'bug') {
    ctx.fillStyle = '#1b2430';
    ctx.beginPath();
    ctx.ellipse(-L * 0.05, 0, L * 0.19, W * 0.3, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#7fb2d9';
    ctx.beginPath();
    ctx.ellipse(L * 0.03, 0, L * 0.09, W * 0.2, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // Headlights: two pale dots that make the nose readable at any size.
  ctx.fillStyle = '#fff6c9';
  ctx.beginPath();
  ctx.arc(L * 0.44, -W * 0.26, 2.4, 0, Math.PI * 2);
  ctx.arc(L * 0.44, W * 0.26, 2.4, 0, Math.PI * 2);
  ctx.fill();

  // Number roundel.
  ctx.fillStyle = '#f4f4f0';
  ctx.beginPath();
  ctx.arc(-L * 0.3, 0, 7.6, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#14161a';
  ctx.font = 'bold 10px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(car.number), -L * 0.3, 0.5);

  ctx.restore();

  // Player marker: a bright chevron so your car is never lost in the pack.
  if (car.isPlayer) {
    ctx.save();
    ctx.translate(car.x, car.y - 37);
    ctx.fillStyle = '#f5c542';
    ctx.strokeStyle = 'rgba(0,0,0,0.5)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(0, 7);
    ctx.lineTo(-7, -4);
    ctx.lineTo(7, -4);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }
}

// Speed streaks behind a fast car: the frame itself shows the pace.
function drawSpeedStreaks(ctx, car) {
  const fwd = Math.abs(forwardSpeed(car));
  if (fwd < 190) return;
  const cos = Math.cos(car.angle);
  const sin = Math.sin(car.angle);
  const n = 3;
  ctx.strokeStyle = 'rgba(255,255,255,0.35)';
  ctx.lineWidth = 2;
  for (let i = 0; i < n; i++) {
    const side = (i - (n - 1) / 2) * 13;
    const bx = car.x - cos * car.type.length * 0.6 - sin * side;
    const by = car.y - sin * car.type.length * 0.6 + cos * side;
    const len = 16 + (fwd - 190) * 0.16;
    ctx.beginPath();
    ctx.moveTo(bx, by);
    ctx.lineTo(bx - cos * len, by - sin * len);
    ctx.stroke();
  }
}
