'use strict';

// Builds the dashboard document. Colours come from VS Code theme variables, with
// fallbacks so the same HTML can be opened in a plain browser for development.

const escapeHtml = (value) => String(value == null ? '' : value)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

// 16px line icons drawn inline, so they inherit `currentColor` and need no
// network access under the webview's content security policy.
const svg = (body) => '<svg class="i" viewBox="0 0 16 16" width="14" height="14" fill="none" ' +
  'stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" ' +
  'aria-hidden="true" focusable="false">' + body + '</svg>';

const ICONS = {
  newWindow: svg('<path d="M9.5 2.5H13.5V6.5"/><path d="M13.5 2.5 8 8"/><path d="M12 9.5V13H3V4h3.5"/>'),
  reveal: svg('<path d="M1.75 12.75V3.25h3.9l1.4 2h7.2v7.5z"/>'),
  trash: svg('<path d="M2.5 4.25h11"/><path d="M6.25 4.25V2.5h3.5v1.75"/><path d="M4 4.25l.6 9.25h6.8l.6-9.25"/><path d="M6.6 6.75v4M9.4 6.75v4"/>'),
  refresh: svg('<path d="M13.3 8a5.3 5.3 0 1 1-1.7-3.9"/><path d="M13.4 2.2v3.2h-3.2"/>'),
  folder: svg('<path d="M1.75 12.75V3.25h3.9l1.4 2h7.2v7.5z"/>'),
  plus: svg('<path d="M8 3.25v9.5M3.25 8h9.5"/>'),
  clone: svg('<path d="M5.5 3.5a2 2 0 1 1 0 4 2 2 0 0 1 0-4z"/><path d="M5.5 7.5v5"/><path d="M11 3.5a2 2 0 1 1 0 4 2 2 0 0 1 0-4z"/><path d="M11 7.5c0 2-1.5 2.6-3 3"/>'),
  gear: svg('<path d="M8 5.75a2.25 2.25 0 1 0 0 4.5 2.25 2.25 0 0 0 0-4.5z"/><path d="M8 1.75l.9 1.6 1.8-.3.5 1.75 1.7.7-.6 1.7.6 1.7-1.7.7-.5 1.75-1.8-.3L8 14.25l-.9-1.6-1.8.3-.5-1.75-1.7-.7.6-1.7-.6-1.7 1.7-.7.5-1.75 1.8.3z"/>'),
};

