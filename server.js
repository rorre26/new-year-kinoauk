const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const os = require('node:os');

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '0.0.0.0';
const DEFAULT_ROOM_CODE = String(process.env.ROOM_CODE || 'NY2027').trim().toUpperCase();
const DEFAULT_ADMIN_PIN = String(process.env.ADMIN_PIN || '2027').trim();
const TOP_FINALISTS_LIMIT = 15;
const PUBLIC_DIR = path.resolve(__dirname, 'public');
const DATA_DIR = path.resolve(__dirname, 'data');
const DATA_FILE = path.join(DATA_DIR, 'rooms.json');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

const rooms = new Map();
const roomSubscribers = new Map(); // code -> Set<{ res, clientId, hostToken }>
let saveTimer = null;

function ensureDataDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function loadRooms() {
  try {
    ensureDataDir();
    if (!fs.existsSync(DATA_FILE)) return;
    const raw = fs.readFileSync(DATA_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    const cutoff = Date.now() - 7 * 24 * 60 * 60 * 1000;
    for (const [code, room] of Object.entries(parsed)) {
      if (room && room.updatedAt > cutoff) {
        if (!room.adminPin) room.adminPin = generatePin();
        if (!Array.isArray(room.submittedClients)) room.submittedClients = [];
        if (!Array.isArray(room.ballots)) room.ballots = [];
        if (!Array.isArray(room.leaderboard)) room.leaderboard = [];
        rooms.set(code, room);
      }
    }
  } catch (err) {
    console.warn('Не удалось загрузить сохранённые комнаты:', err.message);
  }
}

function scheduleSave() {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      ensureDataDir();
      const obj = Object.fromEntries(rooms.entries());
      fs.writeFileSync(DATA_FILE, JSON.stringify(obj, null, 2), 'utf8');
    } catch (err) {
      console.warn('Ошибка сохранения комнат:', err.message);
    }
  }, 400);
}

function generateRoomCode() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += alphabet[crypto.randomInt(alphabet.length)];
  }
  return rooms.has(code) ? generateRoomCode() : code;
}

function generatePin() {
  return String(1000 + crypto.randomInt(9000));
}

function generateId(bytes = 8) {
  return crypto.randomBytes(bytes).toString('hex');
}

