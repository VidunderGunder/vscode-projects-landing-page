'use strict';

const vscode = require('vscode');
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const os = require('os');
const { execFile } = require('child_process');
const { scanRoots, gitInfo, expandHome } = require('./lib/scan');
const { detectRoots, chooseRoot } = require('./lib/setup');
const { setThemeIconDir } = require('./lib/icons');
const { renderPage } = require('./lib/page');

const VIEW_TYPE = 'codeProjects.dashboard';
const ICON_THEME_ID = 'PKief.material-icon-theme';
// Set once the user has said where their projects live - including by picking
// the folder the dashboard suggested. It stops the next window from guessing again.
const ROOTS_CHOSEN = 'codeProjects.rootsChosen';

// VS Code opens its own welcome page by default, and that counts as an editor, so on
// a fresh install it takes the empty window before the dashboard can. It is turned off
// once, the first time the extension runs; set back afterwards it is left alone.
const STARTUP_CLAIMED = 'codeProjects.startupClaimed';
const WELCOME_EDITORS = new Set(['welcomePage', 'welcomePageInEmptyWorkbench']);

// Every platform names the file manager and the undo bin differently.
const REVEAL_LABEL = process.platform === 'darwin' ? 'Reveal in Finder'
  : process.platform === 'win32' ? 'Reveal in File Explorer' : 'Open containing folder';
const TRASH = process.platform === 'win32' ? 'Recycle Bin' : 'Trash';

// What the last scan found, kept between windows so the page has something to
// draw before the first scan of this window comes back.
const CACHE_FILE = 'last-scan.json';
const CACHE_MAX_BYTES = 4 << 20;

let panel = null;
let context = null;
let cache = null;
let scanning = null;
let detected = null;
let adopting = null;
let gitReady;

const config = () => vscode.workspace.getConfiguration('codeProjects');

const cacheFile = () => (context ? path.join(context.globalStorageUri.fsPath, CACHE_FILE) : null);

/** Read synchronously: the panel is being built, and this is a small local file. */
function cachedScan() {
  const file = cacheFile();
  if (!file) return null;
  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!data || !Array.isArray(data.projects) || !data.projects.length) return null;
    // Point the page at a different folder and last time's list is not this list.
    if (String(data.roots) !== String(displayRoots())) return null;
    return data;
  } catch {
    return null;
  }
}

async function writeCache(data) {
  const file = cacheFile();
  if (!file || !data.projects.length) return;
  const text = JSON.stringify({ projects: data.projects, missing: data.missing || [], roots: displayRoots() });
  if (text.length > CACHE_MAX_BYTES) return; // icons are inlined; a huge list is not worth caching
  try {
    await fsp.mkdir(path.dirname(file), { recursive: true });
    await fsp.writeFile(file, text);
  } catch {
    // A cache that cannot be written only costs the next window its head start.
  }
}

/** Roots as configured. Empty means the dashboard has not been pointed anywhere yet. */
function roots() {
  const configured = config().get('roots');
  if (!Array.isArray(configured)) return [];
  return configured.filter((root) => typeof root === 'string' && root.trim()).map((root) => root.trim());
}

function nonce() {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  let out = '';
  for (let i = 0; i < 32; i++) out += chars[Math.floor(Math.random() * chars.length)];
  return out;
}

/** Settings sync between machines, so keep paths inside the home folder portable. */
function portable(target) {
  const home = os.homedir();
  return target === home ? '~' : target.startsWith(home + path.sep) ? '~' + target.slice(home.length) : target;
}

const shorten = (target) => portable(target);
const displayRoots = () => roots().map(shorten);
const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;

function run(command, args, options = {}) {
  return new Promise((resolve, reject) => {
    execFile(command, args, { timeout: 180_000, maxBuffer: 1 << 22, ...options }, (error, stdout, stderr) => {
      if (error) reject(new Error(String(stderr || error.message).trim()));
      else resolve(String(stdout).trim());
    });
  });
}

/** Git does the cloning and the history, so its absence changes what we can offer. */
function hasGit() {
  if (gitReady === undefined) gitReady = run('git', ['--version']).then(() => true, () => false);
  return gitReady;
}

// --- where the projects are -------------------------------------------------

const workspaceParents = () =>
  (vscode.workspace.workspaceFolders || []).map((folder) => path.dirname(folder.uri.fsPath));

