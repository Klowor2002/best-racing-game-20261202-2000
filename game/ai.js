'use strict';
/*
 * ai.js — the five rival drivers.
 *
 * Each driver steers for a look-ahead point on the centreline, shifted to
 * their own racing line, and plans speed from the worst corner inside
 * their braking distance: brake early for the hairpins, stay flat through
 * the crossing diagonals. A gentle rubber-band keeps the pack honest —
 * a driver left behind finds a little pace, a runaway leader loses a
 * little — so the field stays close for the whole race without ever
 * teleporting anyone.
 */

function createDriver(car, profile) {
  return {
    car,
    lineOffset: profile.lineOffset,       // preferred lateral line, -1..1
    cornerCare: profile.cornerCare,       // 0..1, higher brakes earlier
    nerve: profile.nerve,                 // 0..1, higher carries more speed
    wanderPhase: profile.wanderPhase,
    input: { throttle: 0, steer: 0, drift: false },
  };
}

function angleDelta(from, to) {
  let d = to - from;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

// Speed the corner ahead allows, from curvature: v = sqrt(latAcc / kappa).
function cornerSpeedFor(curvature, nerve) {
  const k = Math.abs(curvature);
  if (k < 0.0004) return 999;
  const latAcc = 150 + nerve * 130;
  return Math.sqrt(latAcc / k);
}

function driverThink(driver, cars, playerCar, raceTime, dt) {
  const car = driver.car;
  const input = driver.input;
  if (car.finished) {
    // Finished drivers cruise a cool-down lap at gentle pace.
    input.throttle = 0.25;
  }
  const near = Track.nearest(car.x, car.y, car.hintIndex);
  const fwd = forwardSpeed(car);

  // Look-ahead grows with speed; the line offset sways gently so no two
  // laps are traced identically.
  const look = 46 + Math.abs(fwd) * 0.42;
  const sway = Math.sin(raceTime * 0.35 + driver.wanderPhase) * 6;
  const targetS = near.s + look;
  const tp = Track.pointAt(targetS);
  const latWanted = driver.lineOffset * (Track.HALF_WIDTH - 17) + sway;
  const aimX = tp.x + tp.nx * latWanted;
  const aimY = tp.y + tp.ny * latWanted;

  let steer = angleDelta(car.angle, Math.atan2(aimY - car.y, aimX - car.x)) * 2.4;
  steer = Math.max(-1, Math.min(1, steer));

  // Traffic: a car close ahead pushes the aim point sideways and can
  // force a lift. Aggressive drivers lift later and pass closer.
  let lift = 0;
  for (const other of cars) {
    if (other === car) continue;
    const dx = other.x - car.x;
    const dy = other.y - car.y;
    const ahead = dx * Math.cos(car.angle) + dy * Math.sin(car.angle);
    const side = -dx * Math.sin(car.angle) + dy * Math.cos(car.angle);
    if (ahead > 4 && ahead < 74 && Math.abs(side) < 21) {
      steer += (side > 0 ? -0.55 : 0.55) * (1 - ahead / 74);
      if (ahead < 40) lift = Math.max(lift, (1 - ahead / 40) * (1.15 - driver.aggression * 0.5));
    }
  }
  input.steer = Math.max(-1, Math.min(1, steer));

  // Speed plan: the worst corner inside the braking window sets the cap.
  const brakeWindow = 90 + Math.abs(fwd) * 0.9 + driver.cornerCare * 60;
  const worst = Track.maxCurveAhead(near.s, brakeWindow);
  let cap = cornerSpeedFor(worst, driver.nerve);

  // Rubber-band, kept small: at most about +/-7% of pace.
  if (playerCar && !car.finished) {
    const gap = playerCar.progress - car.progress; // >0: this car trails
    const band = Math.max(-0.07, Math.min(0.07, gap / Track.LENGTH * 0.10));
    cap *= 1 + band;
    car.skill = 1 + band;
  }

  const typeTop = car.type.topSpeed * (0.9 + driver.nerve * 0.13);
  cap = Math.min(cap, typeTop);

  if (fwd < cap - 8) {
    input.throttle = 1;
  } else if (fwd > cap + 16) {
    input.throttle = -1; // braking for the corner
  } else {
    input.throttle = 0.25;
  }
  if (lift > 0.25 && fwd > 60) input.throttle = Math.min(input.throttle, 0);

  // A drift is a tool, not a habit: only the boldest driver, only in the
  // tightest hairpins, only when already turned in hard.
  input.drift = driver.aggression > 0.8 && Math.abs(curveAt(car)) > 0.006
    && Math.abs(input.steer) > 0.8 && fwd > 150;
  return input;
}

function curveAt(car) {
  const near = Track.nearest(car.x, car.y, car.hintIndex);
  return Track.curve[near.index];
}
