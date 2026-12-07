// Capa DOM: eventos de teclado, táctiles y botones; actualización de HUD y overlay.
// No contiene reglas del juego: avisa mediante los callbacks recibidos en init().
(function () {
  const $ = (id) => document.getElementById(id);

  const els = {
    canvas: $("game-canvas"),
    score: $("score"),
    highScore: $("high-score"),
    speed: $("speed-level"),
    overlay: $("overlay"),
    overlayTitle: $("overlay-title"),
    overlaySubtitle: $("overlay-subtitle"),
    overlayHint: $("overlay-hint"),
    leaderboard: $("leaderboard"),
    btnStart: $("btn-start"),
    btnPause: $("btn-pause"),
    btnRestart: $("btn-restart"),
    btnSound: $("btn-sound"),
    difficulty: $("difficulty"),
    mode: $("mode"),
    dpad: document.querySelectorAll("[data-dir]")
  };

  const DIRS = {
    ArrowUp: { x: 0, y: -1 },
    ArrowDown: { x: 0, y: 1 },
    ArrowLeft: { x: -1, y: 0 },
    ArrowRight: { x: 1, y: 0 }
  };
  const DIR_BY_NAME = { up: DIRS.ArrowUp, down: DIRS.ArrowDown, left: DIRS.ArrowLeft, right: DIRS.ArrowRight };

  const SWIPE_MIN_PX = 24;
  let cb = {};

  function onKeyDown(e) {
    // Mantener una tecla pulsada no debe repetir acciones (pausar, reiniciar, etc.)
    if (e.repeat) return;
    // Los selectores conservan sus propias flechas
    if (e.target && e.target.tagName === "SELECT") return;

    const dir = DIRS[e.key];
    if (dir) {
      e.preventDefault();
      cb.onDirection(dir);
      return;
    }
    if (e.key === " ") {
      e.preventDefault();
      cb.onTogglePause();
      return;
    }
    if (e.key === "r" || e.key === "R") {
      cb.onRestart();
    }
  }

  function bindSwipe() {
    let start = null;
    els.canvas.addEventListener("pointerdown", (e) => {
      if (e.pointerType !== "touch") return;
      start = { x: e.clientX, y: e.clientY };
    });
    els.canvas.addEventListener("pointerup", (e) => {
      if (!start) return;
      const dx = e.clientX - start.x;
      const dy = e.clientY - start.y;
      start = null;
      if (Math.hypot(dx, dy) < SWIPE_MIN_PX) return;
      if (Math.abs(dx) > Math.abs(dy)) cb.onDirection(dx > 0 ? DIRS.ArrowRight : DIRS.ArrowLeft);
      else cb.onDirection(dy > 0 ? DIRS.ArrowDown : DIRS.ArrowUp);
    });
    els.canvas.addEventListener("pointercancel", () => {
      start = null;
    });
  }

  function fillSelect(select, options, value) {
    select.innerHTML = "";
    for (const [key, label] of options) {
      const opt = document.createElement("option");
      opt.value = key;
      opt.textContent = label;
      select.appendChild(opt);
    }
    select.value = value;
  }

  window.SnakeUI = {
    init(callbacks) {
      cb = callbacks;

      window.addEventListener("keydown", onKeyDown);
      els.btnStart.addEventListener("click", () => cb.onStartButton());
      els.btnPause.addEventListener("click", () => cb.onTogglePause());
      els.btnRestart.addEventListener("click", () => cb.onRestart());
      els.btnSound.addEventListener("click", () => cb.onSoundToggle());

      els.difficulty.addEventListener("change", () => cb.onSettingsChange({ difficulty: els.difficulty.value }));
      els.mode.addEventListener("change", () => cb.onSettingsChange({ mode: els.mode.value }));

      els.dpad.forEach((btn) => {
        btn.addEventListener("click", () => cb.onDirection(DIR_BY_NAME[btn.dataset.dir]));
      });

      bindSwipe();
    },

    setSettingsOptions(difficulties, modes, current) {
      fillSelect(
        els.difficulty,
        Object.entries(difficulties).map(([k, v]) => [k, v.label]),
        current.difficulty
      );
      fillSelect(
        els.mode,
        Object.entries(modes).map(([k, v]) => [k, v.label]),
        current.mode
      );
    },

    setSettingsValues(values) {
      if (values.difficulty) els.difficulty.value = values.difficulty;
      if (values.mode) els.mode.value = values.mode;
    },

    setSettingsEnabled(enabled) {
      els.difficulty.disabled = !enabled;
      els.mode.disabled = !enabled;
    },

    updateHud({ score, highScore, multiplier }) {
      els.score.textContent = score;
      els.highScore.textContent = highScore;
      els.speed.textContent = `${multiplier.toFixed(1)}x`;
      els.canvas.setAttribute("aria-label", `Tablero de juego. Puntos: ${score}. Récord: ${highScore}.`);
    },

    bumpSpeed() {
      const card = els.speed.parentElement;
      card.classList.remove("bump");
      void card.offsetWidth; // reiniciar la animación
      card.classList.add("bump");
    },

    setPauseLabel(text) {
      els.btnPause.textContent = text;
    },

    setSoundState(enabled) {
      els.btnSound.textContent = enabled ? "🔊" : "🔇";
      els.btnSound.setAttribute("aria-pressed", String(enabled));
      els.btnSound.setAttribute("aria-label", enabled ? "Sonido activado" : "Sonido desactivado");
    },

    // opts: { visible, title, subtitle, button, hint, leaderboard: string[] | null }
    setOverlay(opts) {
      els.overlay.classList.toggle("visible", !!opts.visible);
      els.overlayTitle.textContent = opts.title;
      els.overlaySubtitle.textContent = opts.subtitle;
      els.btnStart.textContent = opts.button;

      els.overlayHint.textContent = opts.hint || "";
      els.overlayHint.hidden = !opts.hint;

      els.leaderboard.innerHTML = "";
      if (opts.leaderboard && opts.leaderboard.length) {
        for (const line of opts.leaderboard) {
          const li = document.createElement("li");
          li.textContent = line;
          els.leaderboard.appendChild(li);
        }
        els.leaderboard.hidden = false;
      } else {
        els.leaderboard.hidden = true;
      }
    }
  };
})();