/** Folders that already hold projects, best first. Detected once per window. */
function candidateRoots() {
  if (!detected) {
    detected = detectRoots(workspaceParents())
      .then((found) => found.map((entry) => ({ ...entry, label: portable(entry.path) })))
      .catch(() => []);
  }
  return detected;
}

/**
 * A first run should show projects, not a settings page. When exactly one folder
 * on this machine looks like the place code lives, adopt it silently - the header
 * says which folder it is, and that label is the button that changes it.
 */
function ensureRoots() {
  if (roots().length || (context && context.globalState.get(ROOTS_CHOSEN))) return Promise.resolve();
  if (!adopting) {
    adopting = candidateRoots().then(async (found) => {
      const only = chooseRoot(found);
      if (!only || roots().length) return;
      await rememberChoice();
      await config().update('roots', [only.label], vscode.ConfigurationTarget.Global);
    }).catch(() => {});
  }
  return adopting;
}

const rememberChoice = () => (context ? context.globalState.update(ROOTS_CHOSEN, true) : Promise.resolve());

async function saveRoots(next) {
  await rememberChoice();
  await config().update('roots', next, vscode.ConfigurationTarget.Global);
  await send(true); // the settings listener also fires, but this keeps the page prompt
}

async function pickFolders(title) {
  const chosen = await vscode.window.showOpenDialog({
    title,
    openLabel: 'Scan for projects',
    canSelectFiles: false,
    canSelectFolders: true,
    canSelectMany: true,
    defaultUri: vscode.Uri.file(path.resolve(expandHome(roots()[0] || '~'))),
  });
  return chosen && chosen.length ? chosen.map((uri) => portable(uri.fsPath)) : null;
}

/** Change which folders the dashboard scans, without a trip through settings.json. */
async function chooseRoots() {
  const current = roots();
  const items = [
    { label: '$(folder-opened) Choose folder...', description: 'Scan this folder instead', action: 'replace' },
  ];
  if (current.length) items.push({ label: '$(add) Add folder...', description: 'Scan another folder as well', action: 'add' });
  if (current.length > 1) {
    for (const root of current) {
      items.push({ label: `$(close) Stop scanning ${root}`, action: 'remove', root });
    }
  }
  for (const candidate of await candidateRoots()) {
    if (current.includes(candidate.label)) continue;
    items.push({
      label: `$(folder) ${candidate.label}`,
      description: plural(candidate.count, 'project'),
      action: 'replace',
      root: candidate.label,
    });
  }
  items.push({ label: '$(gear) Open settings', description: 'Edit codeProjects.roots by hand', action: 'settings' });

  const picked = await vscode.window.showQuickPick(items, {
    title: 'Projects folder',
    placeHolder: current.length ? `Currently scanning ${current.join(', ')}` : 'No folder is configured',
  });
  if (!picked) return;

  if (picked.action === 'settings') {
    await vscode.commands.executeCommand('workbench.action.openSettings', 'codeProjects.roots');
    return;
  }
  if (picked.action === 'remove') {
    await saveRoots(current.filter((root) => root !== picked.root));
    return;
  }
  const folders = picked.root ? [picked.root] : await pickFolders(
    picked.action === 'add' ? 'Add a projects folder' : 'Choose the projects folder');
  if (!folders) return;
  const next = picked.action === 'add'
    ? current.concat(folders.filter((folder) => !current.includes(folder)))
    : folders;
  await saveRoots(next);
  vscode.window.showInformationMessage(
    next.length === 1 ? `Projects are now read from ${next[0]}.` : `Projects are now read from ${next.join(', ')}.`,
  );
}

/** One of the folders the first-run page offered. */
async function useRoot(target) {
  if (!target) return chooseRoots();
  await saveRoots([portable(path.resolve(target))]);
}

// --- new project ------------------------------------------------------------

function templates() {
  const configured = config().get('templates');
  return Array.isArray(configured) ? configured.filter((entry) => entry && typeof entry.url === 'string' && entry.url) : [];
}

const repoName = (url) => (String(url).replace(/\.git$/, '').split(/[/:]/).pop() || 'template');

/** A template repository typed in on the spot, rather than one from settings. */
async function askForTemplate() {
  const url = await vscode.window.showInputBox({
    title: 'New project from a repository',
    prompt: 'Add codeProjects.templates in settings to keep a repository in this list',
    placeHolder: 'https://github.com/owner/template',
    validateInput: (value) => {
      const trimmed = String(value || '').trim();
      if (!trimmed) return 'Enter a Git URL';
      if (!/^(https?:\/\/|ssh:\/\/|git:\/\/|file:\/\/|[^@\s]+@[^:\s]+:)/.test(trimmed)) {
        return 'Enter a Git URL, such as https://github.com/owner/template';
      }
      return null;
    },
  });
  return url ? { url: url.trim(), name: repoName(url) } : null;
}

