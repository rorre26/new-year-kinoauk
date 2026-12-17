(() => {
  const REQUIRED_PICKS = 5;

  const state = {
    serverMode: false,
    defaultRoomCode: 'NY2027',
    clientId: getOrCreateClientId(),
    authorName: localStorage.getItem('kinoauk_author_name') || '',
    room: null,
    hostToken: '',
    eventSource: null,
    activeSpinId: null,
    isAnimatingSpin: false,
    pendingWinnerRoom: null,
    revealedSpinId: null,
    giftHopTimer: null,
    adminOpen: false,
    // Свайп-колода из 50 фильмов
    deck: [],
    deckIndex: 0,
    selectedMovies: [],
    skippedMovies: [],
    swipeHistory: [],
    isSwipingCard: false,
    isSubmittingPicks: false,
  };

  function getOrCreateClientId() {
    let cid = localStorage.getItem('kinoauk_client_id');
    if (!cid) {
      cid = 'u_' + Math.random().toString(36).slice(2, 11) + Date.now().toString(36);
      localStorage.setItem('kinoauk_client_id', cid);
    }
    return cid;
  }

  function shuffleArray(list) {
    const arr = [...list];
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  }

  function initSwipeDeck() {
    const all = window.MOVIE_CATALOG ? window.MOVIE_CATALOG.movies : [];
    state.deck = shuffleArray(all);
    state.deckIndex = 0;
    state.selectedMovies = [];
    state.skippedMovies = [];
    state.swipeHistory = [];
    state.isSwipingCard = false;
    state.isSubmittingPicks = false;
  }

  function showToast(msg, isError = false) {
    const container = document.getElementById('toast-container');
    if (!container) return;
    const el = document.createElement('div');
    el.className = `toast${isError ? ' error' : ''}`;
    el.textContent = msg;
    container.appendChild(el);
    setTimeout(() => {
      el.style.opacity = '0';
      el.style.transform = 'translateY(-8px)';
      el.style.transition = 'all 0.25s ease';
      setTimeout(() => el.remove(), 260);
    }, 3400);
  }

  async function api(url, options = {}) {
    const res = await fetch(url, {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        ...(options.headers || {}),
      },
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || 'Ошибка запроса к серверу');
    }
    return data;
  }

  async function detectServerMode() {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 1600);
      const res = await fetch('/api/health', { signal: controller.signal });
      clearTimeout(timer);
      if (res.ok) {
        const data = await res.json();
        if (data.defaultRoom) state.defaultRoomCode = data.defaultRoom;
        return Boolean(data && data.ok);
      }
    } catch {
      return false;
    }
    return false;
  }

  // ====== Стартовая анимация загрузки ёлочки (~3.8 сек) ======
  function runTreePreloader() {
    return new Promise((resolve) => {
      const overlay = document.getElementById('tree-preloader');
      const bar = document.getElementById('preloader-bar-fill');
      const pctEl = document.getElementById('preloader-percent');
      const statusEl = document.getElementById('preloader-status');
      if (!overlay) return resolve();

      const steps = [
        { pct: 5, sel: '.tree-trunk, .tree-snow', text: 'Выбираем пушистую ёлку...' },
        { pct: 20, sel: '.tree-tier-1', text: 'Расправляем нижние ветки...' },
        { pct: 38, sel: '.tree-tier-2', text: 'Добавляем новогоднего уюта...' },
        { pct: 54, sel: '.tree-tier-3', text: 'Готовим 50 лучших фильмов IMDb 7+...' },
        { pct: 68, sel: '.tree-tier-4', text: 'Почти готово...' },
        { pct: 78, sel: '.tree-garland', text: 'Вешаем золотую гирлянду...' },
        { pct: 86, sel: '.tree-ornaments', text: 'Развешиваем ёлочные шары...' },
        { pct: 94, sel: '.tree-star', text: 'Зажигаем звезду на макушке! ✦' },
      ];

      const totalDuration = 3800;
      const start = performance.now();
      const triggered = new Set();

      function tick(now) {
        const elapsed = now - start;
        const progress = Math.min(1, elapsed / totalDuration);
        const pct = Math.round(progress * 100);

        if (bar) bar.style.width = `${pct}%`;
        if (pctEl) pctEl.textContent = `${pct}%`;

        for (let i = 0; i < steps.length; i++) {
          if (pct >= steps[i].pct && !triggered.has(i)) {
            triggered.add(i);
            overlay.querySelectorAll(steps[i].sel).forEach((el) => el.classList.add('shown'));
            if (statusEl) statusEl.textContent = steps[i].text;
          }
        }

        if (progress < 1) {
          requestAnimationFrame(tick);
        } else {
          if (statusEl) statusEl.textContent = 'Добро пожаловать на киновечер! 🎄';
          setTimeout(() => {
            overlay.classList.add('done');
            setTimeout(() => {
              overlay.remove();
              resolve();
            }, 520);
          }, 350);
        }
      }

      requestAnimationFrame(tick);
    });
  }

  // ====== Локальный fallback ======
  const LocalStore = {
    key(code) {
      return `kinoauk_local_v3_${code}`;
    },
    getOrCreate(code) {
      try {
        const raw = localStorage.getItem(this.key(code));
        if (raw) return JSON.parse(raw);
      } catch {}
      const room = {
        code,
        title: 'Новогодний киновечер',
        picksPerUser: REQUIRED_PICKS,
        privacyMode: 'open',
        drawMode: 'wheel',
        allowAnyoneSpin: false,
        submissionsPaused: false,
        adminPin: '2027',
        stage: 'collect',
        isHost: true,
        onlineCount: 1,
        submittedCount: 0,
        hasSubmitted: false,
        movies: [],
        drawState: null,
        winner: null,
        history: [],
      };
      localStorage.setItem(this.key(code), JSON.stringify(room));
      return room;
    },
    save(room) {
      localStorage.setItem(this.key(room.code), JSON.stringify(room));
      return room;
    },
  };

  function pickWeightedIndexLocal(movies) {
    const weights = movies.map((m) => Math.max(1, Math.min(10, Number(m.weight) || 1)));
    const total = weights.reduce((a, b) => a + b, 0);
    let roll = Math.floor(Math.random() * total);
    for (let i = 0; i < weights.length; i++) {
      if (roll < weights[i]) return i;
      roll -= weights[i];
    }
    return 0;
  }

  function getPrivacyLabel(mode) {
    if (mode === 'hideAuthors') return '🕵️ Авторы скрыты';
    if (mode === 'blind') return '🎁 Тайный мешок';
    return '📖 Открытый пул';
  }

  function updateConnectionPill() {
    const pill = document.getElementById('connection-pill');
    const label = document.getElementById('connection-label');
    if (!pill || !label) return;
    if (state.serverMode) {
      pill.classList.remove('local');
      label.textContent = 'Онлайн-сервер';
    } else {
      pill.classList.add('local');
      label.textContent = 'Локальный режим';
    }
  }

  function updateSoundButton() {
    const btn = document.getElementById('sound-toggle');
    const icon = document.getElementById('sound-icon');
    if (!btn || !icon) return;
    const on = window.FestiveAudio.isEnabled();
    btn.setAttribute('aria-pressed', String(on));
    icon.textContent = on ? '🔔' : '🔕';
    const textEl = btn.querySelector('.btn-label-desktop');
    if (textEl) textEl.textContent = on ? 'Звук вкл' : 'Без звука';
  }

  // ====== Навигация ======
  function showCodeGate() {
    closeEventStream();
    state.room = null;
    document.getElementById('code-gate-view').classList.remove('hidden');
    document.getElementById('room-view').classList.add('hidden');
  }

  function showRoomView() {
    document.getElementById('code-gate-view').classList.add('hidden');
    document.getElementById('room-view').classList.remove('hidden');
  }

  function closeEventStream() {
    if (state.eventSource) {
      state.eventSource.close();
      state.eventSource = null;
    }
  }

  function connectRoomStream(code) {
    closeEventStream();
    if (!state.serverMode) return;
    const params = new URLSearchParams({
      clientId: state.clientId,
      hostToken: state.hostToken || '',
    });
    const es = new EventSource(`/api/rooms/${encodeURIComponent(code)}/events?${params.toString()}`);
    es.addEventListener('state', (ev) => {
      try {
        const room = JSON.parse(ev.data);
        applyRoomState(room);
      } catch {}
    });
    es.onerror = () => {};
    state.eventSource = es;
  }

  async function enterRoom(code, hostTokenOverride = '', adminPinParam = '') {
    const cleanCode = String(code || state.defaultRoomCode).trim().toUpperCase();
    const savedToken = hostTokenOverride || localStorage.getItem(`kinoauk_host_${cleanCode}`) || '';
    state.hostToken = savedToken;

    if (state.deck.length === 0) {
      initSwipeDeck();
    }

    if (state.serverMode) {
      const params = new URLSearchParams({
        clientId: state.clientId,
        hostToken: savedToken,
      });
      if (adminPinParam) params.set('admin', adminPinParam);

      const data = await api(`/api/rooms/${encodeURIComponent(cleanCode)}?${params.toString()}`);
      if (data.hostToken) {
        state.hostToken = data.hostToken;
        localStorage.setItem(`kinoauk_host_${cleanCode}`, data.hostToken);
        state.adminOpen = true;
      }

      const url = new URL(window.location.href);
      url.searchParams.set('room', cleanCode);
      url.searchParams.delete('admin');
      window.history.replaceState({}, '', url);

      showRoomView();
      applyRoomState(data.room);
      connectRoomStream(cleanCode);
    } else {
      const localRoom = LocalStore.getOrCreate(cleanCode);
      showRoomView();
      applyRoomState(localRoom);
    }
  }

  function showWinnerRevealOverlay(room) {
    if (!room || !room.winner) return;
    const overlay = document.getElementById('winner-reveal-overlay');
    if (!overlay) return;

    const metaParts = [];
    if (room.winner.year) metaParts.push(room.winner.year);
    if (room.winner.imdb) metaParts.push(`IMDb ★ ${Number(room.winner.imdb).toFixed(1)}`);
    document.getElementById('reveal-movie-meta').textContent =
      metaParts.length > 0 ? metaParts.join(' • ') : 'MAKE A WISH • WINTER EDITION';
    document.getElementById('reveal-movie-title').textContent = room.winner.title;
    document.getElementById('reveal-movie-author').textContent = room.winner.author || 'Друзья';

    const descEl = document.getElementById('reveal-movie-desc');
    if (room.winner.note) {
      descEl.textContent = room.winner.note;
      descEl.classList.remove('hidden');
    } else {
      descEl.classList.add('hidden');
    }

    overlay.classList.remove('hidden');
    window.FestiveAudio?.playFanfare();
    window.ConfettiEngine?.launch(150);
    setTimeout(() => window.ConfettiEngine?.launch(110), 650);
  }

  function hideWinnerRevealOverlay() {
    document.getElementById('winner-reveal-overlay')?.classList.add('hidden');
  }

  // ====== Рендеринг состояния ======
  function applyRoomState(room) {
    // Не обрываем вращение колеса/подарков, если другой клиент прислал finish-spin чуть раньше
    if (
      state.isAnimatingSpin &&
      room.stage === 'winner' &&
      room.drawState &&
      room.drawState.spinId === state.activeSpinId
    ) {
      state.pendingWinnerRoom = room;
      return;
    }

    const prevStage = state.room ? state.room.stage : null;
    const prevSubmitted = state.room ? state.room.hasSubmitted : false;
    state.room = room;

    if (room.stage !== 'winner') {
      hideWinnerRevealOverlay();
    }

    // Если ведущий очистил пул и сбросил отметку сдачи — пересобираем колоду
    if (prevSubmitted && !room.hasSubmitted && room.movies.length === 0) {
      initSwipeDeck();
    }

    if (prevStage === 'collect' && room.stage === 'draw') {
      showToast('🎄 Переходим к случайному выбору фильма!');
      window.ConfettiEngine?.launch(60);
    }

    const spinId = room.drawState?.spinId || '';
    if (room.stage === 'winner' && room.winner && spinId && spinId !== state.revealedSpinId) {
      state.revealedSpinId = spinId;
      showWinnerRevealOverlay(room);
    }

    renderRoomHeader(room);
    renderAdminPanel(room);
    renderStepper(room);
    renderStagesVisibility(room);
    renderCollectStage(room);
    renderDrawStage(room);
    renderWinnerStage(room);
  }

  function renderRoomHeader(room) {
    document.getElementById('room-title-display').textContent = room.title;
    document.getElementById('room-code-text').textContent = room.code;

    const onlineBadge = document.getElementById('online-badge');
    if (state.serverMode && typeof room.onlineCount === 'number') {
      onlineBadge.classList.remove('hidden');
      onlineBadge.textContent = `👥 ${Math.max(1, room.onlineCount)} онлайн`;
    } else {
      onlineBadge.classList.add('hidden');
    }

    const shareBtn = document.getElementById('share-native-btn');
    shareBtn.classList.toggle('hidden', !navigator.share || !state.serverMode);

    const bottomBtn = document.getElementById('bottom-admin-btn');
    if (bottomBtn) {
      if (room.isHost) {
        bottomBtn.textContent = state.adminOpen ? '🎛️ Скрыть админку' : '🎛️ Админка ведущего';
      } else {
        bottomBtn.textContent = '🔑 Админка ведущего';
      }
    }

    if (room.isHost) {
      document.getElementById('admin-login-box').classList.add('hidden');
    }
  }

  function renderAdminPanel(room) {
    const panel = document.getElementById('admin-panel');
    if (!room.isHost || !state.adminOpen) {
      panel.classList.add('hidden');
      return;
    }
    panel.classList.remove('hidden');

    document.getElementById('admin-pin-value').textContent = room.adminPin || '----';
    document.getElementById('copy-admin-link-btn').classList.toggle('hidden', !state.serverMode);
    document.getElementById('admin-logout-btn').classList.toggle('hidden', !state.serverMode);

    const votersEl = document.getElementById('admin-voters-status');
    if (votersEl) {
      const voters = Array.isArray(room.voters) ? room.voters : [];
      votersEl.textContent = voters.length > 0
        ? `Проголосовало: ${voters.length} чел. (${voters.join(', ')})`
        : 'Проголосовало: 0 чел. — ждём свайпы друзей';
    }

    const tallyBtn = document.getElementById('admin-tally-btn');
    if (tallyBtn) {
      tallyBtn.disabled = ((room.submittedCount || 0) === 0 && room.movies.length < 2) || state.isAnimatingSpin;
      tallyBtn.textContent = room.tallied
        ? '📊 Пересчитать баллы и обновить Топ-15'
        : '📊 Подсчитать баллы и собрать Топ-15';
    }

    const spinNowBtn = document.getElementById('admin-spin-now-btn');
    const isWheel = room.drawMode !== 'gifts';
    spinNowBtn.textContent = isWheel ? '🎡 Крутить колесо сейчас!' : '🎁 Открыть случайный подарок!';
    spinNowBtn.disabled = room.movies.length < 2 || state.isAnimatingSpin;

    const pauseBtn = document.getElementById('admin-toggle-pause-btn');
    pauseBtn.textContent = room.submissionsPaused
      ? '▶️ Возобновить приём'
      : '⏸️ Приостановить приём';

    document.getElementById('admin-stage-draw-btn').disabled = room.movies.length < 2;
    document.getElementById('admin-reroll-remove-btn').disabled = room.stage !== 'winner' || room.movies.length <= 2;

    const activeId = document.activeElement ? document.activeElement.id : '';
    if (activeId !== 'setting-title') document.getElementById('setting-title').value = room.title;
    if (activeId !== 'setting-privacy') document.getElementById('setting-privacy').value = room.privacyMode;
    if (activeId !== 'setting-draw-mode') document.getElementById('setting-draw-mode').value = room.drawMode;
    if (activeId !== 'setting-pin') document.getElementById('setting-pin').value = room.adminPin || '';
    document.getElementById('setting-anyone-spin').checked = Boolean(room.allowAnyoneSpin);

    const listData = room.adminMovies || room.movies || [];
    const totalWeight = listData.reduce((acc, m) => acc + Math.max(1, Number(m.weight) || 1), 0);
    document.getElementById('admin-total-weight-chip').textContent = `Всего билетов: ${totalWeight}`;

    const emptyEl = document.getElementById('admin-movies-empty');
    const listEl = document.getElementById('admin-movies-list');
    emptyEl.classList.toggle('hidden', listData.length > 0);
    listEl.innerHTML = '';

    listData.forEach((m) => {
      const w = Math.max(1, Number(m.weight) || 1);
      const pct = totalWeight > 0 ? Math.round((w / totalWeight) * 100) : 0;

      const li = document.createElement('li');
      li.className = 'admin-movie-row';

      const fields = document.createElement('div');
      fields.className = 'admin-movie-fields';

      const titleInp = document.createElement('input');
      titleInp.type = 'text';
      titleInp.maxLength = 80;
      titleInp.value = m.title;

      const authorInp = document.createElement('input');
      authorInp.type = 'text';
      authorInp.maxLength = 64;
      authorInp.value = m.author || '';
      authorInp.placeholder = 'Кто выбрал';

      const saveEdit = () => {
        const nextTitle = titleInp.value.trim();
        const nextAuthor = authorInp.value.trim();
        if (!nextTitle) {
          titleInp.value = m.title;
          return;
        }
        if (nextTitle !== m.title || nextAuthor !== (m.author || '')) {
          handleAdminUpdateMovie(m.id, { title: nextTitle, author: nextAuthor });
        }
      };

      titleInp.addEventListener('blur', saveEdit);
      authorInp.addEventListener('blur', saveEdit);
      titleInp.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter') {
          ev.preventDefault();
          titleInp.blur();
        }
      });
      authorInp.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter') {
          ev.preventDefault();
          authorInp.blur();
        }
      });

      fields.appendChild(titleInp);
      fields.appendChild(authorInp);

      const controls = document.createElement('div');
      controls.className = 'admin-movie-controls';

      const stepper = document.createElement('div');
      stepper.className = 'weight-stepper';

      const minusBtn = document.createElement('button');
      minusBtn.type = 'button';
      minusBtn.textContent = '−';
      minusBtn.disabled = w <= 1;
      minusBtn.addEventListener('click', () => handleAdminUpdateMovie(m.id, { weight: Math.max(1, w - 1) }));

      const valSpan = document.createElement('span');
      valSpan.className = 'weight-val';
      valSpan.textContent = `×${w}`;

      const plusBtn = document.createElement('button');
      plusBtn.type = 'button';
      plusBtn.textContent = '+';
      plusBtn.disabled = w >= 10;
      plusBtn.addEventListener('click', () => handleAdminUpdateMovie(m.id, { weight: Math.min(10, w + 1) }));

      stepper.appendChild(minusBtn);
      stepper.appendChild(valSpan);
      stepper.appendChild(plusBtn);

      const chanceEl = document.createElement('span');
      chanceEl.className = 'chance-tag';
      chanceEl.textContent = `${pct}%`;

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'movie-delete';
      delBtn.title = 'Удалить фильм';
      delBtn.textContent = '✕';
      delBtn.addEventListener('click', () => handleDeleteMovie(m.id));

      controls.appendChild(stepper);
      controls.appendChild(chanceEl);
      controls.appendChild(delBtn);

      li.appendChild(fields);
      li.appendChild(controls);
      listEl.appendChild(li);
    });
  }

  function renderStepper(room) {
    const sCollect = document.getElementById('step-collect');
    const sDraw = document.getElementById('step-draw');
    const sWinner = document.getElementById('step-winner');

    sCollect.classList.remove('active', 'done');
    sDraw.classList.remove('active', 'done');
    sWinner.classList.remove('active', 'done');

    document.getElementById('step-collect-sub').textContent = `В пуле: ${room.movies.length}`;
    document.getElementById('step-draw-sub').textContent =
      room.drawMode === 'gifts' ? 'Подарки под ёлкой' : 'Колесо фортуны';
    document.getElementById('step-winner-sub').textContent =
      room.stage === 'winner' && room.winner ? room.winner.title : 'Сюрприз';

    if (room.stage === 'collect') {
      sCollect.classList.add('active');
    } else if (room.stage === 'draw') {
      sCollect.classList.add('done');
      sDraw.classList.add('active');
    } else if (room.stage === 'winner') {
      sCollect.classList.add('done');
      sDraw.classList.add('done');
      sWinner.classList.add('active');
    }
  }

  function renderStagesVisibility(room) {
    document.getElementById('stage-collect').classList.toggle('hidden', room.stage !== 'collect');
    document.getElementById('stage-draw').classList.toggle('hidden', room.stage !== 'draw');
    document.getElementById('stage-winner').classList.toggle('hidden', room.stage !== 'winner');
  }

  // ====== Свайп-слайдер 50 фильмов ======
  function renderCollectStage(room) {
    document.getElementById('privacy-indicator').textContent = getPrivacyLabel(room.privacyMode);
    document.getElementById('paused-banner').classList.toggle('hidden', !room.submissionsPaused);

    const submittedBanner = document.getElementById('submitted-banner');
    const swipeSection = document.getElementById('swipe-section');

    submittedBanner.classList.toggle('hidden', !room.hasSubmitted);
    swipeSection.classList.toggle('hidden', room.hasSubmitted);

    if (!room.hasSubmitted) {
      renderSwipeUI(room);
    }

    renderSharedPool(room);
  }

  function renderSwipeUI(room) {
    const pickedCount = state.selectedMovies.length;
    document.getElementById('swipe-picks-label').textContent = `Выбрано: ${pickedCount} из ${REQUIRED_PICKS}`;

    const slotsEl = document.getElementById('swipe-slots');
    slotsEl.innerHTML = '';
    for (let i = 0; i < REQUIRED_PICKS; i++) {
      const s = document.createElement('span');
      s.className = `dock-slot${i < pickedCount ? ' filled' : ''}`;
      s.textContent = i < pickedCount ? '★' : String(i + 1);
      slotsEl.appendChild(s);
    }

    const total = state.deck.length;
    const currentNum = Math.min(total, state.deckIndex + 1);
    document.getElementById('swipe-deck-counter').textContent = `${currentNum} / ${total}`;
    document.getElementById('btn-swipe-undo').disabled = state.swipeHistory.length === 0 || state.isSubmittingPicks;

    // Превью уже выбранных фильмов (1..4)
    const previewWrap = document.getElementById('picked-preview-wrap');
    const previewChips = document.getElementById('picked-preview-chips');
    previewWrap.classList.toggle('hidden', pickedCount === 0);
    previewChips.innerHTML = '';
    state.selectedMovies.forEach((m) => {
      const chip = document.createElement('span');
      chip.className = 'picked-chip';
      chip.textContent = m.title;
      previewChips.appendChild(chip);
    });

    const deckEl = document.getElementById('swipe-deck');
    const exhaustedEl = document.getElementById('swipe-exhausted');
    const wantBtn = document.getElementById('btn-swipe-want');
    const skipBtn = document.getElementById('btn-swipe-skip');
    const pausedForGuest = Boolean(room.submissionsPaused) && !room.isHost;

    const remaining = state.deck.slice(state.deckIndex);
    const hasCards = remaining.length > 0 && pickedCount < REQUIRED_PICKS;

    deckEl.classList.toggle('hidden', !hasCards);
    exhaustedEl.classList.toggle('hidden', hasCards || pickedCount >= REQUIRED_PICKS);
    wantBtn.disabled = !hasCards || pausedForGuest || state.isSubmittingPicks;
    skipBtn.disabled = !hasCards || pausedForGuest || state.isSubmittingPicks;

    deckEl.innerHTML = '';
    if (!hasCards) return;

    // Рендерим до 3 карточек (верхняя + 2 под ней для глубины стопки)
    const visible = remaining.slice(0, 3).reverse();
    visible.forEach((movie, revIdx) => {
      const depth = visible.length - 1 - revIdx; // 0 = верхняя, 1 = behind-1, 2 = behind-2
      const card = document.createElement('div');
      card.className = `swipe-card${depth === 1 ? ' behind-1' : depth === 2 ? ' behind-2' : ''}`;
      card.dataset.movieId = movie.id;

      card.innerHTML = `
        <div class="swipe-stamp stamp-want">★ ХОЧУ!</div>
        <div class="swipe-stamp stamp-skip">✕ НЕ ХОЧУ</div>
        <div class="swipe-card-meta">
          <span class="swipe-imdb">IMDb ★ ${movie.imdb.toFixed(1)}</span>
          <span class="swipe-year">${movie.year}</span>
        </div>
        <div class="swipe-card-body">
          <div class="swipe-genre">${escapeHtml(movie.genre)}</div>
          <h3 class="swipe-title">${escapeHtml(movie.title)}</h3>
          <div class="swipe-divider"></div>
          <p class="swipe-desc">${escapeHtml(movie.description)}</p>
        </div>
        <div class="swipe-card-foot">
          <span class="swipe-foot-left">← влево: Хочу</span>
          <span class="swipe-foot-right">вправо: Не хочу →</span>
        </div>
      `;

      if (depth === 0) {
        attachDragHandlers(card);
      }
      deckEl.appendChild(card);
    });
  }

  function attachDragHandlers(card) {
    let startX = 0;
    let startY = 0;
    let dx = 0;
    let dy = 0;
    let dragging = false;
    let lockedHorizontal = false;

    const wantStamp = card.querySelector('.stamp-want');
    const skipStamp = card.querySelector('.stamp-skip');

    card.addEventListener('pointerdown', (e) => {
      if (state.isSwipingCard || state.isSubmittingPicks) return;
      if (state.room?.submissionsPaused && !state.room?.isHost) return;
      startX = e.clientX;
      startY = e.clientY;
      dx = 0;
      dy = 0;
      dragging = true;
      lockedHorizontal = false;
      card.setPointerCapture(e.pointerId);
    });

    card.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      dx = e.clientX - startX;
      dy = e.clientY - startY;

      if (!lockedHorizontal) {
        if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
        if (Math.abs(dy) > Math.abs(dx)) {
          dragging = false;
          return;
        }
        lockedHorizontal = true;
        card.classList.add('dragging');
      }

      const rot = dx * 0.048;
      card.style.transform = `translate3d(${dx}px, ${dy * 0.16}px, 0) rotate(${rot}deg)`;

      // ВЛЕВО (dx < 0) = Хочу посмотреть, ВПРАВО (dx > 0) = Не хочу
      if (dx < -15) {
        wantStamp.style.opacity = String(Math.min(1, Math.abs(dx) / 90));
        skipStamp.style.opacity = '0';
      } else if (dx > 15) {
        skipStamp.style.opacity = String(Math.min(1, Math.abs(dx) / 90));
        wantStamp.style.opacity = '0';
      } else {
        wantStamp.style.opacity = '0';
        skipStamp.style.opacity = '0';
      }
    });

    const finishDrag = () => {
      if (!dragging) return;
      dragging = false;
      card.classList.remove('dragging');

      if (lockedHorizontal && dx <= -75) {
        commitSwipe('want', card);
      } else if (lockedHorizontal && dx >= 75) {
        commitSwipe('skip', card);
      } else {
        card.style.transform = '';
        wantStamp.style.opacity = '0';
        skipStamp.style.opacity = '0';
      }
    };

    card.addEventListener('pointerup', finishDrag);
    card.addEventListener('pointercancel', finishDrag);
  }

  function commitSwipe(action, cardEl = null) {
    if (state.isSwipingCard || state.isSubmittingPicks || !state.room) return;
    if (state.room.submissionsPaused && !state.room.isHost) {
      showToast('Ведущий временно приостановил приём', true);
      return;
    }
    const currentMovie = state.deck[state.deckIndex];
    if (!currentMovie) return;

    state.isSwipingCard = true;
    const topCard = cardEl || document.querySelector('#swipe-deck .swipe-card:last-child');
    if (topCard) {
      const wantStamp = topCard.querySelector('.stamp-want');
      const skipStamp = topCard.querySelector('.stamp-skip');
      if (action === 'want') {
        if (wantStamp) wantStamp.style.opacity = '1';
        topCard.classList.add('fly-left');
      } else {
        if (skipStamp) skipStamp.style.opacity = '1';
        topCard.classList.add('fly-right');
      }
    }

    if (action === 'want') {
      state.selectedMovies.push(currentMovie);
      window.FestiveAudio?.playAddChime();
    } else {
      state.skippedMovies.push(currentMovie);
      window.FestiveAudio?.playTick();
    }

    state.swipeHistory.push({ action, movie: currentMovie });
    state.deckIndex++;

    setTimeout(async () => {
      state.isSwipingCard = false;
      if (state.selectedMovies.length >= REQUIRED_PICKS) {
        await submitCollectedFive();
      } else if (state.room) {
        renderSwipeUI(state.room);
      }
    }, 260);
  }

  function handleUndoSwipe() {
    if (state.swipeHistory.length === 0 || state.isSwipingCard || state.isSubmittingPicks) return;
    const last = state.swipeHistory.pop();
    state.deckIndex = Math.max(0, state.deckIndex - 1);
    if (last.action === 'want') {
      state.selectedMovies = state.selectedMovies.filter((m) => m.id !== last.movie.id);
    } else {
      state.skippedMovies = state.skippedMovies.filter((m) => m.id !== last.movie.id);
    }
    if (state.room) renderSwipeUI(state.room);
  }

  function handleReshuffleSkipped() {
    if (state.skippedMovies.length === 0) return;
    state.deck = shuffleArray(state.skippedMovies);
    state.skippedMovies = [];
    state.deckIndex = 0;
    if (state.room) renderSwipeUI(state.room);
  }

  async function submitCollectedFive() {
    if (!state.room || state.isSubmittingPicks) return;
    state.isSubmittingPicks = true;

    const picks = state.selectedMovies.slice(0, REQUIRED_PICKS).map((m) => ({
      catalogId: m.id,
      title: m.title,
      year: m.year,
      imdb: m.imdb,
      genre: m.genre,
      description: m.description,
    }));
    const skipped = state.skippedMovies.map((m) => ({
      catalogId: m.id,
      title: m.title,
      year: m.year,
      imdb: m.imdb,
      genre: m.genre,
      description: m.description,
    }));
    const author = state.authorName || 'Гость';

    try {
      if (state.serverMode) {
        const params = new URLSearchParams({
          clientId: state.clientId,
          hostToken: state.hostToken || '',
        });
        const data = await api(`/api/rooms/${state.room.code}/picks?${params.toString()}`, {
          method: 'POST',
          body: JSON.stringify({ picks, skipped, author, clientId: state.clientId, hostToken: state.hostToken }),
        });
        applyRoomState(data.room);
        showToast('🎉 Ваши 5 выборов (+1) и пропуски (−1) учтены! Ждём подсчёта ведущего');
        window.ConfettiEngine?.launch(95);
        window.FestiveAudio?.playFanfare();
      } else {
        let added = 0;
        let merged = 0;
        for (const p of picks) {
          const existing = state.room.movies.find(
            (m) => m.catalogId === p.catalogId || m.title.toLowerCase() === p.title.toLowerCase()
          );
          if (existing) {
            merged++;
            if (!existing.author.includes(author)) {
              existing.author = `${existing.author}, ${author}`;
            }
          } else {
            added++;
            state.room.movies.push({
              id: 'm_' + Math.random().toString(36).slice(2, 9),
              ...p,
              author,
              weight: 1,
              isMine: true,
              isSecretTitle: false,
            });
          }
        }
        state.room.hasSubmitted = true;
        state.room.submittedCount = (state.room.submittedCount || 0) + 1;
        LocalStore.save(state.room);
        applyRoomState(state.room);
        showToast(`🎉 5 фильмов в пуле! Новых: ${added}, совпадений: ${merged}`);
        window.ConfettiEngine?.launch(95);
        window.FestiveAudio?.playFanfare();
      }
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      showToast(err.message, true);
      state.selectedMovies.pop();
      state.deckIndex = Math.max(0, state.deckIndex - 1);
      if (state.room) renderSwipeUI(state.room);
    } finally {
      state.isSubmittingPicks = false;
    }
  }

  function renderSharedPool(room) {
    const count = room.movies.length;
    document.getElementById('movies-count-chip').textContent = pluralMovies(count);
    document.getElementById('submitted-users-chip').textContent = `Сдали: ${room.submittedCount || 0} чел.`;

    const emptyEl = document.getElementById('movies-empty');
    const listEl = document.getElementById('movies-list');
    emptyEl.classList.toggle('hidden', count > 0);
    listEl.innerHTML = '';

    room.movies.forEach((m, idx) => {
      const li = document.createElement('li');
      li.className = `movie-card${m.isSecretTitle ? ' secret' : ''}`;

      const top = document.createElement('div');
      top.className = 'movie-card-top';

      const num = document.createElement('span');
      num.className = 'movie-num';
      const imdbTxt = m.imdb ? ` · IMDb ${Number(m.imdb).toFixed(1)}` : '';
      const weightTxt = m.weight > 1 ? ` · ×${m.weight}` : '';
      num.textContent = `#${idx + 1}${imdbTxt}${weightTxt}`;
      top.appendChild(num);

      if (room.isHost) {
        const del = document.createElement('button');
        del.type = 'button';
        del.className = 'movie-delete';
        del.title = 'Удалить из пула';
        del.textContent = '✕';
        del.addEventListener('click', () => handleDeleteMovie(m.id));
        top.appendChild(del);
      }

      const title = document.createElement('div');
      title.className = 'movie-title-text';
      title.textContent = m.isSecretTitle ? `🎁 ${m.title}` : `${m.title}${m.year ? ` (${m.year})` : ''}`;

      const author = document.createElement('div');
      author.className = 'movie-author-text';
      author.textContent = `Выбрали: ${m.author}`;

      li.appendChild(top);
      li.appendChild(title);
      li.appendChild(author);

      if (m.description) {
        const desc = document.createElement('div');
        desc.className = 'movie-note-text';
        desc.textContent = m.description;
        li.appendChild(desc);
      }

      listEl.appendChild(li);
    });
  }

  function renderDrawStage(room) {
    if (room.stage !== 'draw') return;

    const mode = room.drawState ? room.drawState.mode : room.drawMode;
    const isWheel = mode === 'wheel';

    document.getElementById('wheel-stage').classList.toggle('hidden', !isWheel);
    document.getElementById('gifts-stage').classList.toggle('hidden', isWheel);

    const modeSwitch = document.getElementById('draw-mode-switch');
    const switchBtns = modeSwitch.querySelectorAll('.switch-btn');
    switchBtns.forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.mode === mode);
      btn.disabled = !room.isHost || state.isAnimatingSpin;
    });

    const backBtn = document.getElementById('back-to-collect-btn');
    backBtn.classList.toggle('hidden', !room.isHost);
    backBtn.disabled = state.isAnimatingSpin;

    const canSpin = room.isHost || room.allowAnyoneSpin;
    const spinWheelBtn = document.getElementById('spin-wheel-btn');
    const spinGiftsBtn = document.getElementById('spin-gifts-btn');
    const statusText = document.getElementById('spin-status-text');

    spinWheelBtn.disabled = !canSpin || state.isAnimatingSpin;
    spinGiftsBtn.disabled = !canSpin || state.isAnimatingSpin;

    if (!state.isAnimatingSpin) {
      statusText.textContent = canSpin
        ? 'Нажмите кнопку, чтобы случайно выбрать фильм вечера!'
        : 'Ждём, пока ведущий запустит новогодний выбор...';
    }

    if (!state.isAnimatingSpin) {
      if (isWheel) {
        window.WheelRenderer.draw(room.movies);
        requestAnimationFrame(() => window.WheelRenderer.updateLightsRadius());
      } else {
        renderGiftsGrid(room);
      }
    }

    renderLeaderboard(room);

    if (room.drawState && room.drawState.spinId && room.drawState.spinId !== state.activeSpinId) {
      startSynchronizedDrawAnimation(room);
    }
  }

  function renderLeaderboard(room) {
    const block = document.getElementById('leaderboard-block');
    const tbody = document.getElementById('leaderboard-tbody');
    if (!block || !tbody) return;

    const rows = Array.isArray(room.leaderboard) ? room.leaderboard : [];
    if (rows.length === 0) {
      block.classList.add('hidden');
      return;
    }

    block.classList.remove('hidden');
    tbody.innerHTML = '';

    rows.slice(0, 20).forEach((r) => {
      const tr = document.createElement('tr');
      if (r.rank <= 3) tr.className = 'is-top-3';
      else if (!r.inTop) tr.className = 'is-out';

      const medal = r.rank === 1 ? '🥇' : r.rank === 2 ? '🥈' : r.rank === 3 ? '🥉' : String(r.rank);
      const scoreSign = r.score > 0 ? `+${r.score}` : String(r.score);
      const chanceText = r.inTop ? `${r.chancePct}% (×${r.weight})` : 'Вне Топ-15';

      tr.innerHTML = `
        <td class="lb-rank">${medal}</td>
        <td><strong>${escapeHtml(r.title)}</strong>${r.year ? ` <span class="muted-text">(${escapeHtml(r.year)})</span>` : ''}</td>
        <td class="lb-votes"><span class="lb-plus">+${r.likes}</span> / <span class="lb-minus">−${r.dislikes}</span></td>
        <td class="lb-score">${scoreSign}</td>
        <td class="lb-chance">${chanceText}</td>
      `;
      tbody.appendChild(tr);
    });
  }

  function renderGiftsGrid(room) {
    const grid = document.getElementById('gifts-grid');
    if (!grid) return;
    grid.innerHTML = '';
    const altClasses = ['', 'alt-green', 'alt-blue'];

    room.movies.forEach((m, idx) => {
      const box = document.createElement('div');
      box.className = `gift-box ${altClasses[idx % altClasses.length]}`;
      box.dataset.movieId = m.id;

      const bow = document.createElement('div');
      bow.className = 'gift-bow';
      bow.textContent = '🎁';

      const title = document.createElement('div');
      title.className = 'gift-title';
      title.textContent = m.weight > 1 ? `${m.title} (×${m.weight})` : m.title;

      const author = document.createElement('div');
      author.className = 'gift-author';
      author.textContent = `Выбрали: ${m.author}`;

      box.appendChild(bow);
      box.appendChild(title);
      box.appendChild(author);
      grid.appendChild(box);
    });
  }

  function startSynchronizedDrawAnimation(room) {
    const ds = room.drawState;
    if (!ds) return;
    state.activeSpinId = ds.spinId;
    state.isAnimatingSpin = true;
    state.pendingWinnerRoom = null;

    // Прокручиваем вверх у ВСЕХ участников (ведущего и друзей), чтобы каждый видел вращение
    window.scrollTo({ top: 0, behavior: 'smooth' });
    showToast(ds.mode === 'wheel' ? '🎡 Ведущий запустил колесо фортуны!' : '🎁 Ведущий выбирает подарок под ёлкой!');

    const statusText = document.getElementById('spin-status-text');
    statusText.textContent = '✨ Новогодняя магия выбирает фильм...';
    document.getElementById('spin-wheel-btn').disabled = true;
    document.getElementById('spin-gifts-btn').disabled = true;

    const winnerIdx = room.movies.findIndex((m) => m.id === ds.winnerId);
    const safeIdx = winnerIdx >= 0 ? winnerIdx : 0;

    if (ds.mode === 'wheel') {
      window.WheelRenderer.spinToWinner({
        movies: room.movies,
        winnerIndex: safeIdx,
        durationMs: ds.durationMs || 6200,
        extraTurns: ds.extraTurns || 6,
        offsetFraction: ds.offsetFraction || 0.5,
        onComplete: () => completeDraw(ds.spinId),
      });
    } else {
      runGiftsSpotlightAnimation(room.movies, safeIdx, ds.durationMs || 5400, () => {
        completeDraw(ds.spinId);
      });
    }
  }

  function runGiftsSpotlightAnimation(movies, winnerIndex, durationMs, onComplete) {
    if (state.giftHopTimer) clearTimeout(state.giftHopTimer);
    const boxes = Array.from(document.querySelectorAll('#gifts-grid .gift-box'));
    if (boxes.length === 0) {
      onComplete();
      return;
    }

    const totalHops = Math.max(16, boxes.length * 3 + 5);
    const hops = [];
    for (let i = 0; i < totalHops - 1; i++) {
      let idx = i % boxes.length;
      if (i > 0 && idx === hops[i - 1]) {
        idx = (idx + 1) % boxes.length;
      }
      hops.push(idx);
    }
    if (hops[hops.length - 1] === winnerIndex) {
      hops[hops.length - 1] = (winnerIndex + 1) % boxes.length;
    }
    hops.push(winnerIndex);

    let step = 0;
    function nextHop() {
      boxes.forEach((b) => b.classList.remove('spotlight', 'chosen'));
      const currentIdx = hops[step];
      const targetBox = boxes[currentIdx];
      if (targetBox) {
        targetBox.classList.add('spotlight');
        window.FestiveAudio?.playGiftHop(step);
      }

      step++;
      if (step < hops.length) {
        const progress = step / hops.length;
        const delay = 80 + Math.pow(progress, 2.2) * 380;
        state.giftHopTimer = setTimeout(nextHop, delay);
      } else {
        if (targetBox) {
          targetBox.classList.remove('spotlight');
          targetBox.classList.add('chosen');
        }
        window.ConfettiEngine?.launch(70);
        state.giftHopTimer = setTimeout(onComplete, 850);
      }
    }

    nextHop();
  }

  async function completeDraw(spinId) {
    state.isAnimatingSpin = false;
    if (state.pendingWinnerRoom) {
      const pending = state.pendingWinnerRoom;
      state.pendingWinnerRoom = null;
      applyRoomState(pending);
      return;
    }
    if (!state.room) return;

    if (state.serverMode) {
      try {
        const params = new URLSearchParams({
          clientId: state.clientId,
          hostToken: state.hostToken || '',
        });
        const data = await api(`/api/rooms/${state.room.code}/finish-spin?${params.toString()}`, {
          method: 'POST',
          body: JSON.stringify({ spinId }),
        });
        applyRoomState(data.room);
      } catch {}
    } else {
      const winMovie = state.room.movies.find((m) => m.id === state.room.drawState?.winnerId);
      state.room.stage = 'winner';
      if (winMovie) {
        state.room.winner = {
          id: winMovie.id,
          title: winMovie.title,
          year: winMovie.year || '',
          imdb: winMovie.imdb || null,
          author: winMovie.author || 'Гость',
          note: winMovie.description || winMovie.note || '',
        };
        state.room.history = state.room.history || [];
        state.room.history.unshift({
          spinId,
          title: winMovie.title,
          author: winMovie.author || 'Гость',
          wonAt: Date.now(),
        });
      }
      LocalStore.save(state.room);
      applyRoomState(state.room);
    }
  }

  function renderWinnerStage(room) {
    if (room.stage !== 'winner' || !room.winner) return;

    const metaParts = [];
    if (room.winner.year) metaParts.push(room.winner.year);
    if (room.winner.imdb) metaParts.push(`IMDb ★ ${Number(room.winner.imdb).toFixed(1)}`);
    document.getElementById('winner-meta-label').textContent =
      metaParts.length > 0 ? metaParts.join(' • ') : 'MAKE A WISH • WINTER EDITION';

    document.getElementById('winner-title').textContent = room.winner.title;
    document.getElementById('winner-author').textContent = room.winner.author || 'Гости';

    const noteEl = document.getElementById('winner-note');
    if (room.winner.note) {
      noteEl.textContent = room.winner.note;
      noteEl.classList.remove('hidden');
    } else {
      noteEl.classList.add('hidden');
    }

    const canHost = room.isHost;
    document.getElementById('reroll-remove-btn').classList.toggle('hidden', !canHost || room.movies.length <= 2);
    document.getElementById('reroll-keep-btn').classList.toggle('hidden', !canHost);
    document.getElementById('winner-to-collect-btn').classList.toggle('hidden', !canHost);

    const historyBlock = document.getElementById('history-block');
    const historyList = document.getElementById('history-list');
    const history = room.history || [];
    if (history.length > 1) {
      historyBlock.classList.remove('hidden');
      historyList.innerHTML = '';
      history.forEach((h, i) => {
        const li = document.createElement('li');
        li.innerHTML = `<span><strong>#${history.length - i}</strong> ${escapeHtml(h.title)}</span><span class="muted-text">${escapeHtml(h.author)}</span>`;
        historyList.appendChild(li);
      });
    } else {
      historyBlock.classList.add('hidden');
    }
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }

  function pluralMovies(n) {
    const mod10 = n % 10;
    const mod100 = n % 100;
    if (mod10 === 1 && mod100 !== 11) return `${n} фильм`;
    if (mod10 >= 2 && mod10 <= 4 && (mod100 < 10 || mod100 >= 20)) return `${n} фильма`;
    return `${n} фильмов`;
  }

  // ====== Действия ======
  async function handleGateSubmit(e) {
    e.preventDefault();
    const code = document.getElementById('gate-code-input').value.trim().toUpperCase();
    const author = document.getElementById('gate-author-input').value.trim();
    if (!code) {
      showToast('Введите код комнаты', true);
      return;
    }
    if (author) {
      state.authorName = author;
      localStorage.setItem('kinoauk_author_name', author);
    }
    try {
      await enterRoom(code);
      window.FestiveAudio?.playAddChime();
    } catch (err) {
      showToast(err.message, true);
    }
  }

  async function handleAdminLogin(e) {
    e.preventDefault();
    const pin = document.getElementById('admin-pin-input').value.trim();
    if (!pin) {
      showToast('Введите PIN-код ведущего', true);
      return;
    }

    const targetCode = state.room ? state.room.code : state.defaultRoomCode;
    if (!state.serverMode) {
      await enterRoom(targetCode);
      state.adminOpen = true;
      renderRoomHeader(state.room);
      renderAdminPanel(state.room);
      return;
    }

    try {
      const data = await api(`/api/rooms/${targetCode}/admin-auth?clientId=${encodeURIComponent(state.clientId)}`, {
        method: 'POST',
        body: JSON.stringify({ pin }),
      });
      state.hostToken = data.hostToken;
      localStorage.setItem(`kinoauk_host_${targetCode}`, data.hostToken);
      state.adminOpen = true;
      document.getElementById('admin-pin-input').value = '';
      if (state.deck.length === 0) initSwipeDeck();
      showRoomView();
      applyRoomState(data.room);
      connectRoomStream(targetCode);
      document.getElementById('admin-panel')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      showToast('👑 Админ-панель ведущего открыта!');
    } catch (err) {
      showToast(err.message, true);
    }
  }

  async function handleAdminLogout() {
    if (!state.room) return;
    localStorage.removeItem(`kinoauk_host_${state.room.code}`);
    state.hostToken = '';
    state.adminOpen = false;
    await enterRoom(state.room.code, '', '');
    showToast('Вы вышли из режима ведущего');
  }

  async function handleAdminTally() {
    if (!state.room || !state.room.isHost || state.isAnimatingSpin) return;
    try {
      if (state.serverMode) {
        const params = new URLSearchParams({
          clientId: state.clientId,
          hostToken: state.hostToken || '',
        });
        const data = await api(`/api/rooms/${state.room.code}/tally?${params.toString()}`, {
          method: 'POST',
          body: JSON.stringify({ hostToken: state.hostToken }),
        });
        applyRoomState(data.room);
        showToast(`🏆 Подсчёт завершён! В финал вышли ${data.finalistsCount} лучших фильмов`);
        window.scrollTo({ top: 0, behavior: 'smooth' });
      } else {
        state.room.stage = 'draw';
        state.room.tallied = true;
        LocalStore.save(state.room);
        applyRoomState(state.room);
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    } catch (err) {
      showToast(err.message, true);
    }
  }

  async function handleAdminAddMovie(e) {
    e.preventDefault();
    if (!state.room) return;
    const titleInp = document.getElementById('admin-add-title');
    const authorInp = document.getElementById('admin-add-author');
    const title = titleInp.value.trim();
    const author = authorInp.value.trim() || 'Ведущий';
    if (!title) {
      showToast('Введите название фильма', true);
      return;
    }
    try {
      if (state.serverMode) {
        const params = new URLSearchParams({
          clientId: state.clientId,
          hostToken: state.hostToken || '',
        });
        const data = await api(`/api/rooms/${state.room.code}/movies?${params.toString()}`, {
          method: 'POST',
          body: JSON.stringify({ title, author, clientId: state.clientId, hostToken: state.hostToken }),
        });
        applyRoomState(data.room);
      } else {
        state.room.movies.push({
          id: 'm_' + Math.random().toString(36).slice(2, 9),
          title,
          author,
          weight: 1,
        });
        LocalStore.save(state.room);
        applyRoomState(state.room);
      }
      titleInp.value = '';
      authorInp.value = '';
    } catch (err) {
      showToast(err.message, true);
    }
  }

  async function handleAdminUpdateMovie(movieId, patch) {
    if (!state.room) return;
    try {
      if (state.serverMode) {
        const params = new URLSearchParams({
          clientId: state.clientId,
          hostToken: state.hostToken || '',
        });
        const data = await api(`/api/rooms/${state.room.code}/movies/${movieId}?${params.toString()}`, {
          method: 'PATCH',
          body: JSON.stringify({ ...patch, hostToken: state.hostToken }),
        });
        applyRoomState(data.room);
      } else {
        const target = state.room.movies.find((m) => m.id === movieId);
        if (target) {
          Object.assign(target, patch);
          LocalStore.save(state.room);
          applyRoomState(state.room);
        }
      }
    } catch (err) {
      showToast(err.message, true);
    }
  }

  async function handleDeleteMovie(movieId) {
    if (!state.room) return;
    try {
      if (state.serverMode) {
        const params = new URLSearchParams({
          clientId: state.clientId,
          hostToken: state.hostToken || '',
        });
        const data = await api(`/api/rooms/${state.room.code}/movies/${movieId}?${params.toString()}`, {
          method: 'DELETE',
          body: JSON.stringify({ clientId: state.clientId, hostToken: state.hostToken }),
        });
        applyRoomState(data.room);
      } else {
        state.room.movies = state.room.movies.filter((m) => m.id !== movieId);
        LocalStore.save(state.room);
        applyRoomState(state.room);
      }
    } catch (err) {
      showToast(err.message, true);
    }
  }

  async function handleChangeStage(nextStage) {
    if (!state.room) return;
    try {
      if (state.serverMode) {
        const params = new URLSearchParams({
          clientId: state.clientId,
          hostToken: state.hostToken || '',
        });
        const data = await api(`/api/rooms/${state.room.code}/stage?${params.toString()}`, {
          method: 'POST',
          body: JSON.stringify({ stage: nextStage, hostToken: state.hostToken }),
        });
        applyRoomState(data.room);
      } else {
        if (nextStage === 'draw' && state.room.movies.length < 2) {
          throw new Error('Нужно хотя бы 2 фильма для выбора');
        }
        state.room.stage = nextStage;
        state.room.drawState = null;
        LocalStore.save(state.room);
        applyRoomState(state.room);
      }
    } catch (err) {
      showToast(err.message, true);
    }
  }

  async function handleTogglePause() {
    if (!state.room || !state.room.isHost) return;
    const nextPaused = !state.room.submissionsPaused;
    try {
      if (state.serverMode) {
        const params = new URLSearchParams({
          clientId: state.clientId,
          hostToken: state.hostToken || '',
        });
        const data = await api(`/api/rooms/${state.room.code}/settings?${params.toString()}`, {
          method: 'PATCH',
          body: JSON.stringify({ submissionsPaused: nextPaused, hostToken: state.hostToken }),
        });
        applyRoomState(data.room);
      } else {
        state.room.submissionsPaused = nextPaused;
        LocalStore.save(state.room);
        applyRoomState(state.room);
      }
      showToast(nextPaused ? '⏸️ Приём выборов на паузе' : '▶️ Приём выборов открыт');
    } catch (err) {
      showToast(err.message, true);
    }
  }

  async function handleSwitchDrawMode(mode) {
    if (!state.room || !state.room.isHost || state.isAnimatingSpin) return;
    try {
      if (state.serverMode) {
        const params = new URLSearchParams({
          clientId: state.clientId,
          hostToken: state.hostToken || '',
        });
        const data = await api(`/api/rooms/${state.room.code}/settings?${params.toString()}`, {
          method: 'PATCH',
          body: JSON.stringify({ drawMode: mode, hostToken: state.hostToken }),
        });
        applyRoomState(data.room);
      } else {
        state.room.drawMode = mode;
        LocalStore.save(state.room);
        applyRoomState(state.room);
      }
    } catch (err) {
      showToast(err.message, true);
    }
  }

  async function handleSpin(mode) {
    if (!state.room || state.isAnimatingSpin) return;
    const chosenMode = mode || state.room.drawMode || 'wheel';
    try {
      if (state.serverMode) {
        const params = new URLSearchParams({
          clientId: state.clientId,
          hostToken: state.hostToken || '',
        });
        const data = await api(`/api/rooms/${state.room.code}/spin?${params.toString()}`, {
          method: 'POST',
          body: JSON.stringify({ mode: chosenMode, hostToken: state.hostToken }),
        });
        applyRoomState(data.room);
      } else {
        const list = state.room.movies;
        if (list.length < 2) throw new Error('В общем пуле нужно минимум 2 фильма');
        const winnerIndex = pickWeightedIndexLocal(list);
        state.room.drawMode = chosenMode;
        state.room.stage = 'draw';
        state.room.drawState = {
          spinId: 'loc_' + Date.now(),
          winnerId: list[winnerIndex].id,
          winnerIndex,
          mode: chosenMode,
          durationMs: chosenMode === 'wheel' ? 6200 : 5400,
          extraTurns: 5 + Math.floor(Math.random() * 4),
          offsetFraction: 0.2 + Math.random() * 0.6,
          startedAt: Date.now(),
        };
        LocalStore.save(state.room);
        applyRoomState(state.room);
      }
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      showToast(err.message, true);
    }
  }

  async function handleReroll(removeWinner) {
    if (!state.room) return;
    state.activeSpinId = null;
    try {
      if (state.serverMode) {
        const params = new URLSearchParams({
          clientId: state.clientId,
          hostToken: state.hostToken || '',
        });
        const data = await api(`/api/rooms/${state.room.code}/reroll?${params.toString()}`, {
          method: 'POST',
          body: JSON.stringify({ removeWinner, hostToken: state.hostToken }),
        });
        applyRoomState(data.room);
      } else {
        if (removeWinner && state.room.drawState?.winnerId) {
          state.room.movies = state.room.movies.filter((m) => m.id !== state.room.drawState.winnerId);
        }
        state.room.drawState = null;
        state.room.stage = state.room.movies.length >= 2 ? 'draw' : 'collect';
        LocalStore.save(state.room);
        applyRoomState(state.room);
      }
    } catch (err) {
      showToast(err.message, true);
    }
  }

  async function handleSaveSettings(e) {
    e.preventDefault();
    if (!state.room) return;
    const payload = {
      title: document.getElementById('setting-title').value.trim(),
      privacyMode: document.getElementById('setting-privacy').value,
      drawMode: document.getElementById('setting-draw-mode').value,
      adminPin: document.getElementById('setting-pin').value.trim(),
      allowAnyoneSpin: document.getElementById('setting-anyone-spin').checked,
      hostToken: state.hostToken,
    };

    try {
      if (state.serverMode) {
        const params = new URLSearchParams({
          clientId: state.clientId,
          hostToken: state.hostToken || '',
        });
        const data = await api(`/api/rooms/${state.room.code}/settings?${params.toString()}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
        applyRoomState(data.room);
      } else {
        Object.assign(state.room, {
          title: payload.title || state.room.title,
          privacyMode: payload.privacyMode,
          drawMode: payload.drawMode,
          adminPin: payload.adminPin || state.room.adminPin,
          allowAnyoneSpin: payload.allowAnyoneSpin,
        });
        LocalStore.save(state.room);
        applyRoomState(state.room);
      }
      showToast('💾 Настройки сохранены');
    } catch (err) {
      showToast(err.message, true);
    }
  }

  async function handleResetRoom() {
    if (!state.room) return;
    state.activeSpinId = null;
    initSwipeDeck();
    try {
      if (state.serverMode) {
        const params = new URLSearchParams({
          clientId: state.clientId,
          hostToken: state.hostToken || '',
        });
        const data = await api(`/api/rooms/${state.room.code}/reset?${params.toString()}`, {
          method: 'POST',
          body: JSON.stringify({ hostToken: state.hostToken }),
        });
        applyRoomState(data.room);
      } else {
        state.room.movies = [];
        state.room.hasSubmitted = false;
        state.room.submittedCount = 0;
        state.room.drawState = null;
        state.room.submissionsPaused = false;
        state.room.stage = 'collect';
        LocalStore.save(state.room);
        applyRoomState(state.room);
      }
      showToast('Общий пул очищен');
    } catch (err) {
      showToast(err.message, true);
    }
  }

  async function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return;
    }
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.top = '-9999px';
    ta.style.left = '-9999px';
    document.body.appendChild(ta);
    ta.select();
    ta.setSelectionRange(0, text.length);
    const ok = document.execCommand('copy');
    ta.remove();
    if (!ok) throw new Error('Copy failed');
  }

  function getGuestShareUrl() {
    const code = state.room ? state.room.code : state.defaultRoomCode;
    return `${window.location.origin}/?room=${encodeURIComponent(code)}`;
  }

  function getAdminShareUrl() {
    const code = state.room ? state.room.code : state.defaultRoomCode;
    const pin = state.room?.adminPin || '';
    return `${window.location.origin}/?room=${encodeURIComponent(code)}&admin=${encodeURIComponent(pin)}`;
  }

  function bindEvents() {
    document.getElementById('sound-toggle')?.addEventListener('click', () => {
      window.FestiveAudio.toggle();
      updateSoundButton();
    });

    document.getElementById('code-gate-form')?.addEventListener('submit', handleGateSubmit);

    // Свайп-кнопки: ВЛЕВО = Хочу посмотреть, ВПРАВО = Не хочу
    document.getElementById('btn-swipe-want')?.addEventListener('click', () => commitSwipe('want'));
    document.getElementById('btn-swipe-skip')?.addEventListener('click', () => commitSwipe('skip'));
    document.getElementById('btn-swipe-undo')?.addEventListener('click', handleUndoSwipe);
    document.getElementById('btn-reshuffle-skipped')?.addEventListener('click', handleReshuffleSkipped);

    // Стрелки клавиатуры для ПК
    window.addEventListener('keydown', (e) => {
      if (!state.room || state.room.stage !== 'collect' || state.room.hasSubmitted) return;
      const tag = document.activeElement?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        commitSwipe('want');
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        commitSwipe('skip');
      }
    });

    // Нижняя кнопка админки
    document.getElementById('bottom-admin-btn')?.addEventListener('click', () => {
      if (state.room && state.room.isHost) {
        state.adminOpen = !state.adminOpen;
        renderRoomHeader(state.room);
        renderAdminPanel(state.room);
        if (state.adminOpen) {
          document.getElementById('admin-panel')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      } else {
        const box = document.getElementById('admin-login-box');
        box.classList.toggle('hidden');
        if (!box.classList.contains('hidden')) {
          document.getElementById('admin-pin-input')?.focus();
        }
      }
    });

    document.getElementById('cancel-admin-login-btn')?.addEventListener('click', () => {
      document.getElementById('admin-login-box').classList.add('hidden');
    });
    document.getElementById('admin-login-box')?.addEventListener('submit', handleAdminLogin);

    document.getElementById('close-admin-btn')?.addEventListener('click', () => {
      state.adminOpen = false;
      if (state.room) {
        renderRoomHeader(state.room);
        renderAdminPanel(state.room);
      }
    });
    document.getElementById('admin-logout-btn')?.addEventListener('click', handleAdminLogout);

    document.getElementById('admin-tally-btn')?.addEventListener('click', handleAdminTally);
    document.getElementById('admin-spin-now-btn')?.addEventListener('click', () => {
      handleSpin(state.room?.drawMode || 'wheel');
    });
    document.getElementById('admin-toggle-pause-btn')?.addEventListener('click', handleTogglePause);
    document.getElementById('admin-stage-collect-btn')?.addEventListener('click', () => handleChangeStage('collect'));
    document.getElementById('admin-stage-draw-btn')?.addEventListener('click', () => handleChangeStage('draw'));
    document.getElementById('admin-reroll-remove-btn')?.addEventListener('click', () => handleReroll(true));
    document.getElementById('admin-add-movie-form')?.addEventListener('submit', handleAdminAddMovie);

    document.getElementById('back-to-collect-btn')?.addEventListener('click', () => handleChangeStage('collect'));
    document.getElementById('winner-to-collect-btn')?.addEventListener('click', () => handleChangeStage('collect'));

    document.getElementById('draw-mode-switch')?.querySelectorAll('.switch-btn').forEach((btn) => {
      btn.addEventListener('click', () => handleSwitchDrawMode(btn.dataset.mode));
    });

    document.getElementById('spin-wheel-btn')?.addEventListener('click', () => handleSpin('wheel'));
    document.getElementById('spin-gifts-btn')?.addEventListener('click', () => handleSpin('gifts'));

    document.getElementById('celebrate-more-btn')?.addEventListener('click', () => {
      window.FestiveAudio?.playFanfare();
      window.ConfettiEngine?.launch(150);
    });
    document.getElementById('reroll-remove-btn')?.addEventListener('click', () => handleReroll(true));
    document.getElementById('reroll-keep-btn')?.addEventListener('click', () => handleReroll(false));

    document.getElementById('settings-form')?.addEventListener('submit', handleSaveSettings);
    document.getElementById('reset-room-btn')?.addEventListener('click', handleResetRoom);

    document.getElementById('copy-link-btn')?.addEventListener('click', async () => {
      try {
        await copyText(getGuestShareUrl());
        showToast(`🔗 Ссылка и код (${state.room?.code}) скопированы`);
      } catch {
        showToast(`Код комнаты: ${state.room?.code || ''}`);
      }
    });

    document.getElementById('copy-admin-link-btn')?.addEventListener('click', async () => {
      if (!state.room || !state.room.adminPin) return;
      try {
        await copyText(getAdminShareUrl());
        showToast('🔑 Админ-ссылка скопирована!');
      } catch {
        showToast(`PIN ведущего: ${state.room.adminPin}`);
      }
    });

    document.getElementById('share-native-btn')?.addEventListener('click', async () => {
      if (!navigator.share || !state.room) return;
      try {
        await navigator.share({
          title: state.room.title,
          text: `Код комнаты: ${state.room.code}. Свайпни 5 лучших новогодних фильмов!`,
          url: getGuestShareUrl(),
        });
      } catch {}
    });

    document.getElementById('reveal-close-btn')?.addEventListener('click', hideWinnerRevealOverlay);
    document.getElementById('winner-reveal-overlay')?.addEventListener('click', (e) => {
      if (e.target && e.target.id === 'winner-reveal-overlay') {
        hideWinnerRevealOverlay();
      }
    });

    // Синхронизация при возврате во вкладку на iPhone Safari
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && state.serverMode && state.room && !state.isAnimatingSpin) {
        const params = new URLSearchParams({
          clientId: state.clientId,
          hostToken: state.hostToken || '',
        });
        api(`/api/rooms/${encodeURIComponent(state.room.code)}?${params.toString()}`)
          .then((data) => {
            if (data && data.room) applyRoomState(data.room);
          })
          .catch(() => {});
      }
    });

    if (state.authorName) {
      document.getElementById('gate-author-input').value = state.authorName;
    }
  }

  async function init() {
    updateSoundButton();
    bindEvents();
    initSwipeDeck();

    const [serverOk] = await Promise.all([detectServerMode(), runTreePreloader()]);
    state.serverMode = serverOk;
    updateConnectionPill();

    const params = new URLSearchParams(window.location.search);
    const roomParam = params.get('room') || '';
    const adminParam = params.get('admin') || '';

    if (adminParam) {
      try {
        await enterRoom(roomParam || state.defaultRoomCode, '', adminParam);
        return;
      } catch (err) {
        showToast(err.message, true);
      }
    }

    if (roomParam) {
      document.getElementById('gate-code-input').value = roomParam.toUpperCase();
    }
    showCodeGate();
  }

  window.addEventListener('DOMContentLoaded', init);
})();
