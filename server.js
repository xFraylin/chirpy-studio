const express = require('express');
const fs = require('fs');
const path = require('path');
const multer = require('multer');
const matter = require('gray-matter');
const chokidar = require('chokidar');
const { spawn, exec } = require('child_process');
const isWin = process.platform === 'win32';

const app = express();
const PORT = process.env.PORT || 3737;

// ── Config ──────────────────────────────────────────────────────────────
const configPath = path.join(__dirname, 'cms-config.json');
let config = { repoPath: '' };
if (fs.existsSync(configPath)) {
  config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
}

function getPostsDir() {
  return path.join(config.repoPath, '_posts');
}
function getImagesDir() {
  return path.join(config.repoPath, 'assets', 'img', 'posts');
}

// ── Jekyll Process ───────────────────────────────────────────────────────
let jekyllProc = null;
const jekyllLogs = [];
const MAX_LOGS = 500;

function pushLog(line) {
  // Strip ANSI color codes
  const clean = line.replace(/\x1B\[[0-9;]*m/g, '').trimEnd();
  if (!clean) return;
  jekyllLogs.push({ ts: Date.now(), text: clean });
  if (jekyllLogs.length > MAX_LOGS) jekyllLogs.splice(0, jekyllLogs.length - MAX_LOGS);
}

// ── Middleware ───────────────────────────────────────────────────────────
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, 'public')));

// Serve repo images
app.use('/repo-assets', (req, res, next) => {
  if (!config.repoPath) return res.status(404).send('No repo');
  express.static(config.repoPath)(req, res, next);
});

// ── Image upload ─────────────────────────────────────────────────────────
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    const dir = getImagesDir();
    fs.mkdirSync(dir, { recursive: true });
    cb(null, dir);
  },
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname);
    const base = path.basename(file.originalname, ext)
      .toLowerCase().replace(/[^a-z0-9]/g, '-');
    const ts = Date.now();
    cb(null, `${ts}-${base}${ext}`);
  }
});
const upload = multer({ storage, limits: { fileSize: 20 * 1024 * 1024 } });

// ── Helpers ──────────────────────────────────────────────────────────────
function slugify(title) {
  return title.toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s-]/g, '')
    .trim().replace(/\s+/g, '-')
    .replace(/-+/g, '-');
}

function todayStr() {
  return new Date().toISOString().split('T')[0];
}

function buildFrontMatter(fields) {
  const {
    title, date, description, categories, tags,
    image, toc, comments, pin, math, mermaid, author
  } = fields;

  let fm = `---\ntitle: ${JSON.stringify(title)}\ndate: ${date}\n`;
  if (description) fm += `description: ${JSON.stringify(description)}\n`;

  const cats = Array.isArray(categories) ? categories : (categories || '').split(',').map(s => s.trim()).filter(Boolean);
  if (cats.length) fm += `categories: [${cats.map(c => JSON.stringify(c)).join(', ')}]\n`;

  const tagList = Array.isArray(tags) ? tags : (tags || '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
  if (tagList.length) fm += `tags: [${tagList.map(t => JSON.stringify(t)).join(', ')}]\n`;

  if (image) fm += `image: ${JSON.stringify(image)}\n`;
  if (toc === false) fm += `toc: false\n`;
  if (comments === false) fm += `comments: false\n`;
  if (pin) fm += `pin: true\n`;
  if (math) fm += `math: true\n`;
  if (mermaid) fm += `mermaid: true\n`;
  if (author) fm += `author: ${JSON.stringify(author)}\n`;

  fm += '---\n';
  return fm;
}

function readPosts() {
  const dir = getPostsDir();
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir)
    .filter(f => f.endsWith('.md') || f.endsWith('.markdown'))
    .sort().reverse()
    .map(filename => {
      try {
        const raw = fs.readFileSync(path.join(dir, filename), 'utf8');
        const { data, content } = matter(raw);
        return { filename, ...data, _excerpt: content.slice(0, 200) };
      } catch { return { filename, title: filename }; }
    });
}

// ── API Routes ───────────────────────────────────────────────────────────

// Config
app.get('/api/config', (req, res) => res.json(config));
app.post('/api/config', (req, res) => {
  config = { ...config, ...req.body };
  fs.writeFileSync(configPath, JSON.stringify(config, null, 2));
  res.json({ ok: true, config });
});

// Posts list
app.get('/api/posts', (req, res) => {
  if (!config.repoPath) return res.json([]);
  try { res.json(readPosts()); }
  catch (e) { res.status(500).json({ error: e.message }); }
});

