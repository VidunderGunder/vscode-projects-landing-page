'use strict';

const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const os = require('os');
const { execFile } = require('child_process');

const { LANGUAGES, EXT_LANGUAGE, WEAK_EXTENSIONS, MANIFEST_LANGUAGE, FRAMEWORKS, WEB_MARKERS } = require('./languages');
const { fileIcon, themeIcon, letterIcon } = require('./icons');

const IGNORED_DIRS = new Set([
  'node_modules', '.git', '.hg', '.svn', 'dist', 'build', 'out', 'target', 'vendor',
  '.next', '.nuxt', '.svelte-kit', '.astro', '.output', '.turbo', '.parcel-cache',
  '.venv', 'venv', 'env', '__pycache__', '.mypy_cache', '.pytest_cache', '.ruff_cache',
  'bin', 'obj', 'Pods', '.gradle', '.idea', '.vs', 'coverage', '.cache', 'tmp',
  'DerivedData', 'Carthage', '.terraform', 'bower_components', '.dart_tool',
]);

const WALK_MAX_FILES = 4000;
const WALK_MAX_DEPTH = 5;

const expandHome = (p) => (p.startsWith('~') ? path.join(os.homedir(), p.slice(1)) : p);

async function readJson(file) {
  try { return JSON.parse(await fsp.readFile(file, 'utf8')); } catch { return null; }
}

async function readText(file, max = 64 * 1024) {
  try {
    const handle = await fsp.open(file, 'r');
    try {
      const buf = Buffer.alloc(max);
      const { bytesRead } = await handle.read(buf, 0, max, 0);
      return buf.subarray(0, bytesRead).toString('utf8');
    } finally { await handle.close(); }
  } catch { return null; }
}

const exists = (p) => fsp.access(p).then(() => true, () => false);

/** Count source files by language, cheaply and with hard caps. */
async function countLanguages(dir) {
  const counts = Object.create(null);
  let seen = 0;
  const walk = async (current, depth) => {
    if (seen >= WALK_MAX_FILES || depth > WALK_MAX_DEPTH) return;
    let entries;
    try { entries = await fsp.readdir(current, { withFileTypes: true }); } catch { return; }
    const subdirs = [];
    for (const entry of entries) {
      if (seen >= WALK_MAX_FILES) return;
      const name = entry.name;
      if (entry.isDirectory()) {
        if (IGNORED_DIRS.has(name) || (name.startsWith('.') && name !== '.github')) continue;
        subdirs.push(path.join(current, name));
      } else if (entry.isFile()) {
        seen++;
        const ext = path.extname(name).toLowerCase();
        const language = EXT_LANGUAGE[ext];
        if (!language) continue;
        counts[language] = (counts[language] || 0) + (WEAK_EXTENSIONS.has(ext) ? 0.25 : 1);
      }
    }
    for (const sub of subdirs) await walk(sub, depth + 1);
  };
  await walk(dir, 0);
  return counts;
}

async function detectManifestLanguage(dir) {
  for (const [file, language] of MANIFEST_LANGUAGE) {
    if (!language) continue;
    if (await exists(path.join(dir, file))) return language;
  }
  const entries = await fsp.readdir(dir).catch(() => []);
  if (entries.some((f) => f.endsWith('.csproj') || f.endsWith('.sln'))) return 'csharp';
  if (entries.some((f) => f.endsWith('.fsproj'))) return 'fsharp';
  if (entries.some((f) => f.endsWith('.xcodeproj'))) return 'swift';
  return null;
}

function detectFramework(pkg) {
  if (!pkg) return null;
  const deps = { ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}), ...(pkg.peerDependencies || {}) };
  for (const framework of FRAMEWORKS) {
    if (framework.devOnly) {
      if (pkg.engines && pkg.engines.vscode) return framework;
      continue;
    }
    if (deps[framework.dep]) return framework;
  }
  return null;
}

const ICON_DIRS = [
  'public', 'static', 'app', 'src/app', 'src', 'assets', 'src/assets', 'public/assets',
  'static/img', 'static/images', 'www', 'web', 'wwwroot', 'resources', 'site/static',
  'client/public', 'frontend/public', 'apps/web/public', 'docs', 'docs/public', '',
];