function normalizeTitle(str) {
  return String(str || '')
    .toLowerCase()
    .replace(/[«»"'.,!?:;()\-–—]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function isRoomHost(room, hostToken = '', adminPin = '') {
  if (hostToken && hostToken === room.hostToken) return true;
  if (adminPin && room.adminPin && String(adminPin).trim() === String(room.adminPin)) return true;
  return false;
}

function pickWeightedIndex(movies) {
  const weights = movies.map((m) => Math.max(1, Math.min(10, Number(m.weight) || 1)));
  const total = weights.reduce((acc, w) => acc + w, 0);
  let roll = crypto.randomInt(total);
  for (let i = 0; i < weights.length; i++) {
    if (roll < weights[i]) return i;
    roll -= weights[i];
  }
  return 0;
}

function computeTournamentTop15(room) {
  const ballots = Array.isArray(room.ballots) ? room.ballots : [];
  const statsMap = new Map();

  function getOrCreateEntry(item) {
    const title = String(item.title || '').trim().slice(0, 80);
    if (!title) return null;
    const catalogId = String(item.catalogId || '').trim().slice(0, 40);
    const key = catalogId || `t:${normalizeTitle(title)}`;
    let entry = statsMap.get(key);
    if (!entry) {
      entry = {
        key,
        catalogId,
        title,
        year: String(item.year || '').slice(0, 10),
        imdb: item.imdb ? Number(item.imdb) : 0,
        genre: String(item.genre || '').slice(0, 40),
        description: String(item.description || '').slice(0, 220),
        likes: 0,
        dislikes: 0,
        pickedBy: [],
        pickedClientIds: [],
      };
      statsMap.set(key, entry);
    }
    return entry;
  }

  for (const ballot of ballots) {
    const author = String(ballot.author || 'Гость').trim() || 'Гость';
    const cid = String(ballot.clientId || '');

    for (const item of ballot.liked || []) {
      const entry = getOrCreateEntry(item);
      if (!entry) continue;
      entry.likes += 1;
      if (!entry.pickedBy.some((n) => n.toLowerCase() === author.toLowerCase())) {
        entry.pickedBy.push(author);
      }
      if (cid && !entry.pickedClientIds.includes(cid)) {
        entry.pickedClientIds.push(cid);
      }
    }

    for (const item of ballot.disliked || []) {
      const entry = getOrCreateEntry(item);
      if (!entry) continue;
      entry.dislikes += 1;
    }
  }

  // В турнирную таблицу включаем фильмы, которые выбрал хотя бы 1 участник (likes >= 1)
  const candidates = Array.from(statsMap.values())
    .filter((e) => e.likes > 0)
    .map((e) => ({
      ...e,
      score: e.likes - e.dislikes,
    }));

  // Сортировка: 1) score DESC, 2) likes DESC, 3) imdb DESC
  candidates.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (b.likes !== a.likes) return b.likes - a.likes;
    return (b.imdb || 0) - (a.imdb || 0);
  });

  const top = candidates.slice(0, TOP_FINALISTS_LIMIT);
  const minScore = top.length > 0 ? Math.min(...top.map((m) => m.score)) : 0;

  const finalists = top.map((m, idx) => {
    // Чем больше баллов, тем выше вес на колесе, но даже последний финалист имеет шанс (>= 1)
    const weight = Math.max(1, Math.min(10, 1 + (m.score - minScore)));
    return {
      id: generateId(6),
      catalogId: m.catalogId,
      rank: idx + 1,
      title: m.title,
      year: m.year,
      imdb: m.imdb || null,
      genre: m.genre,
      description: m.description,
      likes: m.likes,
      dislikes: m.dislikes,
      score: m.score,
      author: m.pickedBy.join(', ') || 'Гости',
      pickedBy: m.pickedBy,
      pickedClientIds: m.pickedClientIds,
      note: '',
      weight,
      colorIndex: idx,
      createdAt: Date.now(),
    };
  });

  const totalWeight = finalists.reduce((acc, m) => acc + m.weight, 0) || 1;
  const leaderboard = candidates.map((m, idx) => {
    const inTop = idx < TOP_FINALISTS_LIMIT;
    const fin = inTop ? finalists[idx] : null;
    return {
      rank: idx + 1,
      catalogId: m.catalogId,
      title: m.title,
      year: m.year,
      imdb: m.imdb || null,
      likes: m.likes,
      dislikes: m.dislikes,
      score: m.score,
      author: m.pickedBy.join(', ') || 'Гости',
      inTop,
      weight: fin ? fin.weight : 0,
      chancePct: fin ? Math.round((fin.weight / totalWeight) * 100) : 0,
    };
  });

  return { finalists, leaderboard };
}

