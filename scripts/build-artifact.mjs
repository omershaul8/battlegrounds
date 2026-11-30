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
const js = pick('.js');
if (js.includes('</script')) throw new Error('Bundle contains "</script", cannot inline it safely.');

const html = `<title>Battlegrounds</title>\n<style>${css}</style>\n<div id="root"></div>\n<script type="module">${js}</script>\n`;
writeFileSync(join('dist', 'battlegrounds-artifact.html'), html);
console.log(`dist/battlegrounds-artifact.html (${Math.round(html.length / 1024)} KB)`);
