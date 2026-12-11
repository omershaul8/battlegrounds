/// <reference types="vitest" />
import { execSync } from 'node:child_process';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

/**
 * Site version "1.N": N is the number of commits. A build made from uncommitted changes counts the commit they
 * are about to become, so the artifact preview and the later GitHub Pages build of that commit show the same number.
 */
function appVersion(): string {
  try {
    const git = (cmd: string) => execSync(`git ${cmd}`, { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
    const commits = Number(git('rev-list --count HEAD'));
    // Vite writes a temporary "vite.config.ts.timestamp-…" file while it loads this config; that isn't a change.
    const dirty = git('status --porcelain')
      .split('\n')
      .some((line) => line.trim() !== '' && !line.includes('vite.config.ts.timestamp-'));
    return `1.${commits + (dirty ? 1 : 0)}`;
  } catch {
    return '1.0';
  }
}

const version = appVersion();

export default defineConfig({
  plugins: [
    react(),
    // version.json next to the page: open pages check it to offer "New version · Reload" (browsers may keep an old page).
    {
      name: 'version-file',
      apply: 'build',
      generateBundle() {
        this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ version }) });
      },
    },
  ],
  base: './',
  define: { __APP_VERSION__: JSON.stringify(version) },
  test: { environment: 'node' },
});
