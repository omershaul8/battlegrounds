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
    const dirty = git('status --porcelain') !== '';
    return `1.${commits + (dirty ? 1 : 0)}`;
  } catch {
    return '1.0';
  }
}

export default defineConfig({
  plugins: [react()],
  base: './',
  define: { __APP_VERSION__: JSON.stringify(appVersion()) },
  test: { environment: 'node' },
});
