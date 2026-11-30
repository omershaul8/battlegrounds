# Battlegrounds – working notes for Claude

Browser tool (Vite + React + TypeScript, no backend) for illustrating D&D combat on uploaded maps.
See README.md for features and commands.

## Release process (do this for every change pushed to GitHub)

1. `npm test` and `npm run build` must pass.
2. Push the work branch and fast-forward `main`. Pushing `main` deploys GitHub Pages:
   https://omershaul8.github.io/battlegrounds/ (check the "Deploy to GitHub Pages" workflow run).
3. **Always also update the Claude artifact preview** at
   https://claude.ai/artifact/2i72cP9JD9Yn87ZHgq4nLk :
   - `npm run build:artifact` (writes `dist/battlegrounds-artifact.html`)
   - publish that file with the Artifact tool, passing the URL above as `url` so the link stays the same.

## Notes

- The artifact viewer blocks downloads, `prompt()` and `confirm()`; use in-page UI. "Save file" only works on Pages; "Copy JSON" works in both.
- Hash routes are plain names (`#setup`, `#combat`) so they survive in artifact links.
- Token icons come from game-icons.net (CC BY 3.0); keep the credit in the sidebar and README.