function sanitizeRoomForClient(room, clientId = '', hostToken = '', adminPin = '') {
  const isHost = isRoomHost(room, hostToken, adminPin);
  const revealedTitles = room.stage !== 'collect' || room.privacyMode !== 'blind';
  const revealedAuthors = room.stage === 'winner' || room.privacyMode === 'open';

  const totalWeight = room.movies.reduce((acc, m) => acc + Math.max(1, Math.min(10, Number(m.weight) || 1)), 0) || 1;

  const movies = room.movies.map((m, index) => {
    const pickedBy = Array.isArray(m.pickedBy) ? m.pickedBy : [m.author || 'Аноним'];
    const pickedClientIds = Array.isArray(m.pickedClientIds) ? m.pickedClientIds : (m.clientId ? [m.clientId] : []);
    const isMine = Boolean(clientId && pickedClientIds.includes(clientId));
    const showTitle = revealedTitles || isMine;
    const showAuthor = revealedAuthors || isMine;
    const w = Math.max(1, Math.min(10, Number(m.weight) || 1));

    return {
      id: m.id,
      catalogId: m.catalogId || '',
      index: index + 1,
      rank: m.rank || index + 1,
      title: showTitle ? m.title : `Тайный фильм №${index + 1}`,
      year: m.year || '',
      imdb: m.imdb || null,
      genre: m.genre || '',
      description: showTitle ? (m.description || m.note || '') : '',
      author: showAuthor ? pickedBy.join(', ') : 'Тайный гость',
      pickedBy: showAuthor ? pickedBy : [],
      pickCount: pickedBy.length,
      likes: typeof m.likes === 'number' ? m.likes : pickedBy.length,
      dislikes: typeof m.dislikes === 'number' ? m.dislikes : 0,
      score: typeof m.score === 'number' ? m.score : pickedBy.length,
      note: showTitle ? (m.note || '') : '',
      weight: w,
      chancePct: Math.round((w / totalWeight) * 100),
      isSecretTitle: !showTitle,
      isSecretAuthor: !showAuthor,
      isMine,
      colorIndex: m.colorIndex,
      createdAt: m.createdAt,
    };
  });

  const adminMovies = isHost
    ? room.movies.map((m, index) => {
        const pickedBy = Array.isArray(m.pickedBy) ? m.pickedBy : [m.author || 'Аноним'];
        const w = Math.max(1, Math.min(10, Number(m.weight) || 1));
        return {
          id: m.id,
          catalogId: m.catalogId || '',
          index: index + 1,
          title: m.title,
          year: m.year || '',
          imdb: m.imdb || null,
          author: pickedBy.join(', '),
          likes: typeof m.likes === 'number' ? m.likes : pickedBy.length,
          dislikes: typeof m.dislikes === 'number' ? m.dislikes : 0,
          score: typeof m.score === 'number' ? m.score : pickedBy.length,
          pickCount: pickedBy.length,
          note: m.note || '',
          weight: w,
          createdAt: m.createdAt,
        };
      })
    : undefined;

  let winner = null;
  if (room.drawState && room.drawState.winnerId) {
    const rawWinner = room.movies.find((m) => m.id === room.drawState.winnerId);
    if (rawWinner) {
      const showWinnerDetails = room.stage === 'winner';
      const pickedBy = Array.isArray(rawWinner.pickedBy)
        ? rawWinner.pickedBy
        : [rawWinner.author || 'Аноним'];
      winner = {
        id: rawWinner.id,
        title: showWinnerDetails ? rawWinner.title : '???',
        year: showWinnerDetails ? (rawWinner.year || '') : '',
        imdb: showWinnerDetails ? (rawWinner.imdb || null) : null,
        score: showWinnerDetails && typeof rawWinner.score === 'number' ? rawWinner.score : null,
        author: showWinnerDetails ? pickedBy.join(', ') : '???',
        note: showWinnerDetails ? (rawWinner.description || rawWinner.note || '') : '',
      };
    }
  }

  const subs = roomSubscribers.get(room.code);
  const onlineCount = subs ? subs.size : 0;
  const submittedClients = Array.isArray(room.submittedClients) ? room.submittedClients : [];
  const hasSubmitted = Boolean(clientId && submittedClients.some((s) => s.clientId === clientId));

  return {
    code: room.code,
    title: room.title,
    picksPerUser: room.picksPerUser || 5,
    privacyMode: room.privacyMode,
    drawMode: room.drawMode,
    allowAnyoneSpin: room.allowAnyoneSpin,
    submissionsPaused: Boolean(room.submissionsPaused),
    tallied: Boolean(room.tallied),
    stage: room.stage,
    isHost,
    adminPin: isHost ? room.adminPin : undefined,
    onlineCount,
    submittedCount: submittedClients.length,
    voters: submittedClients.map((s) => s.author || 'Гость'),
    hasSubmitted,
    movies,
    leaderboard: room.tallied ? (room.leaderboard || []) : [],
    adminMovies,
    drawState: room.drawState,
    winner,
    history: room.history || [],
    updatedAt: room.updatedAt,
  };
}

function broadcastRoom(code) {
  const room = rooms.get(code);
  const subs = roomSubscribers.get(code);
  if (!room || !subs) return;

  for (const sub of subs) {
    const payload = sanitizeRoomForClient(room, sub.clientId, sub.hostToken);
    try {
      sub.res.write(`event: state\ndata: ${JSON.stringify(payload)}\n\n`);
    } catch {
      subs.delete(sub);
    }
  }
}

function sendJson(res, statusCode, data) {
  const body = JSON.stringify(data);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > 256 * 1024) {
        reject(new Error('Слишком большой запрос'));
        req.destroy();
        return;
      }
      raw += chunk;
    });
    req.on('end', () => {
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error('Некорректный JSON'));
      }
    });
    req.on('error', reject);
  });
}

function serveStatic(reqPath, res) {
  let relPath = reqPath === '/' ? '/index.html' : reqPath;
  try {
    relPath = decodeURIComponent(relPath);
  } catch {
    res.writeHead(400);
    return res.end('Bad Request');
  }

  const filePath = path.resolve(PUBLIC_DIR, '.' + relPath);
  if (!filePath.startsWith(PUBLIC_DIR + path.sep) && filePath !== path.join(PUBLIC_DIR, 'index.html')) {
    res.writeHead(403);
    return res.end('Forbidden');
  }

  fs.readFile(filePath, (err, content) => {
    if (err) {
      if (err.code === 'ENOENT') {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        return res.end('Не найдено');
      }
      res.writeHead(500);
      return res.end('Server Error');
    }
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
    });
    res.end(content);
  });
}

