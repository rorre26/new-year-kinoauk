window.FestiveAudio = (() => {
  let ctx = null;
  let enabled = localStorage.getItem('kinoauk_sound') !== '0';

  function getContext() {
    if (!enabled) return null;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    if (!ctx) {
      ctx = new AudioCtx();
    }
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    return ctx;
  }

  // Разблокируем Web Audio на iOS Safari при первом касании экрана
  function unlockOnGesture() {
    if (!enabled) return;
    getContext();
    window.removeEventListener('touchstart', unlockOnGesture);
    window.removeEventListener('pointerdown', unlockOnGesture);
  }
  window.addEventListener('touchstart', unlockOnGesture, { passive: true });
  window.addEventListener('pointerdown', unlockOnGesture, { passive: true });

  function playTone(freq, startOffset, duration, type = 'sine', volume = 0.12) {
    const audio = getContext();
    if (!audio) return;
    const now = audio.currentTime + startOffset;
    const osc = audio.createOscillator();
    const gain = audio.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(volume, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(gain);
    gain.connect(audio.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  function playAddChime() {
    if (!enabled) return;
    playTone(523.25, 0, 0.18, 'triangle', 0.1);
    playTone(659.25, 0.07, 0.22, 'triangle', 0.1);
    playTone(783.99, 0.14, 0.32, 'sine', 0.11);
  }

  function playTick() {
    if (!enabled) return;
    playTone(920, 0, 0.035, 'triangle', 0.06);
  }

  function playGiftHop(index = 0) {
    if (!enabled) return;
    const scale = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5];
    const freq = scale[index % scale.length];
    playTone(freq, 0, 0.11, 'sine', 0.08);
  }

  function playFanfare() {
    if (!enabled) return;
    const notes = [
      [523.25, 0, 0.18],
      [659.25, 0.1, 0.18],
      [783.99, 0.2, 0.2],
      [1046.5, 0.32, 0.55],
      [783.99, 0.45, 0.22],
      [1046.5, 0.58, 0.75],
    ];
    for (const [f, offset, dur] of notes) {
      playTone(f, offset, dur, 'triangle', 0.12);
    }
    playTone(261.63, 0.32, 0.85, 'sine', 0.08);
  }

  function isEnabled() {
    return enabled;
  }

  function toggle() {
    enabled = !enabled;
    localStorage.setItem('kinoauk_sound', enabled ? '1' : '0');
    if (enabled) playAddChime();
    return enabled;
  }

  return {
    isEnabled,
    toggle,
    playAddChime,
    playTick,
    playGiftHop,
    playFanfare,
  };
})();
