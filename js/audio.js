// Audio procedural (Web Audio API).
(function () {
  let enabled = true;
  let audioCtx = null;

  function playTone(freq, endFreq, duration, type = "sine", volume = 0.12) {
    if (!enabled) return;
    try {
      if (!audioCtx) {
        audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      }
      if (audioCtx.state === "suspended") {
        audioCtx.resume().catch(() => {});
      }

      const now = audioCtx.currentTime;
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now);
      osc.frequency.exponentialRampToValueAtTime(endFreq, now + duration);

      gain.gain.setValueAtTime(volume, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start();
      osc.stop(now + duration);
    } catch (_) {
      // El navegador puede bloquear el audio antes de una interacción
    }
  }

  window.SnakeAudio = {
    setEnabled(value) {
      enabled = !!value;
    },
    isEnabled() {
      return enabled;
    },
    turn() {
      playTone(210, 290, 0.06, "triangle", 0.05);
    },
    eat() {
      playTone(420, 780, 0.13, "sine", 0.14);
      setTimeout(() => playTone(620, 960, 0.12, "triangle", 0.09), 55);
    },
    speedUp() {
      playTone(520, 1040, 0.18, "square", 0.05);
    },
    crash() {
      playTone(170, 52, 0.34, "sawtooth", 0.16);
    },
    win() {
      playTone(523, 784, 0.25, "triangle", 0.12);
      setTimeout(() => playTone(784, 1046, 0.3, "triangle", 0.12), 160);
    }
  };
})();
