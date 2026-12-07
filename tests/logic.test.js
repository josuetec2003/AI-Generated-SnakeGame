const test = require("node:test");
const assert = require("node:assert/strict");
const L = require("../js/logic.js");
const CFG = require("../js/config.js");

// Generador determinista para que las pruebas sean repetibles
function seq(values) {
  let i = 0;
  return () => values[i++ % values.length];
}

function makeGame(opts = {}) {
  return L.createGame({ difficulty: "normal", mode: "muros", rng: seq([0.5]), ...opts });
}

// Coloca una manzana en una celda concreta
function placeApple(g, x, y) {
  g.apple = { x, y, id: g.apple.id + 1 };
}

test("arranca en READY y no se mueve hasta la primera flecha", () => {
  const g = L.startGame(makeGame());
  assert.equal(g.state, L.STATES.READY);
  const headBefore = { ...g.snake[0] };
  L.advance(g, 1);
  assert.deepEqual(g.snake[0], headBefore);
});

test("una flecha en READY empieza la partida", () => {
  const g = L.startGame(makeGame());
  assert.equal(L.queueDirection(g, 0, -1), true);
  assert.equal(g.state, L.STATES.PLAYING);
});

test("en READY un giro de 180 grados no empieza la partida", () => {
  const g = L.startGame(makeGame());
  assert.equal(L.queueDirection(g, -1, 0), false);
  assert.equal(g.state, L.STATES.READY);
});

test("la dirección inicial en READY sirve para arrancar", () => {
  const g = L.startGame(makeGame());
  assert.equal(L.queueDirection(g, 1, 0), true);
  assert.equal(g.state, L.STATES.PLAYING);
});

test("no se encolan giros en pausa, en game over ni en victoria", () => {
  const g = L.startGame(makeGame());
  L.queueDirection(g, 0, 1);
  g.state = L.STATES.PAUSED;
  assert.equal(L.queueDirection(g, 0, -1), false);
  g.state = L.STATES.GAMEOVER;
  assert.equal(L.queueDirection(g, 0, -1), false);
  g.state = L.STATES.WIN;
  assert.equal(L.queueDirection(g, 0, -1), false);
  assert.equal(g.events.filter((e) => e.type === "turn").length, 1);
});

test("rechaza el giro de 180 grados y la misma dirección repetida", () => {
  const g = L.startGame(makeGame());
  L.queueDirection(g, 0, 1); // abajo
  assert.equal(L.queueDirection(g, 0, -1), false); // arriba: reversa
  assert.equal(L.queueDirection(g, 0, 1), false); // abajo otra vez
});

test("la cola de giros tiene un máximo de dos", () => {
  const g = L.startGame(makeGame());
  L.queueDirection(g, 0, 1);
  L.queueDirection(g, -1, 0);
  assert.equal(L.queueDirection(g, 0, -1), false);
  assert.equal(g.inputQueue.length, 2);
});

test("pausar y reanudar solo actúa en PLAYING/PAUSED", () => {
  const g = L.startGame(makeGame());
  assert.equal(L.togglePause(g), L.STATES.READY);
  L.queueDirection(g, 0, 1);
  assert.equal(L.togglePause(g), L.STATES.PAUSED);
  assert.equal(L.togglePause(g), L.STATES.PLAYING);
});

test("comer suma puntos, hace crecer la serpiente y reaparece la manzana", () => {
  const g = L.startGame(makeGame());
  L.queueDirection(g, 1, 0);
  const next = { x: g.snake[0].x + 1, y: g.snake[0].y };
  placeApple(g, next.x, next.y);
  const len = g.snake.length;
  L.step(g);
  assert.equal(g.score, CFG.POINTS_PER_APPLE);
  assert.equal(g.snake.length, len + 1);
  assert.equal(g.prevSnake.length, g.snake.length);
  assert.notDeepEqual({ x: g.apple.x, y: g.apple.y }, next);
  assert.ok(g.events.some((e) => e.type === "eat"));
});

test("sin comer, la longitud se mantiene", () => {
  const g = L.startGame(makeGame());
  placeApple(g, 0, 0);
  const len = g.snake.length;
  L.step(g);
  assert.equal(g.snake.length, len);
  assert.equal(g.prevSnake.length, len);
});

test("chocar con el muro termina la partida en modo muros", () => {
  const g = L.startGame(makeGame({ mode: "muros" }));
  g.snake = [{ x: g.cols - 1, y: 3 }, { x: g.cols - 2, y: 3 }];
  g.prevSnake = g.snake.map((s) => ({ ...s }));
  placeApple(g, 0, 0);
  L.step(g);
  assert.equal(g.state, L.STATES.GAMEOVER);
  assert.ok(g.events.some((e) => e.type === "gameover"));
});

test("en modo envolvente se atraviesa el muro", () => {
  const g = L.startGame(makeGame({ mode: "envolvente" }));
  g.state = L.STATES.PLAYING;
  g.snake = [{ x: g.cols - 1, y: 3 }, { x: g.cols - 2, y: 3 }];
  g.prevSnake = g.snake.map((s) => ({ ...s }));
  placeApple(g, 0, 0);
  L.step(g);
  assert.equal(g.state, L.STATES.PLAYING);
  assert.deepEqual(g.snake[0], { x: 0, y: 3 });
});

