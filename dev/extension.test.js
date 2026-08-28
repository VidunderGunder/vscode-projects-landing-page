// bun test
//
// The extension is exercised against a stubbed VS Code API and a throwaway
// folder of projects, so the suite says nothing about the machine it runs on.

import { test, expect, mock, beforeAll, afterAll } from 'bun:test';
import { execFileSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';

const HERE = import.meta.dir;
const ROOT = path.join(HERE, '..');

let fixture;

beforeAll(() => {
  fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'projects-landing-page-'));

  const alpha = path.join(fixture, 'alpha');
  fs.mkdirSync(path.join(alpha, 'src'), { recursive: true });
  fs.writeFileSync(path.join(alpha, 'package.json'),
    JSON.stringify({ name: 'alpha', description: 'A web app', dependencies: { react: '^19.0.0' } }, null, 2));
  fs.writeFileSync(path.join(alpha, 'index.html'), '<link rel="icon" href="/favicon.svg">');
  fs.writeFileSync(path.join(alpha, 'favicon.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>');
  fs.writeFileSync(path.join(alpha, 'src', 'main.tsx'), 'export const main = 1;\n');
  const git = (...args) => execFileSync('git', ['-C', alpha, ...args], { stdio: 'ignore' });
  git('init', '-q', '-b', 'main');
  git('add', '-A');
  git('-c', 'user.email=test@example.com', '-c', 'user.name=Test', 'commit', '-q', '-m', 'First commit');
  fs.writeFileSync(path.join(alpha, 'notes.txt'), 'not committed\n');

  const beta = path.join(fixture, 'beta');
  fs.mkdirSync(path.join(beta, 'src'), { recursive: true });
  fs.writeFileSync(path.join(beta, 'Cargo.toml'), '[package]\nname = "beta"\ndescription = "A small tool"\n');
  fs.writeFileSync(path.join(beta, 'src', 'main.rs'), 'fn main() {}\n');
});

afterAll(() => fs.rmSync(fixture, { recursive: true, force: true }));

// --- finding the projects folder --------------------------------------------

test('a folder of projects is detected, an empty one is not', async () => {
  const { detectRoots } = require(path.join(ROOT, 'lib/setup'));
  const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'empty-'));
  const found = await detectRoots([fixture, empty]);
  const mine = found.find((entry) => entry.path === fs.realpathSync(fixture));
  expect(mine).toBeDefined();
  expect(mine.count).toBe(2);
  expect(found.some((entry) => entry.path === fs.realpathSync(empty))).toBe(false);
  fs.rmSync(empty, { recursive: true, force: true });
});

test('one candidate is adopted, several are a question', () => {
  const { chooseRoot } = require(path.join(ROOT, 'lib/setup'));
  expect(chooseRoot([{ label: '~/Code' }])).toEqual({ label: '~/Code' });
  expect(chooseRoot([{ label: '~/Code' }, { label: '~/dev' }])).toBeNull();
  expect(chooseRoot([])).toBeNull();
});

// --- reading the projects ---------------------------------------------------

test('a project is described by its manifest, its files and its repository', async () => {
  const { scanRoots } = require(path.join(ROOT, 'lib/scan'));
  const { projects } = await scanRoots([fixture]);
  expect(projects.map((project) => project.name).sort()).toEqual(['alpha', 'beta']);

  const alpha = projects.find((project) => project.name === 'alpha');
  expect(alpha.description).toBe('A web app');
  expect(alpha.language).toBe('TypeScript');   // package.json cannot tell TS from JS; the files can
  expect(alpha.framework).toBe('React');
  expect(alpha.web).toBe(true);
  expect(alpha.icon).toStartWith('data:image/svg+xml;base64,');
  expect(alpha.iconSource).toBe('favicon');
  expect(alpha.git.branch).toBe('main');
  expect(alpha.git.subject).toBe('First commit');
  expect(alpha.git.remote).toBeNull();
  expect(alpha.git.untracked).toBe(1);
  expect(alpha.git.dirty).toBe(1);

  const beta = projects.find((project) => project.name === 'beta');
  expect(beta.language).toBe('Rust');
  expect(beta.description).toBe('A small tool');
  expect(beta.git).toBeNull();
});

// --- the page ---------------------------------------------------------------

test('the page inlines what the host already knows', () => {
  const { renderPage } = require(path.join(ROOT, 'lib/page'));
  const html = renderPage({ roots: ['~/Code'], platform: 'win32', initialData: { projects: [{ name: 'demo' }] } });
  expect(html).toContain('window.__PROJECTS__ = {');
  expect(html).toContain('window.__PLATFORM__ = "win32"');
  expect(html).toContain("post({ type: 'ready' })");     // and still asks for a fresh scan
  expect(html).toContain('Ctrl</kbd>+<kbd>Enter');        // hints in the platform's notation
});

test('a page with nothing to show says so, and locks itself down', () => {
  const { renderPage } = require(path.join(ROOT, 'lib/page'));
  const html = renderPage({ roots: [], platform: 'darwin', cspSource: 'vscode-webview://x', nonce: 'abc123' });
  expect(html).not.toContain('window.__PROJECTS__ = {');
  expect(html).toContain('choose a folder');
  expect(html).toContain("default-src 'none'");
  expect(html).toContain("script-src 'nonce-abc123'");
});

// --- the extension ----------------------------------------------------------