function mergeMovieIntoPool(room, item, authorName, clientId, defaultWeight = 1) {
  const title = String(item.title || '').trim().slice(0, 80);
  if (!title) return { status: 'skip' };

  const catalogId = String(item.catalogId || '').trim().slice(0, 40);
  const norm = normalizeTitle(title);

  const existing = room.movies.find((m) => {
    if (catalogId && m.catalogId && m.catalogId === catalogId) return true;
    return normalizeTitle(m.title) === norm;
  });

  const cleanAuthor = String(authorName || '').trim().slice(0, 32) || 'Гость';

  if (existing) {
    if (!Array.isArray(existing.pickedBy)) existing.pickedBy = [existing.author || 'Гость'];
    if (!Array.isArray(existing.pickedClientIds)) existing.pickedClientIds = existing.clientId ? [existing.clientId] : [];
    if (!existing.pickedBy.some((n) => n.toLowerCase() === cleanAuthor.toLowerCase())) {
      existing.pickedBy.push(cleanAuthor);
    }
    if (clientId && !existing.pickedClientIds.includes(clientId)) {
      existing.pickedClientIds.push(clientId);
    }
    existing.author = existing.pickedBy.join(', ');
    return { status: 'merged', movie: existing };
  }

  const created = {
    id: generateId(6),
    catalogId,
    title,
    year: String(item.year || '').slice(0, 10),
    imdb: item.imdb ? Number(item.imdb) : null,
    genre: String(item.genre || '').slice(0, 40),
    description: String(item.description || '').slice(0, 220),
    author: cleanAuthor,
    pickedBy: [cleanAuthor],
    pickedClientIds: clientId ? [clientId] : [],
    likes: 1,
    dislikes: 0,
    score: 1,
    note: String(item.note || '').trim().slice(0, 140),
    weight: Math.max(1, Math.min(10, Number(defaultWeight) || 1)),
    clientId: clientId || '',
    colorIndex: room.movies.length,
    createdAt: Date.now(),
  };
  room.movies.push(created);
  return { status: 'added', movie: created };
}