test("en modo envolvente también se atraviesa el borde superior", () => {
  const g = L.startGame(makeGame({ mode: "envolvente" }));
  g.direction = { x: 0, y: -1 };
  g.snake = [{ x: 5, y: 0 }, { x: 5, y: 1 }];
  g.prevSnake = g.snake.map((s) => ({ ...s }));
  placeApple(g, 0, 0);
  L.step(g);
  assert.deepEqual(g.snake[0], { x: 5, y: g.rows - 1 });
});

test("chocar con el propio cuerpo termina la partida", () => {
  const g = L.startGame(makeGame());
  // Cabeza (5,5) bajando hacia (5,6), que es un segmento del cuerpo que no es la cola
  g.snake = [{ x: 5, y: 5 }, { x: 4, y: 5 }, { x: 4, y: 6 }, { x: 5, y: 6 }, { x: 6, y: 6 }];
  g.prevSnake = g.snake.map((s) => ({ ...s }));
  g.direction = { x: 0, y: 1 };
  placeApple(g, 0, 0);
  L.step(g);
  assert.equal(g.state, L.STATES.GAMEOVER);
});

test("la cola se puede perseguir cuando no se come", () => {
  const g = L.startGame(makeGame());
  g.state = L.STATES.PLAYING;
  // Cabeza en (5,5) moviéndose a la derecha; la cola está en (6,4) y sube hacia (5,4)
  g.snake = [{ x: 5, y: 5 }, { x: 5, y: 4 }, { x: 6, y: 4 }, { x: 6, y: 5 }];
  g.prevSnake = g.snake.map((s) => ({ ...s }));
  g.direction = { x: 0, y: -1 };
  placeApple(g, 0, 0);
  // Gira a la derecha hacia (6,5), que es la cola y se libera en este paso
  g.inputQueue = [{ x: 1, y: 0 }];
  L.step(g);
  assert.equal(g.state, L.STATES.PLAYING);
});

test("completar el tablero termina en victoria", () => {
  const g = L.startGame(makeGame());
  const total = g.cols * g.rows;
  // Serpiente de longitud total-1 que ocupa todo menos (0,0) y la cabeza en (1,0).
  // Al comer la última manzana en (0,0), la longitud llega a total.
  const cells = [];
  for (let i = 0; i < total; i++) {
    cells.push({ x: i % g.cols, y: Math.floor(i / g.cols) });
  }
  const others = cells.filter((c) => !(c.x === 0 && c.y === 0) && !(c.x === 1 && c.y === 0));
  g.snake = [{ x: 1, y: 0 }, ...others];
  g.prevSnake = g.snake.map((s) => ({ ...s }));
  g.direction = { x: -1, y: 0 };
  placeApple(g, 0, 0);
  L.step(g);
  assert.equal(g.state, L.STATES.WIN);
  assert.ok(g.events.some((e) => e.type === "win"));
});

test("la manzana nunca aparece sobre la serpiente", () => {
  const g = L.startGame(makeGame({ rng: Math.random }));
  for (let i = 0; i < 200; i++) {
    L.spawnApple(g);
    assert.ok(!g.snake.some((s) => s.x === g.apple.x && s.y === g.apple.y));
  }
});

test("la velocidad sube por escalones y se limita a la máxima de la dificultad", () => {
  const g = L.startGame(makeGame({ difficulty: "facil" }));
  const d = CFG.DIFFICULTIES.facil;
  g.score = 10 * 300; // muchos puntos para llegar al tope
  g.highScore = g.score;
  g.snake = [{ x: 5, y: 5 }, { x: 4, y: 5 }];
  g.prevSnake = g.snake.map((s) => ({ ...s }));
  placeApple(g, 6, 5);
  g.direction = { x: 1, y: 0 };
  L.step(g);
  assert.equal(g.moveSpeed, d.maxSpeed);
  assert.ok(g.events.some((e) => e.type === "speedup"));
});

test("registra un nuevo récord", () => {
  const g = L.startGame(makeGame({ highScore: 5 }));
  g.snake = [{ x: 5, y: 5 }, { x: 4, y: 5 }];
  g.prevSnake = g.snake.map((s) => ({ ...s }));
  placeApple(g, 6, 5);
  g.direction = { x: 1, y: 0 };
  L.step(g);
  assert.equal(g.highScore, CFG.POINTS_PER_APPLE);
  assert.ok(g.events.some((e) => e.type === "highscore" && e.value === CFG.POINTS_PER_APPLE));
});

test("los ajustes solo cambian fuera de una partida", () => {
  const g = makeGame();
  assert.equal(L.setSettings(g, { difficulty: "dificil", mode: "envolvente" }), true);
  assert.equal(g.wrap, true);
  assert.equal(g.baseSpeed, CFG.DIFFICULTIES.dificil.baseSpeed);
  L.startGame(g);
  assert.equal(L.setSettings(g, { mode: "muros" }), false);
  assert.equal(g.mode, "envolvente");
});

test("wrapDelta toma el camino más corto en un eje circular", () => {
  assert.equal(L.wrapDelta(27, 28), -1);
  assert.equal(L.wrapDelta(-27, 28), 1);
  assert.equal(L.wrapDelta(1, 28), 1);
});
