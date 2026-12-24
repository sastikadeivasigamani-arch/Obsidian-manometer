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
    health: document.getElementById("healthValue"),
    pressureMeterFill: document.getElementById("pressureMeterFill"),
    timer: document.getElementById("timerValue"),
    level: document.getElementById("levelValue"),
    bridges: document.getElementById("bridgesValue"),
    pauseBtn: document.getElementById("pauseBtn"),
    statusText: document.getElementById("statusText"),
    overlay: document.getElementById("overlay"),
    menuView: document.getElementById("menuView"),
    instructionsView: document.getElementById("instructionsView"),
    statusView: document.getElementById("statusView"),
    overlayEyebrow: document.getElementById("overlayEyebrow"),
    statusTitle: document.getElementById("statusTitle"),
    overlayDesc: document.getElementById("overlayDesc"),
    playBtn: document.getElementById("playBtn"),
    instructionsBtn: document.getElementById("instructionsBtn"),
    exitBtn: document.getElementById("exitBtn"),
    instructionsPlayBtn: document.getElementById("instructionsPlayBtn"),
    backToMenuBtn: document.getElementById("backToMenuBtn"),
    actionBtn: document.getElementById("actionBtn"),
    statusMenuBtn: document.getElementById("statusMenuBtn"),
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
    // Vitric-edge U-tube manometer (left & right liquid columns, 0..100)
    manometer: {
      left: 50,
      right: 50,
      leftVel: 0,
      rightVel: 0,
      ventLeft: false,
      ventRight: false,
      eqHold: 0,
      eqFeedback: 0,
      isEqualized: false,
      isDanger: false,
    },
    blocks: [
      { id: 1, x: 140, y: 318, size: 32, polarity: 1 },  // Positive (+) Red
      { id: 2, x: 196, y: 318, size: 32, polarity: -1 }, // Negative (−) Blue
      { id: 3, x: LOGICAL_WIDTH - 196, y: 318, size: 32, polarity: 1 },
      { id: 4, x: LOGICAL_WIDTH - 140, y: 318, size: 32, polarity: -1 },
    ],
    carriedBlock: null,
    bridges: [],
    lastSoundTime: 0,
    // Linked industrial pressure tanks with independent pressure values
    tanks: [
      { id: "left", x: 86, y: 155, w: 86, h: 290, pressure: 46, riseRate: 3.4 },
      { id: "right", x: LOGICAL_WIDTH - 172, y: 155, w: 86, h: 290, pressure: 52, riseRate: 4.1 },
    ],
    blowout: {
      active: false,
      tankIndex: -1,
      countdown: 0,
      exploding: false,
      explodeTimer: 0,
      x: DIAL_CENTER_X,
      y: DIAL_CENTER_Y,
    },
    player: {
      x: DIAL_CENTER_X,
      y: DIAL_CENTER_Y + DIAL_RADIUS + 4,
      vx: 0,
      vy: 0,
      radius: 18,
      speed: 250,
      facing: 1, // 1 = right, -1 = left
      walkCycle: 0,
      moving: false,
    },
  };

  // Track held movement keys
  const keys = {
    left: false,
    right: false,
    up: false,
    down: false,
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

  function showView(view) {
    ui.menuView.classList.toggle("hidden", view !== "menu");
    ui.instructionsView.classList.toggle("hidden", view !== "instructions");
    ui.statusView.classList.toggle("hidden", view !== "status");
    ui.overlay.classList.toggle("visible", view !== "none");
  }

  function showMainMenu() {
    state.mode = "title";
    state.venting = false;
    ui.statusText.textContent = "Ready";
    showView("menu");
    syncHUD();
  }

  function setStatusOverlay(eyebrow, title, desc, buttonText) {
    ui.overlayEyebrow.textContent = eyebrow;
    ui.statusTitle.textContent = title;
    ui.overlayDesc.textContent = desc;
    ui.actionBtn.textContent = buttonText;
    showView("status");
  }

  function syncHUD() {
    ui.score.textContent = Math.floor(state.score).toLocaleString();
    ui.best.textContent = Math.floor(state.best).toLocaleString();
    ui.combo.textContent = `x${state.combo}`;

    // Health pips (seals)
    if (ui.health) {
      const filled = "●".repeat(Math.max(0, state.seals));
      const empty = "○".repeat(Math.max(0, state.maxSeals - state.seals));
      ui.health.textContent = filled + empty;
      ui.health.style.color = state.seals === 1 ? "#ff5c62" : state.seals === 2 ? "#ffae36" : "#39d98a";
    }

    // Pressure meter bar (tracks highest linked tank pressure)
    if (ui.pressureMeterFill) {
      const maxP = Math.max(state.tanks[0].pressure, state.tanks[1].pressure);
      ui.pressureMeterFill.style.width = `${Math.max(0, Math.min(100, maxP))}%`;
      if (maxP >= 82) {
        ui.pressureMeterFill.style.background = "linear-gradient(90deg, #ff7b29, #e84855)";
      } else if (maxP >= 62) {
        ui.pressureMeterFill.style.background = "linear-gradient(90deg, #ffae36, #ff7b29)";
      } else {
        ui.pressureMeterFill.style.background = "linear-gradient(90deg, #39d98a, #5ef0a8)";
      }
    }

    // Elapsed timer MM:SS
    if (ui.timer) {
      const totalSec = Math.floor(state.mode === "title" ? 0 : state.elapsed);
      const mins = String(Math.floor(totalSec / 60)).padStart(2, "0");
      const secs = String(totalSec % 60).padStart(2, "0");
      ui.timer.textContent = `${mins}:${secs}`;
    }

    // Current level (advances every 30s of play)
    if (ui.level) {
      const level = state.mode === "title" ? 1 : 1 + Math.floor(state.elapsed / 30);
      ui.level.textContent = String(level);
    }

    // Active stable bridges count
    if (ui.bridges) {
      ui.bridges.textContent = String(state.bridges.length);
    }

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
    state.manometer.left = 52;
    state.manometer.right = 48;
    state.manometer.leftVel = 0;
    state.manometer.rightVel = 0;
    state.manometer.ventLeft = false;
    state.manometer.ventRight = false;
    state.manometer.eqHold = 0;
    state.manometer.eqFeedback = 0;
    state.manometer.isEqualized = false;
    state.manometer.isDanger = false;
    state.player.x = DIAL_CENTER_X;
    state.player.y = DIAL_CENTER_Y + DIAL_RADIUS + 4;
    state.player.vx = 0;
    state.player.vy = 0;
    state.player.facing = 1;
    state.player.walkCycle = 0;
    state.player.moving = false;
    state.carriedBlock = null;
    state.bridges = [];
    state.tanks[0].pressure = 46;
    state.tanks[1].pressure = 52;
    state.blowout.active = false;
    state.blowout.tankIndex = -1;
    state.blowout.countdown = 0;
    state.blowout.exploding = false;
    state.blowout.explodeTimer = 0;
    state.blocks = [
      { id: 1, x: 140, y: 318, size: 32, polarity: 1 },
      { id: 2, x: 196, y: 318, size: 32, polarity: -1 },
      { id: 3, x: LOGICAL_WIDTH - 196, y: 318, size: 32, polarity: 1 },
      { id: 4, x: LOGICAL_WIDTH - 140, y: 318, size: 32, polarity: -1 },
    ];

    showView("none");
    ui.statusText.textContent = "Calibrating";
    syncHUD();
  }

  function togglePause() {
    if (state.mode === "playing") {
      state.mode = "paused";
      state.venting = false;
      ui.statusText.textContent = "Paused";
      setStatusOverlay(
        "Chamber Held",
        "Paused",
        "Pressure dynamics are frozen. Resume when ready to continue balancing.",
        "Resume"
      );
      syncHUD();
    } else if (state.mode === "paused") {
      state.mode = "playing";
      ui.statusText.textContent = "Calibrating";
      showView("none");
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
    setStatusOverlay(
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

  function resolveCircleRect(p, r) {
    const closestX = Math.max(r.x, Math.min(p.x, r.x + r.w));
    const closestY = Math.max(r.y, Math.min(p.y, r.y + r.h));
    const dx = p.x - closestX;
    const dy = p.y - closestY;
    const distSq = dx * dx + dy * dy;
    const rad = p.radius;

    if (distSq < rad * rad) {
      if (distSq > 0.0001) {
        const dist = Math.sqrt(distSq);
        const overlap = rad - dist;
        p.x += (dx / dist) * overlap;
        p.y += (dy / dist) * overlap;
      } else {
        // Fallback push along shallowest axis if center is inside rect
        const left = p.x - r.x;
        const right = r.x + r.w - p.x;
        const top = p.y - r.y;
        const bottom = r.y + r.h - p.y;
        const minPen = Math.min(left, right, top, bottom);
        if (minPen === left) p.x = r.x - rad;
        else if (minPen === right) p.x = r.x + r.w + rad;
        else if (minPen === top) p.y = r.y - rad;
        else p.y = r.y + r.h + rad;
      }
    }
  }

  function getSolidObstacles() {
    const obstacles = [
      // Main flanking pressure tanks
      { x: state.tanks[0].x, y: state.tanks[0].y, w: state.tanks[0].w, h: state.tanks[0].h },
      { x: state.tanks[1].x, y: state.tanks[1].y, w: state.tanks[1].w, h: state.tanks[1].h },
      // Auxiliary outer tanks
      { x: 26, y: 250, w: 48, h: 178 },
      { x: LOGICAL_WIDTH - 74, y: 250, w: 48, h: 178 },
      // Upper maintenance catwalk decks (solid underside/ledges)
      { x: 32, y: 198, w: 170, h: 12 },
      { x: LOGICAL_WIDTH - 202, y: 198, w: 170, h: 12 },
    ];
    return obstacles;
  }

  function updatePlayer(dt) {
    const p = state.player;
    let dx = 0;
    let dy = 0;
    if (keys.left) dx -= 1;
    if (keys.right) dx += 1;
    if (keys.up) dy -= 1;
    if (keys.down) dy += 1;

    if (dx !== 0 && dy !== 0) {
      const inv = 1 / Math.SQRT2;
      dx *= inv;
      dy *= inv;
    }

    p.vx = dx * p.speed;
    p.vy = dy * p.speed;

    // Move & resolve collisions smoothly along X then Y so player slides cleanly
    p.x += p.vx * dt;
    p.y += p.vy * dt;

    const obstacles = getSolidObstacles();
    for (const obs of obstacles) {
      resolveCircleRect(p, obs);
    }

    // Keep character inside the game boundaries (above the molten lava pool)
    const minX = 34;
    const maxX = LOGICAL_WIDTH - 34;
    const minY = 74;
    const maxY = LOGICAL_HEIGHT - 68;
    p.x = Math.max(minX, Math.min(maxX, p.x));
    p.y = Math.max(minY, Math.min(maxY, p.y));

    p.moving = dx !== 0 || dy !== 0;
    if (dx !== 0) p.facing = dx > 0 ? 1 : -1;
    if (p.moving) {
      p.walkCycle += dt * 11;
    } else {
      p.walkCycle *= 0.85;
    }
  }

  function updateManometer(dt) {
    const m = state.manometer;
    const diff = m.left - m.right; // positive = left higher than right

    // Natural hydrostatic coupling: pressure difference tries to equalize slowly
    const coupling = diff * 0.45;
    // Slight volcanic drift driven by main chamber surge
    const surgeBias = state.surgeActive > 0 ? Math.sin(state.elapsed * 2.3) * 18 : 0;

    // Player interaction: Q vents left arm, E vents right arm
    // Or venting near either arm with Space/Click bleeds that arm faster
    const leftArmX = DIAL_CENTER_X - 232;
    const rightArmX = DIAL_CENTER_X + 232;
    const nearLeft = Math.abs(state.player.x - leftArmX) < 75;
    const nearRight = Math.abs(state.player.x - rightArmX) < 75;

    const bleedLeft = m.ventLeft || (state.venting && nearLeft);
    const bleedRight = m.ventRight || (state.venting && nearRight);

    const targetLeftVel = -coupling + 4.5 + surgeBias + (bleedLeft ? -34 : 0);
    const targetRightVel = coupling + 4.5 - surgeBias + (bleedRight ? -34 : 0);

    m.leftVel += (targetLeftVel - m.leftVel) * Math.min(1, dt * 6);
    m.rightVel += (targetRightVel - m.rightVel) * Math.min(1, dt * 6);

    m.left = Math.max(5, Math.min(98, m.left + m.leftVel * dt));
    m.right = Math.max(5, Math.min(98, m.right + m.rightVel * dt));

    // Equalization & danger feedback
    const absDiff = Math.abs(m.left - m.right);
    m.isEqualized = absDiff <= 6;
    m.isDanger = absDiff >= 28;

    if (m.eqFeedback > 0) {
      m.eqFeedback = Math.max(0, m.eqFeedback - dt);
    }

    if (m.isEqualized) {
      m.eqHold += dt;
      state.score += dt * 10 * state.combo;
      if (m.eqHold >= 1.2) {
        m.eqHold = 0;
        m.eqFeedback = 1.1;
        state.score += 50 * state.combo;
      }
    } else {
      m.eqHold = Math.max(0, m.eqHold - dt * 1.5);
    }

    if (m.isDanger) {
      state.shake = Math.max(state.shake, 2.5);
    }
  }

  function toggleCarryBlock() {
    if (state.mode !== "playing") return;
    if (state.carriedBlock) {
      state.carriedBlock = null;
      return;
    }
    const p = state.player;
    let closest = null;
    let closestDist = 56;
    for (const b of state.blocks) {
      const dist = Math.hypot(b.x - p.x, b.y - p.y);
      if (dist < closestDist) {
        closestDist = dist;
        closest = b;
      }
    }
    if (closest) {
      state.carriedBlock = closest;
    }
  }

  function updateBlocks(dt) {
    const p = state.player;
    if (state.carriedBlock) {
      const b = state.carriedBlock;
      const targetX = p.x + p.facing * 30;
      const targetY = p.y - 4;
      b.x += (targetX - b.x) * Math.min(1, dt * 16);
      b.y += (targetY - b.y) * Math.min(1, dt * 16);
      b.x = Math.max(40, Math.min(LOGICAL_WIDTH - 40, b.x));
      b.y = Math.max(82, Math.min(LOGICAL_HEIGHT - 74, b.y));
      return;
    }

    // Gentle push-on-contact so blocks can also be nudged into position
    for (const b of state.blocks) {
      const dx = b.x - p.x;
      const dy = b.y - p.y;
      const dist = Math.hypot(dx, dy);
      const minDist = p.radius + b.size * 0.52;
      if (dist > 0.001 && dist < minDist) {
        const push = minDist - dist;
        b.x += (dx / dist) * push * 0.9;
        b.y += (dy / dist) * push * 0.9;
        b.x = Math.max(40, Math.min(LOGICAL_WIDTH - 40, b.x));
        b.y = Math.max(82, Math.min(LOGICAL_HEIGHT - 74, b.y));
      }
    }
  }

  // Lightweight Web Audio API feedback (no external files)
  let audioCtx = null;
  function playTone(freq, type, duration, volume = 0.08) {
    try {
      if (!audioCtx) {
        const AudioContextClass = window.AudioContext || window.webkitAudioContext;
        if (!AudioContextClass) return;
        audioCtx = new AudioContextClass();
      }
      if (audioCtx.state === "suspended") audioCtx.resume();
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, audioCtx.currentTime);
      gain.gain.setValueAtTime(volume, audioCtx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + duration);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start();
      osc.stop(audioCtx.currentTime + duration);
    } catch {
      // Ignore audio errors if blocked
    }
  }

  function updateBridges() {
    const newBridges = [];
    const prevKeys = new Set(state.bridges.map((br) => `${br.a.id}-${br.b.id}`));
    const PAIR_DIST = 115;
    const REPEL_DIST = 82;

    for (let i = 0; i < state.blocks.length; i++) {
      for (let j = i + 1; j < state.blocks.length; j++) {
        const a = state.blocks[i];
        const b = state.blocks[j];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const dist = Math.hypot(dx, dy);

        if (a.polarity !== b.polarity) {
          // Opposite polarity: form stable bridge when within range
          if (dist <= PAIR_DIST) {
            newBridges.push({ a, b, dist, active: true });
            const key = `${a.id}-${b.id}`;
            if (!prevKeys.has(key)) {
              state.score += 35 * state.combo;
              playTone(587.33, "triangle", 0.22, 0.09); // D5 chime
              setTimeout(() => playTone(880, "sine", 0.28, 0.08), 80); // A5 chime
            }
          }
        } else if (dist > 0.001 && dist < REPEL_DIST) {
          // Same polarity: repel and prevent stable bridge
          const force = (REPEL_DIST - dist) * 0.28;
          const nx = dx / dist;
          const ny = dy / dist;
          if (state.carriedBlock !== a) {
            a.x = Math.max(40, Math.min(LOGICAL_WIDTH - 40, a.x - nx * force));
            a.y = Math.max(82, Math.min(LOGICAL_HEIGHT - 74, a.y - ny * force));
          }
          if (state.carriedBlock !== b) {
            b.x = Math.max(40, Math.min(LOGICAL_WIDTH - 40, b.x + nx * force));
            b.y = Math.max(82, Math.min(LOGICAL_HEIGHT - 74, b.y + ny * force));
          }
          if (state.elapsed - state.lastSoundTime > 0.35) {
            state.lastSoundTime = state.elapsed;
            playTone(135, "sawtooth", 0.14, 0.05); // Low repel buzz
          }
        }
      }
    }

    // Notify & spark when a previously stable bridge breaks
    const newKeys = new Set(newBridges.map((br) => `${br.a.id}-${br.b.id}`));
    for (const oldBr of state.bridges) {
      const oldKey = `${oldBr.a.id}-${oldBr.b.id}`;
      if (!newKeys.has(oldKey)) {
        playTone(220, "triangle", 0.16, 0.06);
        const mx = (oldBr.a.x + oldBr.b.x) / 2;
        const my = (oldBr.a.y + oldBr.b.y) / 2;
        for (let k = 0; k < 6; k++) {
          state.particles.push({
            kind: "ember",
            x: mx,
            y: my,
            vx: (Math.random() - 0.5) * 140,
            vy: (Math.random() - 0.5) * 140,
            radius: 2.5 + Math.random() * 2,
            life: 0,
            maxLife: 0.4,
          });
        }
      }
    }

    state.bridges = newBridges;

    // Detect if the player is currently crossing any stable bridge
    const p = state.player;
    p.onBridge = false;
    for (const br of state.bridges) {
      const abx = br.b.x - br.a.x;
      const aby = br.b.y - br.a.y;
      const lenSq = abx * abx + aby * aby;
      if (lenSq < 1) continue;
      const t = Math.max(0, Math.min(1, ((p.x - br.a.x) * abx + (p.y - br.a.y) * aby) / lenSq));
      const cx = br.a.x + t * abx;
      const cy = br.a.y + t * aby;
      if (Math.hypot(p.x - cx, p.y - cy) < 22) {
        p.onBridge = true;
        break;
      }
    }
  }

  function updateTanks(dt) {
    const leftTank = state.tanks[0];
    const rightTank = state.tanks[1];
    const m = state.manometer;

    // Pressure gradually increases over time independently for each tank
    const difficulty = Math.min(1, state.elapsed / 90);
    leftTank.pressure += (leftTank.riseRate + difficulty * 2.4) * dt;
    rightTank.pressure += (rightTank.riseRate + difficulty * 2.6) * dt;

    // Gentle transfer through the linked lower return pipe when levels differ
    const diff = leftTank.pressure - rightTank.pressure;
    const transfer = diff * 0.12 * dt;
    leftTank.pressure -= transfer;
    rightTank.pressure += transfer;

    // Venting left/right column also bleeds the linked tank
    if (m.ventLeft || (state.venting && Math.abs(state.player.x - (leftTank.x + leftTank.w / 2)) < 95)) {
      leftTank.pressure -= 22 * dt;
    }
    if (m.ventRight || (state.venting && Math.abs(state.player.x - (rightTank.x + rightTank.w / 2)) < 95)) {
      rightTank.pressure -= 22 * dt;
    }

    // Clamp tank pressure
    leftTank.pressure = Math.max(5, Math.min(100, leftTank.pressure));
    rightTank.pressure = Math.max(5, Math.min(100, rightTank.pressure));

    // Pressure blowout countdown system
    const b = state.blowout;
    if (b.exploding) {
      b.explodeTimer -= dt;
      state.shake = Math.max(state.shake, 16);
      if (b.explodeTimer <= 0) {
        b.exploding = false;
        triggerGameOver();
      }
      return;
    }

    const maxIdx = leftTank.pressure >= rightTank.pressure ? 0 : 1;
    const maxTank = state.tanks[maxIdx];

    if (!b.active && maxTank.pressure >= 96) {
      b.active = true;
      b.tankIndex = maxIdx;
      b.countdown = 4.0;
      b.x = maxTank.x + maxTank.w / 2;
      b.y = maxTank.y + maxTank.h / 2;
      playTone(180, "sawtooth", 0.25, 0.08);
    }

    if (b.active) {
      const targetTank = state.tanks[b.tankIndex];
      b.x = targetTank.x + targetTank.w / 2;
      b.y = targetTank.y + targetTank.h / 2;
      // Cancel warning if player successfully bleeds/equalizes the tank below 88%
      if (targetTank.pressure < 88) {
        b.active = false;
        b.countdown = 0;
        b.tankIndex = -1;
      } else {
        b.countdown -= dt;
        state.shake = Math.max(state.shake, 4 + (4 - b.countdown) * 1.6);
        if (b.countdown <= 0) {
          // Trigger blowout explosion animation before Game Over
          b.active = false;
          b.exploding = true;
          b.explodeTimer = 0.85;
          state.shake = 22;
          playTone(75, "sawtooth", 0.65, 0.16);
          for (let k = 0; k < 28; k++) {
            const ang = (Math.PI * 2 * k) / 28 + Math.random() * 0.2;
            const spd = 110 + Math.random() * 240;
            state.particles.push({
              kind: "ember",
              x: b.x,
              y: b.y,
              vx: Math.cos(ang) * spd,
              vy: Math.sin(ang) * spd,
              radius: 4 + Math.random() * 5,
              life: 0,
              maxLife: 0.7 + Math.random() * 0.4,
            });
          }
        }
      }
    }
  }

  function updateGame(dt) {
    if (state.mode !== "playing") {
      if (state.mode === "title") {
        // Keep volcanic background & embers animated on the main menu
        state.elapsed += dt;
        state.pressure = 50 + Math.sin(state.elapsed * 0.9) * 14;
        state.manometer.left = 50 + Math.sin(state.elapsed * 1.1) * 16;
        state.manometer.right = 50 - Math.sin(state.elapsed * 1.1) * 16;
        state.tanks[0].pressure = state.manometer.left;
        state.tanks[1].pressure = state.manometer.right;
        if (Math.random() < 0.16) {
          spawnEmberParticle(Math.random() < 0.5);
        }
      }
      updateParticles(dt);
      return;
    }

    state.elapsed += dt;
    updatePlayer(dt);
    updateBlocks(dt);
    updateBridges();
    updateTanks(dt);
    updateManometer(dt);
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
    // Deep volcanic cavern / smoky sky
    const skyGrad = ctx.createLinearGradient(0, 0, 0, LOGICAL_HEIGHT);
    skyGrad.addColorStop(0, "#0b0c12");
    skyGrad.addColorStop(0.55, "#19151d");
    skyGrad.addColorStop(0.84, "#2d1413");
    skyGrad.addColorStop(1, "#4f180e");
    ctx.fillStyle = skyGrad;
    ctx.fillRect(0, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT);

    // Warm horizon glow behind the quarry
    const horizonGlow = ctx.createRadialGradient(
      DIAL_CENTER_X,
      LOGICAL_HEIGHT + 40,
      80,
      DIAL_CENTER_X,
      LOGICAL_HEIGHT - 20,
      580
    );
    horizonGlow.addColorStop(0, "rgba(255, 118, 42, 0.42)");
    horizonGlow.addColorStop(0.5, "rgba(210, 58, 22, 0.16)");
    horizonGlow.addColorStop(1, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = horizonGlow;
    ctx.fillRect(0, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT);

    // Distant stepped quarry walls (back silhouette)
    ctx.fillStyle = "#121118";
    ctx.beginPath();
    ctx.moveTo(0, 290);
    ctx.lineTo(110, 240);
    ctx.lineTo(175, 240);
    ctx.lineTo(230, 175);
    ctx.lineTo(315, 175);
    ctx.lineTo(370, 250);
    ctx.lineTo(590, 250);
    ctx.lineTo(645, 168);
    ctx.lineTo(735, 168);
    ctx.lineTo(790, 228);
    ctx.lineTo(860, 228);
    ctx.lineTo(960, 275);
    ctx.lineTo(960, LOGICAL_HEIGHT);
    ctx.lineTo(0, LOGICAL_HEIGHT);
    ctx.closePath();
    ctx.fill();

    // Glowing magma fissure veins in the distant rock wall
    const pulse = 0.55 + Math.sin(state.elapsed * 2.6) * 0.2;
    ctx.save();
    ctx.strokeStyle = `rgba(255, 108, 36, ${pulse * 0.55})`;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(118, 248);
    ctx.lineTo(140, 290);
    ctx.lineTo(128, 338);
    ctx.moveTo(815, 238);
    ctx.lineTo(795, 285);
    ctx.lineTo(812, 330);
    ctx.stroke();
    ctx.restore();

    // Midground faceted obsidian ridges with glassy specular edges
    const drawRidge = (points, fill, edgeColor) => {
      ctx.beginPath();
      ctx.moveTo(points[0][0], points[0][1]);
      for (let i = 1; i < points.length; i++) {
        ctx.lineTo(points[i][0], points[i][1]);
      }
      ctx.closePath();
      ctx.fillStyle = fill;
      ctx.fill();

      ctx.strokeStyle = edgeColor;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(points[0][0], points[0][1]);
      for (let i = 1; i < points.length - 2; i++) {
        ctx.lineTo(points[i][0], points[i][1]);
      }
      ctx.stroke();
    };

    drawRidge(
      [
        [0, 355],
        [75, 295],
        [145, 320],
        [235, 270],
        [305, 330],
        [360, 410],
        [360, LOGICAL_HEIGHT],
        [0, LOGICAL_HEIGHT],
      ],
      "#151620",
      "rgba(130, 150, 195, 0.22)"
    );

    drawRidge(
      [
        [960, 345],
        [885, 288],
        [810, 315],
        [720, 265],
        [645, 335],
        [595, 415],
        [595, LOGICAL_HEIGHT],
        [960, LOGICAL_HEIGHT],
      ],
      "#151620",
      "rgba(130, 150, 195, 0.22)"
    );

    // Subtle molten lava pool at bottom of quarry
    const lavaY = LOGICAL_HEIGHT - 54;
    const lavaGrad = ctx.createLinearGradient(0, lavaY, 0, LOGICAL_HEIGHT);
    lavaGrad.addColorStop(0, "#ffae36");
    lavaGrad.addColorStop(0.28, "#ff5e1a");
    lavaGrad.addColorStop(0.75, "#a81f0e");
    lavaGrad.addColorStop(1, "#4a0c08");
    ctx.fillStyle = lavaGrad;
    ctx.beginPath();
    ctx.moveTo(0, lavaY + Math.sin(state.elapsed * 2.1) * 3);
    for (let x = 0; x <= LOGICAL_WIDTH; x += 48) {
      const wave =
        Math.sin(x * 0.018 + state.elapsed * 2.4) * 3.5 +
        Math.cos(x * 0.042 - state.elapsed * 1.6) * 2;
      ctx.lineTo(x, lavaY + wave);
    }
    ctx.lineTo(LOGICAL_WIDTH, LOGICAL_HEIGHT);
    ctx.lineTo(0, LOGICAL_HEIGHT);
    ctx.closePath();
    ctx.fill();

    // Glowing molten ripples across the lava surface
    ctx.save();
    ctx.strokeStyle = "rgba(255, 232, 148, 0.55)";
    ctx.lineWidth = 2;
    for (let i = 0; i < 6; i++) {
      const rx = ((i * 185 + state.elapsed * (18 + i * 3)) % (LOGICAL_WIDTH + 120)) - 60;
      const ry = lavaY + 14 + (i % 3) * 11;
      ctx.beginPath();
      ctx.moveTo(rx, ry);
      ctx.lineTo(rx + 46 + (i % 2) * 18, ry);
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawIndustrialTank(x, y, width, height, fillRatio) {
    // Support legs
    ctx.fillStyle = "#181a24";
    ctx.fillRect(x + 8, y + height - 8, 12, 54);
    ctx.fillRect(x + width - 20, y + height - 8, 12, 54);

    // Tank shadow
    ctx.save();
    ctx.fillStyle = "rgba(0, 0, 0, 0.45)";
    ctx.beginPath();
    ctx.roundRect(x + 6, y + 6, width, height, 18);
    ctx.fill();
    ctx.restore();

    // Cylindrical steel tank body
    const bodyGrad = ctx.createLinearGradient(x, 0, x + width, 0);
    bodyGrad.addColorStop(0, "#1d202b");
    bodyGrad.addColorStop(0.28, "#394054");
    bodyGrad.addColorStop(0.65, "#232735");
    bodyGrad.addColorStop(1, "#12141c");
    ctx.fillStyle = bodyGrad;
    ctx.beginPath();
    ctx.roundRect(x, y, width, height, 18);
    ctx.fill();

    ctx.strokeStyle = "#525a72";
    ctx.lineWidth = 2;
    ctx.stroke();

    // Brass collar bands
    ctx.fillStyle = "#9d7434";
    ctx.fillRect(x - 3, y + 36, width + 6, 10);
    ctx.fillRect(x - 3, y + height - 46, width + 6, 10);

    // Vertical sight-glass showing live lava pressure
    const glassW = 20;
    const glassH = height - 108;
    const glassX = x + (width - glassW) / 2;
    const glassY = y + 54;
    ctx.fillStyle = "#0a0b10";
    ctx.beginPath();
    ctx.roundRect(glassX, glassY, glassW, glassH, 8);
    ctx.fill();

    const clamped = Math.max(0.05, Math.min(1, fillRatio));
    const liquidH = glassH * clamped;
    const liquidGrad = ctx.createLinearGradient(0, glassY + glassH - liquidH, 0, glassY + glassH);
    liquidGrad.addColorStop(0, "#ffd25e");
    liquidGrad.addColorStop(0.35, "#ff6a2b");
    liquidGrad.addColorStop(1, "#9b1f10");
    ctx.save();
    ctx.fillStyle = liquidGrad;
    ctx.shadowColor = "rgba(255, 106, 43, 0.7)";
    ctx.shadowBlur = 12;
    ctx.beginPath();
    ctx.roundRect(glassX + 3, glassY + glassH - liquidH + 2, glassW - 6, Math.max(6, liquidH - 4), 5);
    ctx.fill();
    ctx.restore();

    ctx.strokeStyle = "#6c7692";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(glassX, glassY, glassW, glassH, 8);
    ctx.stroke();

    // Warning indicator lamp on top of tank
    const isDanger = state.pressure > 82 || state.pressure < 18 || state.surgeActive > 0;
    const lampX = x + width / 2;
    const lampY = y - 10;
    ctx.fillStyle = "#2b2f3e";
    ctx.fillRect(lampX - 10, y - 4, 20, 8);
    ctx.beginPath();
    ctx.arc(lampX, lampY, 6, 0, Math.PI * 2);
    ctx.fillStyle = isDanger ? "#ff4e42" : "#39d98a";
    ctx.shadowColor = ctx.fillStyle;
    ctx.shadowBlur = isDanger ? 14 : 8;
    ctx.fill();
    ctx.shadowBlur = 0;

    // Rivets
    ctx.fillStyle = "#d4a459";
    for (let i = 0; i < 4; i++) {
      const rx = x + 12 + i * ((width - 24) / 3);
      ctx.beginPath();
      ctx.arc(rx, y + 41, 2, 0, Math.PI * 2);
      ctx.arc(rx, y + height - 41, 2, 0, Math.PI * 2);
      ctx.fill();
    }

    // Independent numeric pressure readout badge
    const pressureVal = Math.round(clamped * 100);
    ctx.fillStyle = "#10121a";
    ctx.strokeStyle = isDanger ? "#ff4e42" : "#d4a459";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(x + width / 2 - 26, y + 10, 52, 20, 6);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = isDanger ? "#ff7a70" : "#eef0f4";
    ctx.font = "700 11px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(`${pressureVal}%`, x + width / 2, y + 20.5);
  }

  function drawForegroundRocks() {
    // Left jagged obsidian crystal cluster
    const drawShard = (pts, base, highlight) => {
      ctx.beginPath();
      ctx.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
      ctx.closePath();
      ctx.fillStyle = base;
      ctx.fill();

      ctx.strokeStyle = highlight;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(pts[0][0], pts[0][1]);
      ctx.lineTo(pts[1][0], pts[1][1]);
      ctx.lineTo(pts[2][0], pts[2][1]);
      ctx.stroke();
    };

    // Left foreground obsidian
    drawShard([[0, 540], [0, 415], [56, 382], [92, 468], [135, 540]], "#0c0d13", "rgba(255, 130, 58, 0.35)");
    drawShard([[52, 540], [92, 438], [132, 422], [178, 540]], "#12141d", "rgba(180, 200, 235, 0.25)");

    // Right foreground obsidian
    drawShard([[960, 540], [960, 405], [898, 378], [858, 466], [818, 540]], "#0c0d13", "rgba(255, 130, 58, 0.35)");
    drawShard([[904, 540], [862, 432], [816, 418], [774, 540]], "#12141d", "rgba(180, 200, 235, 0.25)");
  }

  function drawMiniManometer(x, y, radius, value) {
    // Support bracket
    ctx.fillStyle = "#1c202c";
    ctx.fillRect(x - 6, y + radius - 4, 12, 18);

    // Brass rim
    ctx.beginPath();
    ctx.arc(x, y, radius + 5, 0, Math.PI * 2);
    ctx.fillStyle = "#b8873d";
    ctx.fill();
    ctx.strokeStyle = "#4d3512";
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Dark obsidian face
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fillStyle = "#10121a";
    ctx.fill();

    // Safe / danger mini arcs
    const miniAngle = (v) => START_ANGLE + (Math.max(0, Math.min(100, v)) / 100) * ANGLE_SPAN;
    ctx.lineWidth = 4;
    ctx.lineCap = "round";
    ctx.strokeStyle = "rgba(57, 217, 138, 0.7)";
    ctx.beginPath();
    ctx.arc(x, y, radius - 6, miniAngle(30), miniAngle(70));
    ctx.stroke();

    ctx.strokeStyle = "rgba(232, 72, 85, 0.7)";
    ctx.beginPath();
    ctx.arc(x, y, radius - 6, miniAngle(82), miniAngle(100));
    ctx.stroke();

    // Mini needle
    const na = miniAngle(value);
    ctx.strokeStyle = "#ffae36";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(na) * (radius - 7), y + Math.sin(na) * (radius - 7));
    ctx.stroke();

    // Center pin
    ctx.beginPath();
    ctx.arc(x, y, 3, 0, Math.PI * 2);
    ctx.fillStyle = "#f0ca82";
    ctx.fill();
  }

  function drawPlatform(x, y, w, h, withTruss = true) {
    // Diagonal support struts underneath
    if (withTruss) {
      ctx.strokeStyle = "#2b3040";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(x + 12, y + h);
      ctx.lineTo(x + 12, LOGICAL_HEIGHT - 44);
      ctx.moveTo(x + w - 12, y + h);
      ctx.lineTo(x + w - 12, LOGICAL_HEIGHT - 44);
      ctx.moveTo(x + 12, y + h);
      ctx.lineTo(x + Math.min(w - 12, 58), y + h + 46);
      ctx.moveTo(x + w - 12, y + h);
      ctx.lineTo(x + Math.max(12, w - 58), y + h + 46);
      ctx.stroke();
    }

    // Steel deck
    const grad = ctx.createLinearGradient(0, y, 0, y + h);
    grad.addColorStop(0, "#3a4054");
    grad.addColorStop(0.5, "#1f2330");
    grad.addColorStop(1, "#12141d");
    ctx.fillStyle = grad;
    ctx.fillRect(x, y, w, h);

    // Subtle brass safety edge
    ctx.fillStyle = "rgba(212, 164, 89, 0.55)";
    ctx.fillRect(x, y, w, 2.5);

    ctx.strokeStyle = "#4d556e";
    ctx.lineWidth = 1.5;
    ctx.strokeRect(x, y, w, h);

    // Rivets
    ctx.fillStyle = "#c99b4e";
    for (let rx = x + 10; rx < x + w - 6; rx += 22) {
      ctx.beginPath();
      ctx.arc(rx, y + h / 2 + 1, 1.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function drawPlatforms() {
    // Upper flanking maintenance catwalks
    drawPlatform(32, 198, 170, 12, false);
    drawPlatform(LOGICAL_WIDTH - 202, 198, 170, 12, false);

    // Mid-level side work platforms
    drawPlatform(14, 342, 224, 14, true);
    drawPlatform(LOGICAL_WIDTH - 238, 342, 224, 14, true);
  }

  function drawConduits() {
    const pipeY = DIAL_CENTER_Y;
    const pipeH = 38;
    const glowStrength = state.surgeActive > 0 ? 0.8 + Math.sin(state.elapsed * 22) * 0.2 : 0.28;

    // Industrial steel catwalk girder beneath the manometer
    const beamY = DIAL_CENTER_Y + DIAL_RADIUS + 20;
    ctx.fillStyle = "#181b25";
    ctx.fillRect(0, beamY, LOGICAL_WIDTH, 14);
    ctx.strokeStyle = "#3f465c";
    ctx.lineWidth = 1.5;
    ctx.strokeRect(0, beamY, LOGICAL_WIDTH, 14);

    // Hazard stripe ticks along girder center
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, beamY + 2, LOGICAL_WIDTH, 10);
    ctx.clip();
    ctx.fillStyle = "rgba(212, 164, 89, 0.16)";
    for (let x = -20; x < LOGICAL_WIDTH + 20; x += 28) {
      ctx.beginPath();
      ctx.moveTo(x, beamY + 12);
      ctx.lineTo(x + 12, beamY + 12);
      ctx.lineTo(x + 22, beamY + 2);
      ctx.lineTo(x + 10, beamY + 2);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();

    // Left & right pipes connecting industrial tanks to manometer
    const drawPipe = (x1, x2, yPos = pipeY, thickness = pipeH) => {
      const grad = ctx.createLinearGradient(0, yPos - thickness / 2, 0, yPos + thickness / 2);
      grad.addColorStop(0, "#35394a");
      grad.addColorStop(0.5, "#191c26");
      grad.addColorStop(1, "#0d0f15");
      ctx.fillStyle = grad;
      ctx.fillRect(x1, yPos - thickness / 2, x2 - x1, thickness);

      // Animated molten flow dashes inside pipe
      ctx.save();
      ctx.strokeStyle = `rgba(255, 118, 42, ${glowStrength})`;
      ctx.lineWidth = Math.max(3, thickness * 0.14);
      ctx.setLineDash([18, 14]);
      ctx.lineDashOffset = -state.elapsed * (state.surgeActive > 0 ? 110 : 48);
      ctx.beginPath();
      ctx.moveTo(x1, yPos);
      ctx.lineTo(x2, yPos);
      ctx.stroke();
      ctx.restore();

      ctx.strokeStyle = "#525970";
      ctx.lineWidth = 2;
      ctx.strokeRect(x1, yPos - thickness / 2, x2 - x1, thickness);

      // Brass pipe flanges at ends
      ctx.fillStyle = "#b5853b";
      ctx.fillRect(x1 - 3, yPos - thickness / 2 - 3, 7, thickness + 6);
      ctx.fillRect(x2 - 4, yPos - thickness / 2 - 3, 7, thickness + 6);
    };

    // Upper cross-link pipes into top side of manometer chamber
    drawPipe(126, DIAL_CENTER_X - DIAL_RADIUS + 24, 184, 18);
    drawPipe(DIAL_CENTER_X + DIAL_RADIUS - 24, LOGICAL_WIDTH - 126, 184, 18);

    // Main horizontal conduits
    drawPipe(145, DIAL_CENTER_X - DIAL_RADIUS + 6);
    drawPipe(DIAL_CENTER_X + DIAL_RADIUS - 6, LOGICAL_WIDTH - 145);

    // Lower return pipes linking tanks across the floor
    drawPipe(172, LOGICAL_WIDTH - 172, beamY - 12, 14);

    // Platforms behind/beside tanks
    drawPlatforms();

    // Flanking industrial pressure tanks (main pair with independent pressures)
    drawIndustrialTank(state.tanks[0].x, state.tanks[0].y, state.tanks[0].w, state.tanks[0].h, state.tanks[0].pressure / 100);
    drawIndustrialTank(state.tanks[1].x, state.tanks[1].y, state.tanks[1].w, state.tanks[1].h, state.tanks[1].pressure / 100);

    // Secondary compact auxiliary tanks near outer edges
    drawIndustrialTank(26, 250, 48, 178, Math.min(1, state.tanks[0].pressure / 100 + 0.06));
    drawIndustrialTank(LOGICAL_WIDTH - 74, 250, 48, 178, Math.max(0, state.tanks[1].pressure / 100 - 0.05));

    // Secondary mini manometer machines mounted on upper side catwalks
    drawMiniManometer(210, 172, 24, Math.min(100, state.pressure + Math.sin(state.elapsed * 3) * 4));
    drawMiniManometer(LOGICAL_WIDTH - 210, 172, 24, Math.max(0, state.pressure - Math.cos(state.elapsed * 3) * 4));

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

  function drawPlayer() {
    const p = state.player;
    const bob = p.moving ? Math.abs(Math.sin(p.walkCycle)) * 3.5 : Math.sin(state.elapsed * 2.5) * 1.2;
    const legSwing = p.moving ? Math.sin(p.walkCycle) * 5.5 : 0;

    ctx.save();
    ctx.translate(p.x, p.y - bob);

    // Subtle ground shadow
    ctx.fillStyle = "rgba(0, 0, 0, 0.42)";
    ctx.beginPath();
    ctx.ellipse(0, 22 + bob, 14, 5, 0, 0, Math.PI * 2);
    ctx.fill();

    // Flip horizontally to face movement direction
    ctx.scale(p.facing, 1);

    // Headlamp light cone projecting forward
    const beamGrad = ctx.createRadialGradient(14, -14, 2, 56, -10, 64);
    beamGrad.addColorStop(0, "rgba(255, 240, 175, 0.36)");
    beamGrad.addColorStop(0.5, "rgba(255, 210, 110, 0.12)");
    beamGrad.addColorStop(1, "rgba(255, 210, 110, 0)");
    ctx.fillStyle = beamGrad;
    ctx.beginPath();
    ctx.moveTo(10, -16);
    ctx.lineTo(92, -34);
    ctx.lineTo(92, 12);
    ctx.lineTo(10, -10);
    ctx.closePath();
    ctx.fill();

    // Back steam/pressure pack
    ctx.fillStyle = "#2b3040";
    ctx.strokeStyle = "#6c7692";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(-16, -5, 9, 17, 3);
    ctx.fill();
    ctx.stroke();

    // Glowing pack indicator LED
    ctx.fillStyle = state.venting ? "#39d98a" : "#ff8b4a";
    ctx.shadowColor = ctx.fillStyle;
    ctx.shadowBlur = 8;
    ctx.beginPath();
    ctx.arc(-11.5, 1, 2.3, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;

    // Legs / boots
    ctx.fillStyle = "#1b1e29";
    ctx.fillRect(-6 + legSwing * 0.6, 10, 6, 10);
    ctx.fillRect(1 - legSwing * 0.6, 10, 6, 10);
    ctx.fillStyle = "#4d5366";
    ctx.fillRect(-7 + legSwing * 0.6, 18, 8, 4);
    ctx.fillRect(0 - legSwing * 0.6, 18, 8, 4);

    // Mining engineer suit torso
    ctx.fillStyle = "#364156";
    ctx.strokeStyle = "#181c26";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(-10, -6, 20, 18, 5);
    ctx.fill();
    ctx.stroke();

    // Brass chest harness straps
    ctx.strokeStyle = "#d4a459";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-7, -5);
    ctx.lineTo(-4, 11);
    ctx.moveTo(7, -5);
    ctx.lineTo(4, 11);
    ctx.stroke();

    // Glowing emerald pressure core on chest
    ctx.fillStyle = "#39d98a";
    ctx.shadowColor = "rgba(57, 217, 138, 0.85)";
    ctx.shadowBlur = 9;
    ctx.beginPath();
    ctx.arc(0, 3, 3.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;

    // Head / face
    ctx.fillStyle = "#222633";
    ctx.beginPath();
    ctx.arc(0, -12, 9.5, 0, Math.PI * 2);
    ctx.fill();

    // Glowing visor strip
    ctx.fillStyle = "#5ef2ff";
    ctx.shadowColor = "rgba(94, 242, 255, 0.85)";
    ctx.shadowBlur = 8;
    ctx.beginPath();
    ctx.roundRect(1, -14.5, 8.5, 4.2, 2);
    ctx.fill();
    ctx.shadowBlur = 0;

    // Mining helmet dome
    const helmetGrad = ctx.createLinearGradient(-10, -24, 10, -12);
    helmetGrad.addColorStop(0, "#f5d79b");
    helmetGrad.addColorStop(0.55, "#d4a459");
    helmetGrad.addColorStop(1, "#8c6122");
    ctx.fillStyle = helmetGrad;
    ctx.beginPath();
    ctx.arc(0, -14, 11, Math.PI, 0, false);
    ctx.lineTo(13, -13);
    ctx.lineTo(-12, -13);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = "#4d3512";
    ctx.lineWidth = 1.2;
    ctx.stroke();

    // Headlamp bulb
    ctx.fillStyle = "#fff4bd";
    ctx.shadowColor = "rgba(255, 224, 120, 0.95)";
    ctx.shadowBlur = 12;
    ctx.beginPath();
    ctx.arc(8.5, -17.5, 3.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;

    ctx.restore();
  }

  function drawVitricManometer() {
    const m = state.manometer;
    const leftX = DIAL_CENTER_X - 232;
    const rightX = DIAL_CENTER_X + 232;
    const topY = 178;
    const bottomY = 446;
    const tubeW = 28;
    const colH = bottomY - topY - 26;

    const levelToY = (lvl) => bottomY - 18 - (Math.max(0, Math.min(100, lvl)) / 100) * colH;
    const leftY = levelToY(m.left);
    const rightY = levelToY(m.right);
    const delta = Math.abs(m.left - m.right);
    const deltaColor = delta < 12 ? "#39d98a" : delta < 30 ? "#ffae36" : "#e84855";

    ctx.save();

    // U-shaped transparent glass tube outer path
    const drawUTubePath = () => {
      ctx.beginPath();
      ctx.moveTo(leftX, topY);
      ctx.lineTo(leftX, bottomY - 24);
      ctx.quadraticCurveTo(leftX, bottomY + 14, leftX + 42, bottomY + 14);
      ctx.lineTo(rightX - 42, bottomY + 14);
      ctx.quadraticCurveTo(rightX, bottomY + 14, rightX, bottomY - 24);
      ctx.lineTo(rightX, topY);
    };

    // Glass tube dark interior backing
    drawUTubePath();
    ctx.strokeStyle = "rgba(10, 14, 22, 0.72)";
    ctx.lineWidth = tubeW + 4;
    ctx.lineCap = "round";
    ctx.stroke();

    // Liquid inside bottom U-bend
    ctx.beginPath();
    ctx.moveTo(leftX, Math.max(leftY, bottomY - 24));
    ctx.lineTo(leftX, bottomY - 24);
    ctx.quadraticCurveTo(leftX, bottomY + 14, leftX + 42, bottomY + 14);
    ctx.lineTo(rightX - 42, bottomY + 14);
    ctx.quadraticCurveTo(rightX, bottomY + 14, rightX, bottomY - 24);
    ctx.lineTo(rightX, Math.max(rightY, bottomY - 24));
    ctx.strokeStyle = "rgba(255, 98, 32, 0.82)";
    ctx.lineWidth = tubeW - 8;
    ctx.lineCap = "butt";
    ctx.stroke();

    // Left liquid column
    const drawColumn = (x, topLevelY) => {
      const h = Math.max(6, bottomY - 20 - topLevelY);
      const colGrad = ctx.createLinearGradient(0, topLevelY, 0, bottomY - 18);
      colGrad.addColorStop(0, "#ffe184");
      colGrad.addColorStop(0.22, "#ff7b29");
      colGrad.addColorStop(1, "#a81f0e");
      ctx.fillStyle = colGrad;
      ctx.shadowColor = "rgba(255, 118, 42, 0.55)";
      ctx.shadowBlur = 10;
      ctx.fillRect(x - (tubeW - 8) / 2, topLevelY, tubeW - 8, h);
      ctx.shadowBlur = 0;

      // Glowing meniscus cap
      ctx.fillStyle = "#fff1b8";
      ctx.fillRect(x - (tubeW - 8) / 2, topLevelY - 1.5, tubeW - 8, 3.5);
    };

    drawColumn(leftX, leftY);
    drawColumn(rightX, rightY);

    // Transparent vitric glass rim & specular reflection
    drawUTubePath();
    if (m.isEqualized || m.eqFeedback > 0) {
      ctx.shadowColor = "rgba(57, 217, 138, 0.9)";
      ctx.shadowBlur = 22;
      ctx.strokeStyle = "rgba(94, 240, 168, 0.85)";
    } else if (m.isDanger) {
      const warnAlpha = 0.55 + Math.sin(state.elapsed * 18) * 0.35;
      ctx.shadowColor = "rgba(232, 72, 85, 0.9)";
      ctx.shadowBlur = 22;
      ctx.strokeStyle = `rgba(255, 88, 98, ${warnAlpha})`;
    } else {
      ctx.strokeStyle = "rgba(180, 224, 255, 0.42)";
    }
    ctx.lineWidth = tubeW;
    ctx.lineCap = "round";
    ctx.stroke();
    ctx.shadowBlur = 0;

    drawUTubePath();
    ctx.strokeStyle = "rgba(220, 242, 255, 0.72)";
    ctx.lineWidth = 2;
    ctx.stroke();

    // Graduated scale ticks on both arms
    ctx.strokeStyle = "rgba(240, 202, 130, 0.75)";
    ctx.lineWidth = 1.5;
    for (let i = 0; i <= 10; i++) {
      const ty = bottomY - 18 - (i / 10) * colH;
      const len = i % 2 === 0 ? 10 : 5;
      ctx.beginPath();
      ctx.moveTo(leftX - tubeW / 2 - len - 2, ty);
      ctx.lineTo(leftX - tubeW / 2 - 2, ty);
      ctx.moveTo(rightX + tubeW / 2 + 2, ty);
      ctx.lineTo(rightX + tubeW / 2 + len + 2, ty);
      ctx.stroke();
    }

    // Visual pressure difference connector & ΔP badge
    ctx.save();
    ctx.strokeStyle = deltaColor;
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 5]);
    ctx.beginPath();
    ctx.moveTo(leftX + tubeW / 2 + 4, leftY);
    ctx.lineTo(rightX - tubeW / 2 - 4, rightY);
    ctx.stroke();
    ctx.restore();

    // Brass top valve caps (interactive indicators)
    const drawValveCap = (x, label, value, active, keyHint) => {
      ctx.fillStyle = active ? "#39d98a" : "#9c7232";
      ctx.beginPath();
      ctx.roundRect(x - 18, topY - 12, 36, 12, 4);
      ctx.fill();
      ctx.strokeStyle = "#f0ca82";
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.fillStyle = "#eef0f4";
      ctx.font = "700 12px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";
      ctx.textAlign = "center";
      ctx.fillText(`${Math.round(value)}`, x, topY - 22);

      ctx.fillStyle = "rgba(180, 190, 210, 0.9)";
      ctx.font = "600 10px Segoe UI, system-ui, sans-serif";
      ctx.fillText(`${label} [${keyHint}]`, x, topY - 36);
    };

    drawValveCap(leftX, "L-COL", m.left, m.ventLeft, "Q");
    drawValveCap(rightX, "R-COL", m.right, m.ventRight, "E");

    // ΔP readout pill at bottom bend
    const pillW = 112;
    const pillH = 24;
    const pillX = DIAL_CENTER_X - pillW / 2;
    const pillY = bottomY + 2;
    ctx.fillStyle = "#10121a";
    ctx.strokeStyle = deltaColor;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(pillX, pillY, pillW, pillH, 12);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = deltaColor;
    ctx.font = "700 12px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(`ΔP ${Math.round(delta)} BAR`, DIAL_CENTER_X, pillY + pillH / 2 + 0.5);

    // Status feedback banner (Equalized success or Dangerous imbalance warning)
    if (m.eqFeedback > 0 || m.isEqualized) {
      const alpha = m.eqFeedback > 0 ? Math.min(1, m.eqFeedback * 1.6) : 0.92;
      ctx.fillStyle = `rgba(57, 217, 138, ${alpha})`;
      ctx.font = "700 13px Segoe UI, system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.shadowColor = "rgba(57, 217, 138, 0.75)";
      ctx.shadowBlur = 12;
      ctx.fillText(
        m.eqFeedback > 0 ? "PRESSURE EQUALIZED! +BONUS" : "BALANCED — HOLD STEADY",
        DIAL_CENTER_X,
        bottomY + 34
      );
      ctx.shadowBlur = 0;
    } else if (m.isDanger && state.mode === "playing") {
      const pulse = 0.65 + Math.sin(state.elapsed * 16) * 0.35;
      ctx.fillStyle = `rgba(255, 92, 98, ${pulse})`;
      ctx.font = "700 13px Segoe UI, system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.shadowColor = "rgba(232, 72, 85, 0.85)";
      ctx.shadowBlur = 14;
      ctx.fillText("⚠ DANGER: IMBALANCE — USE [Q] / [E]", DIAL_CENTER_X, bottomY + 34);
      ctx.shadowBlur = 0;
    }

    ctx.restore();
  }

  function drawBridges() {
    for (const br of state.bridges) {
      const { a, b } = br;
      const mx = (a.x + b.x) / 2;
      const my = (a.y + b.y) / 2;
      const angle = Math.atan2(b.y - a.y, b.x - a.x);
      const length = Math.hypot(b.x - a.x, b.y - a.y);

      ctx.save();
      ctx.translate(mx, my);
      ctx.rotate(angle);

      // Walkable glowing bridge deck
      ctx.shadowColor = "rgba(57, 217, 138, 0.85)";
      ctx.shadowBlur = 16;
      ctx.fillStyle = "rgba(24, 92, 68, 0.88)";
      ctx.fillRect(-length / 2, -11, length, 22);
      ctx.shadowBlur = 0;

      // Glowing energy side rails
      ctx.strokeStyle = "#5ef0a8";
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(-length / 2, -11);
      ctx.lineTo(length / 2, -11);
      ctx.moveTo(-length / 2, 11);
      ctx.lineTo(length / 2, 11);
      ctx.stroke();

      // Animated deck chevrons
      ctx.strokeStyle = "rgba(230, 255, 243, 0.55)";
      ctx.lineWidth = 2;
      ctx.setLineDash([8, 10]);
      ctx.lineDashOffset = -state.elapsed * 34;
      ctx.beginPath();
      ctx.moveTo(-length / 2 + 8, 0);
      ctx.lineTo(length / 2 - 8, 0);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();

      // Stable midpoint badge
      ctx.save();
      ctx.fillStyle = "#101618";
      ctx.strokeStyle = "#39d98a";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.roundRect(mx - 26, my - 26, 52, 16, 8);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = "#5ef0a8";
      ctx.font = "700 8px Segoe UI, system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("STABLE", mx, my - 17.5);
      ctx.restore();
    }
  }

  function drawBlocks() {
    const p = state.player;
    for (const b of state.blocks) {
      const isPos = b.polarity > 0;
      const half = b.size / 2;
      const carried = state.carriedBlock === b;
      const near = !state.carriedBlock && Math.hypot(b.x - p.x, b.y - p.y) < 56;
      const glow = isPos ? "rgba(255, 76, 86, 0.85)" : "rgba(64, 172, 255, 0.85)";
      const border = isPos ? "#ff8a90" : "#80ccff";

      ctx.save();
      ctx.translate(b.x, b.y);

      // Shadow
      ctx.fillStyle = "rgba(0, 0, 0, 0.4)";
      ctx.beginPath();
      ctx.roundRect(-half + 3, -half + 5, b.size, b.size, 6);
      ctx.fill();

      // Glowing polarity block body
      const grad = ctx.createLinearGradient(-half, -half, half, half);
      if (isPos) {
        grad.addColorStop(0, "#ff5b66");
        grad.addColorStop(0.55, "#b81d2c");
        grad.addColorStop(1, "#590e18");
      } else {
        grad.addColorStop(0, "#4ec5ff");
        grad.addColorStop(0.55, "#1d6fb8");
        grad.addColorStop(1, "#0d2b52");
      }
      ctx.shadowColor = glow;
      ctx.shadowBlur = carried ? 22 : 14;
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.roundRect(-half, -half, b.size, b.size, 6);
      ctx.fill();
      ctx.shadowBlur = 0;

      ctx.strokeStyle = carried ? "#fff6d6" : border;
      ctx.lineWidth = carried ? 2.5 : 1.8;
      ctx.stroke();

      // Polarity symbol (+ or −)
      ctx.fillStyle = "#ffffff";
      ctx.font = "800 20px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(isPos ? "+" : "−", 0, 1);

      // Small polarity label
      ctx.font = "700 8px Segoe UI, system-ui, sans-serif";
      ctx.fillStyle = "rgba(255, 255, 255, 0.9)";
      ctx.fillText(isPos ? "POS" : "NEG", 0, -half - 7);

      // Pickup hint when engineer is nearby
      if (near && state.mode === "playing") {
        ctx.fillStyle = "#f0ca82";
        ctx.font = "700 9px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";
        ctx.fillText("[F]", 0, half + 11);
      }

      ctx.restore();
    }
  }

  function drawBlowoutFX() {
    const b = state.blowout;
    if (!b.active && !b.exploding) return;

    ctx.save();
    if (b.active && state.mode === "playing") {
      // Pulsing crimson warning vignette
      const pulse = 0.18 + Math.abs(Math.sin(state.elapsed * 10)) * 0.22;
      ctx.fillStyle = `rgba(232, 48, 58, ${pulse})`;
      ctx.fillRect(0, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT);

      // Warning ring around the critical tank
      ctx.strokeStyle = `rgba(255, 82, 82, ${0.65 + pulse})`;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(b.x, b.y, 68 + Math.sin(state.elapsed * 16) * 8, 0, Math.PI * 2);
      ctx.stroke();

      // Prominent countdown banner
      ctx.fillStyle = "rgba(18, 8, 10, 0.9)";
      ctx.strokeStyle = "#ff4e42";
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.roundRect(DIAL_CENTER_X - 155, 58, 310, 42, 12);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = "#ff857a";
      ctx.font = "800 16px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(`⚠ BLOWOUT IN ${Math.max(0, b.countdown).toFixed(1)}s`, DIAL_CENTER_X, 79);
    }

    if (b.exploding) {
      const progress = 1 - Math.max(0, b.explodeTimer / 0.85);
      const r = 30 + progress * 290;
      const alpha = Math.max(0, 1 - progress);
      const expGrad = ctx.createRadialGradient(b.x, b.y, 10, b.x, b.y, r);
      expGrad.addColorStop(0, `rgba(255, 245, 190, ${alpha})`);
      expGrad.addColorStop(0.4, `rgba(255, 108, 34, ${alpha * 0.9})`);
      expGrad.addColorStop(1, "rgba(180, 22, 16, 0)");
      ctx.fillStyle = expGrad;
      ctx.beginPath();
      ctx.arc(b.x, b.y, r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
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
    drawVitricManometer();
    drawSeals();
    drawBridges();
    drawBlocks();
    drawPlayer();
    drawForegroundRocks();
    drawBlowoutFX();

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
    if (event.code === "ArrowLeft" || event.code === "KeyA") {
      event.preventDefault();
      keys.left = true;
    } else if (event.code === "ArrowRight" || event.code === "KeyD") {
      event.preventDefault();
      keys.right = true;
    } else if (event.code === "ArrowUp" || event.code === "KeyW") {
      event.preventDefault();
      keys.up = true;
    } else if (event.code === "ArrowDown" || event.code === "KeyS") {
      event.preventDefault();
      keys.down = true;
    } else if (event.code === "KeyQ") {
      state.manometer.ventLeft = true;
    } else if (event.code === "KeyE") {
      state.manometer.ventRight = true;
    } else if (event.code === "KeyF") {
      toggleCarryBlock();
    } else if (event.code === "Space") {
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
    if (event.code === "ArrowLeft" || event.code === "KeyA") {
      keys.left = false;
    } else if (event.code === "ArrowRight" || event.code === "KeyD") {
      keys.right = false;
    } else if (event.code === "ArrowUp" || event.code === "KeyW") {
      keys.up = false;
    } else if (event.code === "ArrowDown" || event.code === "KeyS") {
      keys.down = false;
    } else if (event.code === "KeyQ") {
      state.manometer.ventLeft = false;
    } else if (event.code === "KeyE") {
      state.manometer.ventRight = false;
    } else if (event.code === "Space") {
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
    state.manometer.ventLeft = false;
    state.manometer.ventRight = false;
    state.manometer.eqHold = 0;
    state.manometer.eqFeedback = 0;
    state.manometer.isEqualized = false;
    state.manometer.isDanger = false;
    keys.left = false;
    keys.right = false;
    keys.up = false;
    keys.down = false;
  });

  ui.playBtn.addEventListener("click", resetGame);
  ui.instructionsPlayBtn.addEventListener("click", resetGame);
  ui.instructionsBtn.addEventListener("click", () => {
    ui.statusText.textContent = "Instructions";
    showView("instructions");
  });
  ui.backToMenuBtn.addEventListener("click", showMainMenu);
  ui.statusMenuBtn.addEventListener("click", showMainMenu);
  ui.exitBtn.addEventListener("click", () => {
    ui.statusText.textContent = "Closed";
    setStatusOverlay(
      "Session Ended",
      "Thank You for Playing",
      "You may close this browser tab now, or return to the Obsidian Manometer menu.",
      "Play Again"
    );
    try {
      window.close();
    } catch {
      // Browser may prevent closing tabs not opened by script
    }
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
  showMainMenu();
  requestAnimationFrame(loop);
})();
