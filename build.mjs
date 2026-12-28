// node build.mjs <folder with the official app's files>
// Packs the official app with quick live channels as an update to it.
import { mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, sep } from 'node:path';
import { gzipSync } from 'node:zlib';

const base = process.argv[2];
const { version } = JSON.parse(readFileSync('package.json', 'utf8'));
const now = Math.floor(Date.now() / 1000);
const official = JSON.parse(readFileSync(join(base, 'appinfo.json'), 'utf8'));
const { id } = official;

const files = new Map();
const add = (path, data, mode = 0o644) => files.set(path, { data, mode });
const addFolder = (folder, into, only = () => true) => {
  for (const name of readdirSync(folder, { recursive: true })) {
    const path = join(folder, name);
    const under = String(name).split(sep).join('/');
    if (statSync(path).isFile() && only(under))
      add(`${into}/${under}`, readFileSync(path), under === 'renderer' || under.startsWith('lib/') ? 0o755 : 0o644);
  }
};
const app = `usr/palm/applications/${id}`;
// By name, so that no stored login or crash dump of an installed copy gets in.
const PARTS = /^(appinfo\.json|icon\.png|largeIcon\.png|page\.json|renderer|lib\/.+|web\/.+)$/;
addFolder(base, app, (name) => PARTS.test(name));
add(`${app}/appinfo.json`, Buffer.from(JSON.stringify({ ...official, version }, null, 2)));
add(`${app}/renderer`, readFileSync('app/renderer'), 0o755);
add(`${app}/start.js`, readFileSync('app/start.js'));
add(
  `usr/palm/packages/${id}/packageinfo.json`,
  Buffer.from(JSON.stringify({ id, version, app: id }, null, 2))
);

const size = [...files.values()].reduce((sum, f) => sum + f.data.length, 0);
const control = [
  `Package: ${id}`,
  `Version: ${version}`,
  'Section: misc',
  'Priority: optional',
  'Architecture: arm',
  `Installed-Size: ${size}`,
  'Maintainer: twintailer (unofficial build)',
  'Description: AIOStreams with quick live channels (unofficial build)',
  'webOS-Package-Format-Version: 2',
  '',
].join('\n');
const name = `${id}_${version}_arm.ipk`;
const ipk = ar([
  ['debian-binary', Buffer.from('2.0\n')],
  ['control.tar.gz', gzipSync(tar(new Map([['control', { data: Buffer.from(control), mode: 0o644 }]])))],
  ['data.tar.gz', gzipSync(tar(files), { level: 9 })],
]);
mkdirSync('out', { recursive: true });
writeFileSync(join('out', name), ipk);
console.log(name, ipk.length, createHash('sha256').update(ipk).digest('hex'));

function tar(entries) {
  const folders = new Set();
  for (const path of entries.keys()) {
    const parts = path.split('/');
    for (let i = 1; i < parts.length; i++)
      folders.add(`${parts.slice(0, i).join('/')}/`);
  }
  const blocks = [];
  const write = (path, data, mode, type) => {
    blocks.push(header(`./${path}`, data.length, mode, type), data);
    blocks.push(Buffer.alloc((512 - (data.length % 512)) % 512));
  };
  for (const folder of [...folders].sort())
    write(folder, Buffer.alloc(0), 0o755, '5');
  for (const [path, { data, mode }] of entries) write(path, data, mode, '0');
  blocks.push(Buffer.alloc(1024));
  return Buffer.concat(blocks);
}

function header(path, size, mode, type) {
  const [prefix, name] = splitPath(path);
  const block = Buffer.alloc(512);
  const field = (at, length, text) => block.write(text, at, length, 'ascii');
  const octal = (at, length, value) =>
    field(at, length, `${value.toString(8).padStart(length - 1, '0')}\0`);
  field(0, 100, name);
  octal(100, 8, mode);
  octal(108, 8, 0);
  octal(116, 8, 0);
  octal(124, 12, size);
  octal(136, 12, now);
  field(148, 8, ' '.repeat(8));
  field(156, 1, type);
  field(257, 8, 'ustar\x0000');
  field(345, 155, prefix);
  const sum = block.reduce((total, byte) => total + byte, 0);
  field(148, 8, `${sum.toString(8).padStart(6, '0')}\0 `);
  return block;
}

function splitPath(path) {
  if (path.length <= 100) return ['', path];
  for (let i = path.indexOf('/'); i !== -1; i = path.indexOf('/', i + 1))
    if (i <= 155 && path.length - i - 1 <= 100)
      return [path.slice(0, i), path.slice(i + 1)];
  throw new Error(`${path} is too long for the package`);
}

function ar(members) {
  const pad = (value, length) => String(value).padEnd(length);
  const parts = [Buffer.from('!<arch>\n')];
  for (const [name, data] of members) {
    const head = `${pad(name, 16)}${pad(now, 12)}${pad(0, 6)}${pad(0, 6)}${pad(100644, 8)}${pad(data.length, 10)}\`\n`;
    parts.push(Buffer.from(head), data);
    if (data.length % 2) parts.push(Buffer.from('\n'));
  }
  return Buffer.concat(parts);
}
