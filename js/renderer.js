// Renderizado con canvas: fondo, manzana, serpiente, partículas y avisos.
(function () {
  const CFG = window.SnakeConfig;
  const L = window.SnakeLogic;
  const S = L.STATES;

  const CELL_SIZE = CFG.CELL_SIZE;
  const COLS = CFG.COLS;
  const ROWS = CFG.ROWS;
  // Muestras por celda en el cuerpo: menos muestras = menos gradientes por fotograma
  const SUBSTEPS = 3;
  const APPLE_SPAWN_SCALE = 0.1;

  const canvas = document.getElementById("game-canvas");
  const ctx = canvas.getContext("2d");

  let grassCanvas = null;
  let time = 0;
  let particles = [];
  let toast = null; // { text, color, life }
  const appleAnim = { id: -1, scale: 1, pulse: 0 };

  // --- Textura procedural del fondo (se genera una sola vez) ---
  function buildGrassBackground() {
    const off = document.createElement("canvas");
    off.width = canvas.width;
    off.height = canvas.height;
    const octx = off.getContext("2d");

    const baseGrad = octx.createRadialGradient(
      off.width * 0.5, off.height * 0.45, 40,
      off.width * 0.5, off.height * 0.5, off.width * 0.72
    );
    baseGrad.addColorStop(0, "#2f5732");
    baseGrad.addColorStop(0.65, "#234427");
    baseGrad.addColorStop(1, "#18311b");
    octx.fillStyle = baseGrad;
    octx.fillRect(0, 0, off.width, off.height);

    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const checker = (r + c) % 2 === 0;
        octx.fillStyle = checker ? "rgba(255, 255, 255, 0.022)" : "rgba(0, 0, 0, 0.028)";
        octx.fillRect(c * CELL_SIZE, r * CELL_SIZE, CELL_SIZE, CELL_SIZE);
      }
    }

    let seed = 1337;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    for (let i = 0; i < 650; i++) {
      const x = rand() * off.width;
      const y = rand() * off.height;
      const radius = 1 + rand() * 3.5;
      octx.fillStyle = rand() > 0.5 ? "rgba(18, 36, 19, 0.25)" : "rgba(92, 148, 86, 0.12)";
      octx.beginPath();
      octx.arc(x, y, radius, 0, Math.PI * 2);
      octx.fill();
    }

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

    const vignette = octx.createRadialGradient(
      off.width * 0.5, off.height * 0.5, off.width * 0.34,
      off.width * 0.5, off.height * 0.5, off.width * 0.68
    );
    vignette.addColorStop(0, "rgba(0, 0, 0, 0)");
    vignette.addColorStop(1, "rgba(6, 14, 7, 0.48)");
    octx.fillStyle = vignette;
    octx.fillRect(0, 0, off.width, off.height);

    grassCanvas = off;
  }

  // --- Posiciones suavizadas ---
  // Desenrolla una cadena de celdas para que, con envolvente, la serpiente no
  // cruce el tablero entero al atravesar un borde.
  function unwrapChain(cells, ref) {
    const out = [];
    let x = ref.x + L.wrapDelta(cells[0].x - ref.x, COLS);
    let y = ref.y + L.wrapDelta(cells[0].y - ref.y, ROWS);
    out.push({ x, y });
    for (let i = 1; i < cells.length; i++) {
      x += L.wrapDelta(cells[i].x - cells[i - 1].x, COLS);
      y += L.wrapDelta(cells[i].y - cells[i - 1].y, ROWS);
      out.push({ x, y });
    }
    return out;
  }

  // Desplazamientos (en píxeles) de las copias del cuerpo que tocan el canvas.
  // La copia original siempre se incluye; las demás solo si su caja se solapa con el canvas.
  function wrapCopyOffsets(points) {
    const margin = CELL_SIZE;
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const p of points) {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    }
    const W = COLS * CELL_SIZE;
    const H = ROWS * CELL_SIZE;
    const offsets = [];
    for (const ox of [-W, 0, W]) {
      for (const oy of [-H, 0, H]) {
        const overlaps =
          maxX + ox + margin >= 0 && minX + ox - margin <= W &&
          maxY + oy + margin >= 0 && minY + oy - margin <= H;
        if (overlaps || (ox === 0 && oy === 0)) offsets.push({ x: ox, y: oy });
      }
    }
    return offsets;
  }

  function getInterpolatedPoints(g, t) {
    const prevU = unwrapChain(g.prevSnake, g.prevSnake[0]);
    const curU = unwrapChain(g.snake, prevU[0]);
    const points = [];
    for (let i = 0; i < curU.length; i++) {
      const curr = curU[i];
      const prev = prevU[i] || curr;
      const ix = (prev.x + (curr.x - prev.x) * t + 0.5) * CELL_SIZE;
      const iy = (prev.y + (curr.y - prev.y) * t + 0.5) * CELL_SIZE;
      points.push({ x: ix, y: iy });
    }
    return points;
  }

  // --- Manzana ---
  function drawApple(g, dt) {
    if (appleAnim.id !== g.apple.id) {
      appleAnim.id = g.apple.id;
      appleAnim.scale = APPLE_SPAWN_SCALE;
    }
    appleAnim.pulse += dt * 4.2;
    appleAnim.scale += (1 - appleAnim.scale) * Math.min(1, dt * 12);

    const cx = (g.apple.x + 0.5) * CELL_SIZE;
    const cy = (g.apple.y + 0.5) * CELL_SIZE;
    const bob = Math.sin(appleAnim.pulse) * 1.4;
    const baseRadius = CELL_SIZE * 0.42 * appleAnim.scale;

    ctx.save();
    ctx.translate(cx, cy);

    ctx.fillStyle = "rgba(5, 12, 6, 0.44)";
    ctx.beginPath();
    ctx.ellipse(2, baseRadius * 0.78, baseRadius * 0.92, baseRadius * 0.42, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.translate(0, bob);

    const bodyGrad = ctx.createRadialGradient(
      -baseRadius * 0.32, -baseRadius * 0.35, baseRadius * 0.12,
      0, 0, baseRadius * 1.12
    );
    bodyGrad.addColorStop(0, "#ff7b6b");
    bodyGrad.addColorStop(0.32, "#e3261d");
    bodyGrad.addColorStop(0.78, "#9e110c");
    bodyGrad.addColorStop(1, "#5c0705");

    ctx.fillStyle = bodyGrad;
    ctx.beginPath();
    ctx.moveTo(0, -baseRadius * 0.78);
    ctx.bezierCurveTo(
      baseRadius * 0.95, -baseRadius * 1.05,
      baseRadius * 1.15, baseRadius * 0.55,
      0, baseRadius * 0.95
    );
    ctx.bezierCurveTo(
      -baseRadius * 1.15, baseRadius * 0.55,
      -baseRadius * 0.95, -baseRadius * 1.05,
      0, -baseRadius * 0.78
    );
    ctx.fill();

    ctx.strokeStyle = "rgba(68, 6, 4, 0.55)";
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(0, -baseRadius * 0.65, baseRadius * 0.28, 0.25 * Math.PI, 0.75 * Math.PI);
    ctx.stroke();

    ctx.fillStyle = "rgba(255, 255, 255, 0.45)";
    ctx.beginPath();
    ctx.ellipse(-baseRadius * 0.36, -baseRadius * 0.28, baseRadius * 0.2, baseRadius * 0.11, -0.55, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = "#5c3818";
    ctx.lineWidth = 2.4;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(0, -baseRadius * 0.68);
    ctx.quadraticCurveTo(2, -baseRadius * 1.08, 4.5, -baseRadius * 1.16);
    ctx.stroke();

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

  // --- Serpiente ---
  function getBodyRadius(progress) {
    if (progress < 0.08) {
      return CELL_SIZE * (0.36 + progress * 0.5);
    }
    const taper = Math.pow(1 - progress, 0.62);
    return Math.max(2.6, CELL_SIZE * 0.41 * taper);
  }

  function drawSnake(g, points) {
    if (points.length < 2) return;

    const spine = [];
    for (let i = 0; i < points.length - 1; i++) {
      const p0 = points[i];
      const p1 = points[i + 1];
      const dx = p1.x - p0.x;
      const dy = p1.y - p0.y;
      const len = Math.hypot(dx, dy) || 1;
      const nx = -dy / len;
      const ny = dx / len;
      for (let s = 0; s < SUBSTEPS; s++) {
        const ratio = s / SUBSTEPS;
        const distIndex = i + ratio;
        const slither =
          distIndex > 0.6
            ? Math.sin(time * 8.5 - distIndex * 1.55) * Math.min(2.4, distIndex * 0.35)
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

    // Sombra del cuerpo
    ctx.save();
    ctx.fillStyle = "rgba(4, 12, 5, 0.36)";
    for (let i = spine.length - 1; i >= 0; i--) {
      const pt = spine[i];
      ctx.beginPath();
      ctx.arc(pt.x + 3.5, pt.y + 4.5, getBodyRadius(pt.progress) * 1.02, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // Cuerpo: de la cola al cuello
    for (let i = spine.length - 1; i >= 1; i--) {
      const pt = spine[i];
      const prevPt = spine[i - 1];
      const angle = Math.atan2(prevPt.y - pt.y, prevPt.x - pt.x);
      const radius = getBodyRadius(pt.progress);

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

    const head = points[0];
    const neck = points[1];
    const headAngle = Math.atan2(head.y - neck.y, head.x - neck.x);
    drawSnakeHead(g, head.x, head.y, headAngle);
  }

  function drawSnakeHead(g, x, y, angle) {
    const headLen = CELL_SIZE * 0.62;
    const headWid = CELL_SIZE * 0.46;

    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);

    const tongueCycle = (time * 1.4) % 1;
    if (tongueCycle < 0.26 && g.state === S.PLAYING) {
      const ext = Math.sin((tongueCycle / 0.26) * Math.PI) * 14;
      const flicker = Math.sin(time * 48) * 1.4;
      ctx.strokeStyle = "#d92b4b";
      ctx.lineWidth = 1.6;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(headLen * 0.75, 0);
      ctx.lineTo(headLen * 0.75 + ext, flicker);
      ctx.moveTo(headLen * 0.75 + ext, flicker);
      ctx.lineTo(headLen * 0.75 + ext + 4.5, flicker - 3);
      ctx.moveTo(headLen * 0.75 + ext, flicker);
      ctx.lineTo(headLen * 0.75 + ext + 4.5, flicker + 3);
      ctx.stroke();
    }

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

    ctx.strokeStyle = "rgba(18, 48, 15, 0.35)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(-2, -headWid * 0.35);
    ctx.quadraticCurveTo(4, 0, -2, headWid * 0.35);
    ctx.stroke();

    ctx.fillStyle = "#10290d";
    ctx.beginPath();
    ctx.arc(headLen * 0.68, -headWid * 0.22, 1.2, 0, Math.PI * 2);
    ctx.arc(headLen * 0.68, headWid * 0.22, 1.2, 0, Math.PI * 2);
    ctx.fill();

    // Ojos: la pupila mira hacia la manzana (con envolvente, por el camino más corto)
    const headCellX = x / CELL_SIZE - 0.5;
    const headCellY = y / CELL_SIZE - 0.5;
    const dxC = L.wrapDelta(g.apple.x - headCellX, COLS);
    const dyC = L.wrapDelta(g.apple.y - headCellY, ROWS);
    const toAppleAngle = Math.atan2(dyC, dxC) - angle;
    const lookX = Math.cos(toAppleAngle) * 0.9;
    const lookY = Math.sin(toAppleAngle) * 0.9;

    [-1, 1].forEach((side) => {
      const eyeX = headLen * 0.16;
      const eyeY = side * headWid * 0.56;

      ctx.fillStyle = "#235418";
      ctx.beginPath();
      ctx.arc(eyeX, eyeY, 4.3, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = "#f2b824";
      ctx.beginPath();
      ctx.arc(eyeX, eyeY, 3.3, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = "#090d08";
      ctx.beginPath();
      ctx.ellipse(eyeX + lookX, eyeY + lookY, 1.05, 2.7, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = "rgba(255, 255, 255, 0.85)";
      ctx.beginPath();
      ctx.arc(eyeX - 1, eyeY - 1, 0.95, 0, Math.PI * 2);
      ctx.fill();
    });

    ctx.restore();
  }

  // --- Partículas, avisos y textos ---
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

  function drawPill(text, y, alpha, font, color) {
    ctx.save();
    ctx.font = font;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const width = ctx.measureText(text).width + 36;
    ctx.globalAlpha = alpha;
    ctx.fillStyle = "rgba(9, 15, 11, 0.7)";
    ctx.beginPath();
    const x0 = canvas.width / 2 - width / 2;
    if (ctx.roundRect) ctx.roundRect(x0, y - 19, width, 38, 19);
    else ctx.rect(x0, y - 19, width, 38); // navegadores antiguos sin roundRect
    ctx.fill();
    ctx.fillStyle = color;
    ctx.fillText(text, canvas.width / 2, y);
    ctx.restore();
  }

  function drawToast(dt) {
    if (!toast) return;
    toast.life -= dt;
    if (toast.life <= 0) {
      toast = null;
      return;
    }
    const alpha = Math.min(1, toast.life * 2);
    drawPill(toast.text, 40, alpha, "700 20px -apple-system, Segoe UI, Roboto, sans-serif", toast.color);
  }

  function drawReadyHint() {
    const alpha = 0.6 + 0.4 * Math.sin(time * 3);
    drawPill(
      "Pulsa una flecha para empezar",
      canvas.height - 40,
      alpha,
      "600 16px -apple-system, Segoe UI, Roboto, sans-serif",
      "#edf5ee"
    );
  }

  // --- API pública ---
  window.SnakeRenderer = {
    init() {
      buildGrassBackground();
      appleAnim.id = -1;
    },

    reset() {
      particles = [];
      toast = null;
    },

    spawnEatParticles,

    showToast(text, color = "#e6b84c") {
      toast = { text, color, life: 1.4 };
    },

    // ¿Hace falta seguir dibujando sin que cambie el estado? (animaciones en curso)
    isAnimating() {
      return appleAnim.scale < 0.999 || particles.length > 0 || toast !== null;
    },

    frame(g, dt) {
      time += dt;

      if (grassCanvas) ctx.drawImage(grassCanvas, 0, 0);

      drawApple(g, dt);

      const t = g.state === S.PLAYING ? g.moveProgress : 1;
      const points = getInterpolatedPoints(g, t);
      if (g.wrap) {
        // Con envolvente, las partes que cruzan un borde también se dibujan en el lado contrario
        for (const o of wrapCopyOffsets(points)) {
          ctx.save();
          ctx.translate(o.x, o.y);
          drawSnake(g, points);
          ctx.restore();
        }
      } else {
        drawSnake(g, points);
      }
      updateAndDrawParticles(dt);
      drawToast(dt);

      if (g.state === S.READY) drawReadyHint();
    }
  };
})();