const STYLES = `
:root {
  color-scheme: light dark;
  --bg: var(--vscode-editor-background, #1f2430);
  --fg: var(--vscode-editor-foreground, #d7dce5);
  --muted: var(--vscode-descriptionForeground, #8b95a5);
  --border: var(--vscode-panel-border, rgba(128, 140, 160, 0.25));
  --card: var(--vscode-editorWidget-background, rgba(128, 140, 160, 0.07));
  --hover: var(--vscode-list-hoverBackground, rgba(128, 140, 160, 0.12));
  --accent: var(--vscode-textLink-foreground, #4daafc);
  --focus: var(--vscode-focusBorder, #4daafc);
  --input-bg: var(--vscode-input-background, rgba(128, 140, 160, 0.12));
  --input-fg: var(--vscode-input-foreground, inherit);
  --badge-bg: var(--vscode-badge-background, rgba(128, 140, 160, 0.2));
  --badge-fg: var(--vscode-badge-foreground, inherit);
  --card-min: 280px;
}
* { box-sizing: border-box; }
html, body { height: 100%; }
body {
  margin: 0;
  padding: 0;
  background: var(--bg);
  color: var(--fg);
  font-family: var(--vscode-font-family, ui-sans-serif, system-ui, -apple-system, sans-serif);
  font-size: var(--vscode-font-size, 13px);
  line-height: 1.45;
  overflow-x: hidden;
}
.wrap {
  max-width: 1180px; margin: 0 auto;
  padding: clamp(22px, 5vw, 56px) clamp(14px, 3vw, 32px) 48px;
}
header { display: flex; align-items: flex-end; justify-content: space-between; gap: 16px 24px; flex-wrap: wrap; }
header > div:first-child { min-width: 0; }
h1 { margin: 0; font-size: clamp(20px, 4.5vw, 26px); font-weight: 600; letter-spacing: -0.01em; }
.sub { margin-top: 6px; color: var(--muted); font-size: 12.5px; overflow-wrap: anywhere; }
.sub code { font-family: var(--vscode-editor-font-family, ui-monospace, monospace); font-size: 12px; }
/* The scanned folder is text that happens to be clickable, not a chrome button. */
button.link {
  padding: 0; border: 0; background: none; color: inherit; cursor: pointer;
  font-family: var(--vscode-editor-font-family, ui-monospace, monospace); font-size: 12px;
  border-bottom: 1px dashed var(--border);
}
button.link:hover { background: none; color: var(--fg); border-bottom-color: var(--accent); }
/*
 * flex-basis auto with no grow: the toolbar keeps its natural width and drops
 * to its own line whole, rather than shedding one button at a time.
 */
.tools { display: flex; align-items: center; gap: 8px; flex: 0 1 auto; flex-wrap: nowrap; justify-content: flex-end; }
/* Only the filter field gives way; the select and the icon buttons keep their size. */
.tools > select, .tools > button { flex: none; }
.tools button { padding: 6px 7px; }
input[type="search"] {
  flex: 1 1 240px; min-width: 0;
  padding: 6px 10px; border-radius: 6px; color: var(--input-fg);
  background: var(--input-bg); border: 1px solid var(--border); font: inherit; font-size: 12.5px;
}
input[type="search"]:focus, select:focus, button:focus-visible { outline: 1px solid var(--focus); outline-offset: -1px; }
select {
  min-width: 0; padding: 6px 8px; border-radius: 6px; font: inherit; font-size: 12.5px;
  background: var(--input-bg); color: var(--input-fg); border: 1px solid var(--border);
}
button {
  display: inline-flex; align-items: center; gap: 6px; padding: 6px 11px; border-radius: 6px;
  background: var(--input-bg); color: var(--fg); border: 1px solid var(--border);
  font: inherit; font-size: 12.5px; cursor: pointer; white-space: nowrap;
}
button:hover { background: var(--hover); }
button .i { flex: none; opacity: 0.85; }
button:hover .i { opacity: 1; }
button.primary {
  background: var(--vscode-button-background, #2f6fd0);
  color: var(--vscode-button-foreground, #fff);
  border-color: transparent;
}
button.primary:hover { background: var(--vscode-button-hoverBackground, #3f7fe0); }
.grid {
  margin-top: 22px; display: grid; gap: 10px;
  /* min() keeps a single narrow column from overflowing its container. */
  grid-template-columns: repeat(auto-fill, minmax(min(var(--card-min), 100%), 1fr));
}
.card {
  display: flex; gap: 13px; align-items: flex-start; padding: 13px 14px; text-align: left;
  border: 1px solid var(--border); border-radius: 10px; background: var(--card);
  cursor: pointer; width: 100%; font: inherit; color: inherit;
  transition: background 90ms ease, border-color 90ms ease, transform 90ms ease;
}
.card:hover { background: var(--hover); border-color: var(--focus); }
.card.selected { border-color: var(--focus); background: var(--hover); }
.card:active { transform: translateY(1px); }
.icon {
  width: 34px; height: 34px; flex: none; border-radius: 7px; object-fit: contain;
  background: rgba(128, 140, 160, 0.10); padding: 3px;
}
.body { min-width: 0; flex: 1; }
.title { display: flex; align-items: baseline; gap: 7px; }
.title .name { font-weight: 600; font-size: 13.5px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.title .group { color: var(--muted); font-size: 11.5px; white-space: nowrap; }
.desc {
  margin-top: 2px; color: var(--muted); font-size: 12px;
  display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;
}
.commit {
  margin-top: 4px; display: block; color: var(--muted); font-size: 11.5px;
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
.commit .sha { font-family: var(--vscode-editor-font-family, ui-monospace, monospace); font-size: 10.5px; opacity: 0.75; }
.meta { margin-top: 7px; display: flex; align-items: center; gap: 8px; flex-wrap: wrap; font-size: 11.5px; color: var(--muted); }
.chip { display: inline-flex; align-items: center; gap: 5px; }
.dot { width: 7px; height: 7px; border-radius: 50%; flex: none; }
.branch { font-family: var(--vscode-editor-font-family, ui-monospace, monospace); font-size: 11px; gap: 4px; }
.branch .name { max-width: 15ch; overflow: hidden; text-overflow: ellipsis; }
.branch.detached .name { font-style: italic; }
/* Ahead/behind and dirty counts sit tight against the branch they describe. */
.branch .count { display: inline-flex; align-items: center; gap: 1px; }
.branch .ahead { color: var(--vscode-gitDecoration-untrackedResourceForeground, #73c991); }
.branch .behind { color: var(--vscode-gitDecoration-modifiedResourceForeground, #e2c08d); }
.branch .dirty { color: var(--vscode-gitDecoration-modifiedResourceForeground, #e2c08d); }
.branch .no-upstream { color: var(--muted); opacity: 0.7; }
.tag { padding: 1px 6px; border-radius: 999px; background: var(--badge-bg); color: var(--badge-fg); font-size: 10.5px; }
.tag.local {
  background: transparent; border: 1px dashed var(--border);
  color: var(--vscode-gitDecoration-modifiedResourceForeground, #e2c08d); opacity: 0.85;
}
.tag.remote {
  font-family: var(--vscode-editor-font-family, ui-monospace, monospace);
  background: transparent; border: 1px solid var(--border); color: var(--muted);
  max-width: 22ch; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.actions { display: flex; gap: 2px; opacity: 0; transition: opacity 90ms ease; }
.card:hover .actions, .card.selected .actions { opacity: 1; }
.actions button { padding: 3px 6px; background: transparent; border-color: transparent; color: var(--muted); font-size: 12px; }
.actions button:hover { background: var(--hover); color: var(--fg); }
.actions button.danger:hover {
  color: var(--vscode-errorForeground, #f14c4c);
  background: var(--vscode-inputValidation-errorBackground, rgba(241, 76, 76, 0.12));
}
/* Own tooltip rather than the native one: it appears at once and follows the theme. */
[data-tip] { position: relative; }
[data-tip]::after {
  content: attr(data-tip);
  position: absolute; bottom: calc(100% + 6px); right: 0; z-index: 5;
  padding: 4px 8px; border-radius: 5px; white-space: nowrap;
  background: var(--vscode-editorHoverWidget-background, #252b38);
  color: var(--vscode-editorHoverWidget-foreground, var(--fg));
  border: 1px solid var(--vscode-editorHoverWidget-border, var(--border));
  font-size: 11px; font-family: var(--vscode-font-family, ui-sans-serif, system-ui, sans-serif);
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.28);
  opacity: 0; transform: translateY(2px); pointer-events: none;
  transition: opacity 90ms ease 40ms, transform 90ms ease 40ms;
}
[data-tip]:hover::after, [data-tip]:focus-visible::after { opacity: 1; transform: translateY(0); }
.sub [data-tip]::after { right: auto; left: 0; }
/* Something the page has to say before the grid: a folder that went missing. */
.notice {
  margin-top: 16px; padding: 9px 12px; border-radius: 8px; font-size: 12.5px;
  display: flex; align-items: center; gap: 10px; flex-wrap: wrap;
  border: 1px solid var(--vscode-inputValidation-warningBorder, var(--border));
  background: var(--vscode-inputValidation-warningBackground, rgba(210, 153, 34, 0.12));
  color: var(--vscode-inputValidation-warningForeground, var(--fg));
}
.notice button { padding: 3px 9px; }
.empty { margin-top: 48px; text-align: center; color: var(--muted); }
/* First run: the detected folders, offered as one click each. */
.choices { display: flex; flex-direction: column; gap: 8px; max-width: 420px; margin: 0 auto 16px; }
.choices button { justify-content: space-between; width: 100%; padding: 10px 13px; font-size: 13px; }
.choices .path { font-family: var(--vscode-editor-font-family, ui-monospace, monospace); overflow: hidden; text-overflow: ellipsis; }
.choices .count { color: var(--muted); font-size: 11.5px; flex: none; }
.empty h2 { color: var(--fg); font-size: 16px; font-weight: 600; margin: 0 0 6px; }
.empty p { margin: 0 auto 18px; max-width: 460px; font-size: 12.5px; }
.empty .row { display: flex; gap: 8px; justify-content: center; flex-wrap: wrap; }
.hints {
  margin-top: 34px; padding-top: 16px; border-top: 1px solid var(--border);
  display: flex; gap: 18px; flex-wrap: wrap; color: var(--muted); font-size: 11.5px;
}
.hints kbd {
  font-family: var(--vscode-editor-font-family, ui-monospace, monospace); font-size: 10.5px;
  padding: 1px 5px; border-radius: 4px; border: 1px solid var(--border);
  background: var(--hover); color: inherit;
}
.loading { margin-top: 40px; color: var(--muted); font-size: 12.5px; }
/* Nothing to filter, sort or navigate until a folder has been chosen. */
body.setup #search, body.setup #sort, body.setup .hints { display: none; }

/* Roughly a quarter-width window: keep one readable column and lose the padding. */
@media (max-width: 560px) {
  header { align-items: stretch; gap: 12px; }
  .tools { width: 100%; flex-wrap: wrap; justify-content: flex-start; }
  /* A smaller basis keeps the whole toolbar on one line; it grows into the slack. */
  input[type="search"] { flex-basis: 120px; }
  .card { gap: 11px; padding: 11px 12px; }
  .icon { width: 30px; height: 30px; }
  .actions button { padding: 3px 5px; }
  .hints { margin-top: 26px; gap: 8px 14px; }
  .grid { gap: 8px; }
}

/* Without a pointer there is no hover to reveal the row's buttons. */
@media (hover: none) {
  .actions { opacity: 1; }
  [data-tip]::after { display: none; }
}
`;