async function handleApi(req, res, urlObj) {
  const pathname = urlObj.pathname;

  if (req.method === 'GET' && pathname === '/api/health') {
    return sendJson(res, 200, { ok: true, mode: 'server', defaultRoom: DEFAULT_ROOM_CODE, time: Date.now() });
  }

  if (req.method === 'POST' && pathname === '/api/rooms') {
    const body = await readJsonBody(req);
    const desiredCode = String(body.code || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10);
    const code = desiredCode && desiredCode.length >= 4 && !rooms.has(desiredCode)
      ? desiredCode
      : generateRoomCode();
    const hostToken = generateId(16);
    const rawPin = String(body.adminPin || '').trim().slice(0, 16);
    const adminPin = rawPin || generatePin();

    const room = {
      code,
      hostToken,
      adminPin,
      title: String(body.title || 'Новогодний киновечер').trim().slice(0, 60) || 'Новогодний киновечер',
      picksPerUser: 5,
      privacyMode: ['open', 'hideAuthors', 'blind'].includes(body.privacyMode) ? body.privacyMode : 'open',
      drawMode: ['wheel', 'gifts'].includes(body.drawMode) ? body.drawMode : 'wheel',
      allowAnyoneSpin: Boolean(body.allowAnyoneSpin),
      submissionsPaused: false,
      tallied: false,
      stage: 'collect',
      movies: [],
      ballots: [],
      leaderboard: [],
      submittedClients: [],
      drawState: null,
      history: [],
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };

    rooms.set(code, room);
    scheduleSave();
    return sendJson(res, 201, {
      hostToken,
      adminPin,
      room: sanitizeRoomForClient(room, body.clientId || '', hostToken),
    });
  }

  const roomMatch = pathname.match(/^\/api\/rooms\/([A-Za-z0-9]{4,10})(?:\/(.*))?$/);
  if (!roomMatch) {
    return sendJson(res, 404, { error: 'Маршрут не найден' });
  }

  let code = roomMatch[1].toUpperCase();
  if (code === 'MAIN' && !rooms.has('MAIN') && rooms.has(DEFAULT_ROOM_CODE)) {
    code = DEFAULT_ROOM_CODE;
  }
  const subPath = roomMatch[2] || '';
  const room = rooms.get(code);

  if (!room) {
    return sendJson(res, 404, { error: `Комната «${code}» не найдена. Проверьте код у ведущего.` });
  }

  const clientId = urlObj.searchParams.get('clientId') || '';
  const hostToken = urlObj.searchParams.get('hostToken') || req.headers['x-host-token'] || '';
  const adminParam = urlObj.searchParams.get('admin') || '';

  // POST /api/rooms/:code/admin-auth
  if (req.method === 'POST' && subPath === 'admin-auth') {
    const body = await readJsonBody(req);
    const pin = String(body.pin || '').trim();
    if (!pin || pin !== String(room.adminPin)) {
      return sendJson(res, 403, { error: 'Неверный PIN-код ведущего' });
    }
    return sendJson(res, 200, {
      hostToken: room.hostToken,
      room: sanitizeRoomForClient(room, clientId, room.hostToken),
    });
  }

  // GET /api/rooms/:code
  if (req.method === 'GET' && subPath === '') {
    const matchedPin = adminParam && adminParam === String(room.adminPin);
    return sendJson(res, 200, {
      hostToken: matchedPin ? room.hostToken : undefined,
      room: sanitizeRoomForClient(room, clientId, hostToken, adminParam),
    });
  }

  // GET /api/rooms/:code/events (SSE)
  if (req.method === 'GET' && subPath === 'events') {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });

    if (!roomSubscribers.has(code)) {
      roomSubscribers.set(code, new Set());
    }
    const effectiveToken = adminParam === String(room.adminPin) ? room.hostToken : hostToken;
    const sub = { res, clientId, hostToken: effectiveToken };
    roomSubscribers.get(code).add(sub);

    const initial = sanitizeRoomForClient(room, clientId, effectiveToken);
    res.write(`event: state\ndata: ${JSON.stringify(initial)}\n\n`);
    broadcastRoom(code);

    const keepalive = setInterval(() => {
      try {
        res.write(': keepalive\n\n');
      } catch {
        clearInterval(keepalive);
      }
    }, 25000);

    req.on('close', () => {
      clearInterval(keepalive);
      const subs = roomSubscribers.get(code);
      if (subs) {
        subs.delete(sub);
        if (subs.size === 0) {
          roomSubscribers.delete(code);
        } else {
          broadcastRoom(code);
        }
      }
    });
    return;
  }

  // POST /api/rooms/:code/picks (сохраняет 5 лайков (+1) и все дизлайки (-1) участника)
  if (req.method === 'POST' && subPath === 'picks') {
    const body = await readJsonBody(req);
    const token = String(body.hostToken || hostToken || '');
    const isHost = isRoomHost(room, token);
    const cid = String(body.clientId || clientId || '').trim() || generateId(6);

    if (room.stage !== 'collect' && !isHost) {
      return sendJson(res, 400, { error: 'Голосование уже завершено — идёт розыгрыш!' });
    }
    if (room.submissionsPaused && !isHost) {
      return sendJson(res, 400, { error: 'Ведущий временно приостановил голосование' });
    }

    const picks = Array.isArray(body.picks) ? body.picks : [];
    const skipped = Array.isArray(body.skipped) ? body.skipped : [];
    const requiredCount = room.picksPerUser || 5;
    if (picks.length !== requiredCount) {
      return sendJson(res, 400, { error: `Выберите ровно ${requiredCount} фильмов` });
    }

    const author = String(body.author || '').trim().slice(0, 32) || 'Гость';

    room.ballots = Array.isArray(room.ballots) ? room.ballots : [];
    room.ballots = room.ballots.filter((b) => b.clientId !== cid);
    room.ballots.push({
      clientId: cid,
      author,
      liked: picks.slice(0, requiredCount),
      disliked: skipped.slice(0, 60),
      submittedAt: Date.now(),
    });

    room.submittedClients = Array.isArray(room.submittedClients) ? room.submittedClients : [];
    const existingSub = room.submittedClients.find((s) => s.clientId === cid);
    if (existingSub) {
      existingSub.author = author;
      existingSub.submittedAt = Date.now();
    } else {
      room.submittedClients.push({ clientId: cid, author, submittedAt: Date.now() });
    }

    // Обновляем предварительный список уникальных фильмов (до финального подсчёта)
    let addedCount = 0;
    let mergedCount = 0;
    for (const item of picks) {
      const result = mergeMovieIntoPool(room, item, author, cid, 1);
      if (result.status === 'added') addedCount++;
      if (result.status === 'merged') mergedCount++;
    }

    room.updatedAt = Date.now();
    scheduleSave();
    broadcastRoom(code);
    return sendJson(res, 201, {
      addedCount,
      mergedCount,
      room: sanitizeRoomForClient(room, cid, token),
    });
  }

  // POST /api/rooms/:code/tally (кнопка админа: подсчёт +1 / -1, турнирная таблица и отбор Топ-15 с весами)
  if (req.method === 'POST' && subPath === 'tally') {
    const body = await readJsonBody(req);
    const token = String(body.hostToken || hostToken || '');
    if (!isRoomHost(room, token)) {
      return sendJson(res, 403, { error: 'Подсчитывать итоги может только ведущий' });
    }

    const ballots = Array.isArray(room.ballots) ? room.ballots : [];
    if (ballots.length === 0 && room.movies.length < 2) {
      return sendJson(res, 400, { error: 'Пока никто не проголосовал — подождите хотя бы 1 участника' });
    }

    if (ballots.length > 0) {
      const { finalists, leaderboard } = computeTournamentTop15(room);
      if (finalists.length < 2) {
        return sendJson(res, 400, { error: 'Для розыгрыша нужно минимум 2 фильма с голосами' });
      }
      room.movies = finalists;
      room.leaderboard = leaderboard;
    }

    room.tallied = true;
    room.drawState = null;
    room.stage = 'draw';
    room.updatedAt = Date.now();
    scheduleSave();
    broadcastRoom(code);
    return sendJson(res, 200, {
      finalistsCount: room.movies.length,
      room: sanitizeRoomForClient(room, clientId, token),
    });
  }

  // POST /api/rooms/:code/movies (ручное добавление из админки)
  if (req.method === 'POST' && subPath === 'movies') {
    const body = await readJsonBody(req);
    const token = String(body.hostToken || hostToken || '');
    const isHost = isRoomHost(room, token);
    if (!isHost) {
      return sendJson(res, 403, { error: 'Добавлять фильмы по одному может только ведущий' });
    }
    const cid = String(body.clientId || clientId || '').trim();
    const resMerge = mergeMovieIntoPool(
      room,
      { title: body.title, note: body.note, year: body.year, imdb: body.imdb, genre: body.genre },
      body.author || 'Ведущий',
      cid,
      body.weight || 1
    );
    if (resMerge.status === 'skip') {
      return sendJson(res, 400, { error: 'Введите название фильма' });
    }

    room.updatedAt = Date.now();
    scheduleSave();
    broadcastRoom(code);
    return sendJson(res, 201, {
      deduplicated: resMerge.status === 'merged',
      room: sanitizeRoomForClient(room, cid, token),
    });
  }

  // PATCH /api/rooms/:code/movies/:id
  const moviePatchMatch = subPath.match(/^movies\/([a-f0-9]+)$/);
  if (req.method === 'PATCH' && moviePatchMatch) {
    const movieId = moviePatchMatch[1];
    const body = await readJsonBody(req);
    const token = String(body.hostToken || hostToken || '');
    if (!isRoomHost(room, token)) {
      return sendJson(res, 403, { error: 'Редактировать лоты может только ведущий' });
    }
    const target = room.movies.find((m) => m.id === movieId);
    if (!target) {
      return sendJson(res, 404, { error: 'Фильм не найден' });
    }
    if (typeof body.title === 'string' && body.title.trim()) {
      target.title = body.title.trim().slice(0, 80);
    }
    if (typeof body.author === 'string') {
      const cleanA = body.author.trim().slice(0, 64);
      target.author = cleanA;
      target.pickedBy = cleanA ? cleanA.split(',').map((s) => s.trim()).filter(Boolean) : ['Аноним'];
    }
    if (body.weight !== undefined) {
      target.weight = Math.max(1, Math.min(10, Number(body.weight) || 1));
    }
    room.updatedAt = Date.now();
    scheduleSave();
    broadcastRoom(code);
    return sendJson(res, 200, { room: sanitizeRoomForClient(room, clientId, token) });
  }

  // DELETE /api/rooms/:code/movies/:id
  const deleteMatch = subPath.match(/^movies\/([a-f0-9]+)$/);
  if (req.method === 'DELETE' && deleteMatch) {
    const movieId = deleteMatch[1];
    const body = await readJsonBody(req).catch(() => ({}));
    const cid = String(body.clientId || clientId || '');
    const token = String(body.hostToken || hostToken || '');
    const isHost = isRoomHost(room, token);

    const idx = room.movies.findIndex((m) => m.id === movieId);
    if (idx === -1) {
      return sendJson(res, 404, { error: 'Фильм не найден' });
    }
    if (!isHost) {
      return sendJson(res, 403, { error: 'Удалять фильмы из пула может только ведущий' });
    }
    if (room.drawState && room.drawState.winnerId === movieId && room.stage === 'draw') {
      return sendJson(res, 400, { error: 'Сейчас идёт розыгрыш этого фильма' });
    }

    room.movies.splice(idx, 1);
    if (room.stage !== 'collect' && room.movies.length < 2) {
      room.stage = 'collect';
      room.drawState = null;
    }
    room.updatedAt = Date.now();
    scheduleSave();
    broadcastRoom(code);
    return sendJson(res, 200, { room: sanitizeRoomForClient(room, cid, token) });
  }

  // PATCH /api/rooms/:code/settings
  if (req.method === 'PATCH' && subPath === 'settings') {
    const body = await readJsonBody(req);
    const token = String(body.hostToken || hostToken || '');
    if (!isRoomHost(room, token)) {
      return sendJson(res, 403, { error: 'Настройки может менять только ведущий' });
    }

    if (typeof body.title === 'string' && body.title.trim()) {
      room.title = body.title.trim().slice(0, 60);
    }
    if (['open', 'hideAuthors', 'blind'].includes(body.privacyMode)) {
      room.privacyMode = body.privacyMode;
    }
    if (['wheel', 'gifts'].includes(body.drawMode)) {
      room.drawMode = body.drawMode;
    }
    if (typeof body.allowAnyoneSpin === 'boolean') {
      room.allowAnyoneSpin = body.allowAnyoneSpin;
    }
    if (typeof body.submissionsPaused === 'boolean') {
      room.submissionsPaused = body.submissionsPaused;
    }
    if (typeof body.adminPin === 'string' && body.adminPin.trim()) {
      room.adminPin = body.adminPin.trim().slice(0, 16);
    }

    room.updatedAt = Date.now();
    scheduleSave();
    broadcastRoom(code);
    return sendJson(res, 200, { room: sanitizeRoomForClient(room, clientId, token) });
  }

  // POST /api/rooms/:code/stage
  if (req.method === 'POST' && subPath === 'stage') {
    const body = await readJsonBody(req);
    const token = String(body.hostToken || hostToken || '');
    if (!isRoomHost(room, token)) {
      return sendJson(res, 403, { error: 'Переключать этап может только ведущий' });
    }
    if (body.stage === 'draw') {
      if (room.movies.length < 2) {
        return sendJson(res, 400, { error: 'В пуле должно быть хотя бы 2 фильма' });
      }
      room.stage = 'draw';
      room.drawState = null;
    } else if (body.stage === 'collect') {
      room.stage = 'collect';
      room.drawState = null;
    }
    room.updatedAt = Date.now();
    scheduleSave();
    broadcastRoom(code);
    return sendJson(res, 200, { room: sanitizeRoomForClient(room, clientId, token) });
  }

  // POST /api/rooms/:code/spin
  if (req.method === 'POST' && subPath === 'spin') {
    const body = await readJsonBody(req);
    const token = String(body.hostToken || hostToken || '');
    const isHost = isRoomHost(room, token);
    if (!isHost && !room.allowAnyoneSpin) {
      return sendJson(res, 403, { error: 'Запускать розыгрыш может только ведущий' });
    }
    if (room.movies.length < 2) {
      return sendJson(res, 400, { error: 'В пуле нужно минимум 2 фильма' });
    }

    const mode = ['wheel', 'gifts'].includes(body.mode) ? body.mode : room.drawMode;
    room.drawMode = mode;
    const winnerIndex = pickWeightedIndex(room.movies);
    const winnerMovie = room.movies[winnerIndex];

    room.stage = 'draw';
    room.drawState = {
      spinId: generateId(6),
      winnerId: winnerMovie.id,
      winnerIndex,
      mode,
      durationMs: mode === 'wheel' ? 6200 : 5400,
      extraTurns: 5 + crypto.randomInt(4),
      offsetFraction: 0.18 + crypto.randomInt(64) / 100,
      startedAt: Date.now(),
    };
    room.updatedAt = Date.now();
    scheduleSave();
    broadcastRoom(code);
    return sendJson(res, 200, { room: sanitizeRoomForClient(room, clientId, token) });
  }

  // POST /api/rooms/:code/finish-spin
  if (req.method === 'POST' && subPath === 'finish-spin') {
    const body = await readJsonBody(req);
    if (room.drawState && room.drawState.winnerId && room.stage === 'draw') {
      if (!body.spinId || body.spinId === room.drawState.spinId) {
        room.stage = 'winner';
        const winMovie = room.movies.find((m) => m.id === room.drawState.winnerId);
        if (winMovie) {
          const alreadyLogged = (room.history || []).some(
            (h) => h.spinId === room.drawState.spinId
          );
          if (!alreadyLogged) {
            room.history = room.history || [];
            const pickedBy = Array.isArray(winMovie.pickedBy)
              ? winMovie.pickedBy
              : [winMovie.author || 'Аноним'];
            room.history.unshift({
              spinId: room.drawState.spinId,
              title: winMovie.title,
              author: pickedBy.join(', '),
              wonAt: Date.now(),
            });
            room.history = room.history.slice(0, 20);
          }
        }
        room.updatedAt = Date.now();
        scheduleSave();
        broadcastRoom(code);
      }
    }
    return sendJson(res, 200, { room: sanitizeRoomForClient(room, clientId, hostToken) });
  }

  // POST /api/rooms/:code/reroll
  if (req.method === 'POST' && subPath === 'reroll') {
    const body = await readJsonBody(req);
    const token = String(body.hostToken || hostToken || '');
    if (!isRoomHost(room, token)) {
      return sendJson(res, 403, { error: 'Перезапустить выбор может только ведущий' });
    }
    if (body.removeWinner && room.drawState && room.drawState.winnerId) {
      room.movies = room.movies.filter((m) => m.id !== room.drawState.winnerId);
    }
    room.drawState = null;
    room.stage = room.movies.length >= 2 ? 'draw' : 'collect';
    room.updatedAt = Date.now();
    scheduleSave();
    broadcastRoom(code);
    return sendJson(res, 200, { room: sanitizeRoomForClient(room, clientId, token) });
  }

  // POST /api/rooms/:code/reset
  if (req.method === 'POST' && subPath === 'reset') {
    const body = await readJsonBody(req);
    const token = String(body.hostToken || hostToken || '');
    if (!isRoomHost(room, token)) {
      return sendJson(res, 403, { error: 'Сбросить комнату может только ведущий' });
    }
    room.movies = [];
    room.ballots = [];
    room.leaderboard = [];
    room.submittedClients = [];
    room.tallied = false;
    room.drawState = null;
    room.submissionsPaused = false;
    room.stage = 'collect';
    room.updatedAt = Date.now();
    scheduleSave();
    broadcastRoom(code);
    return sendJson(res, 200, { room: sanitizeRoomForClient(room, clientId, token) });
  }

  return sendJson(res, 404, { error: 'Неизвестный эндпоинт' });
}

