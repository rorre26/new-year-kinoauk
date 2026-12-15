(() => {
  // 1. Новогодняя гирлянда сверху
  function initGarland() {
    const container = document.getElementById('garland-bulbs');
    if (!container) return;
    const count = Math.max(14, Math.min(34, Math.floor(window.innerWidth / 44)));
    container.innerHTML = '';
    for (let i = 0; i < count; i++) {
      const bulb = document.createElement('span');
      bulb.className = `g-bulb c${i % 4}`;
      container.appendChild(bulb);
    }
  }

  // 2. Снегопад + мерцающие фольгированные звёздочки как на мудборде
  function initSnowfall() {
    const canvas = document.getElementById('snow-canvas');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    let width = 0;
    let height = 0;
    let items = [];

    function drawStar(x, y, outerR, rot, fill, stroke) {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(rot);
      ctx.beginPath();
      for (let i = 0; i < 5; i++) {
        const a1 = (i * Math.PI * 2) / 5 - Math.PI / 2;
        const a2 = a1 + Math.PI / 5;
        ctx.lineTo(Math.cos(a1) * outerR, Math.sin(a1) * outerR);
        ctx.lineTo(Math.cos(a2) * outerR * 0.44, Math.sin(a2) * outerR * 0.44);
      }
      ctx.closePath();
      ctx.fillStyle = fill;
      ctx.fill();
      if (stroke) {
        ctx.lineWidth = 1;
        ctx.strokeStyle = stroke;
        ctx.stroke();
      }
      ctx.restore();
    }

    function resize() {
      width = canvas.width = window.innerWidth;
      height = canvas.height = window.innerHeight;
      const target = Math.min(95, Math.max(42, Math.floor((width * height) / 18500)));
      if (items.length === 0) {
        items = Array.from({ length: target }, (_, i) => createItem(true, i % 4 === 0));
      } else if (items.length < target) {
        while (items.length < target) items.push(createItem(true, items.length % 4 === 0));
      } else if (items.length > target) {
        items.length = target;
      }
    }

    function createItem(randomY = false, isStar = false) {
      const r = isStar ? 4 + Math.random() * 4.5 : 1.3 + Math.random() * 2.5;
      return {
        isStar,
        starKind: Math.random() > 0.45 ? 'gold' : 'silver',
        x: Math.random() * width,
        y: randomY ? Math.random() * height : -12,
        r,
        rot: Math.random() * Math.PI * 2,
        vRot: (Math.random() - 0.5) * 0.025,
        speedY: isStar ? 0.32 + Math.random() * 0.42 : 0.45 + r * 0.3,
        driftPhase: Math.random() * Math.PI * 2,
        driftAmp: 0.25 + Math.random() * 0.55,
        opacity: isStar ? 0.65 + Math.random() * 0.35 : 0.3 + Math.random() * 0.55,
      };
    }

    function tick() {
      ctx.clearRect(0, 0, width, height);
      for (const f of items) {
        f.driftPhase += 0.014;
        f.y += f.speedY;
        f.x += Math.sin(f.driftPhase) * f.driftAmp;
        f.rot += f.vRot;

        if (f.y > height + 14) {
          f.y = -12;
          f.x = Math.random() * width;
        }
        if (f.x > width + 14) f.x = -12;
        if (f.x < -14) f.x = width + 14;

        if (f.isStar) {
          const twinkle = 0.72 + Math.sin(f.driftPhase * 2.2) * 0.28;
          ctx.save();
          ctx.globalAlpha = f.opacity * twinkle;
          const fill = f.starKind === 'gold' ? '#ffd95e' : '#e6ebf0';
          const stroke = 'rgba(25, 19, 13, 0.55)';
          drawStar(f.x, f.y, f.r, f.rot, fill, stroke);
          ctx.restore();
        } else {
          ctx.beginPath();
          ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
          ctx.fillStyle = `rgba(255, 250, 238, ${f.opacity})`;
          ctx.fill();
        }
      }
      requestAnimationFrame(tick);
    }

    resize();
    window.addEventListener('resize', resize);
    requestAnimationFrame(tick);
  }

  // 3. Новогодний салют из золотой фольги и глиттер-звёзд
  const ConfettiEngine = (() => {
    const canvas = document.getElementById('confetti-canvas');
    const ctx = canvas ? canvas.getContext('2d') : null;
    const colors = ['#ffd95e', '#c82b27', '#dfe4ea', '#f7efe0', '#2b7a47', '#25488e'];
    let particles = [];
    let running = false;

    function resize() {
      if (!canvas) return;
      canvas.width = window.innerWidth;
      canvas.height = window.innerHeight;
    }

    function launch(count = 140) {
      if (!canvas || !ctx) return;
      resize();
      const origins = [
        { x: canvas.width * 0.25, y: canvas.height * 0.55 },
        { x: canvas.width * 0.5, y: canvas.height * 0.42 },
        { x: canvas.width * 0.75, y: canvas.height * 0.55 },
      ];

      for (let i = 0; i < count; i++) {
        const origin = origins[i % origins.length];
        const angle = -Math.PI / 2 + (Math.random() - 0.5) * 2.1;
        const speed = 5 + Math.random() * 11;
        particles.push({
          x: origin.x + (Math.random() - 0.5) * 40,
          y: origin.y + (Math.random() - 0.5) * 30,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed - 2,
          w: 7 + Math.random() * 6,
          h: 5 + Math.random() * 6,
          rot: Math.random() * Math.PI * 2,
          vRot: (Math.random() - 0.5) * 0.25,
          color: colors[i % colors.length],
          star: i % 3 === 0,
          alpha: 1,
        });
      }

      if (!running) {
        running = true;
        requestAnimationFrame(step);
      }
    }

    function step() {
      if (!ctx || !canvas) return;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      particles = particles.filter((p) => p.alpha > 0.02 && p.y < canvas.height + 40);

      for (const p of particles) {
        p.vy += 0.22;
        p.vx *= 0.992;
        p.x += p.vx;
        p.y += p.vy;
        p.rot += p.vRot;
        if (p.y > canvas.height * 0.75) {
          p.alpha -= 0.018;
        }

        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.globalAlpha = Math.max(0, p.alpha);
        ctx.fillStyle = p.color;
        ctx.strokeStyle = '#19130d';
        ctx.lineWidth = 1;
        if (p.star) {
          ctx.beginPath();
          for (let j = 0; j < 5; j++) {
            const a1 = (j * Math.PI * 2) / 5 - Math.PI / 2;
            const a2 = a1 + Math.PI / 5;
            ctx.lineTo(Math.cos(a1) * p.w * 0.8, Math.sin(a1) * p.w * 0.8);
            ctx.lineTo(Math.cos(a2) * p.w * 0.36, Math.sin(a2) * p.w * 0.36);
          }
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
        } else {
          ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
          ctx.strokeRect(-p.w / 2, -p.h / 2, p.w, p.h);
        }
        ctx.restore();
      }

      if (particles.length > 0) {
        requestAnimationFrame(step);
      } else {
        running = false;
        ctx.clearRect(0, 0, canvas.width, canvas.height);
      }
    }

    window.addEventListener('resize', resize);
    resize();
    return { launch };
  })();

  // 4. Колесо фортуны в палитре коллажа и винтажного аниме
  const WheelRenderer = (() => {
    const slices = [
      { bg: '#c82b27', text: '#fff8ea' }, // красный крафт
      { bg: '#245e38', text: '#fff8ea' }, // еловый зелёный
      { bg: '#e5b83b', text: '#19130d' }, // золотая фольга
      { bg: '#f3ead6', text: '#19130d' }, // газетный крем
      { bg: '#25488e', text: '#fff8ea' }, // синий штамп
      { bg: '#7d2236', text: '#fff8ea' }, // бордо
    ];

    let canvas = null;
    let ctx = null;
    let pointerEl = null;
    let currentRotation = 0;
    let currentMovies = [];
    let animFrame = null;
    let lastTickSlice = -1;

    function init() {
      canvas = document.getElementById('wheel-canvas');
      pointerEl = document.getElementById('wheel-pointer');
      if (canvas) {
        ctx = canvas.getContext('2d');
      }
      buildRimLights();
    }

    function buildRimLights() {
      const container = document.getElementById('wheel-lights');
      if (!container) return;
      container.innerHTML = '';
      const total = 24;
      for (let i = 0; i < total; i++) {
        const bulb = document.createElement('span');
        bulb.className = 'wheel-bulb';
        const deg = (i * 360) / total;
        bulb.style.setProperty('--t', `rotate(${deg}deg) translate(220px)`);
        bulb.style.transform = `rotate(${deg}deg) translate(220px)`;
        container.appendChild(bulb);
      }
      updateLightsRadius();
      window.addEventListener('resize', updateLightsRadius);
    }

    function updateLightsRadius() {
      const container = document.getElementById('wheel-lights');
      if (!container) return;
      const size = container.clientWidth || 440;
      const radius = size / 2 + 4;
      const bulbs = container.querySelectorAll('.wheel-bulb');
      const total = bulbs.length;
      bulbs.forEach((bulb, i) => {
        const deg = (i * 360) / total;
        bulb.style.setProperty('--t', `rotate(${deg}deg) translate(${radius}px)`);
        bulb.style.transform = `rotate(${deg}deg) translate(${radius}px)`;
      });
    }

    function truncateLabel(text, maxWidth) {
      if (!ctx) return text;
      if (ctx.measureText(text).width <= maxWidth) return text;
      let trimmed = text;
      while (trimmed.length > 3 && ctx.measureText(trimmed + '…').width > maxWidth) {
        trimmed = trimmed.slice(0, -1);
      }
      return trimmed + '…';
    }

    function draw(movies, rotation = currentRotation) {
      currentMovies = movies || [];
      currentRotation = rotation;
      if (!canvas || !ctx) return;

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const size = 540;
      if (canvas.width !== size * dpr) {
        canvas.width = size * dpr;
        canvas.height = size * dpr;
      }
      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, size, size);

      const cx = size / 2;
      const cy = size / 2;
      const radius = size / 2 - 8;
      const list = currentMovies.length > 0 ? currentMovies : [{ title: 'Добавьте фильмы', weight: 1 }];
      const count = list.length;
      const weights = list.map((m) => Math.max(1, Number(m.weight) || 1));
      const totalWeight = weights.reduce((a, b) => a + b, 0);
      const sliceAngles = weights.map((w) => (Math.PI * 2 * w) / totalWeight);

      let cursor = rotation;
      for (let i = 0; i < count; i++) {
        const slice = sliceAngles[i];
        const start = cursor;
        const end = start + slice;
        cursor = end;
        const scheme = slices[i % slices.length];

        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.arc(cx, cy, radius, start, end);
        ctx.closePath();

        ctx.fillStyle = scheme.bg;
        ctx.fill();

        ctx.lineWidth = 2.6;
        ctx.strokeStyle = '#19130d';
        ctx.stroke();

        // Текст сектора (переворачиваем на левой половине колеса, чтобы всегда читался ровно)
        ctx.save();
        ctx.translate(cx, cy);
        const midAngle = start + slice / 2;
        const normCos = Math.cos(midAngle);
        if (normCos < 0) {
          ctx.rotate(midAngle + Math.PI);
          ctx.textAlign = 'left';
        } else {
          ctx.rotate(midAngle);
          ctx.textAlign = 'right';
        }
        ctx.textBaseline = 'middle';

        const fontSize = count > 14 ? 12 : count > 9 ? 14 : 16;
        ctx.font = `800 ${fontSize}px Montserrat, sans-serif`;
        ctx.fillStyle = scheme.text;

        const maxTextW = radius - 86;
        const rawTitle = weights[i] > 1 ? `${list[i].title} ×${weights[i]}` : list[i].title;
        const label = truncateLabel(rawTitle, maxTextW);
        ctx.fillText(label, normCos < 0 ? -(radius - 24) : radius - 24, 0);
        ctx.restore();
      }

      // Декоративные заклёпки на границах секторов
      let pegAngle = rotation;
      for (let i = 0; i < count; i++) {
        const px = cx + Math.cos(pegAngle) * (radius - 10);
        const py = cy + Math.sin(pegAngle) * (radius - 10);
        ctx.beginPath();
        ctx.arc(px, py, 5, 0, Math.PI * 2);
        ctx.fillStyle = '#ffd95e';
        ctx.fill();
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = '#19130d';
        ctx.stroke();
        pegAngle += sliceAngles[i];
      }

      ctx.restore();
    }

    function spinToWinner({ movies, winnerIndex, durationMs = 6200, extraTurns = 6, offsetFraction = 0.5, onComplete }) {
      if (animFrame) cancelAnimationFrame(animFrame);
      if (!movies || movies.length === 0) return;

      const twoPi = Math.PI * 2;
      const weights = movies.map((m) => Math.max(1, Number(m.weight) || 1));
      const totalWeight = weights.reduce((a, b) => a + b, 0);
      const sliceAngles = weights.map((w) => (twoPi * w) / totalWeight);
      const cumStarts = [];
      let acc = 0;
      for (const a of sliceAngles) {
        cumStarts.push(acc);
        acc += a;
      }

      const pointerAngle = -Math.PI / 2;
      const targetLocal = cumStarts[winnerIndex] + offsetFraction * sliceAngles[winnerIndex];
      const desiredEndMod = (((pointerAngle - targetLocal) % twoPi) + twoPi) % twoPi;
      const startRot = currentRotation;
      const startMod = ((startRot % twoPi) + twoPi) % twoPi;
      let deltaMod = desiredEndMod - startMod;
      if (deltaMod <= 0) deltaMod += twoPi;

      const totalDelta = extraTurns * twoPi + deltaMod;
      const startTime = performance.now();
      lastTickSlice = -1;

      function frame(now) {
        const elapsed = now - startTime;
        const t = Math.min(1, elapsed / durationMs);
        const eased = 1 - Math.pow(1 - t, 4.5);
        const rot = startRot + totalDelta * eased;

        draw(movies, rot);

        const rel = (((pointerAngle - rot) % twoPi) + twoPi) % twoPi;
        let activeSlice = 0;
        for (let i = 0; i < cumStarts.length; i++) {
          if (rel >= cumStarts[i] && rel < cumStarts[i] + sliceAngles[i]) {
            activeSlice = i;
            break;
          }
        }
        if (activeSlice !== lastTickSlice && t < 0.995) {
          lastTickSlice = activeSlice;
          window.FestiveAudio?.playTick();
          if (pointerEl) {
            pointerEl.style.transform = 'translateX(-50%) rotate(-18deg)';
            setTimeout(() => {
              if (pointerEl) pointerEl.style.transform = 'translateX(-50%) rotate(0deg)';
            }, 55);
          }
        }

        if (t < 1) {
          animFrame = requestAnimationFrame(frame);
        } else {
          animFrame = null;
          if (pointerEl) pointerEl.style.transform = 'translateX(-50%) rotate(0deg)';
          if (typeof onComplete === 'function') onComplete();
        }
      }

      animFrame = requestAnimationFrame(frame);
    }

    return {
      init,
      draw,
      spinToWinner,
      updateLightsRadius,
    };
  })();

  window.addEventListener('DOMContentLoaded', () => {
    initGarland();
    initSnowfall();
    WheelRenderer.init();
  });
  window.addEventListener('resize', initGarland);

  window.ConfettiEngine = ConfettiEngine;
  window.WheelRenderer = WheelRenderer;
})();
