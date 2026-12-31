const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const { createClient } = require('@libsql/client');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const path = require('path');
const fs = require('fs');

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*' } });

const JWT_SECRET = process.env.JWT_SECRET || 'adory-secreto-2026-cambialo';

const dataDir = path.join(__dirname, 'data');
if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });
const localDbPath = path.join(dataDir, 'adory.db').replace(/\\/g, '/');
const dbUrl = process.env.TURSO_DATABASE_URL || ('file:' + localDbPath);

const db = createClient({
  url: dbUrl,
  authToken: process.env.TURSO_AUTH_TOKEN || undefined,
});

async function run(sql, args = []) { return db.execute({ sql, args }); }
async function get(sql, args = []) { const r = await db.execute({ sql, args }); return r.rows[0]; }
async function all(sql, args = []) { const r = await db.execute({ sql, args }); return r.rows; }

function getISOWeek(date) {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil((((d - yearStart) / 86400000) + 1) / 7);
  return d.getUTCFullYear() + '-W' + String(weekNo).padStart(2, '0');
}

async function unreadCountFor(username, role) {
  let row;
  if (role === 'admin') {
    row = await get("SELECT COUNT(*) as c FROM messages WHERE sender='user' AND is_read=0");
  } else {
    row = await get("SELECT COUNT(*) as c FROM messages WHERE userId=? AND sender='agent' AND is_read=0", [username]);
  }
  return Number(row.c);
}

async function initDB() {
  await db.execute(`CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT UNIQUE NOT NULL,
    password TEXT NOT NULL,
    role TEXT DEFAULT 'client'
  )`);
  await db.execute(`CREATE TABLE IF NOT EXISTS videos (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    category TEXT,
    url TEXT NOT NULL,
    thumb TEXT,
    desc TEXT
  )`);
  await db.execute(`CREATE TABLE IF NOT EXISTS messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    userId TEXT NOT NULL,
    sender TEXT NOT NULL,
    text TEXT NOT NULL,
    timestamp INTEGER NOT NULL,
    is_read INTEGER DEFAULT 0
  )`);
  await db.execute(`CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT
  )`);
  // NUEVA TABLA: visitas anónimas
  await db.execute(`CREATE TABLE IF NOT EXISTS visits (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    visitorId TEXT NOT NULL,
    visitDate TEXT NOT NULL,
    visitWeek TEXT NOT NULL,
    visitMonth TEXT NOT NULL,
    timestamp INTEGER NOT NULL,
    UNIQUE(visitorId, visitDate)
  )`);
  try { await db.execute("CREATE INDEX IF NOT EXISTS idx_visits_date ON visits(visitDate)"); } catch (e) {}
  try { await db.execute("CREATE INDEX IF NOT EXISTS idx_visits_week ON visits(visitWeek)"); } catch (e) {}
  try { await db.execute("CREATE INDEX IF NOT EXISTS idx_visits_month ON visits(visitMonth)"); } catch (e) {}
  try { await db.execute("CREATE INDEX IF NOT EXISTS idx_visits_visitor ON visits(visitorId)"); } catch (e) {}

  try { await db.execute("ALTER TABLE messages ADD COLUMN is_read INTEGER DEFAULT 0"); } catch (e) {}
  await db.execute("UPDATE messages SET is_read=0 WHERE is_read IS NULL");

  const admin = await get('SELECT * FROM users WHERE username = ?', ['Adonias']);
  if (!admin) {
    const hash = bcrypt.hashSync('88888####@@@@jkkkkkaaaa2026', 10);
    await run('INSERT INTO users (username, password, role) VALUES (?, ?, ?)', ['Adonias', hash, 'admin']);
  }

  const videoCount = (await get('SELECT COUNT(*) as c FROM videos')).c;
  if (Number(videoCount) === 0) {
    await run('INSERT INTO videos (title, category, url, thumb, desc) VALUES (?, ?, ?, ?, ?)', [
      'Commercial Cinematic Reel 4K', 'Comercial / Color Grading',
      'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerBlazes.mp4',
      'https://images.unsplash.com/photo-1574717024653-61fd2cf4d44d?auto=format&fit=crop&w=800&q=80',
      'Montaje de alta gama con corrección de color estilo cine y diseño sonoro inmersivo.'
    ]);
    await run('INSERT INTO videos (title, category, url, thumb, desc) VALUES (?, ?, ?, ?, ?)', [
      'Urban Story — Music Video Edit', 'Music Video / VFX',
      'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/TearsOfSteel.mp4',
      'https://images.unsplash.com/photo-1536240478700-b869070f9279?auto=format&fit=crop&w=800&q=80',
      'Edición rítmica beat-to-cut con transiciones dinámicas y motion graphics.'
    ]);
    await run('INSERT INTO videos (title, category, url, thumb, desc) VALUES (?, ?, ?, ?, ?)', [
      'Documental Corto — Horizon', 'Documental',
      'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/Sintel.mp4',
      'https://images.unsplash.com/photo-1492691527719-9d1e07e534b4?auto=format&fit=crop&w=800&q=80',
      'Narrativa visual pausada, etalonaje fílmico y mezcla de audio profesional.'
    ]);
  }

  const heroTitle = await get('SELECT * FROM settings WHERE key = ?', ['heroTitle']);
  if (!heroTitle) {
    await run('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)', ['heroTitle', JSON.stringify('Elevamos tu visión al siguiente nivel')]);
    await run('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)', ['heroSubtitle', JSON.stringify('Edición de video profesional, montaje dinámico, corrección de color cinematográfica y diseño sonoro para marcas y creadores.')]);
    await run('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)', ['customSections', JSON.stringify([
      { id: 's1', title: 'Montaje & Ritmo', desc: 'Cortes precisos, narrativa visual envolvente y sincronización al ritmo exacto.' },
      { id: 's2', title: 'Color Grading', desc: 'Etalonaje profesional en DaVinci Resolve para darle identidad cinematográfica a tu marca.' }
    ])]);
  }
}

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