const ICON_NAMES = [
  'favicon.svg', 'icon.svg', 'favicon.png', 'icon.png', 'favicon.ico', 'favicon-32x32.png',
  'apple-touch-icon.png', 'favicon-96x96.png', 'logo.svg', 'logo.png',
];

const HTML_FILES = ['index.html', 'public/index.html', 'src/index.html', 'app.html', 'src/app.html', 'wwwroot/index.html'];

/** Pull the <link rel="icon"> target out of an entry HTML file. */
async function faviconFromHtml(dir) {
  for (const rel of HTML_FILES) {
    const htmlPath = path.join(dir, rel);
    const html = await readText(htmlPath);
    if (!html) continue;
    const links = html.match(/<link\b[^>]*>/gi) || [];
    for (const link of links) {
      if (!/rel\s*=\s*["'][^"']*icon/i.test(link)) continue;
      const href = (link.match(/href\s*=\s*["']([^"']+)["']/i) || [])[1];
      if (!href || /^(https?:)?\/\//i.test(href) || href.startsWith('data:')) continue;
      // Strip framework asset placeholders such as %sveltekit.assets% or %PUBLIC_URL%.
      const cleaned = href.replace(/%[^%]+%/g, '').replace(/^\/+/, '');
      if (!cleaned) continue;
      const bases = [path.dirname(htmlPath), dir, path.join(dir, 'public'), path.join(dir, 'static')];
      for (const base of bases) {
        const candidate = path.join(base, cleaned);
        if (candidate.startsWith(dir) && (await exists(candidate))) return candidate;
      }
    }
  }
  return null;
}

async function faviconFromManifest(dir) {
  for (const rel of ['public/manifest.json', 'public/site.webmanifest', 'static/manifest.json', 'manifest.json']) {
    const manifest = await readJson(path.join(dir, rel));
    const icons = manifest && Array.isArray(manifest.icons) ? manifest.icons : null;
    if (!icons || !icons.length) continue;
    const best = icons.slice().sort((a, b) => (parseInt(b.sizes, 10) || 0) - (parseInt(a.sizes, 10) || 0))[0];
    if (!best || !best.src) continue;
    const base = path.dirname(path.join(dir, rel));
    const candidate = path.join(base, best.src.replace(/^\/+/, ''));
    if (await exists(candidate)) return candidate;
  }
  return null;
}

/** The project's own favicon, if it has one. */
async function findFavicon(dir) {
  const fromHtml = await faviconFromHtml(dir);
  if (fromHtml) return fromHtml;
  for (const sub of ICON_DIRS) {
    const base = path.join(dir, sub);
    if (sub && !(await exists(base))) continue;
    for (const name of ICON_NAMES) {
      const candidate = path.join(base, name);
      if (await exists(candidate)) return candidate;
    }
  }
  return faviconFromManifest(dir);
}

function git(dir, args) {
  return new Promise((resolve) => {
    execFile('git', ['-C', dir, ...args], { timeout: 4000, maxBuffer: 1 << 20 }, (err, stdout) =>
      resolve(err ? null : String(stdout).trim()));
  });
}

/** Split a remote URL into something short enough to show, plus a browsable URL. */
function parseRemote(url) {
  if (!url) return null;
  const cleaned = url.trim().replace(/\.git$/, '');
  const ssh = cleaned.match(/^[^@\s]+@([^:]+):(.+)$/);
  const web = cleaned.match(/^[a-z+]+:\/\/(?:[^@/]+@)?([^/]+)\/(.+)$/i);
  const host = ssh ? ssh[1] : web ? web[1].replace(/:\d+$/, '') : null;
  const slug = ssh ? ssh[2] : web ? web[2] : null;
  if (!host || !slug) return { url: null, host: null, slug: null, label: cleaned };
  return { url: `https://${host}/${slug}`, host, slug, label: slug };
}

/**
 * Read `git status --porcelain=v2 --branch`, which carries the branch, its
 * upstream and the ahead/behind counts alongside the changed files - so one
 * process answers what used to take two.
 */
function parseStatus(text) {
  const out = { branch: null, oid: null, upstream: null, ahead: 0, behind: 0, staged: 0, unstaged: 0, untracked: 0, conflicts: 0 };
  for (const line of String(text || '').split('\n')) {
    if (!line) continue;
    if (line.startsWith('# branch.oid ')) out.oid = line.slice(13).trim();
    else if (line.startsWith('# branch.head ')) out.branch = line.slice(14).trim();
    else if (line.startsWith('# branch.upstream ')) out.upstream = line.slice(18).trim();
    else if (line.startsWith('# branch.ab ')) {
      const counts = line.slice(12).trim().match(/^\+(\d+)\s+-(\d+)$/);
      if (counts) { out.ahead = Number(counts[1]); out.behind = Number(counts[2]); }
    } else if (line[0] === '1' || line[0] === '2') {
      const [staged, unstaged] = (line.split(' ')[1] || '..').slice(0, 2);
      if (staged !== '.') out.staged++;
      if (unstaged !== '.') out.unstaged++;
    } else if (line[0] === 'u') out.conflicts++;
    else if (line[0] === '?') out.untracked++;
  }
  return out;
}

async function gitInfo(dir) {
  if (!(await exists(path.join(dir, '.git')))) return null;
  const [status, last, remote] = await Promise.all([
    git(dir, ['status', '--porcelain=v2', '--branch', '--untracked-files=normal']),
    git(dir, ['log', '-1', '--format=%cI%x09%h%x09%an%x09%s']),
    git(dir, ['remote', 'get-url', 'origin']),
  ]);
  const state = parseStatus(status);
  const [committedAt, sha, author, subject] = (last || '').split('\t');
  const detached = !state.branch || state.branch === '(detached)';
  return {
    branch: detached ? sha || (state.oid ? state.oid.slice(0, 7) : null) : state.branch,
    detached,
    upstream: state.upstream || null,
    ahead: state.ahead,
    behind: state.behind,
    staged: state.staged,
    unstaged: state.unstaged,
    untracked: state.untracked,
    conflicts: state.conflicts,
    dirty: state.staged + state.unstaged + state.untracked + state.conflicts,
    committedAt: committedAt || null,
    sha: sha || null,
    author: author || null,
    subject: subject || null,
    remote: remote || null,
    origin: parseRemote(remote),
  };
}

/** First meaningful line of the README, stripped of markdown noise. */
function readmeSummary(text) {
  if (!text) return null;
  for (let line of text.split('\n')) {
    line = line.trim();
    if (!line || line.startsWith('#') || line.startsWith('<') || line.startsWith('---')) continue;
    const withoutLinks = line.replace(/!?\[[^\]]*\]\([^)]*\)/g, '').trim();
    if (withoutLinks.length < 12) continue; // badge row
    line = withoutLinks.replace(/[*_`>]/g, '').trim();
    if (line.length > 3) return line.length > 160 ? line.slice(0, 157) + '...' : line;
  }
  return null;
}

async function readDescription(dir, pkg) {
  if (pkg && pkg.description) return pkg.description;
  for (const manifest of ['Cargo.toml', 'pyproject.toml']) {
    const text = await readText(path.join(dir, manifest), 8192);
    const match = text && text.match(/^\s*description\s*=\s*["']([^"']+)["']/m);
    if (match) return match[1];
  }
  for (const name of ['README.md', 'readme.md', 'Readme.md', 'README.rst', 'README.txt', 'README']) {
    const text = await readText(path.join(dir, name));
    if (text) return readmeSummary(text);
  }
  return null;
}

const PROJECT_MARKERS = [
  '.git', 'package.json', 'Cargo.toml', 'go.mod', 'pyproject.toml', 'requirements.txt',
  'Gemfile', 'composer.json', 'mix.exs', 'pubspec.yaml', 'build.zig', 'Package.swift',
  'pom.xml', 'build.gradle', 'build.gradle.kts', 'CMakeLists.txt', 'Makefile', 'deno.json',
  'index.html', 'setup.py', 'flake.nix', 'docker-compose.yml', 'Dockerfile', 'README.md',
];

/** Does this directory look like a project rather than a folder of projects? */
async function looksLikeProject(dir) {
  for (const marker of PROJECT_MARKERS) if (await exists(path.join(dir, marker))) return true;
  const entries = await fsp.readdir(dir).catch(() => []);
  return entries.some((f) => /\.(sln|csproj|fsproj|xcodeproj|xcworkspace)$/.test(f));
}

async function describeProject(dir, root) {
  const [pkg, manifestLanguage, counts, favicon, repo, stat, webMarkers] = await Promise.all([
    readJson(path.join(dir, 'package.json')),
    detectManifestLanguage(dir),
    countLanguages(dir),
    findFavicon(dir),
    gitInfo(dir),
    fsp.stat(dir).catch(() => null),
    Promise.all(WEB_MARKERS.map((marker) => exists(path.join(dir, marker)))),
  ]);

  const framework = detectFramework(pkg);
  const ranked = Object.entries(counts).sort((a, b) => b[1] - a[1]);
  let language = manifestLanguage;
  if (language === 'typescript' || language === 'javascript' || !language) {
    // A package.json alone cannot tell TS from JS, so let file counts decide.
    const top = pkg ? ranked.find(([id]) => id === 'typescript' || id === 'javascript') : null;
    language = (top && top[0]) || (ranked[0] && ranked[0][0]) || language;
  }
  if (language === 'python' && ranked[0] && ranked[0][0] === 'notebook') language = 'notebook';

  const meta = (language && LANGUAGES[language]) || null;
  const web = Boolean(favicon) || Boolean(framework && framework.web) || webMarkers.some(Boolean);

  let icon = favicon ? fileIcon(favicon) : null;
  let iconSource = icon ? 'favicon' : null;
  if (!icon && framework) {
    icon = themeIcon(...framework.icon);
    if (icon) iconSource = 'framework';
  }
  if (!icon && meta) {
    icon = themeIcon(...meta.icon);
    if (icon) iconSource = 'language';
  }
  if (!icon) {
    icon = meta ? letterIcon(meta.short, meta.color) : letterIcon('/', '#8b95a5');
    iconSource = iconSource || (meta ? 'language' : 'generic');
  }

  const description = await readDescription(dir, pkg);
  const modifiedAt = (repo && repo.committedAt) || (stat && stat.mtime.toISOString()) || null;

  return {
    name: path.basename(dir),
    path: dir,
    relativePath: path.relative(root, dir) || path.basename(dir),
    root,
    description: description || null,
    language: meta ? meta.label : null,
    languageId: language || null,
    languageColor: meta ? meta.color : '#8b95a5',
    framework: framework ? framework.label : null,
    web,
    icon,
    iconSource,
    git: repo,
    modifiedAt,
  };
}

/** Candidate project directories under a root: one level deep, plus grouping folders. */
async function collectDirs(root, maxDepth = 2) {
  const found = [];
  const visit = async (dir, depth) => {
    let entries;
    try { entries = await fsp.readdir(dir, { withFileTypes: true }); } catch { return; }
    for (const entry of entries) {
      if (entry.name.startsWith('.') || IGNORED_DIRS.has(entry.name)) continue;
      const full = path.join(dir, entry.name);
      try { if (!(await fsp.stat(full)).isDirectory()) continue; } catch { continue; }
      if (await looksLikeProject(full)) found.push(full);
      else if (depth + 1 < maxDepth) await visit(full, depth + 1);
    }
  };
  await visit(root, 0);
  return found;
}

async function mapLimit(items, limit, worker) {
  const results = new Array(items.length);
  let index = 0;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (index < items.length) {
      const current = index++;
      results[current] = await worker(items[current]);
    }
  });
  await Promise.all(runners);
  return results;
}

async function scanRoots(roots) {
  const projects = [];
  const missing = [];
  for (const raw of roots) {
    const root = path.resolve(expandHome(raw));
    if (!(await exists(root))) { missing.push(root); continue; }
    const dirs = await collectDirs(root);
    const described = await mapLimit(dirs, 8, (dir) => describeProject(dir, root).catch(() => null));
    projects.push(...described.filter(Boolean));
  }
  projects.sort((a, b) => String(b.modifiedAt || '').localeCompare(String(a.modifiedAt || '')));
  return { projects, missing, scannedAt: new Date().toISOString() };
}

module.exports = { scanRoots, describeProject, findFavicon, gitInfo, expandHome, looksLikeProject, exists, IGNORED_DIRS };
