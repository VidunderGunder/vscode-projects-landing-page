'use strict';

// Finds where the user already keeps their projects, so a fresh install has
// something to show without anyone opening settings first.

const fsp = require('fs').promises;
const path = require('path');
const os = require('os');

const { looksLikeProject, IGNORED_DIRS, exists } = require('./scan');

// Where developers actually put their code, in rough order of how common it is.
// Every entry is relative to the home folder.
const CANDIDATES = [
  'Code', 'code', 'Projects', 'projects', 'Developer', 'Development', 'dev', 'Dev',
  'src', 'source', 'repos', 'Repos', 'repositories', 'git', 'Git', 'GitHub', 'github',
  'workspace', 'Workspace', 'work', 'Sites', 'Documents/Code', 'Documents/Projects',
  'Documents/GitHub', 'Documents/Developer', 'Documents/dev', 'Desktop/Code', 'Desktop/Projects',
];

// macOS and Windows treat ~/code and ~/Code as one folder; Linux does not.
const CASE_INSENSITIVE = process.platform === 'darwin' || process.platform === 'win32';
const key = (target) => (CASE_INSENSITIVE ? target.toLowerCase() : target);

const MAX_ENTRIES = 200;

/** How many of this folder's children look like projects. Cheap and shallow on purpose. */
async function countProjects(dir) {
  let entries;
  try { entries = await fsp.readdir(dir, { withFileTypes: true }); } catch { return 0; }
  const dirs = entries
    .filter((entry) => entry.isDirectory() && !entry.name.startsWith('.') && !IGNORED_DIRS.has(entry.name))
    .slice(0, MAX_ENTRIES);
  const checked = await Promise.all(dirs.map((entry) => looksLikeProject(path.join(dir, entry.name)).catch(() => false)));
  return checked.filter(Boolean).length;
}

/**
 * Folders that hold at least one project, best first. `extra` lets the caller
 * add places it knows about - the parent of an open folder, say.
 */
async function detectRoots(extra = []) {
  const home = os.homedir();
  const paths = CANDIDATES.map((name) => path.join(home, ...name.split('/'))).concat(extra.filter(Boolean));

  const seen = new Set();
  const unique = [];
  for (const candidate of paths) {
    const resolved = path.resolve(candidate);
    // Scanning the whole home folder is never what someone means by "my projects".
    if (resolved === home || resolved === path.parse(resolved).root) continue;
    let real = resolved;
    try { real = await fsp.realpath(resolved); } catch { continue; }
    if (seen.has(key(real))) continue;
    seen.add(key(real));
    if (await exists(real)) unique.push(real);
  }

  const counted = await Promise.all(unique.map(async (dir) => ({ path: dir, count: await countProjects(dir) })));
  return counted.filter((entry) => entry.count > 0).sort((a, b) => b.count - a.count || a.path.localeCompare(b.path));
}

/**
 * What to do with what was found. One obvious home for code is adopted without
 * asking; anything less clear is a question for the person at the keyboard.
 */
function chooseRoot(candidates) {
  return Array.isArray(candidates) && candidates.length === 1 ? candidates[0] : null;
}

module.exports = { detectRoots, countProjects, chooseRoot };
