const express = require('express');
const fs = require('fs');
const path = require('path');
const multer = require('multer');
const matter = require('gray-matter');
const chokidar = require('chokidar');
const { spawn, exec } = require('child_process');
const http = require('http');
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
  const clean = line.replace(/\x1B\[[0-9;]*m/g, '').trimEnd();
  if (!clean) return;
  jekyllLogs.push({ ts: Date.now(), text: clean });
  if (jekyllLogs.length > MAX_LOGS) jekyllLogs.splice(0, jekyllLogs.length - MAX_LOGS);
}

// ── SSE (Server-Sent Events para regeneración en tiempo real) ────────────
const sseClients = new Set();
let regenBroadcastTimer = null;

function broadcastRegen() {
  // Debounce 300 ms para agrupar múltiples escrituras de Jekyll en un solo evento
  clearTimeout(regenBroadcastTimer);
  regenBroadcastTimer = setTimeout(() => {
    for (const res of sseClients) {
      try { res.write('event: regenerated\ndata: 1\n\n'); } catch {}
    }
  }, 300);
}

// ── Watcher de _site ─────────────────────────────────────────────────────
let siteWatcher = null;

function startSiteWatcher() {
  stopSiteWatcher();
  if (!config.repoPath) return;
  const sitePath = path.join(config.repoPath, '_site');
  siteWatcher = chokidar
    .watch(sitePath, { ignoreInitial: true, awaitWriteFinish: { stabilityThreshold: 150 } })
    .on('add', broadcastRegen)
    .on('change', broadcastRegen);
}

function stopSiteWatcher() {
  if (siteWatcher) { siteWatcher.close(); siteWatcher = null; }
}

// ── Middleware ───────────────────────────────────────────────────────────
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, 'public')));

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
    cb(null, `${Date.now()}-${base}${ext}`);
  }
});
const upload = multer({ storage, limits: { fileSize: 20 * 1024 * 1024 } });

// ── Helpers ──────────────────────────────────────────────────────────────
function slugify(title) {
  return title.toLowerCase()
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9\s-]/g, '')
    .trim().replace(/\s+/g, '-')
    .replace(/-+/g, '-');
}

function todayStr() {
  return new Date().toISOString().split('T')[0];
}

function buildFrontMatter(fields) {
  const { title, date, description, categories, tags,
          image, toc, comments, pin, math, mermaid, author } = fields;

  let fm = `---\ntitle: ${JSON.stringify(title)}\ndate: ${date}\n`;
  if (description) fm += `description: ${JSON.stringify(description)}\n`;

  const cats = Array.isArray(categories)
    ? categories
    : (categories || '').split(',').map(s => s.trim()).filter(Boolean);
  if (cats.length) fm += `categories: [${cats.map(c => JSON.stringify(c)).join(', ')}]\n`;

  const tagList = Array.isArray(tags)
    ? tags
    : (tags || '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
  if (tagList.length) fm += `tags: [${tagList.map(t => JSON.stringify(t)).join(', ')}]\n`;

  if (image)           fm += `image: ${JSON.stringify(image)}\n`;
  if (toc === false)   fm += `toc: false\n`;
  if (comments===false)fm += `comments: false\n`;
  if (pin)             fm += `pin: true\n`;
  if (math)            fm += `math: true\n`;
  if (mermaid)         fm += `mermaid: true\n`;
  if (author)          fm += `author: ${JSON.stringify(author)}\n`;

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

app.get('/api/config', (req, res) => res.json(config));
app.post('/api/config', (req, res) => {
  config = { ...config, ...req.body };
  fs.writeFileSync(configPath, JSON.stringify(config, null, 2));
  res.json({ ok: true, config });
});

app.get('/api/posts', (req, res) => {
  if (!config.repoPath) return res.json([]);
  try { res.json(readPosts()); }
  catch (e) { res.status(500).json({ error: e.message }); }
});

app.get('/api/posts/:filename', (req, res) => {
  const fp = path.join(getPostsDir(), req.params.filename);
  if (!fs.existsSync(fp)) return res.status(404).json({ error: 'Not found' });
  const raw = fs.readFileSync(fp, 'utf8');
  const { data, content } = matter(raw);
  res.json({ filename: req.params.filename, frontmatter: data, content });
});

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

app.delete('/api/posts/:filename', (req, res) => {
  const fp = path.join(getPostsDir(), req.params.filename);
  if (!fs.existsSync(fp)) return res.status(404).json({ error: 'Not found' });
  fs.unlinkSync(fp);
  res.json({ ok: true });
});

app.post('/api/upload', upload.single('image'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'No file' });
  res.json({ ok: true, path: `/assets/img/posts/${req.file.filename}`, filename: req.file.filename });
});

app.post('/api/slug', (req, res) => {
  const { title, date } = req.body;
  const slug = slugify(title || '');
  res.json({ filename: `${date || todayStr()}-${slug}.md`, slug });
});

// ── Jekyll API ───────────────────────────────────────────────────────────

app.get('/api/jekyll/status', (req, res) => {
  res.json({ running: jekyllProc !== null });
});