const settings = { roots: [], templates: [], openOnStartup: true, replaceEmptyEditor: true, onlyWhenNoFolderOpen: true };
const workbench = { startupEditor: { defaultValue: 'welcomePage' } };
const executed = [];
const errors = [];
const posted = [];
let html = null;
let onWebviewMessage = null;

const vscode = {
  Uri: {
    file: (target) => ({ fsPath: target, scheme: 'file' }),
    joinPath: (base, ...parts) => ({ fsPath: path.join(base.fsPath, ...parts) }),
  },
  ViewColumn: { One: 1 },
  ConfigurationTarget: { Global: 1 },
  ProgressLocation: { Notification: 15 },
  workspace: {
    workspaceFolders: undefined,
    getConfiguration: (section) => (section === 'workbench' ? {
      inspect: (key) => workbench[key],
      update: async (key, value) => { workbench[key].globalValue = value; },
    } : {
      get: (key, fallback) => (settings[key] === undefined ? fallback : settings[key]),
      update: async (key, value) => { settings[key] = value; },
    }),
    onDidChangeConfiguration: () => ({ dispose() {} }),
    fs: { delete: async () => {} },
  },
  window: {
    tabGroups: { all: [{ tabs: [] }], onDidChangeTabs: () => ({ dispose() {} }), close: async () => {} },
    createWebviewPanel: () => ({
      webview: {
        cspSource: 'vscode-webview://x',
        options: {},
        set html(value) { html = value; },
        get html() { return html; },
        postMessage: (message) => { posted.push(message); return Promise.resolve(true); },
        onDidReceiveMessage: (handler) => { onWebviewMessage = handler; return { dispose() {} }; },
      },
      reveal() {}, dispose() {},
      onDidChangeViewState: () => ({ dispose() {} }),
      onDidDispose: () => ({ dispose() {} }),
    }),
    registerWebviewPanelSerializer: () => ({ dispose() {} }),
    showInformationMessage: async () => undefined,
    showWarningMessage: async () => undefined,
    showErrorMessage: async (message) => { errors.push(message); },
    showQuickPick: async () => undefined,
    showInputBox: async () => undefined,
    showOpenDialog: async () => undefined,
    withProgress: async (_options, task) => task({ report() {} }),
  },
  commands: {
    registerCommand: (id, handler) => { commands[id] = handler; return { dispose() {} }; },
    executeCommand: async (id, ...args) => { executed.push([id, ...args]); },
  },
  extensions: { getExtension: () => undefined, onDidChange: () => ({ dispose() {} }) },
};
const commands = {};
mock.module('vscode', () => ({ ...vscode, default: vscode }));

let host;

test('activating registers the commands and paints the page', () => {
  settings.roots = [fixture];
  host = {
    subscriptions: [],
    extensionUri: { fsPath: ROOT },
    globalStorageUri: { fsPath: path.join(fixture, '.storage') },
    globalState: { values: {}, get(key) { return this.values[key]; }, async update(key, value) { this.values[key] = value; } },
  };
  require(path.join(ROOT, 'extension.js')).activate(host);
  expect(Object.keys(commands).sort()).toEqual(
    ['codeProjects.chooseRoots', 'codeProjects.create', 'codeProjects.open', 'codeProjects.refresh']);
  expect(html).toContain('<title>Projects</title>');
  expect(html).toContain('Content-Security-Policy');
});

// --- taking the startup editor ----------------------------------------------

test("VS Code's welcome page is turned off, so the window is the dashboard's to take", async () => {
  await Bun.sleep(0);
  expect(workbench.startupEditor.globalValue).toBe('none');
});

test('turning the welcome page back on is a choice, and is left alone', async () => {
  workbench.startupEditor.globalValue = 'welcomePage';
  require(path.join(ROOT, 'extension.js')).activate(host);
  await Bun.sleep(0);
  expect(workbench.startupEditor.globalValue).toBe('welcomePage');
});

test('the page is answered with the projects it asked for', async () => {
  await onWebviewMessage({ type: 'ready' });
  const message = posted.at(-1);
  expect(message.type).toBe('projects');
  expect(message.needsSetup).toBe(false);
  expect(message.platform).toBe(process.platform);
  expect(message.projects.map((project) => project.name).sort()).toEqual(['alpha', 'beta']);
});

test('clicking a project opens its folder', async () => {
  await onWebviewMessage({ type: 'open', path: path.join(fixture, 'beta'), newWindow: true });
  const [id, uri, options] = executed.at(-1);
  expect(id).toBe('vscode.openFolder');
  expect(uri.fsPath).toBe(path.join(fixture, 'beta'));
  expect(options.forceNewWindow).toBe(true);
});

test('nothing outside a scanned folder can be deleted', async () => {
  await onWebviewMessage({ type: 'delete', path: path.join(os.tmpdir(), 'not-a-project') });
  expect(errors.at(-1)).toContain('not inside a scanned project folder');
});

test('the scan is left on disk for the next window to draw at once', async () => {
  const file = path.join(fixture, '.storage', 'last-scan.json');
  for (let waited = 0; waited < 1000 && !fs.existsSync(file); waited += 20) await Bun.sleep(20);
  const cached = JSON.parse(fs.readFileSync(file, 'utf8'));
  expect(cached.roots).toEqual([fixture]);
  expect(cached.projects.map((project) => project.name).sort()).toEqual(['alpha', 'beta']);
});
