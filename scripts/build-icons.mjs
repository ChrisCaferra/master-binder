// Builds icons.js from Phosphor Icons (MIT licence). Add a name below, then:
//   npm pack @phosphor-icons/core && tar xzf phosphor-icons-core-*.tgz
//   node scripts/build-icons.mjs package/assets
import { readFileSync, writeFileSync } from 'node:fs';
const dir = process.argv[2]; if (!dir) throw new Error('Give the path to the Phosphor assets folder');
// pins: two-tone, drawn with a cream line and a coloured body. ui: plain, for small controls
const PINS = ['users-three', 'link', 'tray-arrow-down', 'floppy-disk', 'tag', 'currency-circle-dollar', 'gauge', 'arrows-clockwise', 'trash', 'export', 'clipboard-text', 'cards', 'stack-plus', 'heart', 'bell-ringing', 'cloud-check', 'cloud-slash', 'cloud-warning', 'cloud-arrow-up', 'lightning', 'image-square', 'keyboard'];
const UI = ['x', 'caret-left', 'caret-right', 'plus', 'minus', 'dots-three', 'magnifying-glass', 'list-checks', 'grid-four', 'heart', 'check'];
const body = (name, style) => readFileSync(`${dir}/${style}/${name}-${style}.svg`, 'utf8').match(/<svg[^>]*>(.*)<\/svg>/s)[1].replace('opacity="0.2"', 'class="en"');
const all = Object.fromEntries([['pin', PINS, 'duotone'], ['ui', UI, 'bold']].map(([k, names, style]) => [k, Object.fromEntries(names.map(n => [n, body(n, style)]))]));
const licence = readFileSync(`${dir}/../LICENSE`, 'utf8').trim();
writeFileSync(new URL('../icons.js', import.meta.url), `/* Made by scripts/build-icons.mjs from Phosphor Icons, https://phosphoricons.com\n\n${licence}\n*/\nwindow.MB_ICONS = ${JSON.stringify(all, null, 1)};\n`);