const CLIENT = `const ICON = ${JSON.stringify(ICONS)};
` + String.raw`
const vscode = typeof acquireVsCodeApi === 'function' ? acquireVsCodeApi() : null;
const state = {
  projects: null,
  missing: [],
  roots: [],
  candidates: [],
  needsSetup: false,
  platform: window.__PLATFORM__ || 'linux',
  query: '',
  sort: 'recent',
  selected: 0,
  scanning: true,
};

const el = (id) => document.getElementById(id);
const escape = (value) => String(value == null ? '' : value)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function relativeTime(iso) {
  if (!iso) return null;
  const then = Date.parse(iso);
  if (Number.isNaN(then)) return null;
  const seconds = Math.max(1, (Date.now() - then) / 1000);
  const steps = [[60, 's'], [3600, 'm', 60], [86400, 'h', 3600], [604800, 'd', 86400], [2629800, 'w', 604800], [31557600, 'mo', 2629800]];
  if (seconds < 60) return 'just now';
  for (const [limit, unit, divisor] of steps) {
    if (seconds < limit) return Math.floor(seconds / divisor) + unit + ' ago';
  }
  return Math.floor(seconds / 31557600) + 'y ago';
}

function visibleProjects() {
  const query = state.query.trim().toLowerCase();
  let list = (state.projects || []).filter((project) => {
    if (!query) return true;
    return [project.name, project.description, project.language, project.framework, project.relativePath]
      .filter(Boolean).join(' ').toLowerCase().includes(query);
  });
  if (state.sort === 'name') list = list.slice().sort((a, b) => a.name.localeCompare(b.name));
  if (state.sort === 'language') {
    list = list.slice().sort((a, b) =>
      (a.language || 'zzz').localeCompare(b.language || 'zzz') || a.name.localeCompare(b.name));
  }
  return list;
}

const plural = (count, word) => count + ' ' + word + (count === 1 ? '' : 's');

/** The file manager and the undo bin are named differently on each platform. */
const revealLabel = () => state.platform === 'darwin' ? 'Reveal in Finder'
  : state.platform === 'win32' ? 'Reveal in File Explorer' : 'Open containing folder';

/** Working-tree changes, spelled out for a tooltip. */
function changeSummary(git) {
  const parts = [];
  if (git.staged) parts.push(plural(git.staged, 'staged change'));
  if (git.unstaged) parts.push(plural(git.unstaged, 'unstaged change'));
  if (git.untracked) parts.push(plural(git.untracked, 'untracked file'));
  if (git.conflicts) parts.push(plural(git.conflicts, 'conflict'));
  return parts.join(', ') || 'clean working tree';
}

/** The branch, with what separates it from its upstream and from HEAD. */
function branchHtml(git) {
  const counts = [];
  if (git.ahead) {
    counts.push('<span class="count ahead" title="' + plural(git.ahead, 'commit') + ' not pushed to ' +
      escape(git.upstream || 'the remote') + '">&#8593;' + git.ahead + '</span>');
  }
  if (git.behind) {
    counts.push('<span class="count behind" title="' + plural(git.behind, 'commit') + ' behind ' +
      escape(git.upstream || 'the remote') + '">&#8595;' + git.behind + '</span>');
  }
  if (git.dirty) {
    counts.push('<span class="count dirty" title="' + escape(changeSummary(git)) + '">&#9679;' + git.dirty + '</span>');
  }
  if (!git.upstream && !git.detached && git.remote) {
    counts.push('<span class="count no-upstream" title="No upstream branch">&#8901;</span>');
  }
  return '<span class="chip branch' + (git.detached ? ' detached' : '') + '" title="' +
    (git.detached ? 'Detached HEAD' : 'On branch ' + escape(git.branch) +
      (git.upstream ? ', tracking ' + escape(git.upstream) : ', no upstream branch')) + '">' +
    '<span class="name">' + escape(git.branch) + '</span>' + counts.join('') + '</span>';
}

/** Everything about the project that does not fit on the card. */
function cardTitle(project) {
  const lines = [project.path];
  const git = project.git;
  if (git) {
    lines.push('');
    lines.push(git.detached ? 'Detached at ' + git.branch : 'Branch ' + git.branch);
    lines.push(git.origin ? 'Remote ' + (git.origin.label || git.origin.url) : 'No remote - this folder is the only copy');
    if (git.upstream) lines.push('Tracking ' + git.upstream + ' (' + git.ahead + ' ahead, ' + git.behind + ' behind)');
    lines.push(changeSummary(git));
    if (git.subject) {
      lines.push('');
      lines.push(git.sha + '  ' + git.subject + (git.author ? '  - ' + git.author : ''));
    }
  }
  return lines.join('\n');
}

function actionButton(action, label, icon, index, extra) {
  return '<button class="' + (extra || '') + '" data-action="' + action + '" data-index="' + index +
    '" data-tip="' + escape(label) + '" aria-label="' + escape(label) + '">' + icon + '</button>';
}

/**
 * Where the project lives besides this disk. The repository name is usually the
 * folder name again, so only the host is worth the space - unless they differ,
 * which is worth noticing.
 */
function remoteHtml(git, name) {
  if (!git.remote) {
    return '<span class="tag local" title="No remote is configured - this folder is the only copy">local only</span>';
  }
  const origin = git.origin || {};
  const repo = origin.slug ? origin.slug.split('/').pop() : null;
  const label = !origin.slug ? origin.label : repo === name ? origin.host : origin.slug;
  return '<span class="tag remote" title="' + escape(git.remote) + '">' + escape(label || git.remote) + '</span>';
}

function cardHtml(project, index) {
  const group = project.relativePath !== project.name ? project.relativePath.split('/').slice(0, -1).join('/') : '';
  const time = relativeTime(project.modifiedAt);
  const git = project.git;
  const meta = [];
  if (project.framework) meta.push('<span class="tag">' + escape(project.framework) + '</span>');
  if (project.language) {
    meta.push('<span class="chip"><span class="dot" style="background:' + escape(project.languageColor) + '"></span>' +
      escape(project.language) + '</span>');
  }
  if (git && git.branch) meta.push(branchHtml(git));
  if (git) meta.push(remoteHtml(git, project.name));
  if (time) {
    meta.push('<span class="chip" title="' + escape(git && git.committedAt ? 'Last commit ' + git.committedAt : project.modifiedAt) +
      '">' + time + '</span>');
  }
  const commit = git && git.subject
    ? '<span class="commit"><span class="sha">' + escape(git.sha) + '</span> ' + escape(git.subject) + '</span>'
    : '';

  // A div, not a button: the row carries nested action buttons.
  return '<div class="card' + (index === state.selected ? ' selected' : '') +
    '" role="button" tabindex="-1" data-index="' + index + '" title="' + escape(cardTitle(project)) + '">' +
    '<img class="icon" src="' + escape(project.icon) + '" alt="">' +
    '<span class="body">' +
      '<span class="title"><span class="name">' + escape(project.name) + '</span>' +
        (group ? '<span class="group">' + escape(group) + '</span>' : '') + '</span>' +
      (project.description ? '<span class="desc">' + escape(project.description) + '</span>' : '') +
      commit +
      '<span class="meta">' + meta.join('') + '</span>' +
    '</span>' +
    '<span class="actions">' +
      actionButton('window', 'Open in a new window', ICON.newWindow, index) +
      actionButton('reveal', revealLabel(), ICON.reveal, index) +
      actionButton('delete', 'Delete ' + project.name + '...', ICON.trash, index, 'danger') +
    '</span>' +
  '</div>';
}

function render() {
  const list = visibleProjects();
  const total = (state.projects || []).length;
  el('count').textContent = state.scanning
    ? 'Scanning...'
    : state.needsSetup && !total ? 'Not set up yet'
    : total === 0 ? 'No projects yet'
    : list.length === total ? total + (total === 1 ? ' project' : ' projects')
    : list.length + ' of ' + total;
  el('roots').textContent = state.roots.length ? state.roots.join('  ') : 'choose a folder';
  document.body.classList.toggle('setup', Boolean(state.needsSetup && !total && !state.scanning));
  renderNotice();

  const grid = el('grid');
  if (state.scanning && !state.projects) {
    grid.innerHTML = '<div class="loading">Looking for projects...</div>';
    return;
  }
  if (!list.length) {
    grid.innerHTML = total === 0 ? (state.needsSetup ? setupHtml() : emptyStateHtml()) :
      '<div class="loading">No project matches &ldquo;' + escape(state.query) + '&rdquo;.</div>';
    return;
  }
  state.selected = Math.min(state.selected, list.length - 1);
  grid.innerHTML = '<div class="grid">' + list.map(cardHtml).join('') + '</div>';
}

/** A configured folder that is no longer on disk is worth saying out loud. */
function renderNotice() {
  const notice = el('notice');
  if (!state.missing.length || state.scanning) { notice.innerHTML = ''; return; }
  const names = state.missing.map((root) => '<code>' + escape(root) + '</code>').join(', ');
  notice.innerHTML = '<span>' + names + (state.missing.length === 1 ? ' is not there any more.' : ' are not there any more.') +
    '</span><button data-command="chooseRoots">' + ICON.gear + 'Change folder</button>';
}

/** First run: pick the folder your projects are already in. */
function setupHtml() {
  const found = state.candidates || [];
  const choices = found.map((candidate) =>
    '<button data-command="useRoot" data-root="' + escape(candidate.path) + '">' +
      '<span class="path">' + escape(candidate.label) + '</span>' +
      '<span class="count">' + plural(candidate.count, 'project') + '</span>' +
    '</button>').join('');
  return '<div class="empty">' +
    '<h2>' + (found.length ? 'Where do your projects live?' : 'Point the dashboard at your projects') + '</h2>' +
    '<p>' + (found.length
      ? 'These folders look like they hold projects. Pick one and it becomes your start screen - you can add more later.'
      : 'Choose the folder your repositories sit in. Everything one level inside it shows up on this page.') + '</p>' +
    (choices ? '<div class="choices">' + choices + '</div>' : '') +
    '<div class="row">' +
      '<button class="' + (found.length ? '' : 'primary') + '" data-command="chooseRoots">' + ICON.folder +
        (found.length ? 'Choose another folder' : 'Choose folder') + '</button>' +
      '<button data-command="openFolder">' + ICON.folder + 'Open a folder instead</button>' +
    '</div></div>';
}

function emptyStateHtml() {
  const roots = state.roots.map((root) => '<code>' + escape(root) + '</code>').join(', ');
  return '<div class="empty">' +
    '<h2>Nothing here yet</h2>' +
    '<p>No projects found in ' + (roots || 'the configured folders') +
    '. Create or clone something there and it shows up on this page - or point the dashboard at another folder.</p>' +
    '<div class="row">' +
      '<button class="primary" data-command="create">' + ICON.plus + 'New project</button>' +
      '<button data-command="clone">' + ICON.clone + 'Clone repository</button>' +
      '<button data-command="openFolder">' + ICON.folder + 'Open folder</button>' +
      '<button data-command="chooseRoots">' + ICON.gear + 'Change folder</button>' +
    '</div></div>';
}

function post(message) {
  if (vscode) vscode.postMessage(message);
  else console.log('post', message);
}

function open(index, newWindow) {
  const project = visibleProjects()[index];
  if (project) post({ type: 'open', path: project.path, newWindow: Boolean(newWindow) });
}

document.addEventListener('click', (event) => {
  const command = event.target.closest('[data-command]');
  if (command) { post({ type: 'command', command: command.dataset.command, root: command.dataset.root }); return; }
  const action = event.target.closest('[data-action]');
  if (action) {
    event.stopPropagation();
    const project = visibleProjects()[Number(action.dataset.index)];
    if (!project) return;
    if (action.dataset.action === 'window') post({ type: 'open', path: project.path, newWindow: true });
    if (action.dataset.action === 'reveal') post({ type: 'reveal', path: project.path });
    // The extension host asks for confirmation - the webview never deletes on its own.
    if (action.dataset.action === 'delete') post({ type: 'delete', path: project.path, name: project.name });
    return;
  }
  const card = event.target.closest('.card[data-index]');
  if (card) open(Number(card.dataset.index), event.metaKey || event.ctrlKey);
});

document.addEventListener('keydown', (event) => {
  const list = visibleProjects();
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp' || event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
    if (!list.length) return;
    const grid = document.querySelector('.grid');
    const columns = grid ? getComputedStyle(grid).gridTemplateColumns.split(' ').filter(Boolean).length : 1;
    const wide = Math.max(1, columns);
    const step = event.key === 'ArrowDown' ? wide : event.key === 'ArrowUp' ? -wide : event.key === 'ArrowRight' ? 1 : -1;
    state.selected = Math.max(0, Math.min(list.length - 1, state.selected + step));
    render();
    const selected = document.querySelector('.card.selected');
    if (selected) selected.scrollIntoView({ block: 'nearest' });
    event.preventDefault();
    return;
  }
  const active = document.activeElement;
  const inControl = active && (active.tagName === 'BUTTON' || active.tagName === 'SELECT');
  if (event.key === 'Enter') {
    if (inControl) return; // let the focused control handle it
    open(state.selected, event.metaKey || event.ctrlKey);
    event.preventDefault();
    return;
  }
  if (event.key === 'Escape') { el('search').value = ''; state.query = ''; state.selected = 0; render(); return; }
  if (event.key.length === 1 && !event.metaKey && !event.ctrlKey && document.activeElement !== el('search')) {
    el('search').focus();
  }
});

el('search').addEventListener('input', (event) => {
  state.query = event.target.value;
  state.selected = 0;
  render();
});
el('sort').addEventListener('change', (event) => { state.sort = event.target.value; render(); });
el('refresh').addEventListener('click', () => { state.scanning = true; render(); post({ type: 'refresh' }); });
el('open-folder').addEventListener('click', () => post({ type: 'command', command: 'openFolder' }));
el('roots').addEventListener('click', () => post({ type: 'command', command: 'chooseRoots' }));
el('new-project').addEventListener('click', () => post({ type: 'command', command: 'create' }));

function apply(message) {
  state.projects = message.projects;
  state.missing = message.missing || [];
  state.roots = message.roots || [];
  state.candidates = message.candidates || [];
  state.needsSetup = Boolean(message.needsSetup);
  if (message.platform) state.platform = message.platform;
  state.scanning = false;
  render();
}

window.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'projects') apply(event.data);
});

// The host inlines what it knew last time, so the cards are on screen in the first
// frame. The rescan it starts at the same time replaces them a moment later.
if (window.__PROJECTS__) apply(window.__PROJECTS__);
else render();
post({ type: 'ready' });
el('search').focus();
`;

