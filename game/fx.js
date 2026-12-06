/* ============================================================================
   STARLIGHT SALVAGE — visual effects engine (canvas only, no assets).
   Particles, expanding rings, floating score popups, engine exhaust,
   screen shake, shooting stars and screen flashes. Pure drawing helpers:
   this file touches no DOM and loads nothing, so the game stays offline.
   Loaded before game.js; game.js drives it through the global FX object.
   ============================================================================ */
"use strict";

const FX = (() => {
  const particles = [];
  const rings = [];
  const popups = [];
  const streaks = [];           // shooting stars, screen space
  let shakeMag = 0;             // current screen-shake magnitude (px)
  let flashA = 0, flashColor = "255,215,106";
  let exhaustAcc = 0;           // engine-particle spawn accumulator
  let streakTimer = 3.5;        // seconds until the next shooting star
  let clock = 0;                // visual clock for shake noise

  const MAX_PARTICLES = 650;

  function push(p) {
    if (particles.length >= MAX_PARTICLES) particles.shift();
    particles.push(p);
  }

  /* A round burst of glowing motes — pickups, discoveries, docking. */
  function burst(x, y, color, n, speed, size) {
    for (let i = 0; i < (n || 22); i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = (0.25 + Math.random() * 0.95) * (speed || 150);
      push({
        x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
        t: 0, life: 0.55 + Math.random() * 0.75,
        size: (size || 3) * (0.5 + Math.random()), color, drag: 2.2,
      });
    }
  }

  /* Short, fast, thin sparks — mining strikes and hull impacts. */
  function sparks(x, y, color, n, dirAngle) {
    for (let i = 0; i < (n || 14); i++) {
      const a = (dirAngle === undefined ? Math.random() * Math.PI * 2
        : dirAngle + (Math.random() - 0.5) * 1.7);
      const sp = 120 + Math.random() * 260;
      push({
        x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
        t: 0, life: 0.25 + Math.random() * 0.4,
        size: 1.4 + Math.random() * 1.6, color, drag: 3.2, spark: true,
      });
    }
  }

  /* Slow drifting embers — star corona, anomaly wisps, belt dust glow. */
  function embers(x, y, color, n, spread) {
    for (let i = 0; i < (n || 6); i++) {
      push({
        x: x + (Math.random() - 0.5) * (spread || 30),
        y: y + (Math.random() - 0.5) * (spread || 30),
        vx: (Math.random() - 0.5) * 22, vy: -8 - Math.random() * 20,
        t: 0, life: 1.2 + Math.random() * 1.6,
        size: 1.2 + Math.random() * 2.2, color, drag: 0.4,
      });
    }
  }

  /* An expanding shockwave ring — survey pings, relic recovery, pulses. */
  function ring(x, y, color, maxR, width) {
    rings.push({ x, y, r: 6, maxR: maxR || 90, t: 0, life: 0.8, color, width: width || 2.5 });
  }

  /* Floating score text that rises and fades — "+150", "+5 H3", "CHARTED". */
  function popup(x, y, text, color, size) {
    popups.push({ x, y, text, color: color || "#ffe9a8", size: size || 16, t: 0, life: 1.5 });
    if (popups.length > 14) popups.shift();
  }

  /* Engine exhaust: called every frame while the ship thrusts. Spawns a
     tapering plume behind the nozzle plus occasional bright core motes. */
  function engine(x, y, angle, dt, power) {
    exhaustAcc += dt * (power || 1);
    const back = angle + Math.PI;
    while (exhaustAcc > 0.016) {
      exhaustAcc -= 0.016;
      const spread = (Math.random() - 0.5) * 0.55;
      const sp = 90 + Math.random() * 130;
      const hot = Math.random() < 0.3;
      push({
        x: x + Math.cos(back) * 13, y: y + Math.sin(back) * 13,
        vx: Math.cos(back + spread) * sp, vy: Math.sin(back + spread) * sp,
        t: 0, life: 0.35 + Math.random() * 0.5,
        size: hot ? 2.2 : 3.4 + Math.random() * 2.6,
        color: hot ? "#bdf3ff" : (Math.random() < 0.5 ? "#57c8ff" : "#ffb347"),
        drag: 1.6,
      });
    }
  }

  /* Screen shake: impacts and flare burns add energy; it decays smoothly. */
  function addShake(m) { shakeMag = Math.min(16, shakeMag + m); }
  function shakeOffset() {
    if (shakeMag < 0.15) return { x: 0, y: 0 };
    const s = shakeMag;
    return {
      x: Math.sin(clock * 71.3) * s * 0.7 + Math.sin(clock * 131.7) * s * 0.3,
      y: Math.cos(clock * 83.9) * s * 0.7 + Math.cos(clock * 149.3) * s * 0.3,
    };
  }

  /* A soft full-screen flash — gold for discoveries, red for damage. */
  function flash(color, strength) { flashColor = color; flashA = Math.max(flashA, strength || 0.22); }

  /* Star tint by a 0..1 roll: mostly white-blue, some gold, rare rose. */
  function starColor(roll) {
    if (roll < 0.55) return "#dbeaff";
    if (roll < 0.78) return "#9fd0ff";
    if (roll < 0.93) return "#ffe9b0";
    return "#ffc4d6";
  }

  function update(dt, viewW, viewH) {
    clock += dt;
    shakeMag *= Math.pow(0.0018, dt); // fast, smooth decay
    if (shakeMag < 0.05) shakeMag = 0;
    flashA = Math.max(0, flashA - dt * 0.55);

    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.t += dt;
      if (p.t >= p.life) { particles.splice(i, 1); continue; }
      const d = Math.pow(0.12, dt * (p.drag || 1));
      p.vx *= d; p.vy *= d;
      p.x += p.vx * dt; p.y += p.vy * dt;
    }
    for (let i = rings.length - 1; i >= 0; i--) {
      const r = rings[i];
      r.t += dt;
      r.r += (r.maxR - r.r) * Math.min(1, dt * 5.2);
      if (r.t >= r.life) rings.splice(i, 1);
    }
    for (let i = popups.length - 1; i >= 0; i--) {
      const p = popups[i];
      p.t += dt; p.y -= 34 * dt;
      if (p.t >= p.life) popups.splice(i, 1);
    }
    // shooting stars drift across the screen every few seconds
    streakTimer -= dt;
    if (streakTimer <= 0 && viewW > 0) {
      streakTimer = 4 + Math.random() * 6;
      const fromLeft = Math.random() < 0.5;
      streaks.push({
        x: fromLeft ? -40 : viewW + 40, y: Math.random() * viewH * 0.45,
        vx: (fromLeft ? 1 : -1) * (520 + Math.random() * 260),
        vy: 150 + Math.random() * 120, t: 0, life: 1.1,
      });
    }
    for (let i = streaks.length - 1; i >= 0; i--) {
      const s = streaks[i];
      s.t += dt; s.x += s.vx * dt; s.y += s.vy * dt;
      if (s.t >= s.life) streaks.splice(i, 1);
    }
  }

  /* Draw particles, rings and popups in world space (camera already applied). */
  function drawWorld(ctx) {
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    for (const p of particles) {
      const k = 1 - p.t / p.life;
      ctx.globalAlpha = Math.max(0, k) * 0.95;
      ctx.fillStyle = p.color;
      if (p.spark) {
        ctx.strokeStyle = p.color; ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.x - p.vx * 0.03, p.y - p.vy * 0.03);
        ctx.stroke();
      } else {
        ctx.beginPath(); ctx.arc(p.x, p.y, p.size * (0.4 + 0.6 * k), 0, 7); ctx.fill();
      }
    }
    for (const r of rings) {
      const k = 1 - r.t / r.life;
      ctx.globalAlpha = Math.max(0, k) * 0.85;
      ctx.strokeStyle = r.color; ctx.lineWidth = r.width;
      ctx.beginPath(); ctx.arc(r.x, r.y, r.r, 0, 7); ctx.stroke();
      ctx.globalAlpha = Math.max(0, k) * 0.3;
      ctx.beginPath(); ctx.arc(r.x, r.y, r.r * 0.72, 0, 7); ctx.stroke();
    }
    ctx.restore();
    // popups stay readable: normal blending, dark halo behind the text
    ctx.save();
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    for (const p of popups) {
      const k = 1 - p.t / p.life;
      const pop = p.t < 0.14 ? 0.7 + (p.t / 0.14) * 0.3 : 1;
      ctx.globalAlpha = Math.min(1, k * 1.6);
      ctx.font = "800 " + Math.round(p.size * pop) + "px 'Segoe UI', sans-serif";
      ctx.fillStyle = "rgba(2,6,18,0.65)";
      ctx.fillText(p.text, p.x + 1.5, p.y + 1.5);
      ctx.fillStyle = p.color;
      ctx.fillText(p.text, p.x, p.y);
    }
    ctx.restore();
    ctx.globalAlpha = 1;
  }

  /* Screen-space layer: shooting stars and the discovery/damage flash. */
  function drawScreen(ctx, viewW, viewH) {
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    for (const s of streaks) {
      const k = Math.sin((s.t / s.life) * Math.PI);
      const tail = 90;
      const g = ctx.createLinearGradient(s.x, s.y, s.x - Math.sign(s.vx) * tail, s.y - tail * 0.32);
      g.addColorStop(0, "rgba(220,240,255," + (0.85 * k) + ")");
      g.addColorStop(1, "rgba(220,240,255,0)");
      ctx.strokeStyle = g; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(s.x, s.y);
      ctx.lineTo(s.x - Math.sign(s.vx) * tail, s.y - tail * 0.32); ctx.stroke();
      ctx.fillStyle = "rgba(255,255,255," + (0.9 * k) + ")";
      ctx.beginPath(); ctx.arc(s.x, s.y, 1.8, 0, 7); ctx.fill();
    }
    ctx.restore();
    if (flashA > 0.003) {
      ctx.fillStyle = "rgba(" + flashColor + "," + flashA.toFixed(3) + ")";
      ctx.fillRect(0, 0, viewW, viewH);
    }
  }

  function counts() { return { particles: particles.length, rings: rings.length, popups: popups.length }; }
  function reset() {
    particles.length = 0; rings.length = 0; popups.length = 0; streaks.length = 0;
    shakeMag = 0; flashA = 0; exhaustAcc = 0;
  }

  return { burst, sparks, embers, ring, popup, engine, addShake, shakeOffset,
           flash, starColor, update, drawWorld, drawScreen, counts, reset };
})();
