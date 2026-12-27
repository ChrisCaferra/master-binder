// Builds icons.js from Phosphor Icons (MIT licence). Add a name below, then:
//   npm pack @phosphor-icons/core && tar xzf phosphor-icons-core-*.tgz
//   node scripts/build-icons.mjs package/assets
import { readFileSync, writeFileSync } from 'node:fs';
const dir = process.argv[2]; if (!dir) throw new Error('Give the path to the Phosphor assets folder');
// main: drawn as a thin line (l), with a solid version (f) for when something is on. ui: a bolder line, for small controls
const MAIN = ['users-three', 'link', 'tray-arrow-down', 'floppy-disk', 'tag', 'currency-circle-dollar', 'gauge', 'arrows-clockwise', 'trash', 'export', 'clipboard-text', 'cards', 'stack-plus', 'heart', 'bell-ringing', 'cloud-check', 'cloud-slash', 'cloud-warning', 'cloud-arrow-up', 'lightning', 'image-square', 'keyboard', 'folder-star', 'receipt', 'paw-print', 'frame-corners', 'camera'];
const UI = ['x', 'caret-left', 'caret-right', 'plus', 'minus', 'dots-three', 'magnifying-glass', 'list-checks', 'grid-four', 'check'];
const body = (name, style) => readFileSync(`${dir}/${style}/${name}${style === 'regular' ? '' : '-' + style}.svg`, 'utf8').match(/<svg[^>]*>(.*)<\/svg>/s)[1];
const all = {
  main: Object.fromEntries(MAIN.map(n => [n, { l: body(n, 'regular'), f: body(n, 'fill') }])),
  ui: Object.fromEntries(UI.map(n => [n, body(n, 'bold')])),
};
const licence = readFileSync(`${dir}/../LICENSE`, 'utf8').trim();
writeFileSync(new URL('../icons.js', import.meta.url), `/* Made by scripts/build-icons.mjs from Phosphor Icons, https://phosphoricons.com\n\n${licence}\n*/\nwindow.MB_ICONS = ${JSON.stringify(all, null, 1)};\n`);