/** Keyboard hints in the notation of the platform the window runs on. */
function hintsHtml(mac) {
  const keys = mac
    ? { mod: '&#8984;', ctrl: '&#8963;', shift: '&#8679;', enter: '&crarr;' }
    : { mod: 'Ctrl', ctrl: 'Ctrl', shift: 'Shift', enter: 'Enter' };
  const chord = (...parts) => parts.map((part) => `<kbd>${part}</kbd>`).join(mac ? '' : '+');
  return [
    `<span>${chord('&uarr;')}${chord('&darr;')} navigate</span>`,
    `<span>${chord(keys.enter)} open</span>`,
    `<span>${chord(keys.mod, keys.enter)} open in new window</span>`,
    `<span>${chord('esc')} clear filter</span>`,
    `<span>${chord(keys.ctrl, 'R')} open recent</span>`,
    `<span>${chord(keys.shift, keys.mod, 'P')} all commands</span>`,
  ].join('\n    ');
}

function renderPage({
  cspSource, nonce, roots = [], initialData = null, title = 'Projects', platform = process.platform,
} = {}) {
  const csp = cspSource
    ? `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data: ${cspSource}; style-src 'unsafe-inline' ${cspSource}; script-src 'nonce-${nonce}';">`
    : '';
  const nonceAttr = nonce ? ` nonce="${nonce}"` : '';
  const json = (value) => JSON.stringify(value).replace(/</g, '\\u003c');
  const bootstrap = `<script${nonceAttr}>window.__PLATFORM__ = ${json(platform)};` +
    (initialData ? `window.__PROJECTS__ = ${json(initialData)};` : '') + `</script>`;

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
${csp}
<title>${escapeHtml(title)}</title>
<style${nonceAttr}>${STYLES}</style>
</head>
<body>
<div class="wrap">
  <header>
    <div>
      <h1>Projects</h1>
      <div class="sub"><span id="count">Scanning...</span> &middot; <button id="roots" class="link"
        data-tip="Change which folder your projects live in">${escapeHtml(roots.length ? roots.join('  ') : 'choose a folder')}</button></div>
    </div>
    <div class="tools">
      <input id="search" type="search" placeholder="Filter projects" autocomplete="off" spellcheck="false">
      <select id="sort" title="Sort by">
        <option value="recent">Recent</option>
        <option value="name">Name</option>
        <option value="language">Language</option>
      </select>
      <button id="refresh" data-tip="Rescan for new projects" aria-label="Rescan for new projects">${ICONS.refresh}</button>
      <button id="open-folder" data-tip="Open a folder that is not listed here"
        aria-label="Open a folder that is not listed here">${ICONS.folder}</button>
      <button id="new-project" class="primary" data-tip="New project from a template"
        aria-label="New project from a template">${ICONS.plus}</button>
    </div>
  </header>
  <div id="notice"></div>
  <div id="grid"></div>
  <div class="hints">
    ${hintsHtml(platform === 'darwin')}
  </div>
</div>
${bootstrap}
<script${nonceAttr}>${CLIENT}</script>
</body>
</html>`;
}

module.exports = { renderPage };
