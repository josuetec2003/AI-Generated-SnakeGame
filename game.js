(() => {
  const canvas = document.getElementById("game-canvas");
  const ctx = canvas.getContext("2d");

  const scoreEl = document.getElementById("score");
  const highScoreEl = document.getElementById("high-score");
  const speedEl = document.getElementById("speed-level");
  const overlayEl = document.getElementById("overlay");
  const overlayTitleEl = document.getElementById("overlay-title");
  const overlaySubtitleEl = document.getElementById("overlay-subtitle");
  const btnStart = document.getElementById("btn-start");
  const btnPause = document.getElementById("btn-pause");
  const btnRestart = document.getElementById("btn-restart");
  const btnSound = document.getElementById("btn-sound");

  // Configuración del tablero
  const CELL_SIZE = 30;
  const COLS = Math.floor(canvas.width / CELL_SIZE);  // 28
  const ROWS = Math.floor(canvas.height / CELL_SIZE); // 20

  // Estado del juego
  let state = "IDLE"; // IDLE | PLAYING | PAUSED | GAMEOVER
  let score = 0;
  let highScore = Number(localStorage.getItem("snake_realistic_highscore") || 0);
  highScoreEl.textContent = highScore;

  // Velocidad base en celdas por segundo (interpolada continuamente)
  const BASE_SPEED = 6.2;
  let moveSpeed = BASE_SPEED;
  let moveProgress = 0; // 0..1 entre celda anterior y actual

  // Trayectoria discreta de la serpiente (para lógica de colisión) y anterior (para interpolación suave)
  let snake = [];
  let prevSnake = [];
  let direction = { x: 1, y: 0 };
  let inputQueue = [];

  // Manzana y efectos visuales
  let apple = { x: 18, y: 10, pulse: 0, spawnScale: 1 };
  let particles = [];
  let grassCanvas = null;
  let globalTime = 0;
  let lastTimestamp = 0;
  let soundEnabled = true;
  let audioCtx = null;

  // --- Audio Procedural (Web Audio API) ---
  function playTone(freq, endFreq, duration, type = "sine", volume = 0.12) {
    if (!soundEnabled) return;
    try {
      if (!audioCtx) {
        audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      }
      if (audioCtx.state === "suspended") audioCtx.resume();

      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, audioCtx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(endFreq, audioCtx.currentTime + duration);

      gain.gain.setValueAtTime(volume, audioCtx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + duration);

      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start();
      osc.stop(audioCtx.currentTime + duration);
    } catch (_) {
      // Ignorar si el navegador bloquea audio antes de interacción
    }
  }

  function playTurnSound() {
    playTone(210, 290, 0.06, "triangle", 0.05);
  }

  function playEatSound() {
    playTone(420, 780, 0.13, "sine", 0.14);
    setTimeout(() => playTone(620, 960, 0.12, "triangle", 0.09), 55);
  }

  function playCrashSound() {
    playTone(170, 52, 0.34, "sawtooth", 0.16);
  }

  // --- Textura Procedural del Fondo (Césped y Tierra Orgánica) ---
  function buildGrassBackground() {
    const off = document.createElement("canvas");
    off.width = canvas.width;
    off.height = canvas.height;
    const octx = off.getContext("2d");

    // Base de pradera rica
    const baseGrad = octx.createRadialGradient(
      off.width * 0.5,
      off.height * 0.45,
      40,
      off.width * 0.5,
      off.height * 0.5,
      off.width * 0.72
    );
    baseGrad.addColorStop(0, "#2f5732");
    baseGrad.addColorStop(0.65, "#234427");
    baseGrad.addColorStop(1, "#18311b");
    octx.fillStyle = baseGrad;
    octx.fillRect(0, 0, off.width, off.height);

    // Variación orgánica muy sutil por celda (sin parecer cuadrícula artificial)
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const x = c * CELL_SIZE;
        const y = r * CELL_SIZE;
        const checker = (r + c) % 2 === 0;
        octx.fillStyle = checker ? "rgba(255, 255, 255, 0.022)" : "rgba(0, 0, 0, 0.028)";
        octx.fillRect(x, y, CELL_SIZE, CELL_SIZE);
      }
    }

    // Briznas de hierba, tréboles sutiles y textura de tierra
    let seed = 1337;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    // Motas de tierra húmeda y musgo
    for (let i = 0; i < 650; i++) {
      const x = rand() * off.width;
      const y = rand() * off.height;
      const radius = 1 + rand() * 3.5;
      octx.fillStyle = rand() > 0.5 ? "rgba(18, 36, 19, 0.25)" : "rgba(92, 148, 86, 0.12)";
      octx.beginPath();
      octx.arc(x, y, radius, 0, Math.PI * 2);
      octx.fill();
    }

    // Briznas finas de césped
    octx.lineCap = "round";
    for (let i = 0; i < 1400; i++) {
      const x = rand() * off.width;
      const y = rand() * off.height;
      const len = 4 + rand() * 7;
      const lean = (rand() - 0.5) * 5;
      octx.strokeStyle = rand() > 0.35 ? "rgba(104, 168, 92, 0.16)" : "rgba(33, 68, 35, 0.26)";
      octx.lineWidth = 0.8 + rand() * 0.8;
      octx.beginPath();
      octx.moveTo(x, y);
      octx.quadraticCurveTo(x + lean * 0.5, y - len * 0.5, x + lean, y - len);
      octx.stroke();
    }

    // Viñeta de sombra perimetral realista
    const vignette = octx.createRadialGradient(
      off.width * 0.5,
      off.height * 0.5,
      off.width * 0.34,
      off.width * 0.5,
      off.height * 0.5,
      off.width * 0.68
    );
    vignette.addColorStop(0, "rgba(0, 0, 0, 0)");
    vignette.addColorStop(1, "rgba(6, 14, 7, 0.48)");
    octx.fillStyle = vignette;
    octx.fillRect(0, 0, off.width, off.height);

    grassCanvas = off;
  }

  // --- Inicialización y Reinicio ---
  function resetGame() {
    const startX = 8;
    const startY = Math.floor(ROWS / 2);
    snake = [
      { x: startX, y: startY },
      { x: startX - 1, y: startY },
      { x: startX - 2, y: startY },
      { x: startX - 3, y: startY },
      { x: startX - 4, y: startY }
    ];
    prevSnake = snake.map((seg) => ({ ...seg }));
    direction = { x: 1, y: 0 };
    inputQueue = [];
    score = 0;
    moveSpeed = BASE_SPEED;
    moveProgress = 0;
    particles = [];
    updateHud();
    spawnApple();
  }

  function updateHud() {
    scoreEl.textContent = score;
    highScoreEl.textContent = highScore;
    const mult = (moveSpeed / BASE_SPEED).toFixed(1);
    speedEl.textContent = `${mult}x`;
  }

  function spawnApple() {
    const occupied = new Set(snake.map((s) => `${s.x},${s.y}`));
    const freeCells = [];
    for (let y = 0; y < ROWS; y++) {
      for (let x = 0; x < COLS; x++) {
        if (!occupied.has(`${x},${y}`)) {
          freeCells.push({ x, y });
        }
      }
    }
    if (freeCells.length === 0) return;
    const chosen = freeCells[Math.floor(Math.random() * freeCells.length)];
    apple = {
      x: chosen.x,
      y: chosen.y,
      pulse: 0,
      spawnScale: 0.1
    };
  }

  function spawnEatParticles(gridX, gridY) {
    const cx = (gridX + 0.5) * CELL_SIZE;
    const cy = (gridY + 0.5) * CELL_SIZE;
    const colors = ["#ff5b4d", "#ff9e44", "#ffd166", "#8ce99a", "#ffffff"];

    for (let i = 0; i < 20; i++) {
      const angle = (Math.PI * 2 * i) / 20 + (Math.random() - 0.5) * 0.4;
      const speed = 45 + Math.random() * 120;
      particles.push({
        x: cx,
        y: cy,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        radius: 2 + Math.random() * 3.2,
        life: 1,
        decay: 1.7 + Math.random() * 0.9,
        color: colors[Math.floor(Math.random() * colors.length)]
      });
    }
  }

  // --- Lógica de Paso Discreto ---
  function stepGrid() {
    prevSnake = snake.map((seg) => ({ ...seg }));

    if (inputQueue.length > 0) {
      direction = inputQueue.shift();
    }

    const head = snake[0];
    const nextHead = {
      x: head.x + direction.x,
      y: head.y + direction.y
    };

    // Colisión con bordes del jardín
    if (
      nextHead.x < 0 ||
      nextHead.x >= COLS ||
      nextHead.y < 0 ||
      nextHead.y >= ROWS
    ) {
      triggerGameOver();
      return;
    }

    const willEat = nextHead.x === apple.x && nextHead.y === apple.y;
    const bodyLimit = willEat ? snake.length : snake.length - 1;

    // Colisión con el propio cuerpo
    for (let i = 0; i < bodyLimit; i++) {
      if (snake[i].x === nextHead.x && snake[i].y === nextHead.y) {
        triggerGameOver();
        return;
      }
    }

    snake.unshift(nextHead);

    if (willEat) {
      score += 10;
      if (score > highScore) {
        highScore = score;
        localStorage.setItem("snake_realistic_highscore", String(highScore));
      }
      moveSpeed = Math.min(14.5, BASE_SPEED + Math.floor(score / 30) * 0.45);
      updateHud();
      playEatSound();
      spawnEatParticles(apple.x, apple.y);
      spawnApple();

      // Duplicar último segmento en prevSnake para crecimiento fluido
      prevSnake.push({ ...prevSnake[prevSnake.length - 1] });
    } else {
      snake.pop();
    }
  }

  function triggerGameOver() {
    state = "GAMEOVER";
    playCrashSound();
    overlayTitleEl.textContent = "¡Chocaste!";
    overlaySubtitleEl.innerHTML = `Puntaje final: <strong>${score}</strong> puntos • Récord: <strong>${highScore}</strong>`;
    btnStart.textContent = "Jugar de nuevo";
    overlayEl.classList.add("visible");
  }

  // --- Posiciones Interpoladas Suaves ---
  function getInterpolatedPoints(t) {
    const points = [];
    const count = snake.length;

    for (let i = 0; i < count; i++) {
      const curr = snake[i];
      const prev = prevSnake[i] || curr;
      const ix = (prev.x + (curr.x - prev.x) * t + 0.5) * CELL_SIZE;
      const iy = (prev.y + (curr.y - prev.y) * t + 0.5) * CELL_SIZE;
      points.push({ x: ix, y: iy });
    }
    return points;
  }

  // --- Renderizado Realista de la Manzana ---
  function drawApple(dt) {
    apple.pulse += dt * 4.2;
    apple.spawnScale += (1 - apple.spawnScale) * Math.min(1, dt * 12);

    const cx = (apple.x + 0.5) * CELL_SIZE;
    const cy = (apple.y + 0.5) * CELL_SIZE;
    const bob = Math.sin(apple.pulse) * 1.4;
    const baseRadius = CELL_SIZE * 0.42 * apple.spawnScale;

    ctx.save();
    ctx.translate(cx, cy);

    // Sombra proyectada en el césped
    ctx.fillStyle = "rgba(5, 12, 6, 0.44)";
    ctx.beginPath();
    ctx.ellipse(2, baseRadius * 0.78, baseRadius * 0.92, baseRadius * 0.42, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.translate(0, bob);

    // Cuerpo orgánico de la manzana (dos lóbulos sutiles)
    const bodyGrad = ctx.createRadialGradient(
      -baseRadius * 0.32,
      -baseRadius * 0.35,
      baseRadius * 0.12,
      0,
      0,
      baseRadius * 1.12
    );
    bodyGrad.addColorStop(0, "#ff7b6b");
    bodyGrad.addColorStop(0.32, "#e3261d");
    bodyGrad.addColorStop(0.78, "#9e110c");
    bodyGrad.addColorStop(1, "#5c0705");

    ctx.fillStyle = bodyGrad;
    ctx.beginPath();
    ctx.moveTo(0, -baseRadius * 0.78);
    ctx.bezierCurveTo(
      baseRadius * 0.95,
      -baseRadius * 1.05,
      baseRadius * 1.15,
      baseRadius * 0.55,
      0,
      baseRadius * 0.95
    );
    ctx.bezierCurveTo(
      -baseRadius * 1.15,
      baseRadius * 0.55,
      -baseRadius * 0.95,
      -baseRadius * 1.05,
      0,
      -baseRadius * 0.78
    );
    ctx.fill();

    // Hendidura superior
    ctx.strokeStyle = "rgba(68, 6, 4, 0.55)";
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(0, -baseRadius * 0.65, baseRadius * 0.28, 0.25 * Math.PI, 0.75 * Math.PI);
    ctx.stroke();

    // Reflejo especular húmedo
    ctx.fillStyle = "rgba(255, 255, 255, 0.45)";
    ctx.beginPath();
    ctx.ellipse(-baseRadius * 0.36, -baseRadius * 0.28, baseRadius * 0.2, baseRadius * 0.11, -0.55, 0, Math.PI * 2);
    ctx.fill();

    // Tallo leñoso
    ctx.strokeStyle = "#5c3818";
    ctx.lineWidth = 2.4;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(0, -baseRadius * 0.68);
    ctx.quadraticCurveTo(2, -baseRadius * 1.08, 4.5, -baseRadius * 1.16);
    ctx.stroke();

    // Hoja verde con nervadura
    const leafGrad = ctx.createLinearGradient(1, -baseRadius * 1.05, 13, -baseRadius * 0.8);
    leafGrad.addColorStop(0, "#74d662");
    leafGrad.addColorStop(1, "#2f7d28");
    ctx.fillStyle = leafGrad;
    ctx.beginPath();
    ctx.moveTo(2, -baseRadius * 0.95);
    ctx.quadraticCurveTo(11, -baseRadius * 1.28, 14, -baseRadius * 0.85);
    ctx.quadraticCurveTo(8, -baseRadius * 0.68, 2, -baseRadius * 0.95);
    ctx.fill();

    ctx.restore();
  }

  // --- Renderizado Realista de la Serpiente ---
  function drawSnake(points) {
    if (points.length < 2) return;

    // 1. Generar una columna vertebral densa y suavizada para un cuerpo continuo sin cortes
    const spine = [];
    const subSteps = 6;
    for (let i = 0; i < points.length - 1; i++) {
      const p0 = points[i];
      const p1 = points[i + 1];
      for (let s = 0; s < subSteps; s++) {
        const ratio = s / subSteps;
        // Ondulación orgánica sutil perpendicular al movimiento
        const dx = p1.x - p0.x;
        const dy = p1.y - p0.y;
        const len = Math.hypot(dx, dy) || 1;
        const nx = -dy / len;
        const ny = dx / len;
        const distIndex = i + ratio;
        const slither =
          distIndex > 0.6
            ? Math.sin(globalTime * 8.5 - distIndex * 1.55) * Math.min(2.4, distIndex * 0.35)
            : 0;

        spine.push({
          x: p0.x + dx * ratio + nx * slither,
          y: p0.y + dy * ratio + ny * slither,
          progress: distIndex / (points.length - 1)
        });
      }
    }
    const lastPt = points[points.length - 1];
    spine.push({ x: lastPt.x, y: lastPt.y, progress: 1 });

    // 2. Sombra proyectada de todo el cuerpo sobre el césped
    ctx.save();
    ctx.fillStyle = "rgba(4, 12, 5, 0.36)";
    for (let i = spine.length - 1; i >= 0; i--) {
      const pt = spine[i];
      const radius = getBodyRadius(pt.progress);
      ctx.beginPath();
      ctx.arc(pt.x + 3.5, pt.y + 4.5, radius * 1.02, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // 3. Cuerpo articulado desde la cola hacia el cuello con patrón de escamas y volumen 3D
    for (let i = spine.length - 1; i >= 1; i--) {
      const pt = spine[i];
      const prevPt = spine[i - 1];
      const angle = Math.atan2(prevPt.y - pt.y, prevPt.x - pt.x);
      const radius = getBodyRadius(pt.progress);

      // Patrón dorsal de pitón / serpiente esmeralda realista
      const bandWave = Math.sin(pt.progress * points.length * 2.6);
      const isDarkBand = bandWave > 0.35;

      const grad = ctx.createRadialGradient(
        pt.x - Math.sin(angle) * radius * 0.32,
        pt.y + Math.cos(angle) * radius * 0.32 - radius * 0.25,
        radius * 0.1,
        pt.x,
        pt.y,
        radius
      );

      if (isDarkBand) {
        grad.addColorStop(0, "#7ec850");
        grad.addColorStop(0.55, "#2f6b24");
        grad.addColorStop(1, "#143311");
      } else {
        grad.addColorStop(0, "#b6e36b");
        grad.addColorStop(0.55, "#4c9a34");
        grad.addColorStop(1, "#1d4a18");
      }

      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, radius, 0, Math.PI * 2);
      ctx.fill();

      // Escama dorsal central sutil
      if (i % 3 === 0 && pt.progress < 0.92) {
        ctx.save();
        ctx.translate(pt.x, pt.y);
        ctx.rotate(angle);
        ctx.fillStyle = isDarkBand ? "rgba(218, 242, 145, 0.22)" : "rgba(22, 54, 18, 0.24)";
        ctx.beginPath();
        ctx.ellipse(0, 0, radius * 0.48, radius * 0.26, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }

    // 4. Cabeza anatómica realista orientada hacia la dirección actual
    const head = points[0];
    const neck = points[1];
    const headAngle = Math.atan2(head.y - neck.y, head.x - neck.x);
    drawSnakeHead(head.x, head.y, headAngle);
  }

  function getBodyRadius(progress) {
    // Cuello ligeramente más fino que la cabeza, cuerpo robusto y cola afilada
    if (progress < 0.08) {
      return CELL_SIZE * (0.36 + progress * 0.5);
    }
    const taper = Math.pow(1 - progress, 0.62);
    return Math.max(2.6, CELL_SIZE * 0.41 * taper);
  }

  function drawSnakeHead(x, y, angle) {
    const headLen = CELL_SIZE * 0.62;
    const headWid = CELL_SIZE * 0.46;

    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);

    // Lengua bífida animada periódicamente
    const tongueCycle = (globalTime * 1.4) % 1;
    if (tongueCycle < 0.26 && state === "PLAYING") {
      const ext = Math.sin((tongueCycle / 0.26) * Math.PI) * 14;
      const flicker = Math.sin(globalTime * 48) * 1.4;
      ctx.strokeStyle = "#d92b4b";
      ctx.lineWidth = 1.6;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(headLen * 0.75, 0);
      ctx.lineTo(headLen * 0.75 + ext, flicker);
      // Punta bifurcada
      ctx.moveTo(headLen * 0.75 + ext, flicker);
      ctx.lineTo(headLen * 0.75 + ext + 4.5, flicker - 3);
      ctx.moveTo(headLen * 0.75 + ext, flicker);
      ctx.lineTo(headLen * 0.75 + ext + 4.5, flicker + 3);
      ctx.stroke();
    }

    // Cráneo esculpido con degradado 3D
    const headGrad = ctx.createRadialGradient(-2, -3, 2, 0, 0, headLen * 1.15);
    headGrad.addColorStop(0, "#a7df63");
    headGrad.addColorStop(0.55, "#428a2d");
    headGrad.addColorStop(1, "#183d14");

    ctx.fillStyle = headGrad;
    ctx.beginPath();
    ctx.moveTo(headLen, 0);
    ctx.bezierCurveTo(headLen * 0.85, -headWid * 0.68, headLen * 0.1, -headWid, -headLen * 0.65, -headWid * 0.72);
    ctx.quadraticCurveTo(-headLen * 0.88, 0, -headLen * 0.65, headWid * 0.72);
    ctx.bezierCurveTo(headLen * 0.1, headWid, headLen * 0.85, headWid * 0.68, headLen, 0);
    ctx.fill();

    // Escamas cefálicas sutiles
    ctx.strokeStyle = "rgba(18, 48, 15, 0.35)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(-2, -headWid * 0.35);
    ctx.quadraticCurveTo(4, 0, -2, headWid * 0.35);
    ctx.stroke();

    // Fosas nasales
    ctx.fillStyle = "#10290d";
    ctx.beginPath();
    ctx.arc(headLen * 0.68, -headWid * 0.22, 1.2, 0, Math.PI * 2);
    ctx.arc(headLen * 0.68, headWid * 0.22, 1.2, 0, Math.PI * 2);
    ctx.fill();

    // Ojos ámbar con pupila vertical de reptil mirando hacia la manzana
    const appleWorldX = (apple.x + 0.5) * CELL_SIZE;
    const appleWorldY = (apple.y + 0.5) * CELL_SIZE;
    const toAppleAngle = Math.atan2(appleWorldY - y, appleWorldX - x) - angle;
    const lookX = Math.cos(toAppleAngle) * 0.9;
    const lookY = Math.sin(toAppleAngle) * 0.9;

    [-1, 1].forEach((side) => {
      const eyeX = headLen * 0.16;
      const eyeY = side * headWid * 0.56;

      // Arco superciliar
      ctx.fillStyle = "#235418";
      ctx.beginPath();
      ctx.arc(eyeX, eyeY, 4.3, 0, Math.PI * 2);
      ctx.fill();

      // Iris dorado/ámbar
      ctx.fillStyle = "#f2b824";
      ctx.beginPath();
      ctx.arc(eyeX, eyeY, 3.3, 0, Math.PI * 2);
      ctx.fill();

      // Pupila vertical afilada
      ctx.fillStyle = "#090d08";
      ctx.beginPath();
      ctx.ellipse(eyeX + lookX, eyeY + lookY, 1.05, 2.7, 0, 0, Math.PI * 2);
      ctx.fill();

      // Brillo del ojo
      ctx.fillStyle = "rgba(255, 255, 255, 0.85)";
      ctx.beginPath();
      ctx.arc(eyeX - 1, eyeY - 1, 0.95, 0, Math.PI * 2);
      ctx.fill();
    });

    ctx.restore();
  }

  // --- Partículas al Comer ---
  function updateAndDrawParticles(dt) {
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= 0.94;
      p.vy *= 0.94;
      p.life -= p.decay * dt;

      if (p.life <= 0) {
        particles.splice(i, 1);
        continue;
      }

      ctx.save();
      ctx.globalAlpha = Math.max(0, p.life);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.radius * p.life, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  // --- Bucle Principal ---
  function gameLoop(timestamp) {
    if (!lastTimestamp) lastTimestamp = timestamp;
    const dt = Math.min(0.05, (timestamp - lastTimestamp) / 1000);
    lastTimestamp = timestamp;
    globalTime += dt;

    if (state === "PLAYING") {
      moveProgress += dt * moveSpeed;
      while (moveProgress >= 1 && state === "PLAYING") {
        moveProgress -= 1;
        stepGrid();
      }
    }

    // Dibujar escenario
    if (grassCanvas) {
      ctx.drawImage(grassCanvas, 0, 0);
    }

    drawApple(dt);

    const interpT = state === "PLAYING" ? moveProgress : 1;
    const smoothPoints = getInterpolatedPoints(interpT);
    drawSnake(smoothPoints);
    updateAndDrawParticles(dt);

    requestAnimationFrame(gameLoop);
  }

  // --- Controles de Teclado y Botones ---
  function queueDirection(nx, ny) {
    const lastDir = inputQueue.length > 0 ? inputQueue[inputQueue.length - 1] : direction;
    // Evitar giro de 180 grados o duplicar la misma dirección
    if ((nx === -lastDir.x && ny === -lastDir.y) || (nx === lastDir.x && ny === lastDir.y)) {
      return;
    }
    if (inputQueue.length < 2) {
      inputQueue.push({ x: nx, y: ny });
      playTurnSound();
    }
  }

  window.addEventListener("keydown", (e) => {
    const key = e.key;
    if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", " "].includes(key)) {
      e.preventDefault();
    }

    if (state === "IDLE" && ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(key)) {
      startGame();
    }

    if (key === "ArrowUp") queueDirection(0, -1);
    else if (key === "ArrowDown") queueDirection(0, 1);
    else if (key === "ArrowLeft") queueDirection(-1, 0);
    else if (key === "ArrowRight") queueDirection(1, 0);
    else if (key === " ") togglePause();
    else if (key === "r" || key === "R") startGame();
  });

  function startGame() {
    resetGame();
    state = "PLAYING";
    btnPause.textContent = "Pausar";
    overlayEl.classList.remove("visible");
  }

  function togglePause() {
    if (state === "PLAYING") {
      state = "PAUSED";
      btnPause.textContent = "Reanudar";
      overlayTitleEl.textContent = "Juego en pausa";
      overlaySubtitleEl.textContent = "Presiona Espacio o haz clic en Reanudar para continuar.";
      btnStart.textContent = "Reanudar";
      overlayEl.classList.add("visible");
    } else if (state === "PAUSED") {
      state = "PLAYING";
      btnPause.textContent = "Pausar";
      overlayEl.classList.remove("visible");
    }
  }

  btnStart.addEventListener("click", () => {
    if (state === "PAUSED") {
      togglePause();
    } else {
      startGame();
    }
  });

  btnPause.addEventListener("click", togglePause);
  btnRestart.addEventListener("click", startGame);

  btnSound.addEventListener("click", () => {
    soundEnabled = !soundEnabled;
    btnSound.textContent = soundEnabled ? "🔊" : "🔇";
  });

  // Inicializar escena
  buildGrassBackground();
  resetGame();
  requestAnimationFrame(gameLoop);
})();