function auth(req, res, next) {
  const token = req.headers.authorization && req.headers.authorization.split(' ')[1];
  if (!token) return res.status(401).json({ error: 'No autorizado' });
  try { req.user = jwt.verify(token, JWT_SECRET); next(); }
  catch (e) { res.status(401).json({ error: 'Token inválido' }); }
}
function adminOnly(req, res, next) {
  if (req.user.role !== 'admin') return res.status(403).json({ error: 'Solo administrador' });
  next();
}

// --- AUTENTICACIÓN ---
app.post('/api/register', async (req, res) => {
  const { username, password } = req.body;
  if (!username || !password) return res.status(400).json({ error: 'Faltan datos' });
  if (username.toLowerCase() === 'adonias') return res.status(400).json({ error: 'Usuario reservado' });
  const hash = bcrypt.hashSync(password, 10);
  try {
    await run('INSERT INTO users (username, password, role) VALUES (?, ?, ?)', [username, hash, 'client']);
    res.json({ ok: true });
  } catch (e) { res.status(400).json({ error: 'El usuario ya existe' }); }
});

app.post('/api/login', async (req, res) => {
  const { username, password } = req.body;
  const user = await get('SELECT * FROM users WHERE username = ?', [username]);
  if (!user || !bcrypt.compareSync(password, user.password)) {
    return res.status(401).json({ error: 'Credenciales incorrectas' });
  }
  const token = jwt.sign({ id: user.id, username: user.username, role: user.role }, JWT_SECRET, { expiresIn: '7d' });
  res.json({ token, user: { username: user.username, role: user.role } });
});

// --- VIDEOS ---
app.get('/api/videos', async (req, res) => {
  res.json(await all('SELECT * FROM videos ORDER BY id DESC'));
});

app.post('/api/videos', auth, adminOnly, async (req, res) => {
  const { title, category, url, thumb, desc } = req.body;
  const info = await run('INSERT INTO videos (title, category, url, thumb, desc) VALUES (?, ?, ?, ?, ?)', [title, category || '', url, thumb || '', desc || '']);
  res.json({ id: Number(info.lastInsertRowid) });
});

app.put('/api/videos/:id', auth, adminOnly, async (req, res) => {
  const { title, category, url, thumb, desc } = req.body;
  await run('UPDATE videos SET title=?, category=?, url=?, thumb=?, desc=? WHERE id=?', [title, category || '', url, thumb || '', desc || '', req.params.id]);
  res.json({ ok: true });
});

app.delete('/api/videos/:id', auth, adminOnly, async (req, res) => {
  await run('DELETE FROM videos WHERE id = ?', [req.params.id]);
  res.json({ ok: true });
});

// --- CONFIGURACIÓN ---
app.get('/api/settings', async (req, res) => {
  const rows = await all('SELECT * FROM settings');
  const settings = {};
  rows.forEach(r => { settings[r.key] = JSON.parse(r.value); });
  res.json(settings);
});

app.post('/api/settings', auth, adminOnly, async (req, res) => {
  const { heroTitle, heroSubtitle, customSections } = req.body;
  await run('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)', ['heroTitle', JSON.stringify(heroTitle)]);
  await run('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)', ['heroSubtitle', JSON.stringify(heroSubtitle)]);
  await run('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)', ['customSections', JSON.stringify(customSections)]);
  res.json({ ok: true });
});

// --- CHAT ---
app.get('/api/chat-users', auth, adminOnly, async (req, res) => {
  const clients = (await all("SELECT username FROM users WHERE role != 'admin'")).map(u => u.username);
  const msgUsers = (await all('SELECT DISTINCT userId FROM messages')).map(m => m.userId);
  const allUsers = Array.from(new Set([...clients, ...msgUsers])).filter(u => u && u !== 'Adonias');
  res.json(allUsers);
});

app.get('/api/messages/:userId', auth, async (req, res) => {
  const target = req.params.userId;
  if (req.user.role !== 'admin' && req.user.username !== target) return res.status(403).json({ error: 'No permitido' });
  const msgs = await all('SELECT * FROM messages WHERE userId = ? ORDER BY timestamp ASC', [target]);
  res.json(msgs);
});

