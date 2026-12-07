// Lógica pura del juego: no toca el DOM, no reproduce audio ni dibuja.
// Los efectos (sonido, partículas, marcador) se comunican mediante `game.events`.
(function () {
  const isNode = typeof module === "object" && !!module.exports;
  const CFG = isNode ? require("./config.js") : window.SnakeConfig;

  const STATES = {
    IDLE: "IDLE",         // pantalla de inicio
    READY: "READY",       // partida creada, la serpiente espera la primera flecha
    PLAYING: "PLAYING",
    PAUSED: "PAUSED",
    GAMEOVER: "GAMEOVER",
    WIN: "WIN"            // tablero completo
  };

  const START_X = 8;
  const INITIAL_LENGTH = 5;
  const MAX_QUEUE = 2;

  // Circular en un eje: devuelve el desplazamiento más corto considerando el envolvente.
  function wrapDelta(d, size) {
    if (d > size / 2) return d - size;
    if (d < -size / 2) return d + size;
    return d;
  }

  function inProgress(g) {
    return g.state === STATES.READY || g.state === STATES.PLAYING || g.state === STATES.PAUSED;
  }

  // Aplica dificultad y modo a la partida (velocidades y envolvente).
  function applyConfig(g) {
    const d = CFG.DIFFICULTIES[g.difficulty] || CFG.DIFFICULTIES[CFG.DEFAULT_SETTINGS.difficulty];
    const m = CFG.MODES[g.mode] || CFG.MODES[CFG.DEFAULT_SETTINGS.mode];
    g.baseSpeed = d.baseSpeed;
    g.maxSpeed = d.maxSpeed;
    g.wrap = m.wrap;
    g.moveSpeed = g.baseSpeed;
    return g;
  }

  function createGame(opts = {}) {
    const g = {
      cols: CFG.COLS,
      rows: CFG.ROWS,
      state: STATES.IDLE,
      difficulty: opts.difficulty || CFG.DEFAULT_SETTINGS.difficulty,
      mode: opts.mode || CFG.DEFAULT_SETTINGS.mode,
      score: 0,
      highScore: Number(opts.highScore) || 0,
      baseSpeed: 0,
      maxSpeed: 0,
      moveSpeed: 0,
      wrap: false,
      moveProgress: 0,
      snake: [],
      prevSnake: [],
      direction: { x: 1, y: 0 },
      inputQueue: [],
      apple: { x: 0, y: 0, id: 0 },
      events: [],
      rng: opts.rng || Math.random
    };
    applyConfig(g);
    return resetBoard(g); // el tablero se ve ya en la pantalla de inicio
  }

  // Cambia dificultad/modo. Solo se permite cuando no hay partida en curso.
  function setSettings(g, settings) {
    if (inProgress(g)) return false;
    if (settings.difficulty) g.difficulty = settings.difficulty;
    if (settings.mode) g.mode = settings.mode;
    applyConfig(g);
    return true;
  }

  function spawnApple(g) {
    const total = g.cols * g.rows;
    const occupied = new Uint8Array(total);
    for (const s of g.snake) occupied[s.y * g.cols + s.x] = 1;

    const free = [];
    for (let i = 0; i < total; i++) {
      if (!occupied[i]) free.push(i);
    }
    if (free.length === 0) return false;

    const idx = free[Math.floor(g.rng() * free.length)];
    g.apple = { x: idx % g.cols, y: Math.floor(idx / g.cols), id: g.apple.id + 1 };
    return true;
  }

  // Coloca serpiente y manzana en su posición inicial (sin cambiar el estado)
  function resetBoard(g) {
    const startY = Math.floor(g.rows / 2);
    g.snake = [];
    for (let i = 0; i < INITIAL_LENGTH; i++) {
      g.snake.push({ x: START_X - i, y: startY });
    }
    g.prevSnake = g.snake.map((s) => ({ ...s }));
    g.direction = { x: 1, y: 0 };
    g.inputQueue = [];
    g.score = 0;
    g.moveSpeed = g.baseSpeed;
    g.moveProgress = 0;
    spawnApple(g);
    return g;
  }

  function startGame(g) {
    applyConfig(g);
    resetBoard(g);
    g.state = STATES.READY;
    return g;
  }

  // Encola un giro. Devuelve true si se aceptó.
  function queueDirection(g, nx, ny) {
    if (g.state !== STATES.READY && g.state !== STATES.PLAYING) return false;

    const last = g.inputQueue.length > 0 ? g.inputQueue[g.inputQueue.length - 1] : g.direction;

    // Giro de 180 grados: no permitido
    if (nx === -last.x && ny === -last.y) return false;

    // Misma dirección: al empezar la partida sirve para arrancar, si no se ignora
    if (nx === last.x && ny === last.y) {
      if (g.state === STATES.READY) {
        g.state = STATES.PLAYING;
        return true;
      }
      return false;
    }

    if (g.inputQueue.length >= MAX_QUEUE) return false;

    g.inputQueue.push({ x: nx, y: ny });
    g.events.push({ type: "turn" });
    if (g.state === STATES.READY) g.state = STATES.PLAYING;
    return true;
  }

  function togglePause(g) {
    if (g.state === STATES.PLAYING) g.state = STATES.PAUSED;
    else if (g.state === STATES.PAUSED) g.state = STATES.PLAYING;
    return g.state;
  }

  function gameOver(g) {
    g.state = STATES.GAMEOVER;
    g.events.push({ type: "gameover", score: g.score });
  }

  // Avanza una celda.
  function step(g) {
    g.prevSnake = g.snake.map((s) => ({ ...s }));

    if (g.inputQueue.length > 0) {
      g.direction = g.inputQueue.shift();
    }

    const head = g.snake[0];
    let nx = head.x + g.direction.x;
    let ny = head.y + g.direction.y;

    if (g.wrap) {
      nx = (nx + g.cols) % g.cols;
      ny = (ny + g.rows) % g.rows;
    } else if (nx < 0 || nx >= g.cols || ny < 0 || ny >= g.rows) {
      return gameOver(g);
    }

    const willEat = nx === g.apple.x && ny === g.apple.y;
    // Si no se come, la cola se libera en este mismo paso, así que puede perseguirla
    const bodyLimit = willEat ? g.snake.length : g.snake.length - 1;
    for (let i = 0; i < bodyLimit; i++) {
      if (g.snake[i].x === nx && g.snake[i].y === ny) {
        return gameOver(g);
      }
    }

    g.snake.unshift({ x: nx, y: ny });

    if (!willEat) {
      g.snake.pop();
      return;
    }

    // Comer manzana
    g.score += CFG.POINTS_PER_APPLE;
    g.events.push({ type: "eat", x: g.apple.x, y: g.apple.y, score: g.score });

    if (g.score > g.highScore) {
      g.highScore = g.score;
      g.events.push({ type: "highscore", value: g.highScore });
    }

    const target = Math.min(
      g.maxSpeed,
      g.baseSpeed + Math.floor(g.score / CFG.SPEED_STEP_EVERY) * CFG.SPEED_STEP
    );
    if (target > g.moveSpeed + 1e-9) {
      g.moveSpeed = target;
      g.events.push({ type: "speedup", multiplier: g.moveSpeed / g.baseSpeed });
    }

    // La cola no se movió: duplicar el último segmento anterior para el crecimiento suave
    g.prevSnake.push({ ...g.prevSnake[g.prevSnake.length - 1] });

    if (g.snake.length >= g.cols * g.rows) {
      g.state = STATES.WIN;
      g.events.push({ type: "win", score: g.score });
      return;
    }

    spawnApple(g);
  }

  // Avanza el tiempo; ejecuta los pasos discretos necesarios.
  function advance(g, dt) {
    if (g.state !== STATES.PLAYING) return;
    g.moveProgress += dt * g.moveSpeed;
    while (g.moveProgress >= 1 && g.state === STATES.PLAYING) {
      g.moveProgress -= 1;
      step(g);
    }
  }

  const api = {
    STATES,
    wrapDelta,
    inProgress,
    applyConfig,
    createGame,
    setSettings,
    spawnApple,
    startGame,
    queueDirection,
    togglePause,
    step,
    advance
  };

  if (isNode) {
    module.exports = api;
  } else {
    window.SnakeLogic = api;
  }
})();
