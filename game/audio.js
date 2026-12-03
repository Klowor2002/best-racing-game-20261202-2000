'use strict';
/*
 * audio.js — every sound is synthesised with WebAudio; there are no audio
 * files. The engine is two detuned oscillators whose pitch follows the
 * player's speed, the skid is filtered noise that only speaks while the
 * car is actually sliding, and the countdown, lap and finish cues are
 * small square-wave phrases. Browsers require a gesture before audio, so
 * the context wakes on the first click or keypress.
 */

const Sound = (() => {
  let ctx = null;
  let engineOscA = null;
  let engineOscB = null;
  let engineGain = null;
  let skidSource = null;
  let skidGain = null;
  let muted = false;

  function ensure() {
    if (ctx) {
      if (ctx.state === 'suspended') ctx.resume();
      return true;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    ctx = new AC();

    engineOscA = ctx.createOscillator();
    engineOscA.type = 'sawtooth';
    engineOscB = ctx.createOscillator();
    engineOscB.type = 'square';
    const engineFilter = ctx.createBiquadFilter();
    engineFilter.type = 'lowpass';
    engineFilter.frequency.value = 720;
    engineGain = ctx.createGain();
    engineGain.gain.value = 0;
    engineOscA.connect(engineFilter);
    engineOscB.connect(engineFilter);
    engineFilter.connect(engineGain);
    engineGain.connect(ctx.destination);
    engineOscA.start();
    engineOscB.start();

    const noiseLen = ctx.sampleRate * 1.2;
    const buffer = ctx.createBuffer(1, noiseLen, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < noiseLen; i++) data[i] = Math.random() * 2 - 1;
    skidSource = ctx.createBufferSource();
    skidSource.buffer = buffer;
    skidSource.loop = true;
    const skidFilter = ctx.createBiquadFilter();
    skidFilter.type = 'bandpass';
    skidFilter.frequency.value = 900;
    skidFilter.Q.value = 1.1;
    skidGain = ctx.createGain();
    skidGain.gain.value = 0;
    skidSource.connect(skidFilter);
    skidFilter.connect(skidGain);
    skidGain.connect(ctx.destination);
    skidSource.start();
    return true;
  }

  function beep(freq, dur, when, type, vol) {
    if (!ctx || muted) return;
    const t0 = ctx.currentTime + (when || 0);
    const osc = ctx.createOscillator();
    osc.type = type || 'square';
    osc.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol || 0.06, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g);
    g.connect(ctx.destination);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  }

  function countdownBeep(final) {
    if (!ensure()) return;
    beep(final ? 880 : 440, final ? 0.34 : 0.16, 0, 'square', 0.07);
  }

  function lapChime() {
    beep(660, 0.1, 0, 'triangle', 0.07);
    beep(990, 0.16, 0.09, 'triangle', 0.07);
  }

  function finishJingle() {
    const notes = [523, 659, 784, 1046, 784, 1046];
    notes.forEach((f, i) => beep(f, 0.22, i * 0.13, 'triangle', 0.08));
  }

  function thud() {
    beep(72, 0.14, 0, 'sine', 0.16);
  }

  // Called every frame: pitch and skid follow the player's car.
  function update(playerCar, racing) {
    if (!ctx) return;
    const target = muted || !racing ? 0 : 0.05;
    const ratio = Math.min(1, Math.abs(forwardSpeed(playerCar)) / playerCar.type.topSpeed);
    const freq = 55 + ratio * 215;
    engineOscA.frequency.setTargetAtTime(freq, ctx.currentTime, 0.06);
    engineOscB.frequency.setTargetAtTime(freq * 0.5 + 3, ctx.currentTime, 0.06);
    engineGain.gain.setTargetAtTime(target, ctx.currentTime, 0.09);
    const skid = muted || !playerCar.drifting ? 0 : 0.075;
    skidGain.gain.setTargetAtTime(skid, ctx.currentTime, 0.05);
  }

  function toggleMute() {
    muted = !muted;
    if (ctx && muted) {
      engineGain.gain.value = 0;
      skidGain.gain.value = 0;
    }
    return muted;
  }

  return { ensure, countdownBeep, lapChime, finishJingle, thud, update, toggleMute };
})();
