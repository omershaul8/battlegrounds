# Battlegrounds – project summary (working memory)

Summary of the build conversation so far, kept so a new session can continue without the full history.
Update the **Current state** and **Backlog** sections when work lands.

## How the user wants to work

- Everything lives in the GitHub repo `omershaul8/battlegrounds`; nothing is kept on the user's machine.
- **Release flow** (also in `CLAUDE.md`): after each change run `npm test` and `npm run build:artifact`, publish
  `dist/battlegrounds-artifact.html` to the artifact https://claude.ai/artifact/2i72cP9JD9Yn87ZHgq4nLk (pass it as
  `url`), commit locally on `claude/map-grid-alignment`, and **do not push**. Push the branch and fast-forward
  `main` **only when the user says "push"**; `main` deploys GitHub Pages
  (https://omershaul8.github.io/battlegrounds/), then wait for the "Deploy to GitHub Pages" run to succeed.
- A Stop hook nags about unpushed commits; the user's instruction wins, so reply that commits are held.
- For bigger features the user likes **plan mode first**, with choices offered as options (AskUserQuestion),
  sometimes with a visual mockup (e.g. the condition-display options). Small fixes: just do them.
- The user has no paid GitHub plan; the repo was made public so Pages works.
- Write user-facing replies plainly: what changed, how to use it, what was tested, what wasn't.

## Product

A browser tool (Vite + React 18 + TypeScript, no backend) for illustrating D&D 5e combat on uploaded maps.
Hash routes: `#start` (mode chooser), `#setup` (map & grid), `#combat`, `#players` (players screen).

### Modes (start screen, changeable from the top-bar pill; stored in localStorage `battlegrounds:mode`)
- **One screen**: everything visible, no player-visibility controls.
- **Split screen**: DM screen + a players window (`#players`, e.g. on a TV) synced with BroadcastChannel.
- **Remote players**: shown as "Coming next" (not built).

### Map & grid (page 1)
Upload PNG/JPG/WebP (or open a scenario JSON); align a 5 ft grid: square size, offset, drag grid, two-point
calibration (inline form, no `prompt()`), colour/opacity. Grid stored in image pixels; tokens etc. in grid cells.

### Combat (page 2)
- **Tokens**: name, side colour (Party blue `#2f6fed`, Ally, Enemy, Neutral, Summon, Object), size 1–4 squares,
  label, picture, or one of 83 creature/object silhouettes (groups Humanoids, Beasts, Mythical, Monsters, Objects;
  searchable picker). Auto names "Goblin 1/2" with number badges when there are two or more. Duplicate keeps
  all settings. **Party member** checkbox (explicit `party` flag; older tokens fall back to Party colour).
- **Movement**: drag with snapping; trails with feet moved; 5/5/5 or 5/10/5 diagonals; **diagonal limit per turn**
  (default 1; extra diagonals become L-shaped detours); "New round: clear all trails".
- **Measure** (R), **Areas** (A): circle/cone/line/cube, half-square origins, ≥½-covered squares, creatures inside.
- **Conditions**: 15 standard 5e + exhaustion levels 1–6 + extras (Concentrating, Bloodied, Dead, Hidden, Blessed,
  Hasted, Burning) + custom; icon badges on the rim, popup with names on hover/select; optional **rounds**
  duration ("Poisoned · 2 rds") that counts down at the start of that creature's turns.
- **Dice** (D): tray with d4–d100 buttons, notation `2d6+3`, `4d6kh3`, advantage/disadvantage, nat 20/1,
  rolls labelled with the selected token, last 30 rolls in localStorage, crypto RNG.
- **Undo/redo** covers tokens, templates, fog, walls, combat. Autosave to IndexedDB (`keyval-store` /
  `battlegrounds:scenario`), flushed on pagehide/hashchange. Save file / Copy JSON / Open file.
- **Initiative**: Start combat (adds everyone, forgets "discovered"), type players' rolls, Roll for monsters
  (d20+bonus for non-party without a value), sort (value, then bonus, then manual ▲▼), Next turn (button,
  toolbar badge "Round N · Name", key N) selects + pans to the active creature with a gold double ring, resets
  its trail and ticks its timed conditions; wrapping to a new round resets **all** trails and counts rounds;
  Prev; End combat. In split mode, creatures hidden from players keep their place but are **skipped**.

### Split screen specifics
- DM is the source of truth; the players window never reads IndexedDB and only draws the `PlayerScene` sent by
  `toPlayerScene` (`src/lib/playerView.ts`), which strips DM-only data.
- Hide tokens/areas, "Name players see", secret conditions, share ruler/trails toggles, camera follows DM or a
  pinned view, conditions popup mirrored for the DM's hovered/selected token.
- **Fog of war**: brush (1/3/5/9, `[` `]`), Shift-drag rectangle, Alt to cover, reveal/cover all.
- **Token vision**: per-token "Has vision" + range (unlimited/30/60/90/120 ft, round, measured from the token
  edge); **Walls tool** (W: wall/door/erase); click doors with Move to open/close; explored areas dimmed;
  monsters shown only while seen; walls never sent to players; **walls and closed doors block movement**
  (setting under Measuring, default on).
- **Players' turn strip**: round, Now/Next; hidden creatures left out; undiscovered ones "???"; a creature becomes
  `discovered` when it appears on a *connected* players screen and then keeps its name; party always named.
- Players page has "Back to DM screen" and Full screen (hidden in full screen).

## Code map
- `src/types.ts` – all data types (Scenario, Token, Template, Wall, FogState, Combat, …).
- `src/lib/` – pure logic with tests: `gridMath`, `snap`, `distance` (paths, diagonal limit), `templates`,
  `scenario` (tokens, moveToken with diagonal limit + wall blocker), `conditions`/`conditionIcons`,
  `tokenIcons`, `dice`, `fog`, `walls`, `vision`, `initiative`, `playerView`, `scenarioIO`, `storage`,
  `settings`, `draw`, `renderScene` (shared canvas renderer for both screens).
- `src/hooks/` – `useScenario` (state, autosave, undo), `useViewport`, `usePlayersBroadcast`.
- `src/sync/` – `transport.ts` interface, `localChannel.ts` (BroadcastChannel). Remote play should add a transport.
- `src/pages/` – `StartPage`, `SetupPage`, `CombatPage` (wiring, shortcuts, vision/explored, discovery),
  `PlayersPage`. `src/main.tsx` renders `PlayersPage` for `#players`, otherwise `App`.
- `src/components/combat/` – `CombatCanvas` (interaction), `CombatSidebar`, `ToolBar`, `IconPicker`,
  `ConditionEditor`, `DiceTray`, `PlayersPanel`, `InitiativePanel`; `src/components/TurnStrip.tsx`.
- `scripts/build-artifact.mjs` – inlines the build into one HTML page for the artifact.
- `.github/workflows/pages.yml` – test, build, deploy on push to `main`.

## Testing approach
- `npm test` (Vitest, ~78 tests). Browser checks were ad-hoc Playwright scripts in the session scratchpad
  (preinstalled Chromium; `NODE_PATH=$(npm root -g)`), driving `npx vite --port 5173`; two pages in one browser
  context test split screen (a test BroadcastChannel listener captures `scene` messages). Scratchpad scripts may
  be gone in a new session; recreate as needed. The test map was a generated 1000×700 PNG with a 70 px grid at
  offset (20, 35).
- Gotchas: autosave debounce means tests should wait ~800 ms before reading IndexedDB; test token ids equal
  names in unit tests (real ids are random); overlapping tokens make drags grab the top one.

## Constraints and known limits
- Artifact viewer: blocks downloads (Save file), `prompt/confirm`, `window.open`; split screen there needs a
  second window opened manually with `#players` (untested from the sandbox). Pages is the reliable target.
- `github.io` is blocked from the sandbox network, so the live site can't be loaded here; deploy success is
  checked via the Actions API.
- Repo settings/environments can't be changed through the proxy; the user does those in GitHub.
- Icons from game-icons.net (CC BY 3.0): keep the credit (sidebar + README).
- Pages workflow uses actions on deprecated Node 20 (still works).

## Current state (2026-12-02)
- Branch `claude/map-grid-alignment`; `main` and Pages are at "Walls and closed doors block token movement".
- Local, **unpushed** commits (on the artifact only): conditions popup on players screen, initiative tracker,
  Party member setting + Duplicate fix, skip hidden in initiative + larger number boxes, ??? until discovered,
  forget discoveries on new combat + new round resets all trails, this summary.

## Backlog / ideas raised
- Remote players (phase 2): PeerJS room code, players move their own tokens (DM authoritative), local cameras.
- Smooth (non-stepped) vision circle edge; lighting/darkness; HP was declined for now.
- Artifact: optional `downloads` capability for Save file.