// SSE stream: el cliente escucha aquí para recibir eventos de regeneración
app.get('/api/jekyll/stream', (req, res) => {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    'Connection': 'keep-alive',
  });
  res.write('event: connected\ndata: 1\n\n');
  sseClients.add(res);
  req.on('close', () => sseClients.delete(res));
});

app.post('/api/jekyll/start', (req, res) => {
  if (jekyllProc) return res.json({ ok: false, error: 'Jekyll ya está corriendo' });
  if (!config.repoPath) return res.json({ ok: false, error: 'Configura el repositorio primero' });

  jekyllLogs.length = 0;
  pushLog('[CMS] Iniciando: bundle exec jekyll serve --future');

  try {
    jekyllProc = spawn('bundle', ['exec', 'jekyll', 'serve', '--future'], {
      cwd: config.repoPath,
      env: { ...process.env, FORCE_COLOR: '0' },
      shell: isWin,
    });

    const onData = chunk => chunk.toString().split('\n').forEach(pushLog);
    jekyllProc.stdout.on('data', onData);
    jekyllProc.stderr.on('data', onData);

    jekyllProc.on('close', code => {
      pushLog(`[CMS] Jekyll terminó (código ${code})`);
      jekyllProc = null;
      stopSiteWatcher();
    });
    jekyllProc.on('error', err => {
      pushLog(`[CMS] Error al iniciar: ${err.message}`);
      jekyllProc = null;
    });

    // Esperar a que Jekyll construya _site antes de empezar a vigilar
    setTimeout(startSiteWatcher, 3000);
    res.json({ ok: true });
  } catch (e) {
    jekyllProc = null;
    res.json({ ok: false, error: e.message });
  }
});

app.post('/api/jekyll/stop', (req, res) => {
  if (!jekyllProc) return res.json({ ok: false, error: 'Jekyll no está corriendo' });
  if (isWin) {
    exec(`taskkill /F /T /PID ${jekyllProc.pid}`, () => {});
  } else {
    jekyllProc.kill('SIGTERM');
  }
  stopSiteWatcher();
  pushLog('[CMS] Señal de cierre enviada a Jekyll...');
  res.json({ ok: true });
});

app.get('/api/jekyll/logs', (req, res) => {
  const since = parseInt(req.query.since) || 0;
  const logs = since ? jekyllLogs.filter(l => l.ts > since) : jekyllLogs;
  res.json({ logs, ts: Date.now() });
});

// ── Proxy Jekyll (mismo origen → acceso a contentDocument sin CORS) ──────
// Reescribe paths absolutos para que todo pase por este proxy.
// Elimina el script de livereload (usamos SSE en su lugar).
app.use('/jekyll', (req, res) => {
  const jPath = req.url || '/';
  const target = `http://localhost:4000${jPath}`;
  const isAsset = /\.(css|js|png|jpg|jpeg|gif|svg|woff2?|ico|json|xml|map|webp|avif)(\?|$)/i.test(jPath);

  const proxyReq = http.get(target, r => {
    const headers = { ...r.headers };
    delete headers['content-security-policy'];
    delete headers['x-frame-options'];
    delete headers['x-content-type-options'];

    if (!isAsset && r.statusCode === 200) {
      // Leer HTML completo, reescribir URLs y quitar livereload
      let body = '';
      r.setEncoding('utf8');
      r.on('data', c => { body += c; });
      r.on('end', () => {
        body = body
          // Rutas absolutas en atributos href/src/action → pasar por /jekyll/
          .replace(/\b(href|src|action)="\/(?!\/|jekyll\/)/g, '$1="/jekyll/')
          .replace(/\b(href|src|action)='\/(?!\/|jekyll\/)/g, "$1='/jekyll/")
          // Eliminar scripts de livereload (externos e inline con document.write)
          .replace(/<script[^>]*>(?:(?!<\/script>)[\s\S])*?(?:livereload|35729)(?:(?!<\/script>)[\s\S])*?<\/script>/gi, '')
          .replace(/<script\b[^>]*35729[^>]*>[\s\S]*?<\/script>/gi, '')
          .replace(/<script\b[^>]*livereload[^>]*>[\s\S]*?<\/script>/gi, '');
        res.writeHead(r.statusCode, headers);
        res.end(body);
      });
    } else {
      res.writeHead(r.statusCode, headers);
      r.pipe(res);
    }
  });

  proxyReq.on('error', () => {
    res.status(502).send(
      '<body style="background:#0e0f11;color:#9aa0b4;font-family:monospace;padding:40px">' +
      '<p>Jekyll no está corriendo o aún está iniciando.</p></body>'
    );
  });
  proxyReq.setTimeout(8000, () => { proxyReq.destroy(); });
});

// ── Start ────────────────────────────────────────────────────────────────
app.listen(PORT, () => {
  console.log(`\n🌿 Chirpy CMS running at http://localhost:${PORT}\n`);
  if (!config.repoPath) {
    console.log('⚠️  No repo path set. Open the app and configure it in Settings.\n');
  }
});
