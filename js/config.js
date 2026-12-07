// Configuración global del juego y utilidades de almacenamiento.
// Funciona en el navegador (window.SnakeConfig) y en Node (para las pruebas).
(function () {
  const isNode = typeof module === "object" && !!module.exports;

  const Store = {
    get(key, fallback) {
      try {
        const raw = localStorage.getItem(key);
        return raw === null ? fallback : JSON.parse(raw);
      } catch (_) {
        // localStorage puede no estar disponible (modo privado, bloqueo de cookies, etc.)
        return fallback;
      }
    },
    set(key, value) {
      try {
        localStorage.setItem(key, JSON.stringify(value));
      } catch (_) {
        // Sin persistencia: el juego sigue funcionando
      }
    }
  };

  const api = {
    CELL_SIZE: 30,
    COLS: 28,
    ROWS: 20,
    CANVAS_WIDTH: 840,
    CANVAS_HEIGHT: 600,

    POINTS_PER_APPLE: 10,
    SPEED_STEP_EVERY: 30, // cada cuántos puntos sube la velocidad
    SPEED_STEP: 0.45,     // incremento de velocidad (celdas/s) por cada escalón

    DIFFICULTIES: {
      facil: { label: "Fácil", baseSpeed: 4.8, maxSpeed: 11 },
      normal: { label: "Normal", baseSpeed: 6.2, maxSpeed: 14.5 },
      dificil: { label: "Difícil", baseSpeed: 8, maxSpeed: 17 }
    },

    MODES: {
      muros: { label: "Muros", wrap: false },
      envolvente: { label: "Envolvente", wrap: true }
    },

    DEFAULT_SETTINGS: { difficulty: "normal", mode: "muros" },

    LEADERBOARD_SIZE: 5,

    STORAGE_KEYS: {
      highScore: "snake_realistic_highscore", // misma clave que la versión anterior
      settings: "snake_settings",
      leaderboard: "snake_leaderboard"
    },

    Store
  };

  if (isNode) {
    module.exports = api;
  } else {
    window.SnakeConfig = api;
  }
})();
