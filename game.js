(() => {
  "use strict";

  // Logical game resolution (16:9)
  const LOGICAL_WIDTH = 960;
  const LOGICAL_HEIGHT = 540;
  const STORAGE_KEY = "obsidian_manometer_best";

  // Gauge geometry
  const DIAL_CENTER_X = LOGICAL_WIDTH / 2;
  const DIAL_CENTER_Y = LOGICAL_HEIGHT / 2 + 12;
  const DIAL_RADIUS = 178;
  const START_ANGLE = Math.PI * 0.78;
  const END_ANGLE = Math.PI * 2.22;
  const ANGLE_SPAN = END_ANGLE - START_ANGLE;

  const canvas = document.getElementById("gameCanvas");
  const ctx = canvas.getContext("2d");

  const ui = {
    score: document.getElementById("scoreValue"),
    best: document.getElementById("bestValue"),
    combo: document.getElementById("comboValue"),
    pauseBtn: document.getElementById("pauseBtn"),
    statusText: document.getElementById("statusText"),
    overlay: document.getElementById("overlay"),
    overlayEyebrow: document.getElementById("overlayEyebrow"),
    overlayTitle: document.getElementById("overlayTitle"),
    overlayDesc: document.getElementById("overlayDesc"),
    actionBtn: document.getElementById("actionBtn"),
  };

  // Game state
  const state = {
    mode: "title", // "title" | "playing" | "paused" | "gameover"
    pressure: 48, // 0..100
    needleVelocity: 0,
    targetCenter: 52,
    targetWidth: 20,
    targetDriftTimer: 0,
    targetGoal: 52,
    seals: 3,
    maxSeals: 3,
    invulnTimer: 0,
    score: 0,
    best: loadBestScore(),
    combo: 1,
    comboCharge: 0,
    elapsed: 0,
    surgeTimer: 4.5,
    surgeActive: 0,
    surgeStrength: 0,
    venting: false,
    shake: 0,
    particles: [],
  };

  let lastTimestamp = 0;

  function loadBestScore() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      return raw ? Math.max(0, parseInt(raw, 10) || 0) : 0;
    } catch {
      return 0;
    }
  }

  function saveBestScore(value) {
    try {
      localStorage.setItem(STORAGE_KEY, String(value));
    } catch {
      // Ignore storage errors in restricted contexts
    }
  }

  function setupCanvasResolution() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = LOGICAL_WIDTH * dpr;
    canvas.height = LOGICAL_HEIGHT * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function setOverlay(visible, eyebrow, title, desc, buttonText) {
    ui.overlay.classList.toggle("visible", visible);
    if (eyebrow) ui.overlayEyebrow.textContent = eyebrow;
    if (title) ui.overlayTitle.textContent = title;
    if (desc) ui.overlayDesc.textContent = desc;
    if (buttonText) ui.actionBtn.textContent = buttonText;
  }

  function syncHUD() {
    ui.score.textContent = Math.floor(state.score).toLocaleString();
    ui.best.textContent = Math.floor(state.best).toLocaleString();
    ui.combo.textContent = `x${state.combo}`;
    ui.pauseBtn.disabled = state.mode !== "playing" && state.mode !== "paused";
    ui.pauseBtn.textContent = state.mode === "paused" ? "Resume" : "Pause";
  }

  function resetGame() {
    state.mode = "playing";
    state.pressure = 50;
    state.needleVelocity = 0;
    state.targetCenter = 54;
    state.targetGoal = 54;
    state.targetWidth = 22;
    state.targetDriftTimer = 1.6;
    state.seals = state.maxSeals;
    state.invulnTimer = 0.8;
    state.score = 0;
    state.combo = 1;
    state.comboCharge = 0;
    state.elapsed = 0;
    state.surgeTimer = 4.0;
    state.surgeActive = 0;
    state.surgeStrength = 0;
    state.venting = false;
    state.shake = 0;
    state.particles = [];

    setOverlay(false);
    ui.statusText.textContent = "Calibrating";
    syncHUD();
  }

  function togglePause() {
    if (state.mode === "playing") {
      state.mode = "paused";
      state.venting = false;
      ui.statusText.textContent = "Paused";
      setOverlay(
        true,
        "Chamber Held",
        "Paused",
        "Pressure dynamics are frozen. Resume when ready to continue balancing.",
        "Resume"
      );
      syncHUD();
    } else if (state.mode === "paused") {
      state.mode = "playing";
      ui.statusText.textContent = "Calibrating";
      setOverlay(false);
      syncHUD();
    }
  }

  function triggerGameOver() {
    state.mode = "gameover";
    state.venting = false;
    if (Math.floor(state.score) > state.best) {
      state.best = Math.floor(state.score);
      saveBestScore(state.best);
    }
    ui.statusText.textContent = "Seal Ruptured";
    setOverlay(
      true,
      "Containment Failed",
      "Manometer Ruptured",
      `Final score: ${Math.floor(state.score).toLocaleString()} — Best: ${Math.floor(
        state.best
      ).toLocaleString()}.`,
      "Restart Calibration"
    );
    syncHUD();
  }

  // Particle helpers
  function spawnSteamParticle() {
    const angle = -Math.PI / 2 + (Math.random() - 0.5) * 0.55;
    const speed = 100 + Math.random() * 140;
    state.particles.push({
      kind: "steam",
      x: DIAL_CENTER_X + (Math.random() - 0.5) * 16,
      y: DIAL_CENTER_Y - DIAL_RADIUS - 14,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      radius: 4 + Math.random() * 6,
      life: 0,
      maxLife: 0.45 + Math.random() * 0.35,
    });
  }

  function spawnEmberParticle(fromLeft) {
    const x = fromLeft ? 0 : LOGICAL_WIDTH;
    const y = DIAL_CENTER_Y + (Math.random() - 0.5) * 90;
    const vx = (fromLeft ? 1 : -1) * (140 + Math.random() * 160);
    const vy = (Math.random() - 0.5) * 60 - 20;
    state.particles.push({
      kind: "ember",
      x,
      y,
      vx,
      vy,
      radius: 2.5 + Math.random() * 3,
      life: 0,
      maxLife: 0.65 + Math.random() * 0.55,
    });
  }

  function updateParticles(dt) {
    for (let i = state.particles.length - 1; i >= 0; i--) {
      const p = state.particles[i];
      p.life += dt;
      if (p.life >= p.maxLife) {
        state.particles.splice(i, 1);
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      if (p.kind === "steam") {
        p.vx *= 0.96;
        p.vy *= 0.96;
        p.radius += 14 * dt;
      } else {
        p.vy += 40 * dt;
      }
    }
  }

  function updateGame(dt) {
    if (state.mode !== "playing") {
      updateParticles(dt);
      return;
    }

    state.elapsed += dt;
    if (state.invulnTimer > 0) state.invulnTimer -= dt;
    if (state.shake > 0) state.shake = Math.max(0, state.shake - dt * 28);

    // Difficulty ramps gently over time
    const difficulty = Math.min(1, state.elapsed / 90);
    state.targetWidth = 22 - difficulty * 7.5;

    // Move target sweet spot smoothly
    state.targetDriftTimer -= dt;
    if (state.targetDriftTimer <= 0) {
      state.targetDriftTimer = 1.8 - difficulty * 0.6 + Math.random() * 1.4;
      state.targetGoal = 20 + Math.random() * 60;
    }
    state.targetCenter += (state.targetGoal - state.targetCenter) * Math.min(1, dt * (1.2 + difficulty * 0.8));

    // Magma surge events
    if (state.surgeActive > 0) {
      state.surgeActive -= dt;
      if (Math.random() < 0.55) {
        spawnEmberParticle(Math.random() < 0.5);
      }
    } else {
      state.surgeTimer -= dt;
      if (state.surgeTimer <= 0) {
        state.surgeActive = 1.8 + Math.random() * 1.2;
        state.surgeStrength = (20 + difficulty * 18) * (Math.random() < 0.72 ? 1 : -0.65);
        state.surgeTimer = Math.max(2.6, 5.2 - difficulty * 2.0) + Math.random() * 1.5;
        state.shake = 4.5;
      }
    }

    // Pressure dynamics
    const baseRise = 20 + difficulty * 11;
    const ventForce = state.venting ? -56 : 0;
    const surgeForce = state.surgeActive > 0 ? state.surgeStrength : 0;
    const tremor = Math.sin(state.elapsed * 9.5) * (1.8 + difficulty * 2.4);
    const targetVel = baseRise + ventForce + surgeForce + tremor;

    state.needleVelocity += (targetVel - state.needleVelocity) * Math.min(1, dt * 6.5);
    state.pressure += state.needleVelocity * dt;

    if (state.venting && Math.random() < 0.75) {
      spawnSteamParticle();
    }

    // Check safe zone
    const halfWidth = state.targetWidth / 2;
    const inZone = Math.abs(state.pressure - state.targetCenter) <= halfWidth;

    if (inZone) {
      state.comboCharge += dt;
      if (state.comboCharge >= 2.2) {
        state.comboCharge = 0;
        state.combo = Math.min(8, state.combo + 1);
      }
      state.score += dt * 15 * state.combo;
      ui.statusText.textContent = state.surgeActive > 0 ? "Surge Balanced!" : "Sweet Spot";
    } else {
      state.comboCharge = Math.max(0, state.comboCharge - dt * 1.6);
      if (state.combo > 1 && state.comboCharge === 0) {
        state.combo -= 1;
      }
      ui.statusText.textContent = state.surgeActive > 0 ? "Magma Surge!" : "Adjust Valve";
    }

    // Boundary checks (Overpressure / Implosion)
    if (state.pressure >= 100 || state.pressure <= 0) {
      state.pressure = Math.max(0, Math.min(100, state.pressure));
      if (state.invulnTimer <= 0) {
        state.seals -= 1;
        state.combo = 1;
        state.comboCharge = 0;
        state.invulnTimer = 1.4;
        state.shake = 12;

        // Rebound toward center
        state.pressure = state.pressure >= 100 ? 78 : 22;
        state.needleVelocity = state.pressure >= 50 ? -24 : 24;

        if (state.seals <= 0) {
          triggerGameOver();
          return;
        }
      }
    }

    if (Math.floor(state.score) > state.best) {
      state.best = Math.floor(state.score);
    }

    updateParticles(dt);
    syncHUD();
  }

  function pressureToAngle(value) {
    return START_ANGLE + (Math.max(0, Math.min(100, value)) / 100) * ANGLE_SPAN;
  }

  // Rendering
  function drawBackground() {
    const grad = ctx.createRadialGradient(
      DIAL_CENTER_X,
      DIAL_CENTER_Y - 20,
      40,
      DIAL_CENTER_X,
      DIAL_CENTER_Y,
      560
    );
    grad.addColorStop(0, "#232634");
    grad.addColorStop(0.55, "#12141c");
    grad.addColorStop(1, "#090a0f");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT);

    // Subtle riveted steel grid lines
    ctx.strokeStyle = "rgba(255, 255, 255, 0.03)";
    ctx.lineWidth = 1;
    for (let x = 60; x < LOGICAL_WIDTH; x += 60) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, LOGICAL_HEIGHT);
      ctx.stroke();
    }
    for (let y = 60; y < LOGICAL_HEIGHT; y += 60) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(LOGICAL_WIDTH, y);
      ctx.stroke();
    }
  }

  function drawConduits() {
    const pipeY = DIAL_CENTER_Y;
    const pipeH = 38;
    const glowStrength = state.surgeActive > 0 ? 0.65 + Math.sin(state.elapsed * 22) * 0.25 : 0.18;

    // Left & right pipes
    const drawPipe = (x1, x2) => {
      const grad = ctx.createLinearGradient(0, pipeY - pipeH / 2, 0, pipeY + pipeH / 2);
      grad.addColorStop(0, "#2c2f3d");
      grad.addColorStop(0.5, "#171922");
      grad.addColorStop(1, "#0e1016");
      ctx.fillStyle = grad;
      ctx.fillRect(x1, pipeY - pipeH / 2, x2 - x1, pipeH);

      ctx.strokeStyle = `rgba(255, 106, 43, ${glowStrength})`;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(x1, pipeY);
      ctx.lineTo(x2, pipeY);
      ctx.stroke();

      ctx.strokeStyle = "#484e63";
      ctx.lineWidth = 2;
      ctx.strokeRect(x1, pipeY - pipeH / 2, x2 - x1, pipeH);
    };

    drawPipe(0, DIAL_CENTER_X - DIAL_RADIUS + 6);
    drawPipe(DIAL_CENTER_X + DIAL_RADIUS - 6, LOGICAL_WIDTH);

    // Top relief valve chimney
    const vx = DIAL_CENTER_X;
    const vy = DIAL_CENTER_Y - DIAL_RADIUS - 26;
    ctx.fillStyle = state.venting ? "#3a4052" : "#252936";
    ctx.fillRect(vx - 26, vy, 52, 34);
    ctx.strokeStyle = state.venting ? "#f0ca82" : "#7b6540";
    ctx.lineWidth = 3;
    ctx.strokeRect(vx - 26, vy, 52, 34);
  }

  function drawDial() {
    const cx = DIAL_CENTER_X;
    const cy = DIAL_CENTER_Y;

    // Outer brass bezel shadow
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, DIAL_RADIUS + 20, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(0, 0, 0, 0.55)";
    ctx.shadowColor = "rgba(0, 0, 0, 0.8)";
    ctx.shadowBlur = 32;
    ctx.fill();
    ctx.restore();

    // Brushed brass bezel
    const bezelGrad = ctx.createLinearGradient(cx - DIAL_RADIUS, cy - DIAL_RADIUS, cx + DIAL_RADIUS, cy + DIAL_RADIUS);
    bezelGrad.addColorStop(0, "#f0ca82");
    bezelGrad.addColorStop(0.35, "#9c7232");
    bezelGrad.addColorStop(0.7, "#d4a459");
    bezelGrad.addColorStop(1, "#5c4119");
    ctx.beginPath();
    ctx.arc(cx, cy, DIAL_RADIUS + 18, 0, Math.PI * 2);
    ctx.fillStyle = bezelGrad;
    ctx.fill();

    // Obsidian face
    const faceGrad = ctx.createRadialGradient(cx, cy - 36, 18, cx, cy, DIAL_RADIUS);
    faceGrad.addColorStop(0, "#242838");
    faceGrad.addColorStop(0.7, "#11131a");
    faceGrad.addColorStop(1, "#090a0e");
    ctx.beginPath();
    ctx.arc(cx, cy, DIAL_RADIUS, 0, Math.PI * 2);
    ctx.fillStyle = faceGrad;
    ctx.fill();

    // Danger red end arcs
    ctx.lineWidth = 14;
    ctx.lineCap = "round";
    ctx.strokeStyle = "rgba(232, 72, 85, 0.65)";
    ctx.beginPath();
    ctx.arc(cx, cy, DIAL_RADIUS - 26, pressureToAngle(0), pressureToAngle(12));
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(cx, cy, DIAL_RADIUS - 26, pressureToAngle(88), pressureToAngle(100));
    ctx.stroke();

    // Neutral track
    ctx.strokeStyle = "rgba(255, 255, 255, 0.1)";
    ctx.beginPath();
    ctx.arc(cx, cy, DIAL_RADIUS - 26, pressureToAngle(12), pressureToAngle(88));
    ctx.stroke();

    // Glowing emerald target sweet spot
    const low = Math.max(0, state.targetCenter - state.targetWidth / 2);
    const high = Math.min(100, state.targetCenter + state.targetWidth / 2);
    ctx.save();
    ctx.strokeStyle = "#39d98a";
    ctx.lineWidth = 16;
    ctx.shadowColor = "rgba(57, 217, 138, 0.75)";
    ctx.shadowBlur = 16;
    ctx.beginPath();
    ctx.arc(cx, cy, DIAL_RADIUS - 26, pressureToAngle(low), pressureToAngle(high));
    ctx.stroke();
    ctx.restore();

    // Tick marks
    for (let i = 0; i <= 20; i++) {
      const value = i * 5;
      const angle = pressureToAngle(value);
      const isMajor = i % 2 === 0;
      const inner = DIAL_RADIUS - (isMajor ? 52 : 44);
      const outer = DIAL_RADIUS - 38;
      ctx.strokeStyle = isMajor ? "rgba(240, 202, 130, 0.85)" : "rgba(255, 255, 255, 0.28)";
      ctx.lineWidth = isMajor ? 2.5 : 1.5;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(angle) * inner, cy + Math.sin(angle) * inner);
      ctx.lineTo(cx + Math.cos(angle) * outer, cy + Math.sin(angle) * outer);
      ctx.stroke();
    }

    // Center digital readout
    ctx.fillStyle = "rgba(238, 240, 244, 0.9)";
    ctx.font = "700 32px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(`${Math.round(state.pressure)}`, cx, cy + 64);

    ctx.fillStyle = "rgba(147, 153, 170, 0.85)";
    ctx.font = "600 11px Segoe UI, system-ui, sans-serif";
    ctx.fillText("BAR", cx, cy + 88);

    // Needle
    const needleAngle = pressureToAngle(state.pressure);
    const inZone = state.pressure >= low && state.pressure <= high;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(needleAngle);

    ctx.fillStyle = inZone ? "#39d98a" : state.pressure > 85 || state.pressure < 15 ? "#e84855" : "#ff8b4a";
    ctx.shadowColor = ctx.fillStyle;
    ctx.shadowBlur = 12;
    ctx.beginPath();
    ctx.moveTo(-26, -5);
    ctx.lineTo(DIAL_RADIUS - 28, -1.8);
    ctx.lineTo(DIAL_RADIUS - 28, 1.8);
    ctx.lineTo(-26, 5);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // Brass center cap
    const capGrad = ctx.createRadialGradient(cx - 5, cy - 5, 2, cx, cy, 20);
    capGrad.addColorStop(0, "#f5d79b");
    capGrad.addColorStop(1, "#7d5721");
    ctx.beginPath();
    ctx.arc(cx, cy, 18, 0, Math.PI * 2);
    ctx.fillStyle = capGrad;
    ctx.fill();
    ctx.strokeStyle = "#18120a";
    ctx.lineWidth = 2;
    ctx.stroke();

    // Subtle glass glare arc
    ctx.strokeStyle = "rgba(255, 255, 255, 0.09)";
    ctx.lineWidth = 10;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.arc(cx, cy, DIAL_RADIUS - 10, Math.PI * 1.12, Math.PI * 1.48);
    ctx.stroke();
  }

  function drawSeals() {
    const startX = DIAL_CENTER_X - 44;
    const y = 44;
    ctx.font = "600 11px Segoe UI, system-ui, sans-serif";
    ctx.fillStyle = "rgba(147, 153, 170, 0.9)";
    ctx.textAlign = "center";
    ctx.fillText("SEALS", DIAL_CENTER_X, y - 16);

    for (let i = 0; i < state.maxSeals; i++) {
      const x = startX + i * 44;
      const intact = i < state.seals;
      ctx.beginPath();
      ctx.arc(x, y, 10, 0, Math.PI * 2);
      if (intact) {
        ctx.fillStyle = "#39d98a";
        ctx.shadowColor = "rgba(57, 217, 138, 0.65)";
        ctx.shadowBlur = 10;
      } else {
        ctx.fillStyle = "#262936";
        ctx.shadowBlur = 0;
      }
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.strokeStyle = intact ? "#e6fff3" : "#3f4558";
      ctx.lineWidth = 2;
      ctx.stroke();
    }
  }

  function drawParticles() {
    for (const p of state.particles) {
      const alpha = Math.max(0, 1 - p.life / p.maxLife);
      if (p.kind === "steam") {
        ctx.fillStyle = `rgba(220, 232, 245, ${alpha * 0.42})`;
      } else {
        ctx.fillStyle = `rgba(255, 138, 56, ${alpha * 0.9})`;
      }
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function render() {
    ctx.save();
    if (state.shake > 0) {
      const sx = (Math.random() - 0.5) * state.shake;
      const sy = (Math.random() - 0.5) * state.shake;
      ctx.translate(sx, sy);
    }

    drawBackground();
    drawConduits();
    drawParticles();
    drawDial();
    drawSeals();

    if (state.invulnTimer > 0 && state.mode === "playing") {
      ctx.fillStyle = `rgba(232, 72, 85, ${Math.min(0.22, state.invulnTimer * 0.16)})`;
      ctx.fillRect(0, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT);
    }

    ctx.restore();
  }

  function loop(timestamp) {
    if (!lastTimestamp) lastTimestamp = timestamp;
    const dt = Math.min(0.05, (timestamp - lastTimestamp) / 1000);
    lastTimestamp = timestamp;

    updateGame(dt);
    render();
    requestAnimationFrame(loop);
  }

  // Input listeners
  function setVenting(active) {
    if (state.mode === "playing") {
      state.venting = active;
    }
  }

  window.addEventListener("keydown", (event) => {
    if (event.code === "Space" || event.code === "ArrowUp" || event.code === "KeyW") {
      event.preventDefault();
      if (state.mode === "title" || state.mode === "gameover") {
        resetGame();
      } else {
        setVenting(true);
      }
    } else if (event.code === "KeyP" && (state.mode === "playing" || state.mode === "paused")) {
      togglePause();
    } else if (event.code === "KeyR" && (state.mode === "playing" || state.mode === "paused" || state.mode === "gameover")) {
      resetGame();
    }
  });

  window.addEventListener("keyup", (event) => {
    if (event.code === "Space" || event.code === "ArrowUp" || event.code === "KeyW") {
      setVenting(false);
    }
  });

  canvas.addEventListener("pointerdown", () => {
    setVenting(true);
  });

  window.addEventListener("pointerup", () => {
    setVenting(false);
  });

  window.addEventListener("blur", () => {
    state.venting = false;
  });

  ui.actionBtn.addEventListener("click", () => {
    if (state.mode === "paused") {
      togglePause();
    } else {
      resetGame();
    }
  });

  ui.pauseBtn.addEventListener("click", togglePause);

  // Boot
  setupCanvasResolution();
  syncHUD();
  requestAnimationFrame(loop);
})();