async function pickTemplate() {
  const configured = templates();
  const items = configured.map((template) => ({
    label: `$(repo) ${template.name || template.url}`,
    description: template.description || '',
    detail: template.url,
    template,
  }));
  items.push({
    label: '$(new-folder) Empty project',
    description: 'A folder with a README and a fresh repository',
    template: { empty: true, name: 'an empty project' },
  });
  items.push({
    label: '$(cloud-download) From a repository...',
    description: 'Clone any template repository',
    template: { ask: true },
  });

  const picked = await vscode.window.showQuickPick(items, {
    title: 'New project',
    placeHolder: 'What should it start from?',
  });
  if (!picked) return null;
  return picked.template.ask ? askForTemplate() : picked.template;
}

async function pickRoot() {
  const available = roots().map((root) => path.resolve(expandHome(root)));
  if (!available.length) {
    const folders = await pickFolders('Where should projects go?');
    if (!folders) return null;
    await saveRoots(folders);
    return path.resolve(expandHome(folders[0]));
  }
  if (available.length === 1) return available[0];
  const choice = await vscode.window.showQuickPick(available.map(shorten), {
    title: 'New project',
    placeHolder: 'Where should it go?',
  });
  return choice ? path.resolve(expandHome(choice)) : null;
}

/** Point the package name at the new project, keeping the file's formatting. */
async function renamePackage(target, name) {
  const file = path.join(target, 'package.json');
  const text = await fsp.readFile(file, 'utf8').catch(() => null);
  if (!text) return;
  const npmName = name.toLowerCase().replace(/^[^a-z0-9]+/, '');
  await fsp.writeFile(file, text.replace(/("name"\s*:\s*")[^"]*(")/, `$1${npmName}$2`));
}

async function createProject() {
  const template = await pickTemplate();
  if (!template) return;
  const git = await hasGit();
  if (!git && !template.empty) {
    vscode.window.showErrorMessage('Git was not found on this machine, so a template cannot be cloned.');
    return;
  }
  const root = await pickRoot();
  if (!root) return;
  await fsp.mkdir(root, { recursive: true });

  const name = await vscode.window.showInputBox({
    title: `New project from ${template.name || template.url}`,
    prompt: `Created in ${shorten(root)}`,
    placeHolder: 'project-name',
    validateInput: (value) => {
      const trimmed = String(value || '').trim();
      if (!trimmed) return 'Enter a project name';
      if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(trimmed)) return 'Use letters, digits, dot, dash or underscore';
      if (fs.existsSync(path.join(root, trimmed))) return `${trimmed} already exists in ${shorten(root)}`;
      return null;
    },
  });
  if (!name) return;

  const project = name.trim();
  const target = path.join(root, project);
  let warning = null;
  try {
    await vscode.window.withProgress(
      { location: vscode.ProgressLocation.Notification, title: `Creating ${project}` },
      async (progress) => {
        if (template.empty) {
          await fsp.mkdir(target);
          await fsp.writeFile(path.join(target, 'README.md'), `# ${project}\n`);
        } else {
          progress.report({ message: 'cloning template' });
          await run('git', ['clone', '--depth', '1', template.url, target]);
          await fsp.rm(path.join(target, '.git'), { recursive: true, force: true });
          await renamePackage(target, project);
        }
        if (!git) return;

        progress.report({ message: 'starting a fresh repository' });
        try {
          await run('git', ['init'], { cwd: target });
          await run('git', ['add', '-A'], { cwd: target });
          const subject = template.empty ? `Start ${project}` : `Start ${project} from ${template.name || 'template'}`;
          await run('git', ['commit', '-m', subject], { cwd: target });
        } catch (error) {
          // The files are there either way - a failed first commit is not fatal.
          warning = error.message;
        }
      },
    );
  } catch (error) {
    await fsp.rm(target, { recursive: true, force: true }).catch(() => {});
    vscode.window.showErrorMessage(`Could not create ${project}: ${error.message}`);
    return;
  }

  await send(true);
  if (warning) vscode.window.showWarningMessage(`${project} was created, but the first commit failed: ${warning}`);

  const choice = await vscode.window.showInformationMessage(
    `${project} created in ${shorten(root)}.`,
    'Open',
    'Open in New Window',
  );
  if (choice) {
    await vscode.commands.executeCommand('vscode.openFolder', vscode.Uri.file(target), {
      forceNewWindow: choice === 'Open in New Window',
    });
  }
}

// --- deleting ---------------------------------------------------------------

/** A project may only be deleted from inside a scanned root, and never a root itself. */
function insideRoots(target) {
  return roots().some((raw) => {
    const root = path.resolve(expandHome(raw));
    return target !== root && target.startsWith(root + path.sep);
  });
}

/** What the user stands to lose - the deciding facts go in the confirmation. */
async function deletionRisk(dir) {
  const repo = await gitInfo(dir).catch(() => null);
  const lines = [];
  if (!repo) {
    lines.push('This folder is not a git repository, so nothing in it is tracked anywhere else.');
  } else {
    if (!repo.remote) lines.push('No remote is configured - this folder is the only copy.');
    if (repo.dirty) lines.push(`${plural(repo.dirty, 'uncommitted change')} would be lost.`);
    if (repo.ahead) lines.push(`${plural(repo.ahead, 'commit')} have not been pushed to ${repo.upstream || 'the remote'}.`);
    if (!lines.length) lines.push(`Everything is committed and pushed to ${repo.upstream || repo.origin?.label || 'the remote'}.`);
  }
  const open = (vscode.workspace.workspaceFolders || [])
    .some((folder) => folder.uri.fsPath === dir || dir.startsWith(folder.uri.fsPath + path.sep));
  if (open) lines.push('It is open in this window.');
  return lines;
}

async function deleteProject(target) {
  if (!target) return;
  const dir = path.resolve(String(target));
  const name = path.basename(dir);
  if (!insideRoots(dir)) {
    vscode.window.showErrorMessage(`${shorten(dir)} is not inside a scanned project folder, so it was left alone.`);
    return;
  }
  const stat = await fsp.stat(dir).catch(() => null);
  if (!stat || !stat.isDirectory()) {
    vscode.window.showWarningMessage(`${name} is no longer there.`);
    await send(true);
    return;
  }

  const detail = [shorten(dir), '', ...(await deletionRisk(dir))].join('\n');
  const confirmed = await vscode.window.showWarningMessage(
    `Move ${name} to the ${TRASH}?`,
    { modal: true, detail },
    `Move to ${TRASH}`,
  );
  if (confirmed !== `Move to ${TRASH}`) return;

  try {
    await vscode.workspace.fs.delete(vscode.Uri.file(dir), { recursive: true, useTrash: true });
  } catch (error) {
    // Some volumes have no trash. Deleting outright is a separate decision.
    const permanent = await vscode.window.showWarningMessage(
      `${name} could not be moved to the ${TRASH}.`,
      { modal: true, detail: `${error.message}\n\nDelete it permanently instead? This cannot be undone.` },
      'Delete Permanently',
    );
    if (permanent !== 'Delete Permanently') return;
    try {
      await fsp.rm(dir, { recursive: true, force: true });
    } catch (failure) {
      vscode.window.showErrorMessage(`Could not delete ${name}: ${failure.message}`);
      await send(true);
      return;
    }
    await send(true);
    vscode.window.showInformationMessage(`${name} was deleted permanently.`);
    return;
  }

  await send(true);
  // Offer the way back only where we know where the Trash is.
  const trashed = process.platform === 'darwin' ? path.join(os.homedir(), '.Trash', name) : null;
  const actions = trashed && fs.existsSync(trashed) ? [`Show in ${TRASH}`] : [];
  const choice = await vscode.window.showInformationMessage(`${name} was moved to the ${TRASH}.`, ...actions);
  if (choice) await vscode.commands.executeCommand('revealFileInOS', vscode.Uri.file(trashed));
}

// --- the panel --------------------------------------------------------------

async function getProjects({ force = false } = {}) {
  await ensureRoots();
  if (cache && !force) return cache;
  if (!scanning || force) {
    scanning = scanRoots(roots())
      .then((result) => {
        cache = { ...result, roots: displayRoots() };
        writeCache(cache);
        return cache;
      })
      .catch((error) => {
        console.error('[code-projects] scan failed', error);
        return { projects: [], missing: [], roots: displayRoots() };
      })
      .finally(() => { scanning = null; });
  }
  return scanning;
}

function payload(data, candidates = []) {
  return {
    type: 'projects',
    ...data,
    missing: (data.missing || []).map(shorten),
    roots: displayRoots(),
    needsSetup: roots().length === 0,
    candidates,
    platform: process.platform,
  };
}

async function send(force) {
  const data = await getProjects({ force });
  if (!panel) return;
  panel.webview.postMessage(payload(data, roots().length ? [] : await candidateRoots()));
}

async function onMessage(message) {
  switch (message && message.type) {
    case 'ready':
      await send(false);
      break;
    case 'refresh':
      await send(true);
      break;
    case 'open':
      await vscode.commands.executeCommand(
        'vscode.openFolder',
        vscode.Uri.file(message.path),
        { forceNewWindow: Boolean(message.newWindow) },
      );
      break;
    case 'reveal':
      await vscode.commands.executeCommand('revealFileInOS', vscode.Uri.file(message.path));
      break;
    case 'delete':
      await deleteProject(message.path);
      break;
    case 'command':
      if (message.command === 'create') await createProject();
      if (message.command === 'openFolder') await vscode.commands.executeCommand('workbench.action.files.openFolder');
      if (message.command === 'clone') await vscode.commands.executeCommand('git.clone');
      if (message.command === 'chooseRoots') await chooseRoots();
      if (message.command === 'useRoot') await useRoot(message.root);
      if (message.command === 'settings') {
        await vscode.commands.executeCommand('workbench.action.openSettings', 'codeProjects');
      }
      break;
  }
}

/** Fill in a panel - a new one, or one VS Code restored after a reload. */
function adopt(created) {
  panel = created;
  panel.iconPath = vscode.Uri.joinPath(context.extensionUri, 'media', 'panel-icon.svg');
  const scriptNonce = nonce();
  panel.webview.options = { enableScripts: true, localResourceRoots: [] };
  const known = roots().length ? cache || cachedScan() : null;
  panel.webview.html = renderPage({
    cspSource: panel.webview.cspSource,
    nonce: scriptNonce,
    roots: displayRoots(),
    platform: process.platform,
    initialData: known ? payload(known) : null,
  });
  panel.webview.onDidReceiveMessage(onMessage);

  // Rescan when the page comes back into view after a while.
  let shownAt = Date.now();
  panel.onDidChangeViewState(() => {
    if (panel && panel.visible && Date.now() - shownAt > 30_000) {
      shownAt = Date.now();
      send(true);
    }
  });
  panel.onDidDispose(() => { panel = null; });
  return panel;
}

function openDashboard({ preserveFocus = false } = {}) {
  if (panel) {
    panel.reveal(panel.viewColumn || vscode.ViewColumn.One, preserveFocus);
    return panel;
  }
  return adopt(vscode.window.createWebviewPanel(
    VIEW_TYPE,
    'Projects',
    { viewColumn: vscode.ViewColumn.One, preserveFocus },
    { enableScripts: true, retainContextWhenHidden: true, localResourceRoots: [] },
  ));
}

const noEditorsOpen = () => vscode.window.tabGroups.all.every((group) => group.tabs.length === 0);
const isDashboardTab = (tab) =>
  Boolean(tab && tab.input && typeof tab.input.viewType === 'string' && tab.input.viewType.includes(VIEW_TYPE));

/**
 * The extension starts as early as VS Code will let it, so that a new window opens
 * on the dashboard rather than on the watermark for a second first. That can be
 * before the window has finished restoring its editors, so if any turn up right
 * after, this window was not empty after all and the dashboard steps aside.
 */
function autoOpen() {
  const opened = openDashboard();
  const guard = vscode.window.tabGroups.onDidChangeTabs(() => {
    if (!vscode.window.tabGroups.all.some((group) => group.tabs.some((tab) => !isDashboardTab(tab)))) return;
    guard.dispose();
    if (panel === opened) panel.dispose();
  });
  setTimeout(() => guard.dispose(), 2500);
  return guard;
}
const folderOpen = () => Boolean(vscode.workspace.workspaceFolders && vscode.workspace.workspaceFolders.length);

function autoOpenAllowed() {
  return !(config().get('onlyWhenNoFolderOpen', true) && folderOpen());
}

/**
 * The one piece of setup the dashboard cannot do from its own settings: while VS Code's
 * welcome page is the startup editor, every window opens with a tab already in it and the
 * dashboard never gets its turn. Turn it off the first time the extension runs, say so,
 * and offer it back - after that the setting is the user's, whatever they have made of it.
 */
async function claimStartup() {
  if (!context || context.globalState.get(STARTUP_CLAIMED)) return false;
  await context.globalState.update(STARTUP_CLAIMED, true);
  const setting = vscode.workspace.getConfiguration('workbench').inspect('startupEditor') || {};
  const was = setting.globalValue === undefined ? setting.defaultValue : setting.globalValue;
  if (!WELCOME_EDITORS.has(was)) return false;
  try {
    await vscode.workspace.getConfiguration('workbench')
      .update('startupEditor', 'none', vscode.ConfigurationTarget.Global);
  } catch {
    return false;
  }
  Promise.resolve(vscode.window.showInformationMessage(
    "VS Code's welcome page is off, so windows open on your projects instead.", 'Undo',
  )).then((choice) => {
    if (!choice) return;
    // Undo restores what was there, which for a default install is no setting at all.
    return vscode.workspace.getConfiguration('workbench')
      .update('startupEditor', setting.globalValue, vscode.ConfigurationTarget.Global);
  }, () => {});
  return true;
}

/** VS Code's own pages - the welcome page, a walkthrough - which the dashboard may replace. */
const isHostPage = (tab) => !tab.isDirty && !tab.isPinned && (!tab.input
  || (typeof tab.input.viewType === 'string' && /walkthrough|gettingstarted|welcome/i.test(tab.input.viewType)));

/**
 * The window the extension was installed into is still showing the welcome page, and
 * turning the setting off does nothing for a page that is already open. Take the window
 * as well - but only while it holds nothing else, so a window with work in it is left be.
 * The page can take a moment to restore, so watch for it rather than looking once.
 */
function replaceWelcomePage() {
  const take = () => {
    const tabs = vscode.window.tabGroups.all.flatMap((group) => group.tabs).filter((tab) => !isDashboardTab(tab));
    if (!tabs.length || !tabs.every(isHostPage)) return false;
    Promise.resolve(vscode.window.tabGroups.close(tabs, false))
      .then(() => { if (!panel) openDashboard(); }, () => {});
    return true;
  };
  if (take()) return;
  const watch = vscode.window.tabGroups.onDidChangeTabs(() => { if (take()) watch.dispose(); });
  setTimeout(() => watch.dispose(), 3000);
  context.subscriptions.push(watch);
}

/** Language and framework marks come from the Material Icon Theme when it is installed. */
function syncIconTheme() {
  const theme = vscode.extensions.getExtension(ICON_THEME_ID);
  setThemeIconDir(theme ? path.join(theme.extensionPath, 'icons') : null);
}

function activate(extensionContext) {
  context = extensionContext;
  syncIconTheme();

  context.subscriptions.push(
    vscode.commands.registerCommand('codeProjects.open', () => openDashboard()),
    vscode.commands.registerCommand('codeProjects.refresh', async () => {
      openDashboard();
      await send(true);
    }),
    vscode.commands.registerCommand('codeProjects.create', () => createProject()),
    vscode.commands.registerCommand('codeProjects.chooseRoots', () => chooseRoots()),
  );

  // VS Code restores the tab after a reload; without this it comes back blank.
  if (vscode.window.registerWebviewPanelSerializer) {
    context.subscriptions.push(vscode.window.registerWebviewPanelSerializer(VIEW_TYPE, {
      async deserializeWebviewPanel(restored) {
        if (panel) { restored.dispose(); return; }
        adopt(restored);
      },
    }));
  }

  // Take the place of the empty-editor watermark.
  context.subscriptions.push(vscode.window.tabGroups.onDidChangeTabs(() => {
    if (!config().get('replaceEmptyEditor', true) || panel || !autoOpenAllowed()) return;
    if (noEditorsOpen()) setTimeout(() => { if (noEditorsOpen() && !panel) openDashboard(); }, 60);
  }));

  if (config().get('openOnStartup', true)) {
    if (autoOpenAllowed() && noEditorsOpen()) context.subscriptions.push(autoOpen());
    claimStartup().then((claimed) => { if (claimed && autoOpenAllowed()) replaceWelcomePage(); }, () => {});
  }

  // Keep the cache warm so the page paints instantly when it is opened.
  getProjects().catch(() => {});

  context.subscriptions.push(vscode.workspace.onDidChangeConfiguration((event) => {
    if (event.affectsConfiguration('codeProjects.roots')) send(true);
  }));

  context.subscriptions.push(vscode.extensions.onDidChange(() => {
    syncIconTheme();
    if (panel) send(true);
  }));
}

function deactivate() {
  if (panel) panel.dispose();
}

module.exports = { activate, deactivate };
