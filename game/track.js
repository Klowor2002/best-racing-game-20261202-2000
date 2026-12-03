'use strict';
/*
 * track.js — the Loop-8 circuit.
 *
 * One original track: a figure-8 (Gerono lemniscate) with a bridge where the
 * two loops cross in the middle, tight hairpins at both loop tips, and long
 * diagonal runs through the crossing. The centreline is sampled once into
 * arc-length tables; everything else in the game (physics, AI, laps,
 * minimap) reads those tables, so the shape the player sees is the shape
 * the cars drive.
 */

const Track = (() => {
  const WORLD_W = 1280;
  const WORLD_H = 800;
  const CENTRE_X = 640;
  const CENTRE_Y = 408;
  const LOOP_A = 438;          // half-width of the whole figure-8
  const LOOP_B = 292;          // loop height factor
  const TRACK_WIDTH = 98;
  const HALF_WIDTH = TRACK_WIDTH / 2;
  const SAMPLES = 880;

  // --- centreline tables -------------------------------------------------
  const px = new Float64Array(SAMPLES);
  const py = new Float64Array(SAMPLES);
  const tx = new Float64Array(SAMPLES);   // unit tangent
  const ty = new Float64Array(SAMPLES);
  const nx = new Float64Array(SAMPLES);   // unit normal (left of travel)
  const ny = new Float64Array(SAMPLES);
  const cum = new Float64Array(SAMPLES + 1); // arc length at each sample
  const curve = new Float64Array(SAMPLES);   // signed curvature per sample

  function rawPoint(t) {
    const c = Math.cos(t);
    const s = Math.sin(t);
    return [CENTRE_X + LOOP_A * c, CENTRE_Y + LOOP_B * s * c];
  }

  for (let i = 0; i < SAMPLES; i++) {
    const [x, y] = rawPoint((i / SAMPLES) * Math.PI * 2);
    px[i] = x;
    py[i] = y;
  }
  for (let i = 0; i < SAMPLES; i++) {
    const prev = px[(i - 1 + SAMPLES) % SAMPLES];
    const prevY = py[(i - 1 + SAMPLES) % SAMPLES];
    const next = px[(i + 1) % SAMPLES];
    const nextY = py[(i + 1) % SAMPLES];
    let dx = next - prev;
    let dy = nextY - prevY;
    const len = Math.hypot(dx, dy) || 1;
    dx /= len; dy /= len;
    tx[i] = dx; ty[i] = dy;
    nx[i] = -dy; ny[i] = dx;
    const seg = Math.hypot(px[i] - prev, py[i] - prevY);
    cum[i + 1] = cum[i] + seg;
  }
  const LENGTH = cum[SAMPLES];

  for (let i = 0; i < SAMPLES; i++) {
    const a0 = Math.atan2(ty[(i - 2 + SAMPLES) % SAMPLES], tx[(i - 2 + SAMPLES) % SAMPLES]);
    const a1 = Math.atan2(ty[(i + 2) % SAMPLES], tx[(i + 2) % SAMPLES]);
    let d = a1 - a0;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    const span = (cum[i + 2] - cum[i - 2] + LENGTH) % LENGTH || 1;
    curve[i] = d / span;
  }

  // Start/finish sits on the lower run of the right loop, cars heading for
  // the crossing. Chosen on the t parameter, then converted to an index.
  const START_T = 0.9;
  const START_INDEX = Math.round((START_T / (Math.PI * 2)) * SAMPLES) % SAMPLES;
  const START_S = cum[START_INDEX];
  // The crossing is where both branches pass the centre (t = PI/2, 3PI/2).
  const CROSS_A = Math.round(0.25 * SAMPLES);
  const CROSS_B = Math.round(0.75 * SAMPLES);

  function wrapS(s) {
    s %= LENGTH;
    return s < 0 ? s + LENGTH : s;
  }

  function indexAtS(s) {
    s = wrapS(s);
    let lo = 0;
    let hi = SAMPLES;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (cum[mid + 1] <= s) lo = mid + 1; else hi = mid;
    }
    return lo % SAMPLES;
  }

  // Point + heading at arc length s (interpolated between samples).
  function pointAt(s) {
    s = wrapS(s);
    const i = indexAtS(s);
    const segLen = cum[i + 1] - cum[i] || 1;
    const f = (s - cum[i]) / segLen;
    const j = (i + 1) % SAMPLES;
    return {
      x: px[i] + (px[j] - px[i]) * f,
      y: py[i] + (py[j] - py[i]) * f,
      tx: tx[i], ty: ty[i], nx: nx[i], ny: ny[i],
      angle: Math.atan2(ty[i], tx[i]),
      index: i,
    };
  }

  /*
   * Nearest centreline sample to (x, y). With a hint index (the car's last
   * sample) the search stays in a window around it, which is what keeps the
   * crossing honest: the other branch is half a lap away in index space, so
   * a car can never teleport its progress across the bridge.
   */
  function nearest(x, y, hint) {
    let best = -1;
    let bestD2 = Infinity;
    if (hint === undefined || hint < 0) {
      for (let i = 0; i < SAMPLES; i++) {
        const dx = px[i] - x;
        const dy = py[i] - y;
        const d2 = dx * dx + dy * dy;
        if (d2 < bestD2) { bestD2 = d2; best = i; }
      }
    } else {
      for (let k = -70; k <= 70; k++) {
        const i = (hint + k + SAMPLES) % SAMPLES;
        const dx = px[i] - x;
        const dy = py[i] - y;
        const d2 = dx * dx + dy * dy;
        if (d2 < bestD2) { bestD2 = d2; best = i; }
      }
    }
    const dx = x - px[best];
    const dy = y - py[best];
    const lateral = dx * nx[best] + dy * ny[best];
    return {
      index: best,
      s: cum[best],
      dist: Math.sqrt(bestD2),
      lateral,
      onTrack: Math.abs(lateral) <= HALF_WIDTH - 6,
    };
  }

  // Worst curvature in the stretch of track ahead of arc length s.
  function maxCurveAhead(s, distance) {
    let worst = 0;
    const steps = Math.max(2, Math.floor(distance / (LENGTH / SAMPLES)));
    const i0 = indexAtS(s);
    for (let k = 0; k <= steps; k += 2) {
      const c = Math.abs(curve[(i0 + k) % SAMPLES]);
      if (c > worst) worst = c;
    }
    return worst;
  }

  // --- scenery (fixed, seeded, so every load looks the same) -------------
  function mulberry(seed) {
    let a = seed >>> 0;
    return () => {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const rng = mulberry(20261202);
  const trees = [];
  const grassBlobs = [];
  for (let i = 0; i < 90; i++) {
    grassBlobs.push({ x: rng() * WORLD_W, y: rng() * WORLD_H, r: 40 + rng() * 130, dark: rng() > 0.5 });
  }
  let guard = 0;
  while (trees.length < 52 && guard++ < 900) {
    const x = 26 + rng() * (WORLD_W - 52);
    const y = 26 + rng() * (WORLD_H - 52);
    let clear = true;
    for (let i = 0; i < SAMPLES; i += 7) {
      const dx = px[i] - x;
      const dy = py[i] - y;
      if (dx * dx + dy * dy < (HALF_WIDTH + 34) * (HALF_WIDTH + 34)) { clear = false; break; }
    }
    if (clear) trees.push({ x, y, r: 13 + rng() * 15, hue: rng() });
  }

  function tracePath(ctx) {
    ctx.beginPath();
    ctx.moveTo(px[0], py[0]);
    for (let i = 1; i < SAMPLES; i++) ctx.lineTo(px[i], py[i]);
    ctx.closePath();
  }

  function drawTyreStack(ctx, x, y) {
    for (let row = 0; row < 3; row++) {
      ctx.beginPath();
      ctx.ellipse(x, y - row * 7, 15, 6.5, 0, 0, Math.PI * 2);
      ctx.fillStyle = row % 2 ? '#e8e8e8' : '#c8352c';
      ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.35)';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
  }

  function drawStartLine(ctx) {
    const p = pointAt(START_S);
    // A finish line that still reads on a shrunken contact sheet: three
    // deep checker rows, framed by two white edge lines.
    const cols = 8;
    const rows = 3;
    const cellW = TRACK_WIDTH / cols;
    const cellL = 13;
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(p.angle);
    ctx.fillStyle = '#f4f4f0';
    ctx.fillRect(-cellL * rows / 2 - 3, -HALF_WIDTH - 2, 3, TRACK_WIDTH + 4);
    ctx.fillRect(cellL * rows / 2, -HALF_WIDTH - 2, 3, TRACK_WIDTH + 4);
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        ctx.fillStyle = (r + c) % 2 ? '#14161a' : '#f4f4f0';
        ctx.fillRect(
          -cellL * rows / 2 + r * cellL,
          -HALF_WIDTH + c * cellW,
          cellL,
          cellW,
        );
      }
    }
    ctx.restore();
    // Gantry: two posts and a banner the cars pass under at the line.
    const leftX = p.x + p.nx * (HALF_WIDTH + 16);
    const leftY = p.y + p.ny * (HALF_WIDTH + 16);
    const rightX = p.x - p.nx * (HALF_WIDTH + 16);
    const rightY = p.y - p.ny * (HALF_WIDTH + 16);
    ctx.strokeStyle = '#22262c';
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.moveTo(rightX, rightY);
    ctx.lineTo(leftX, leftY);
    ctx.stroke();
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#565e68';
    ctx.beginPath();
    ctx.moveTo(rightX, rightY);
    ctx.lineTo(leftX, leftY);
    ctx.stroke();
    const midX = (leftX + rightX) / 2;
    const midY = (leftY + rightY) / 2;
    ctx.save();
    ctx.translate(midX, midY);
    // Flip the banner when the line runs westward so the word reads upright.
    ctx.rotate(Math.cos(p.angle) < 0 ? p.angle + Math.PI : p.angle);
    ctx.fillStyle = '#14161a';
    ctx.fillRect(-64, -13, 128, 26);
    ctx.fillStyle = '#f5c542';
    ctx.font = 'bold 17px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('LOOP-8', 0, 1);
    ctx.restore();
    ctx.fillStyle = '#22262c';
    ctx.beginPath();
    ctx.arc(leftX, leftY, 6, 0, Math.PI * 2);
    ctx.arc(rightX, rightY, 6, 0, Math.PI * 2);
    ctx.fill();
    // Chequered flags on both gantry poles: the universal "finish" sign,
    // readable even when the line itself shrinks to a thumbnail.
    for (const [fx, fy] of [[leftX, leftY], [rightX, rightY]]) {
      ctx.save();
      ctx.translate(fx, fy);
      ctx.rotate(p.angle + 0.5);
      for (let r = 0; r < 3; r++) {
        for (let c = 0; c < 4; c++) {
          ctx.fillStyle = (r + c) % 2 ? '#14161a' : '#f4f4f0';
          ctx.fillRect(4 + c * 6.5, -22 + r * 6.5, 6.5, 6.5);
        }
      }
      ctx.restore();
    }
  }

  function drawBridge(ctx) {
    // The B branch flies over the A branch at the centre crossing.
    const i = CROSS_B;
    const x = px[i];
    const y = py[i];
    const ang = Math.atan2(ty[i], tx[i]);
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(ang);
    ctx.fillStyle = 'rgba(0,0,0,0.30)';
    ctx.fillRect(-86, -HALF_WIDTH - 2, 172, TRACK_WIDTH + 16);
    ctx.fillStyle = '#454b54';
    ctx.fillRect(-88, -HALF_WIDTH - 10, 176, TRACK_WIDTH + 20);
    ctx.fillStyle = '#596069';
    ctx.fillRect(-88, -HALF_WIDTH - 10, 176, 7);
    ctx.fillRect(-88, HALF_WIDTH + 3, 176, 7);
    ctx.fillStyle = '#f5c542';
    for (let k = -80; k <= 80; k += 20) {
      ctx.fillRect(k, -HALF_WIDTH - 10, 9, 7);
      ctx.fillRect(k, HALF_WIDTH + 3, 9, 7);
    }
    ctx.restore();
  }

  function draw(ctx, tyreMarks) {
    // Grass and mow stripes.
    ctx.fillStyle = '#2f7a3e';
    ctx.fillRect(0, 0, WORLD_W, WORLD_H);
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, WORLD_W, WORLD_H);
    ctx.clip();
    ctx.rotate(0);
    for (let i = 0; i < 9; i++) {
      ctx.fillStyle = i % 2 ? 'rgba(255,255,255,0.045)' : 'rgba(0,0,0,0.05)';
      ctx.fillRect(i * 160 - 40, -60, 80, WORLD_H + 120);
    }
    for (const b of grassBlobs) {
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
      ctx.fillStyle = b.dark ? 'rgba(0,0,0,0.06)' : 'rgba(255,255,255,0.05)';
      ctx.fill();
    }
    ctx.restore();

    // Trees under the track edges.
    for (const t of trees) {
      ctx.beginPath();
      ctx.arc(t.x + 4, t.y + 6, t.r, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(0,0,0,0.18)';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(t.x, t.y, t.r, 0, Math.PI * 2);
      ctx.fillStyle = t.hue > 0.5 ? '#256b31' : '#2c7a38';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(t.x - t.r * 0.3, t.y - t.r * 0.3, t.r * 0.55, 0, Math.PI * 2);
      ctx.fillStyle = '#379146';
      ctx.fill();
    }

    // Kerb band, then asphalt, then a worn racing line sheen.
    tracePath(ctx);
    ctx.strokeStyle = '#e9e6df';
    ctx.lineWidth = TRACK_WIDTH + 14;
    ctx.lineJoin = 'round';
    ctx.stroke();
    tracePath(ctx);
    ctx.strokeStyle = '#c8352c';
    ctx.lineWidth = TRACK_WIDTH + 14;
    ctx.setLineDash([30, 30]);
    ctx.stroke();
    ctx.setLineDash([]);
    tracePath(ctx);
    ctx.strokeStyle = '#3b4046';
    ctx.lineWidth = TRACK_WIDTH;
    ctx.stroke();
    // A lighter inner pass leaves a dark rim at both edges, so the road
    // boundary stays crisp against the kerbs at any zoom.
    tracePath(ctx);
    ctx.strokeStyle = '#454b53';
    ctx.lineWidth = TRACK_WIDTH - 11;
    ctx.stroke();
    tracePath(ctx);
    ctx.strokeStyle = 'rgba(255,255,255,0.055)';
    ctx.lineWidth = TRACK_WIDTH * 0.52;
    ctx.stroke();

    // Tyre marks live on the asphalt, under the cars.
    if (tyreMarks) {
      ctx.fillStyle = 'rgba(12,12,14,0.5)';
      for (const m of tyreMarks) {
        ctx.beginPath();
        ctx.arc(m.x, m.y, 3.4, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    drawBridge(ctx);
    drawStartLine(ctx);

    // Tyre stacks guarding both hairpin tips.
    const tipR = pointAt(cum[0]);
    const tipL = pointAt(cum[Math.floor(SAMPLES / 2)]);
    drawTyreStack(ctx, tipR.x + tipR.nx * (HALF_WIDTH + 26), tipR.y + tipR.ny * (HALF_WIDTH + 26));
    drawTyreStack(ctx, tipR.x - tipR.nx * (HALF_WIDTH + 26), tipR.y - tipR.ny * (HALF_WIDTH + 26));
    drawTyreStack(ctx, tipL.x + tipL.nx * (HALF_WIDTH + 26), tipL.y + tipL.ny * (HALF_WIDTH + 26));
    drawTyreStack(ctx, tipL.x - tipL.nx * (HALF_WIDTH + 26), tipL.y - tipL.ny * (HALF_WIDTH + 26));

    // Grandstand by the start line.
    const sp = pointAt(START_S);
    const gx = sp.x - sp.nx * (HALF_WIDTH + 74);
    const gy = sp.y - sp.ny * (HALF_WIDTH + 74);
    ctx.save();
    ctx.translate(gx, gy);
    ctx.rotate(sp.angle);
    ctx.fillStyle = '#5b6470';
    ctx.fillRect(-78, -20, 156, 40);
    ctx.fillStyle = '#78828e';
    for (let r = 0; r < 3; r++) ctx.fillRect(-78, -20 + r * 13, 156, 8);
    ctx.fillStyle = '#f5c542';
    const standRng = mulberry(77);
    for (let i = 0; i < 60; i++) {
      ctx.fillRect(-74 + standRng() * 148, -19 + standRng() * 34, 3.4, 3.4);
    }
    ctx.restore();
  }

  // Minimap: the whole 8 in one outline, for the HUD corner.
  function drawMinimap(ctx, x, y, w, h) {
    const sx = w / WORLD_W;
    const sy = h / WORLD_H;
    ctx.save();
    ctx.translate(x, y);
    ctx.beginPath();
    for (let i = 0; i < SAMPLES; i += 4) {
      const mx = px[i] * sx;
      const my = py[i] * sy;
      if (i === 0) ctx.moveTo(mx, my); else ctx.lineTo(mx, my);
    }
    ctx.closePath();
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.lineWidth = 5;
    ctx.stroke();
    ctx.strokeStyle = 'rgba(20,22,26,0.9)';
    ctx.lineWidth = 2.4;
    ctx.stroke();
    ctx.restore();
    return { sx, sy, x, y };
  }

  return {
    WORLD_W, WORLD_H, LENGTH, HALF_WIDTH, TRACK_WIDTH,
    START_S, START_INDEX, SAMPLES, px, py, cum, curve,
    pointAt, nearest, maxCurveAhead, wrapS, draw, drawMinimap,
  };
})();