function ensureDefaultRoom() {
  if (!rooms.has(DEFAULT_ROOM_CODE)) {
    rooms.set(DEFAULT_ROOM_CODE, {
      code: DEFAULT_ROOM_CODE,
      hostToken: generateId(16),
      adminPin: DEFAULT_ADMIN_PIN,
      title: 'Новогодний киновечер',
      picksPerUser: 5,
      privacyMode: 'open',
      drawMode: 'wheel',
      allowAnyoneSpin: false,
      submissionsPaused: false,
      tallied: false,
      stage: 'collect',
      movies: [],
      ballots: [],
      leaderboard: [],
      submittedClients: [],
      drawState: null,
      history: [],
      createdAt: Date.now(),
      updatedAt: Date.now(),
    });
    scheduleSave();
  }
}

loadRooms();
ensureDefaultRoom();

const server = http.createServer(async (req, res) => {
  try {
    const urlObj = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    if (urlObj.pathname.startsWith('/api/')) {
      await handleApi(req, res, urlObj);
      return;
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405);
      return res.end('Method Not Allowed');
    }
    serveStatic(urlObj.pathname, res);
  } catch (err) {
    console.error('Ошибка обработки запроса:', err);
    if (!res.headersSent) {
      sendJson(res, 500, { error: err.message || 'Внутренняя ошибка сервера' });
    }
  }
});

function getLocalIps() {
  const nets = os.networkInterfaces();
  const list = [];
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] || []) {
      if (net.family === 'IPv4' && !net.internal) {
        list.push(net.address);
      }
    }
  }
  return list;
}

server.listen(PORT, HOST, () => {
  console.log(`\n🎄 Новогодний Киноаукцион запущен!`);
  console.log(`   Локально:   http://localhost:${PORT}`);
  console.log(`   Код комнаты по умолчанию: ${DEFAULT_ROOM_CODE} (PIN ведущего: ${DEFAULT_ADMIN_PIN})`);
  for (const ip of getLocalIps()) {
    console.log(`   В сети:     http://${ip}:${PORT}`);
  }
  console.log('');
});