app.get('/api/unread-count', auth, async (req, res) => {
  try {
    const count = await unreadCountFor(req.user.username, req.user.role);
    res.json({ count });
  } catch (e) { res.json({ count: 0 }); }
});

app.post('/api/messages/:userId/read', auth, async (req, res) => {
  const target = req.params.userId;
  try {
    if (req.user.role === 'admin') {
      await run("UPDATE messages SET is_read=1 WHERE userId=? AND sender='user'", [target]);
    } else {
      if (req.user.username !== target) return res.status(403).json({ error: 'No permitido' });
      await run("UPDATE messages SET is_read=1 WHERE userId=? AND sender='agent'", [target]);
    }
    const count = await unreadCountFor(req.user.username, req.user.role);
    res.json({ ok: true, count });
  } catch (e) { res.status(500).json({ error: 'Error al marcar como leído' }); }
});

// --- VISITAS ANÓNIMAS ---
app.post('/api/track-visit', async (req, res) => {
  try {
    const { visitorId } = req.body || {};
    if (!visitorId || typeof visitorId !== 'string' || visitorId.length > 100) {
      return res.json({ ok: false });
    }
    const now = new Date();
    const visitDate = now.toISOString().slice(0, 10);
    const visitMonth = now.toISOString().slice(0, 7);
    const visitWeek = getISOWeek(now);
    await run(
      'INSERT OR IGNORE INTO visits (visitorId, visitDate, visitWeek, visitMonth, timestamp) VALUES (?, ?, ?, ?, ?)',
      [visitorId, visitDate, visitWeek, visitMonth, Date.now()]
    );
    res.json({ ok: true });
  } catch (e) { res.json({ ok: false }); }
});

app.get('/api/admin/visits', auth, adminOnly, async (req, res) => {
  try {
    const now = new Date();
    const today = now.toISOString().slice(0, 10);
    const thisWeek = getISOWeek(now);
    const thisMonth = now.toISOString().slice(0, 7);

    const totalRow = await get('SELECT COUNT(DISTINCT visitorId) as c FROM visits');
    const todayRow = await get('SELECT COUNT(DISTINCT visitorId) as c FROM visits WHERE visitDate = ?', [today]);
    const weekRow = await get('SELECT COUNT(DISTINCT visitorId) as c FROM visits WHERE visitWeek = ?', [thisWeek]);
    const monthRow = await get('SELECT COUNT(DISTINCT visitorId) as c FROM visits WHERE visitMonth = ?', [thisMonth]);

    const daily = await all('SELECT visitDate as period, COUNT(DISTINCT visitorId) as count FROM visits GROUP BY visitDate ORDER BY visitDate DESC LIMIT 30');
    const weekly = await all('SELECT visitWeek as period, COUNT(DISTINCT visitorId) as count FROM visits GROUP BY visitWeek ORDER BY visitWeek DESC LIMIT 12');
    const monthly = await all('SELECT visitMonth as period, COUNT(DISTINCT visitorId) as count FROM visits GROUP BY visitMonth ORDER BY visitMonth DESC LIMIT 12');

    res.json({
      totalVisitors: Number(totalRow.c) || 0,
      todayVisitors: Number(todayRow.c) || 0,
      weekVisitors: Number(weekRow.c) || 0,
      monthVisitors: Number(monthRow.c) || 0,
      daily: daily.map(r => ({ period: r.period, count: Number(r.count) || 0 })),
      weekly: weekly.map(r => ({ period: r.period, count: Number(r.count) || 0 })),
      monthly: monthly.map(r => ({ period: r.period, count: Number(r.count) || 0 }))
    });
  } catch (e) { res.status(500).json({ error: 'Error al obtener estadísticas' }); }
});

// --- SOCKET.IO ---
io.on('connection', (socket) => {
  socket.on('join', (username) => { if (username) socket.join(username); });

  socket.on('private message', async ({ from, to, text }) => {
    if (!from || !to || !text) return;
    const timestamp = Date.now();
    const senderType = from === 'Adonias' ? 'agent' : 'user';
    const clientId = from === 'Adonias' ? to : from;

    await run(
      'INSERT INTO messages (userId, sender, text, timestamp, is_read) VALUES (?, ?, ?, ?, 0)',
      [clientId, senderType, text, timestamp]
    );

    const payload = { from, to, text, timestamp, userId: clientId, sender: senderType };
    io.to(clientId).emit('private message', payload);
    io.to('Adonias').emit('private message', payload);

    try {
      const clientCount = await unreadCountFor(clientId, 'client');
      const adminCount = await unreadCountFor('Adonias', 'admin');
      io.to(clientId).emit('unread:update', { count: clientCount });
      io.to('Adonias').emit('unread:update', { count: adminCount });
    } catch (e) {}
  });
});

const PORT = process.env.PORT || 3000;

initDB().then(() => {
  server.listen(PORT, () => console.log('Servidor Adory Services activo en http://localhost:' + PORT));
}).catch(err => {
  console.error('Error al inicializar la base de datos:', err);
});