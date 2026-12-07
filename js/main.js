// Punto de entrada: une lógica, render, audio, UI y persistencia.
(function () {
  const CFG = window.SnakeConfig;
  const L = window.SnakeLogic;
  const A = window.SnakeAudio;
  const R = window.SnakeRenderer;
  const UI = window.SnakeUI;
  const S = L.STATES;
  const KEYS = CFG.STORAGE_KEYS;

  // --- Ajustes guardados (validados por si la clave tiene valores antiguos) ---
  const savedSettings = CFG.Store.get(KEYS.settings, {});
  const settings = Object.assign({}, CFG.DEFAULT_SETTINGS, savedSettings);
  if (!CFG.DIFFICULTIES[settings.difficulty]) settings.difficulty = CFG.DEFAULT_SETTINGS.difficulty;
  if (!CFG.MODES[settings.mode]) settings.mode = CFG.DEFAULT_SETTINGS.mode;

  const game = L.createGame({
    difficulty: settings.difficulty,
    mode: settings.mode,
    highScore: CFG.Store.get(KEYS.highScore, 0)
  });

  let dirty = true;   // hay que redibujar aunque no esté corriendo la partida
  let lastTs = 0;

  // --- Clasificación local (top N) ---
  function loadLeaderboard() {
    return CFG.Store.get(KEYS.leaderboard, []);
  }

  function recordScore(score) {
    if (score <= 0) return;
    const entries = loadLeaderboard();
    entries.push({
      score,
      difficulty: game.difficulty,
      mode: game.mode,
      date: new Date().toLocaleDateString("es-ES")
    });
    entries.sort((a, b) => b.score - a.score);
    CFG.Store.set(KEYS.leaderboard, entries.slice(0, CFG.LEADERBOARD_SIZE));
  }

  function leaderboardLines() {
    return loadLeaderboard().map((e, i) => {
      const diff = CFG.DIFFICULTIES[e.difficulty] ? CFG.DIFFICULTIES[e.difficulty].label : e.difficulty;
      const mode = CFG.MODES[e.mode] ? CFG.MODES[e.mode].label : e.mode;
      return `${i + 1}. ${e.score} pts · ${diff} · ${mode} · ${e.date}`;
    });
  }

  // --- Sincronización de la interfaz con el estado ---
  function inProgress() {
    return L.inProgress(game);
  }

  function syncUI() {
    const multiplier = game.moveSpeed / game.baseSpeed;
    UI.updateHud({ score: game.score, highScore: game.highScore, multiplier });
    UI.setSettingsEnabled(!inProgress());
    UI.setPauseLabel(game.state === S.PAUSED ? "Reanudar" : "Pausar");

    const diffLabel = CFG.DIFFICULTIES[game.difficulty].label;
    const modeLabel = CFG.MODES[game.mode].label;
    const board = leaderboardLines();

    switch (game.state) {
      case S.IDLE:
        UI.setOverlay({
          visible: true,
          title: "Listo para cazar",
          subtitle: `Modo ${modeLabel} · Dificultad ${diffLabel}. Usa las flechas para deslizarte y comer las manzanas maduras.`,
          button: "Comenzar Partida",
          hint: "",
          leaderboard: board
        });
        break;
      case S.PAUSED:
        UI.setOverlay({
          visible: true,
          title: "Juego en pausa",
          subtitle: "Presiona Espacio o haz clic en Reanudar para continuar.",
          button: "Reanudar",
          hint: "",
          leaderboard: null
        });
        break;
      case S.GAMEOVER:
        UI.setOverlay({
          visible: true,
          title: "¡Chocaste!",
          subtitle: `Puntaje final: ${game.score} puntos · Récord: ${game.highScore}`,
          button: "Jugar de nuevo",
          hint: "Pulsa R o una flecha para volver a jugar",
          leaderboard: board
        });
        break;
      case S.WIN:
        UI.setOverlay({
          visible: true,
          title: "¡Tablero completo!",
          subtitle: `Has llenado todo el jardín con ${game.score} puntos. ¡Increíble!`,
          button: "Jugar de nuevo",
          hint: "",
          leaderboard: board
        });
        break;
      default: // READY y PLAYING: la partida está en marcha
        UI.setOverlay({ visible: false, title: "", subtitle: "", button: "Reanudar", hint: "", leaderboard: null });
    }
    dirty = true;
  }

  // --- Eventos de la lógica -> efectos ---
  function handleEvents(events) {
    for (const ev of events) {
      switch (ev.type) {
        case "turn":
          A.turn();
          break;
        case "eat":
          A.eat();
          R.spawnEatParticles(ev.x, ev.y);
          break;
        case "speedup":
          A.speedUp();
          R.showToast(`¡Velocidad ${ev.multiplier.toFixed(1)}x!`);
          UI.bumpSpeed();
          break;
        case "highscore":
          CFG.Store.set(KEYS.highScore, ev.value);
          break;
        case "gameover":
          A.crash();
          recordScore(ev.score);
          break;
        case "win":
          A.win();
          recordScore(ev.score);
          break;
      }
    }
  }

  // --- Acciones del usuario ---
  function startGame() {
    L.startGame(game);
    R.reset();
    syncUI();
  }

  function onDirection(dir) {
    if (game.state === S.PAUSED) return;
    if (!inProgress()) startGame();
    L.queueDirection(game, dir.x, dir.y);
    syncUI();
  }

  function onTogglePause() {
    if (game.state === S.PLAYING || game.state === S.PAUSED) {
      L.togglePause(game);
      syncUI();
    }
  }

  function onStartButton() {
    if (game.state === S.PAUSED) onTogglePause();
    else startGame();
  }

  function onSettingsChange(partial) {
    Object.assign(settings, partial);
    L.setSettings(game, settings);
    CFG.Store.set(KEYS.settings, settings);
    syncUI();
  }

  function onSoundToggle() {
    const next = !A.isEnabled();
    A.setEnabled(next);
    UI.setSoundState(next);
  }

  // --- Bucle principal ---
  // Solo se redibuja si hay animación o cambios; en pausa y en pantallas
  // estáticas la última imagen se mantiene y no se gasta CPU.
  function loop(ts) {
    if (!lastTs) lastTs = ts;
    const dt = Math.min(0.05, (ts - lastTs) / 1000);
    lastTs = ts;

    L.advance(game, dt);

    const events = game.events;
    game.events = [];
    if (events.length) {
      handleEvents(events);
      syncUI();
    }

    if (dirty || game.state === S.PLAYING || game.state === S.READY || R.isAnimating()) {
      R.frame(game, dt);
      dirty = false;
    }

    requestAnimationFrame(loop);
  }

  // --- Arranque ---
  R.init();
  UI.setSettingsOptions(CFG.DIFFICULTIES, CFG.MODES, settings);
  UI.setSettingsValues(settings);
  UI.setSoundState(true);
  UI.init({
    onDirection,
    onTogglePause,
    onStartButton,
    onRestart: startGame,
    onSoundToggle,
    onSettingsChange
  });
  syncUI();
  requestAnimationFrame(loop);
})();