// Read single post
app.get('/api/posts/:filename', (req, res) => {
  const fp = path.join(getPostsDir(), req.params.filename);
  if (!fs.existsSync(fp)) return res.status(404).json({ error: 'Not found' });
  const raw = fs.readFileSync(fp, 'utf8');
  const { data, content } = matter(raw);
  res.json({ filename: req.params.filename, frontmatter: data, content });
});

// Save post
app.post('/api/posts', (req, res) => {
  try {
    const { filename: reqFilename, frontmatter, content } = req.body;
    const fm = frontmatter || {};

    if (!fm.date) fm.date = `${todayStr()} 12:00:00 +0000`;
    const dateStr = String(fm.date).split(' ')[0];
    const slug = slugify(fm.title || 'untitled');
    const filename = reqFilename || `${dateStr}-${slug}.md`;

    const fileContent = buildFrontMatter(fm) + '\n' + content;
    fs.mkdirSync(getPostsDir(), { recursive: true });
    fs.writeFileSync(path.join(getPostsDir(), filename), fileContent, 'utf8');

    res.json({ ok: true, filename });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// Delete post
app.delete('/api/posts/:filename', (req, res) => {
  const fp = path.join(getPostsDir(), req.params.filename);
  if (!fs.existsSync(fp)) return res.status(404).json({ error: 'Not found' });
  fs.unlinkSync(fp);
  res.json({ ok: true });
});

// Upload image
app.post('/api/upload', upload.single('image'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'No file' });
  const relPath = `/assets/img/posts/${req.file.filename}`;
  res.json({ ok: true, path: relPath, filename: req.file.filename });
});

// Generate filename preview
app.post('/api/slug', (req, res) => {
  const { title, date } = req.body;
  const d = date || todayStr();
  const slug = slugify(title || '');
  res.json({ filename: `${d}-${slug}.md`, slug });
});

// ── Jekyll API ───────────────────────────────────────────────────────────

app.get('/api/jekyll/status', (req, res) => {
  res.json({ running: jekyllProc !== null });
});

app.post('/api/jekyll/start', (req, res) => {
  if (jekyllProc) return res.json({ ok: false, error: 'Jekyll ya está corriendo' });
  if (!config.repoPath) return res.json({ ok: false, error: 'Configura el repositorio primero' });

  jekyllLogs.length = 0;
  pushLog('[CMS] Iniciando: bundle exec jekyll serve --livereload');

  try {
    jekyllProc = spawn('bundle', ['exec', 'jekyll', 'serve', '--livereload'], {
      cwd: config.repoPath,
      env: { ...process.env, FORCE_COLOR: '0' },
      shell: isWin, // Windows requiere shell:true para ejecutar comandos .bat/.cmd
    });

    const onData = chunk => chunk.toString().split('\n').forEach(pushLog);
    jekyllProc.stdout.on('data', onData);
    jekyllProc.stderr.on('data', onData);

    jekyllProc.on('close', code => {
      pushLog(`[CMS] Jekyll terminó (código ${code})`);
      jekyllProc = null;
    });
    jekyllProc.on('error', err => {
      pushLog(`[CMS] Error al iniciar: ${err.message}`);
      jekyllProc = null;
    });

    res.json({ ok: true });
  } catch (e) {
    jekyllProc = null;
    res.json({ ok: false, error: e.message });
  }
});

app.post('/api/jekyll/stop', (req, res) => {
  if (!jekyllProc) return res.json({ ok: false, error: 'Jekyll no está corriendo' });
  if (isWin) {
    // SIGTERM no funciona en Windows; taskkill mata el proceso y todos sus hijos
    exec(`taskkill /F /T /PID ${jekyllProc.pid}`, () => {});
  } else {
    jekyllProc.kill('SIGTERM');
  }
  pushLog('[CMS] Señal de cierre enviada a Jekyll...');
  res.json({ ok: true });
});

app.get('/api/jekyll/logs', (req, res) => {
  const since = parseInt(req.query.since) || 0;
  const logs = since ? jekyllLogs.filter(l => l.ts > since) : jekyllLogs;
  res.json({ logs, ts: Date.now() });
});

// ── Start ────────────────────────────────────────────────────────────────
app.listen(PORT, () => {
  console.log(`\n🌿 Chirpy CMS running at http://localhost:${PORT}\n`);
  if (!config.repoPath) {
    console.log('⚠️  No repo path set. Open the app and configure it in Settings.\n');
  }
});
