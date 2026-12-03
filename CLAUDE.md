# Battlegrounds – working notes for Claude

Browser tool (Vite + React + TypeScript, no backend) for illustrating D&D combat on uploaded maps.
See README.md for features and commands.

Project history, the user's working preferences, feature decisions and the backlog are kept in
@docs/conversation-summary.md (loaded automatically). Keep its "Current state" and "Backlog" sections up to date.

## Release process

The user reviews changes on the artifact first and decides when GitHub is updated.

1. After each change: `npm test` and `npm run build:artifact` must pass
   (writes `dist/battlegrounds-artifact.html`).
2. **Publish only the Claude artifact preview** at https://claude.ai/artifact/2i72cP9JD9Yn87ZHgq4nLk :
   publish that file with the Artifact tool, passing the URL above as `url` so the link stays the same.
   Commit locally on the work branch, but **do not push**. Every commit message includes a line
   `Version 1.N`, where N = `git rev-list --count HEAD` + 1 (the version that commit shows on the site).
3. **Only when the user says to update the repo:** push the work branch and fast-forward `main`.
   Pushing `main` deploys GitHub Pages: https://omershaul8.github.io/battlegrounds/
   (check the "Deploy to GitHub Pages" workflow run).

## Notes

- The site version ("v1.N" next to the title) is the commit count, computed in `vite.config.ts`; every commit
  advances it. Keep `fetch-depth: 0` in the Pages workflow so the count is right there.

- The artifact viewer blocks downloads, `prompt()` and `confirm()`; use in-page UI. "Save file" only works on Pages; "Copy JSON" works in both.
- Hash routes are plain names (`#start`, `#setup`, `#combat`, `#players`) so they survive in artifact links.
- `#players` is a separate app (see `src/main.tsx`) that never reads the DM's IndexedDB; it only draws the
  `PlayerScene` the DM sends (`src/lib/playerView.ts`). Anything DM-only must be stripped there, and its tests
  in `src/lib/players.test.ts` should cover it. Transport is `src/sync/transport.ts` (BroadcastChannel today).
- Token vision: `src/lib/vision.ts` computes visible squares from vision tokens and walls (`src/lib/walls.ts`);
  the DM screen folds them into `fog.explored` and passes them to `toPlayerScene`. Walls are DM-only and never sent.
- Token icons come from game-icons.net (CC BY 3.0); keep the credit in the sidebar and README.
