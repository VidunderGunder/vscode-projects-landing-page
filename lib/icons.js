'use strict';
// Resolves an icon for a project: real favicon > framework mark > language mark.
// Language/framework marks are borrowed from the installed Material Icon Theme
// (MIT) when present, so the dashboard matches the workbench icon theme.
// Falls back to a generated lettermark so it never breaks without that theme.

const fs = require('fs');
const path = require('path');
const os = require('os');

const IMAGE_MIME = {
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
};

const MAX_ICON_BYTES = 400 * 1024;

let themeIconDir; // resolved lazily, `null` when unavailable
let override;     // set from the extension host, which knows the real install path

/**
 * The host resolves the icon theme through the extensions API, which is right
 * on every platform, in remote windows and in forks with their own extension
 * folder. Pass `null` when the theme isn't installed.
 */
function setThemeIconDir(dir) {
  override = dir === undefined ? undefined : dir || null;
  themeIconDir = undefined;
}

function materialIconDir() {
  if (override !== undefined) return override;
  if (themeIconDir !== undefined) return themeIconDir;
  const roots = [
    path.join(os.homedir(), '.vscode', 'extensions'),
    path.join(os.homedir(), '.vscode-insiders', 'extensions'),
    path.join(os.homedir(), '.cursor', 'extensions'),
  ];
  const found = [];
  for (const root of roots) {
    let entries = [];
    try { entries = fs.readdirSync(root); } catch { continue; }
    for (const name of entries) {
      if (!name.startsWith('pkief.material-icon-theme-')) continue;
      const dir = path.join(root, name, 'icons');
      if (fs.existsSync(dir)) found.push({ name, dir });
    }
  }
  found.sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true }));
  themeIconDir = found.length ? found[found.length - 1].dir : null;
  return themeIconDir;
}

function dataUri(mime, buf) {
  return `data:${mime};base64,${buf.toString('base64')}`;
}

/** Inline an image file from disk as a data URI, or null if unusable. */
function fileIcon(file) {
  try {
    const stat = fs.statSync(file);
    if (!stat.isFile() || stat.size === 0 || stat.size > MAX_ICON_BYTES) return null;
    const mime = IMAGE_MIME[path.extname(file).toLowerCase()];
    if (!mime) return null;
    return dataUri(mime, fs.readFileSync(file));
  } catch {
    return null;
  }
}

/** First matching icon from the Material Icon Theme, by icon name. */
function themeIcon(...names) {
  const dir = materialIconDir();
  if (!dir) return null;
  for (const name of names) {
    if (!name) continue;
    const uri = fileIcon(path.join(dir, `${name}.svg`));
    if (uri) return uri;
  }
  return null;
}

/** Generated fallback mark: short label on a tinted rounded tile. */
function letterIcon(text, color) {
  const label = String(text || '?').slice(0, 3);
  const size = label.length > 2 ? 12 : 15;
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">` +
    `<rect width="32" height="32" rx="7" fill="${color}" fill-opacity=".18"/>` +
    `<rect x=".5" y=".5" width="31" height="31" rx="6.5" fill="none" stroke="${color}" stroke-opacity=".45"/>` +
    `<text x="16" y="16" fill="${color}" font-family="ui-sans-serif,system-ui,sans-serif"` +
    ` font-size="${size}" font-weight="700" text-anchor="middle" dominant-baseline="central">${label}</text>` +
    `</svg>`;
  return dataUri('image/svg+xml', Buffer.from(svg, 'utf8'));
}

module.exports = { fileIcon, themeIcon, letterIcon, materialIconDir, setThemeIconDir, IMAGE_MIME };
