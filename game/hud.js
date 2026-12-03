'use strict';
/*
 * hud.js — everything that is not the road: position and lap panels, the
 * speed readout, race and lap clocks, the minimap, countdown lights,
 * centre messages, and the title and results screens. Panels sit in the
 * corners, off the road, and every number a racer needs is readable at a
 * glance in a single screenshot.
 */

const Hud = (() => {
  function formatTime(sec) {
    if (!isFinite(sec) || sec <= 0) return '--:--.---';
    const m = Math.floor(sec / 60);
    const s = sec - m * 60;
    return m + ':' + (s < 10 ? '0' : '') + s.toFixed(3);
  }

  function panel(ctx, x, y, w, h) {
    ctx.fillStyle = 'rgba(10, 14, 18, 0.78)';
    ctx.strokeStyle = 'rgba(255,255,255,0.16)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 10);
    ctx.fill();
    ctx.stroke();
  }

  function label(ctx, text, x, y, size, color, align) {
    ctx.fillStyle = color || '#cfd8e3';
    ctx.font = '600 ' + size + 'px system-ui, sans-serif';
    ctx.textAlign = align || 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillText(text, x, y);
  }

  function drawRaceHud(ctx, view) {
    const { player, position, totalCars, totalLaps, raceTime } = view;

    // Position + lap, top-left.
    panel(ctx, 16, 16, 196, 96);
    label(ctx, 'POS', 30, 42, 13, '#8fa3b8');
    ctx.fillStyle = '#ffffff';
    ctx.font = '800 44px system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(position + '', 28, 84);
    label(ctx, '/ ' + totalCars, 78, 84, 20, '#8fa3b8');
    label(ctx, 'LAP ' + Math.min(player.lap, totalLaps) + ' / ' + totalLaps, 112, 50, 16, '#f5c542');
    label(ctx, player.lap > totalLaps ? 'FINISHED' : (player.lap === totalLaps ? 'FINAL LAP' : 'RACE ON'), 112, 74, 12.5, '#cfd8e3');
    label(ctx, 'BEST ' + formatTime(player.bestLap), 112, 96, 11.5, '#8fa3b8');

    // Clocks, top-right.
    panel(ctx, 1280 - 216, 16, 200, 96);
    label(ctx, 'TIME', 1080, 42, 13, '#8fa3b8');
    label(ctx, formatTime(raceTime), 1080, 68, 21, '#ffffff');
    label(ctx, 'LAP', 1080, 90, 12, '#8fa3b8');
    label(ctx, formatTime(raceTime - player.lapStart), 1118, 90, 15, '#cfd8e3');

    // Minimap, bottom-left: the whole 8 and every car on it.
    panel(ctx, 16, 800 - 158, 216, 142);
    label(ctx, 'LOOP-8 CIRCUIT', 30, 800 - 132, 12, '#8fa3b8');
    const map = Track.drawMinimap(ctx, 30, 800 - 124, 188, 100);
    for (const car of view.cars) {
      const mx = map.x + car.x * map.sx;
      const my = map.y + car.y * map.sy;
      ctx.beginPath();
      ctx.arc(mx, my, car.isPlayer ? 4.6 : 3.4, 0, Math.PI * 2);
      ctx.fillStyle = car.color;
      ctx.fill();
      if (car.isPlayer) {
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.8;
        ctx.stroke();
      }
    }

    // Speed, bottom-right: the number a racing screenshot must show.
    panel(ctx, 1280 - 216, 800 - 128, 200, 112);
    label(ctx, 'SPEED', 1080, 800 - 100, 13, '#8fa3b8');
    ctx.fillStyle = player.offTrack ? '#ff9d5c' : '#ffffff';
    ctx.font = '800 52px system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(player.speedKmh + '', 1078, 800 - 48);
    label(ctx, 'km/h', 1196, 800 - 48, 16, '#8fa3b8');
    const ratio = Math.min(1, player.speedKmh / 215);
    ctx.fillStyle = 'rgba(255,255,255,0.14)';
    ctx.fillRect(1080, 800 - 36, 168, 7);
    ctx.fillStyle = ratio > 0.85 ? '#e0483c' : '#f5c542';
    ctx.fillRect(1080, 800 - 36, 168 * ratio, 7);

    if (player.offTrack && view.mode === 'race') {
      label(ctx, 'OFF TRACK — SLOW!', 640, 628, 17, '#ff9d5c', 'center');
    }
    if (view.muted) label(ctx, 'MUTED (M)', 640, 30, 13, '#8fa3b8', 'center');
  }

  // Live standings tower: the whole field, gaps included, so a single
  // frame proves the race is close. Sits on the infield grass between
  // the two lower arcs, clear of the road on every screenshot.
  function drawStandings(ctx, rows) {
    if (!rows || rows.length < 2) return;
    const x = 512;
    const y = 646;
    const w = 256;
    const h = 26 + rows.length * 19;
    panel(ctx, x, y, w, h);
    label(ctx, 'STANDINGS', x + 14, y + 19, 11.5, '#8fa3b8');
    rows.forEach((row, i) => {
      const ry = y + 26 + i * 19 + 13;
      if (row.isPlayer) {
        ctx.fillStyle = 'rgba(245, 197, 66, 0.18)';
        ctx.beginPath();
        ctx.roundRect(x + 6, ry - 13, w - 12, 17, 4);
        ctx.fill();
      }
      label(ctx, 'P' + (i + 1), x + 14, ry, 12, '#8fa3b8');
      ctx.fillStyle = row.color;
      ctx.beginPath();
      ctx.roundRect(x + 42, ry - 10, 15, 10, 3);
      ctx.fill();
      label(ctx, row.shortName, x + 64, ry, 12.5, '#ffffff');
      label(ctx, row.gapText, x + w - 12, ry, 12, '#cfd8e3', 'right');
    });
  }

  function drawCountdown(ctx, lightsLit, goFlash) {
    const cx = 640;
    const cy = 150;
    panel(ctx, cx - 118, cy - 42, 236, 84);
    for (let i = 0; i < 3; i++) {
      ctx.beginPath();
      ctx.arc(cx - 62 + i * 62, cy, 24, 0, Math.PI * 2);
      const lit = goFlash || lightsLit > i;
      ctx.fillStyle = goFlash ? '#39d353' : (lit ? '#e0483c' : '#3a2126');
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.35)';
      ctx.lineWidth = 2;
      ctx.stroke();
    }
    if (goFlash) label(ctx, 'GO!', cx, cy + 72, 34, '#39d353', 'center');
  }

  function drawMessage(ctx, text, sub) {
    if (!text) return;
    ctx.fillStyle = 'rgba(10,14,18,0.66)';
    const w = Math.max(300, text.length * 17 + 60);
    ctx.beginPath();
    ctx.roundRect(640 - w / 2, 196, w, sub ? 74 : 56, 10);
    ctx.fill();
    label(ctx, text, 640, 232, 27, '#f5c542', 'center');
    if (sub) label(ctx, sub, 640, 258, 14.5, '#cfd8e3', 'center');
  }

  function drawTitle(ctx) {
    ctx.fillStyle = 'rgba(6, 12, 9, 0.55)';
    ctx.fillRect(0, 0, 1280, 800);
    panel(ctx, 340, 216, 600, 330);
    label(ctx, 'LOOP-8 GRAND PRIX', 640, 292, 44, '#f5c542', 'center');
    label(ctx, 'One figure-8. Six cars. Three laps. No mercy at the crossing.', 640, 326, 16.5, '#e8eef4', 'center');
    label(ctx, '↑ / W accelerate      ↓ / S brake & reverse', 640, 372, 16, '#cfd8e3', 'center');
    label(ctx, '← → / A D steer      SPACE drift      R restart      M mute', 640, 400, 16, '#cfd8e3', 'center');
    label(ctx, 'Brake early for the hairpin tips — carry speed through the crossing.', 640, 436, 14.5, '#8fa3b8', 'center');
    label(ctx, 'Grass is slow. Tyre smoke means the drift is working.', 640, 460, 14.5, '#8fa3b8', 'center');
    ctx.fillStyle = '#f5c542';
    ctx.beginPath();
    ctx.roundRect(490, 482, 300, 42, 9);
    ctx.fill();
    label(ctx, 'CLICK OR PRESS ENTER TO RACE', 640, 509, 15.5, '#14161a', 'center');
  }

  function drawResults(ctx, standings, playerPos) {
    ctx.fillStyle = 'rgba(6, 12, 9, 0.5)';
    ctx.fillRect(0, 0, 1280, 800);
    panel(ctx, 390, 168, 500, 430);
    label(ctx, 'RACE RESULT', 640, 216, 30, '#f5c542', 'center');
    label(ctx, playerPos === 1 ? 'You won the Loop-8 Grand Prix!' : 'You finished P' + playerPos + ' — the 8 keeps its secrets.', 640, 244, 15, '#e8eef4', 'center');
    let y = 282;
    standings.forEach((car, i) => {
      if (car.isPlayer) {
        ctx.fillStyle = 'rgba(245, 197, 66, 0.16)';
        ctx.beginPath();
        ctx.roundRect(414, y - 21, 452, 30, 6);
        ctx.fill();
      }
      label(ctx, 'P' + (i + 1), 428, y, 16, '#8fa3b8');
      ctx.fillStyle = car.color;
      ctx.beginPath();
      ctx.roundRect(466, y - 15, 26, 17, 4);
      ctx.fill();
      label(ctx, car.number + '', 479, y - 1, 12, '#14161a', 'center');
      label(ctx, car.name, 506, y, 16.5, '#ffffff');
      const detail = car.finished
        ? formatTime(car.finishTime)
        : 'best ' + formatTime(car.bestLap);
      label(ctx, detail, 852, y, 15, '#cfd8e3', 'right');
      y += 38;
    });
    label(ctx, 'BEST LAP ' + formatTime(standings.find(c => c.isPlayer)?.bestLap || 0), 640, y + 12, 14.5, '#8fa3b8', 'center');
    label(ctx, 'Press R or click to race again', 640, y + 44, 15.5, '#f5c542', 'center');
  }

  return { drawRaceHud, drawStandings, drawCountdown, drawMessage, drawTitle, drawResults, formatTime };
})();
