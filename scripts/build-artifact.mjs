// Bundle the production build into one self-contained HTML page for the Claude artifact preview.
// Run after `npm run build`; writes dist/battlegrounds-artifact.html.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const assets = join('dist', 'assets');
const files = readdirSync(assets);
const pick = (ext) => {
  const f = files.filter((n) => n.endsWith(ext));
  if (f.length !== 1) throw new Error(`Expected one ${ext} file in dist/assets, found ${f.length}. Run npm run build first.`);
  return readFileSync(join(assets, f[0]), 'utf8');
};
const css = pick('.css');
let js = pick('.js');
// Other built files (e.g. the players loading picture) are embedded as data URLs, since the artifact is one page.
const MIME = { webp: 'image/webp', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', svg: 'image/svg+xml' };
for (const f of files) {
  const ext = f.split('.').pop();
  if (!MIME[ext]) continue;
  const data = `data:${MIME[ext]};base64,${readFileSync(join(assets, f)).toString('base64')}`;
  const ref = new RegExp(`(["'\`])[^"'\`]*?${f.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\1`, 'g');
  const before = js;
  js = js.replace(ref, (_m, q) => `${q}${data}${q}`);
  if (js === before) throw new Error(`Could not find ${f} in the bundle to embed it.`);
}
if (js.includes('</script')) throw new Error('Bundle contains "</script", cannot inline it safely.');

const html = `<title>Battlegrounds</title>\n<style>${css}</style>\n<div id="root"></div>\n<script type="module">${js}</script>\n`;
writeFileSync(join('dist', 'battlegrounds-artifact.html'), html);
console.log(`dist/battlegrounds-artifact.html (${Math.round(html.length / 1024)} KB)`);
