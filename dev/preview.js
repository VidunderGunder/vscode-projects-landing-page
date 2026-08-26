'use strict';

// Renders the dashboard to a standalone HTML file so it can be checked in a
// browser without reloading VS Code:
//   bun dev/preview.js [folders...] > out.html
//
// With no arguments it uses the same detection a fresh install would.

const { scanRoots, expandHome } = require('../lib/scan');
const { detectRoots } = require('../lib/setup');
const { renderPage } = require('../lib/page');

const shorten = (target) => target.replace(expandHome('~'), '~');

async function main() {
  const args = process.argv.slice(2);
  const setup = args.includes('--setup');
  const roots = args.filter((arg) => !arg.startsWith('--'));
  const candidates = (await detectRoots()).map((entry) => ({ ...entry, label: shorten(entry.path) }));

  if (!roots.length && !setup) {
    for (const candidate of candidates) console.error(`[preview] detected ${candidate.label} (${candidate.count})`);
    if (candidates.length === 1) roots.push(candidates[0].path);
  }

  const display = roots.map(shorten);
  const data = setup || !roots.length
    ? { projects: [], missing: [], roots: [] }
    : { ...(await scanRoots(roots)), roots: display };

  process.stdout.write(renderPage({
    roots: display,
    initialData: { ...data, candidates, needsSetup: !roots.length, platform: process.platform },
  }));

  console.error(`[preview] ${data.projects.length} project(s)`);
  for (const project of data.projects) {
    console.error(`  ${project.name.padEnd(16)} ${String(project.language).padEnd(12)} ` +
      `icon=${project.iconSource} web=${project.web} fw=${project.framework || '-'}`);
  }
}

main();
