const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const Database = require('better-sqlite3');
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

const db = new Database(path.join(dataDir, 'adory.db'));

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT UNIQUE NOT NULL,
    password TEXT NOT NULL,
    role TEXT DEFAULT 'client'
  );
  CREATE TABLE IF NOT EXISTS videos (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    category TEXT,
    url TEXT NOT NULL,
    thumb TEXT,
    desc TEXT
  );
  CREATE TABLE IF NOT EXISTS messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    userId TEXT NOT NULL,
    sender TEXT NOT NULL,
    text TEXT NOT NULL,
    timestamp INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT
  );
`);

const adminExists = db.prepare('SELECT * FROM users WHERE username = ?').get('Adonias');
if (!adminExists) {
  const hash = bcrypt.hashSync('88888####@@@@jkkkkkaaaa2026', 10);
  db.prepare('INSERT INTO users (username, password, role) VALUES (?, ?, ?)').run('Adonias', hash, 'admin');
}

const videoCount = db.prepare('SELECT COUNT(*) as c FROM videos').get().c;
if (videoCount === 0) {
  const ins = db.prepare('INSERT INTO videos (title, category, url, thumb, desc) VALUES (?, ?, ?, ?, ?)');
  ins.run('Commercial Cinematic Reel 4K', 'Comercial / Color Grading',
    'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerBlazes.mp4',
    'https://images.unsplash.com/photo-1574717024653-61fd2cf4d44d?auto=format&fit=crop&w=800&q=80',
    'Montaje de alta gama con corrección de color estilo cine y diseño sonoro inmersivo.');
  ins.run('Urban Story — Music Video Edit', 'Music Video / VFX',
    'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/TearsOfSteel.mp4',
    'https://images.unsplash.com/photo-1536240478700-b869070f9279?auto=format&fit=crop&w=800&q=80',
    'Edición rítmica beat-to-cut con transiciones dinámicas y motion graphics.');
  ins.run('Documental Corto — Horizon', 'Documental',
    'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/Sintel.mp4',
    'https://images.unsplash.com/photo-1492691527719-9d1e07e534b4?auto=format&fit=crop&w=800&q=80',
    'Narrativa visual pausada, etalonaje fílmico y mezcla de audio profesional.');
}

const upsert = db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value');
if (!db.prepare('SELECT * FROM settings WHERE key = ?').get('heroTitle')) {
  upsert.run('heroTitle', JSON.stringify('Elevamos tu visión al siguiente nivel'));
  upsert.run('heroSubtitle', JSON.stringify('Edición de video profesional, montaje dinámico, corrección de color cinematográfica y diseño sonoro para marcas y creadores.'));
  upsert.run('customSections', JSON.stringify([
    { id: 's1', title: 'Montaje & Ritmo', desc: 'Cortes precisos, narrativa visual envolvente y sincronización al ritmo exacto.' },
    { id: 's2', title: 'Color Grading', desc: 'Etalonaje profesional en DaVinci Resolve para darle identidad cinematográfica a tu marca.' }
  ]));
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

app.post('/api/register', (req, res) => {
  const { username, password } = req.body;
  if (!username || !password) return res.status(400).json({ error: 'Faltan datos' });
  if (username.toLowerCase() === 'adonias') return res.status(400).json({ error: 'Usuario reservado' });
  const hash = bcrypt.hashSync(password, 10);
  try {
    db.prepare('INSERT INTO users (username, password, role) VALUES (?, ?, ?)').run(username, hash, 'client');
    res.json({ ok: true });
  } catch (e) { res.status(400).json({ error: 'El usuario ya existe' }); }
});

app.post('/api/login', (req, res) => {
  const { username, password } = req.body;
  const user = db.prepare('SELECT * FROM users WHERE username = ?').get(username);
  if (!user || !bcrypt.compareSync(password, user.password)) {
    return res.status(401).json({ error: 'Credenciales incorrectas' });
  }
  const token = jwt.sign({ id: user.id, username: user.username, role: user.role }, JWT_SECRET, { expiresIn: '7d' });
  res.json({ token, user: { username: user.username, role: user.role } });
});

app.get('/api/videos', (req, res) => res.json(db.prepare('SELECT * FROM videos ORDER BY id DESC').all()));

app.post('/api/videos', auth, adminOnly, (req, res) => {
  const { title, category, url, thumb, desc } = req.body;
  const info = db.prepare('INSERT INTO videos (title, category, url, thumb, desc) VALUES (?, ?, ?, ?, ?)').run(title, category || '', url, thumb || '', desc || '');
  res.json({ id: info.lastInsertRowid });
});
app.put('/api/videos/:id', auth, adminOnly, (req, res) => {
  const { title, category, url, thumb, desc } = req.body;
  db.prepare('UPDATE videos SET title=?, category=?, url=?, thumb=?, desc=? WHERE id=?').run(title, category || '', url, thumb || '', desc || '', req.params.id);
  res.json({ ok: true });
});
app.delete('/api/videos/:id', auth, adminOnly, (req, res) => {
  db.prepare('DELETE FROM videos WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});

app.get('/api/settings', (req, res) => {
  const rows = db.prepare('SELECT * FROM settings').all();
  const settings = {};
  rows.forEach(r => { settings[r.key] = JSON.parse(r.value); });
  res.json(settings);
});
app.post('/api/settings', auth, adminOnly, (req, res) => {
  const { heroTitle, heroSubtitle, customSections } = req.body;
  upsert.run('heroTitle', JSON.stringify(heroTitle));
  upsert.run('heroSubtitle', JSON.stringify(heroSubtitle));
  upsert.run('customSections', JSON.stringify(customSections));
  res.json({ ok: true });
});

app.get('/api/chat-users', auth, adminOnly, (req, res) => {
  const clients = db.prepare("SELECT username FROM users WHERE role != 'admin'").all().map(u => u.username);
  const msgUsers = db.prepare('SELECT DISTINCT userId FROM messages').all().map(m => m.userId);
  const all = Array.from(new Set([...clients, ...msgUsers])).filter(u => u && u !== 'Adonias');
  res.json(all);
});

app.get('/api/messages/:userId', auth, (req, res) => {
  const target = req.params.userId;
  if (req.user.role !== 'admin' && req.user.username !== target) return res.status(403).json({ error: 'No permitido' });
  res.json(db.prepare('SELECT * FROM messages WHERE userId = ? ORDER BY timestamp ASC').all(target));
});

io.on('connection', (socket) => {
  socket.on('join', (username) => { if (username) socket.join(username); });
  socket.on('private message', ({ from, to, text }) => {
    if (!from || !to || !text) return;
    const timestamp = Date.now();
    const senderType = from === 'Adonias' ? 'agent' : 'user';
    const clientId = from === 'Adonias' ? to : from;
    db.prepare('INSERT INTO messages (userId, sender, text, timestamp) VALUES (?, ?, ?, ?)').run(clientId, senderType, text, timestamp);
    const payload = { from, to, text, timestamp, userId: clientId, sender: senderType };
    io.to(clientId).emit('private message', payload);
    io.to('Adonias').emit('private message', payload);
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log('Servidor Adory Services activo en http://localhost:' + PORT));