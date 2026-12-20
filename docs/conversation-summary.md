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
- Every commit message includes a line `Version 1.N` (N = commit count after that commit).
- A Stop hook nags about unpushed commits; the user's instruction wins, so reply that commits are held.
- For bigger features the user likes **plan mode first**, with choices offered as options (AskUserQuestion),
  sometimes with a visual mockup (e.g. the condition-display options). Small fixes: just do them.
- The user has no paid GitHub plan; the repo was made public so Pages works.
- Write user-facing replies plainly: what changed, how to use it, what was tested, what wasn't.

## Product

A browser tool (Vite + React 18 + TypeScript, no backend) for illustrating D&D 5e combat on uploaded maps.
**Version** shown next to the title ("Battlegrounds v1.N", also on the players waiting screen): N = number of
commits, worked out at build time in `vite.config.ts` (+1 when building uncommitted changes, so the artifact preview
matches the commit it becomes); `src/version.ts`. The Pages workflow checks out full history (`fetch-depth: 0`).
Hash routes: `#welcome`, `#campaigns`, `#campaign/<id>`, `#setup` (map & grid), `#combat`, `#players` (players screen);
old `#start` → `#campaigns`.

### Campaigns (v1.50, task #43 step 1) and Google Drive (v1.51, step 2)
- **Flow**: Welcome (`WelcomePage.tsx`: picture background, "Sign in with Google" disabled "Coming next", `#continue-local`;
  localStorage `battlegrounds:welcomed`) → Campaigns (`CampaignsPage.tsx`: cards with cover thumb, scenarios count,
  last played, ▶ Continue / Open, ⋯ Rename / Delete with inline confirm, New campaign card, "Local only" chip) →
  Campaign page (`CampaignPage.tsx`: editable name, Continue card, mode cards "How are you playing?", Scenarios list
  with Play and ⋯ Rename / Duplicate / Use its party for the campaign / Delete, "+ New scenario from a map", "Open a
  scenario file…" (imports without the party), Party list with Load a token file… / Clear). Header crumbs
  Campaigns › campaign › scenario; tabs only in setup/combat; the mode pill links to the campaign page.
- **Model** `src/lib/campaigns.ts` (Campaign {scenarios: ScenarioRef[], party: SavedToken[], lastPlayed}), tests in
  `campaigns.test.ts`. New scenarios get the party via `addParty` (`planTokenLoad`/`applyTokenLoad`).
- **Storage** `src/storage/localStore.ts`: IndexedDB `battlegrounds:campaigns` (index) and `battlegrounds:scn:<id>`
  (scenario with map blob); localStorage `battlegrounds:active` {campaignId, scenarioId}. First load migrates the old
  `battlegrounds:scenario` into "My campaign" (old key kept as a backup). Thumbnails `src/lib/thumb.ts` (webp 320 px).
- `useCampaigns` (list, saved on every change); `useScenario` now has `activeId` and `open(id|null, s?)`, autosave
  writes to the id captured at the time. `StartPage` removed; its cards are `src/components/ModeCards.tsx`.
- **Google sign-in + Drive (v1.51)**: `src/config.ts` (`GOOGLE_CLIENT_ID`, set in v1.52; how it was made:
  `docs/google-setup.md`; `GOOGLE_ORIGINS`), `src/storage/googleAuth.ts` (GIS token client, scopes openid email
  profile `drive.file`; token in sessionStorage `battlegrounds:googleToken` ~1 h, account in localStorage
  `battlegrounds:google`; `signInBlocked()` = no client id, or embedded/other origin like the artifact; dev-only
  `?fakeDrive` = test account + in-memory Drive `fakeDrive.ts` exposed as `window.__fakeDrive` {failNext, expired}),
  `drive.ts` (REST v3 client: find/get/createFolder/patch/trash/write multipart, resumable over 4 MB/download;
  `AuthError` on 401, `DriveError`), `driveSync.ts` (layout `Battlegrounds/<campaign>/campaign.json`,
  `<scenario>.scenario.json` without the map, `<scenario>.map.<ext>`; files found by appProperties bg=root,
  bgCampaign, bgKind, bgScenario; map re-uploaded only when `mapKey` (name:size) changes; recreates files deleted in
  Drive), `cloudQueue.ts` (`CloudQueue`: pending campaigns/scenarios/trash in localStorage `battlegrounds:drivePending`,
  known file versions `battlegrounds:driveVersions`; v1.57: a fixed 10 s beat (`start()`/`stop()`, `periodMs`)
  sends whatever changed; changes never trigger a send (user's wish); `flush()` only for Retry now, sign out, tab hidden /
  pagehide; after a network/5xx/429/403 failure the beat skips until `retryAt` (10 s→2 min); 401 → "reconnect";
  `refreshCampaigns` adds/replaces/drops from Drive unless unsent changes; `freshenScenario` pulls a newer copy before
  opening unless local unsent changes are later; `driveChanges(prev,next,quiet)` decides what to mark).
  `useCloud` hook (user, status, signIn/reconnect/signOut), `useCampaigns` (`listener`, `editQuiet`, `replaceFromCloud`,
  `all`), `useScenario.onSaved`. `Campaign.drive {account, folderId, folderName, fileId}`, `ScenarioRef.drive {jsonId,
  mapId, mapKey}`; campaigns shown = this browser's + the signed-in account's (`visibleTo`). UI: Welcome sign-in button
  (disabled with reason when blocked), `CloudBits.tsx` (`DriveBadge` in the top bar: Saving soon / Saving / ✓ Saved
  to Drive / Offline – Retry now / Signed out of Google · Reconnect / "Saved in this browser" for local campaigns;
  `AccountChip` with Sign out), campaign cards tag Drive / This browser + "Upload to Drive", campaign page note,
  delete = Drive trash. Sign out sends what's left, goes to Welcome. v1.54: new scenario checks the file type and that
  the browser can decode it (`imageSize` in `thumb.ts`) and shows errors instead of failing silently; `saveScenarioById`
  falls back to storing the map as bytes if IndexedDB refuses the Blob; `refreshCampaigns` drops a campaign missing
  from the search only after `isGone(fileId)` confirms (Drive search lags new files). `CloudQueue.set` skips unchanged
  statuses (avoids App re-renders on every autosave). Tests `src/storage/drive.test.ts` (fake Drive),
  e2e scratchpad `e2e-drive.cjs`.
- e2e scripts use a scratchpad `start.cjs` helper (welcome → campaign → mode → map) and read
  `battlegrounds:scn:<active id>`.

### New version notice (v1.68)
The user's browser kept showing an old saved copy of the website (v1.65 while v1.67 was live), so fixes seemed not to
work. `vite.config.ts` emits `dist/version.json` ({version}); `useNewVersion` (`src/hooks/useNewVersion.ts`) fetches it
with `cache: 'no-store'` on open, every 5 min and when the tab comes back; if newer, a bar "New version v1.N is out ·
Reload" (`#new-version`) loads `?v=<N>` (a new address, so the page is fetched fresh). No version.json in dev or the
artifact = no bar. When the user reports something "not fixed", first ask which version the title shows.

### Modes (chosen on the campaign page, changeable from the top-bar pill; stored in localStorage `battlegrounds:mode`)
- **One screen**: everything visible, no player-visibility controls.
- **Split screen**: DM screen + a players window (`#players`, e.g. on a TV) synced with BroadcastChannel.
- **Remote players** (v1.75, task #2 step 1): see "Remote players" below.

### Remote players (v1.75–v1.77)
- Choices: players join with a room code / link (`#join/CODE`, no accounts), step 1 = watch, step 2 = move own tokens
  (**v1.85**: moves are instant, the DM never approves; `src/lib/playerMoves.ts`: `dragTokenTo` = the DM-drag rules
  (CombatCanvas now uses it too), `assignToken`/`assignedToken` (`PlayersSettings.assign` name→token id, by
  `playerKey` = trimmed lower case; one player per token), `moveBlockReason` (not yours / paused
  `PlayersSettings.playersMove === false` / hidden / in combat not your turn → "Wait for your turn."), `nextTurnReach`
  (full speed from where it stands, trail ignored, `faint`); `ownPlayerReach` in playerView trims it for players.
  Messages: DM→one player `{type:'you', tokenId, canMove, note?, reach?}` via `RoomHost.sendTo` (CombatPage
  `youFor` memo, resent when changed or after a reconnect); player→DM `{type:'move', tokenId, x, y, start?}`
  (`RoomHost.onPlayerMessage(fn(m, from))`; start = `store.checkpoint()`; Outbox keeps the start, coalesces later
  squares, paced on the relay). Renderer: `SceneData.ownReach` drawn fainter (`MovementReach.faint`). Players page:
  drag own token (optimistic `dragPos` until the next scene / 1.5 s), doesn't break Follow DM; `.players-note` toast;
  badge "name · token". DM strip: token select per player (`.room-token`), `#players-move` switch. Tests
  `playerMoves.test.ts`, room test for sendTo/onPlayerMessage; e2e scratchpad `e2e-moves.cjs`), own camera + Follow DM. **The DM's browser hosts**: players link directly (WebRTC data channel,
  `src/sync/rtc.ts`, full ICE gathering, Google STUN); **Firebase Realtime Database** (free Spark plan, no card) is only
  the meeting point + a relay for networks that block direct links (`relay/<uid>/toPlayer|toDm`, scene/camera
  throttled to 5/s). Players go offline from Firebase after a direct link (`goOffline`), so connections stay ~1 per DM.
- Code: `src/sync/room.ts` (`RoomHost` = Transport for `usePlayersBroadcast` (new `remote` param), replays standby/map/
  scene to each new peer, `onPlayers`, MAX_PLAYERS 12, `close(ended)`; room removed by `onDisconnect`, re-claimed and
  listener re-attached on reconnect; `RoomGuest` statuses joining/waiting-dm/direct/relay/reconnecting/ended/full/error,
  8 s direct wait then relay, heartbeats on direct, reconnect), `Outbox` (order, coalesces scene/camera, backpressure),
  `wire.ts` (text frames, map in 48 KB base64 chunks, `Decoder`), `roomCode.ts` (8 chars, no look-alikes, `WXYZ-K7QM`,
  `joinLink`), `signalDb.ts` (`SignalDb` interface, `firebaseDb()` anonymous auth with session persistence = one id per
  tab), `fakeDb.ts` (in-memory + `crossTabServer` over BroadcastChannel), `connect.ts` (dev-only `?fakeRoom`,
  `?forceRelay`), `mapPrep.ts` (WebP at the same size if >1 MB and 20% smaller — same size so the grid stays aligned).
  `useRemoteRoom` (code kept in sessionStorage `battlegrounds:roomCode` so a DM reload keeps it; 20 s "can't reach the
  game server"), DM strip `RemoteRoom` in `PlayersPanel.tsx` (code, Copy link, players with direct/via relay, Everyone
  look here = `look` message, End game with confirm, Start a new game). `JoinPage.tsx` (`#join`, name in localStorage
  `battlegrounds:playerName`), `PlayersPage` takes `guest` (statuses → loading screens, Follow DM toggle, pan/pinch
  breaks follow, relay chip `#relay-chip` with explanation, hidden in full screen after 5 s, Leave). `CombatPage`:
  `split` now means split OR remote (fog tool, hidden marks…). Tests `src/sync/room.test.ts`; e2e scratchpad
  `e2e-remote.cjs` (real WebRTC between tabs with `?fakeRoom`).
- Firebase project `battlegrounds-517410` (same Google Cloud project as the OAuth client, number 107231088083), database
  europe-west1, config in `src/config.ts` `FIREBASE`. Rules in `database.rules.json` (user pastes them in the console).
  Guide `docs/firebase-setup.md` (menus: Security › Authentication, Databases & Storage › Realtime Database; the
  user did the setup on a phone).
- **Hosting (v1.77)**: Firebase Hosting site `battlegrounds-vtt` → https://battlegrounds-vtt.web.app (`firebase.json`,
  `.firebaserc`); the Pages workflow has a `firebase` job (FirebaseExtended/action-hosting-deploy, secret
  `FIREBASE_SERVICE_ACCOUNT` from a `github-deploy` service account with Firebase Hosting Admin, Cloud Run Viewer, API
  Keys Viewer; skipped with a warning without the secret). Pages keeps running until the user confirms the new site;
  then turn Pages off, maybe make the repo private. New address added to `GOOGLE_ORIGINS`; the user adds it to Firebase
  authorized domains and the OAuth client's JavaScript origins. Browser-only campaigns don't carry over to a new
  address (Drive ones do). The user doesn't want "omershaul8" in the site address.

### Map & grid (page 1)
Upload PNG/JPG/WebP (or open a scenario JSON). Map drawing (v1.59, after v1.56's mip copies didn't fix the
user's lag): `drawMap` in `draw.ts` draws pictures over 2048 px in 1024 px **tiles** at detail levels (level n = 1/2ⁿ),
only the tiles on screen, made lazily, LRU of 96; `prepareCanvas` no longer resizes the canvas every frame (uses
`ctx.reset()`). `useViewport.panTo` / wheel zoom are applied once per animation frame. The DM camera is a ref in
`CombatPage` (no page re-render per pan); `usePlayersBroadcast` builds the players scene without the camera and sends
`{type:'camera'}` messages for pans (`cameraMoved()`), full `scene` only when something else changed. Pinch
(ctrl-wheel / Safari gesture events) is caught on the whole document: over the map it zooms at the pointer, elsewhere
about the map centre; the page never zooms. v1.61: the smaller copies tiles are cut from are made in the background
(`createImageBitmap`, the first one from the map file, `registerMapFile`), a "Preparing the map…" note until ready,
`onMapReady`/`useMapReady` redraw; pictures are `img.decode()`d before use. **Performance readout** (`src/lib/perf.ts`,
`PerfOverlay.tsx`): `?perf` in the address (remembered; `?perf=off`) or **Ctrl+Alt+P**: fps, slowest frame, draw times
(map picture, combat frame, map & grid frame, players frame, tile/copy making), renders per second, map size, detail
level, tiles, long tasks, browser and screen. v1.63: root `ErrorScreen.tsx` (error boundary in `main.tsx`) shows the
error text + Reload / Back to campaigns / Turn off the performance readout instead of a white page (the user saw a white
page opening `?perf` on the website; not reproduced locally). v1.64: Ctrl+Alt+P did nothing without `?perf` in the
address (`location.replace` to the same URL with a hash doesn't reload) — now reloads; key listener in capture phase. v1.66: the user still couldn't turn it on, so a checkbox "Show the performance readout"
(`#perf-toggle` in Settings › File › Troubleshooting, `#perf-toggle-setup` at the bottom of the Map & grid controls).
v1.69: the user's readout (after the stale-cache fix) showed 24 fps with ~0.5 ms of our drawing, no long tasks, no
re-renders, small map 1647×806, Chrome ×1.5 — the cost is browser compositing, suspected `backdrop-filter` blur over
the moving canvas (or graphics acceleration off). Added **Reduce visual effects** (`src/lib/lite.ts`, root class
`lite`: no backdrop blur, shadows, animations, transitions; opaque glass; localStorage `battlegrounds:lite`; applied in
`main.tsx`) via `Troubleshooting.tsx` (both checkboxes; ids `lite-toggle`/`perf-toggle`, `setup-` prefix on Map & grid).
Readout adds "map moves (while dragging)/s", "visual effects: full/reduced" and "graphics: <WebGL renderer>" flagging
software rendering (SwiftShader / Basic Render Driver / llvmpipe). Headless Chromium can't reproduce compositor cost.
v1.71: the user's machine (Edge, no graphics card, acceleration setting already on) reports SwiftShader = software
rendering; 24 fps even idle. "Reduce visual effects" became **Light mode** (`src/lib/lite.ts`): automatic when
`softwareRendering()` (`src/lib/gpu.ts`, also `rendererName`, `browserName` incl. Edge) unless the DM chose
(localStorage `battlegrounds:lite` = '1' / 'off'); CSS `lite` class + map canvases at 1 canvas px per CSS px
(`canvasRatio()`) + `getContext('2d', {willReadFrequently: true})` (`ctxOptions()`, CPU canvas instead of SwiftShader
GL) for map canvas, tiles and copies; toggling reloads. Readout: "light mode: on (automatic …)/(your choice)". Note:
the readout's own rAF loop keeps frames running, so its idle fps shows the browser's max on that machine.
Later finding: in the SAME Edge window, the Claude preview tab runs at 60 fps with "Intel(R) Graphics Direct3D11"
while the github.io tab runs at 24 fps with SwiftShader (also in InPrivate; edge://gpu all hardware accelerated; no
Enhanced security; Startup boost off made no difference). v1.73 adds two diagnostic pages on Pages: `public/gputest.html`
(bare canvas animation + fps + WebGL renderer, no app code) and the one-file build `battlegrounds-artifact.html` (the
workflow now also runs `node scripts/build-artifact.mjs`), to tell "github.io treated differently by Edge" from "the
multi-file build". Align a 5 ft grid: square size, offset, drag grid, two-point
calibration (inline form, no `prompt()`), colour/opacity. Grid stored in image pixels; tokens etc. in grid cells.

### Combat (page 2)
- **Tokens**: name, side colour (Party blue `#2f6fed`, Ally, Enemy, Neutral, Summon, Object) + Side select, size category,
  label, picture, or one of 83 creature/object silhouettes (groups Humanoids, Beasts, Mythical, Monsters, Objects;
  searchable picker). Auto names "Goblin 1/2" with number badges when there are two or more. Duplicate keeps
  all settings. **Party member** checkbox (explicit `party` flag; older tokens fall back to Party colour).
- **Movement**: drag with snapping; trails with feet moved; 5/5/5 or 5/10/5 diagonals; **diagonal limit per turn**
  (default 1; extra diagonals become L-shaped detours); "New round: clear all trails".
- **Measure** (R), **Areas** (A): circle/cone/line/cube, half-square origins, ≥½-covered squares, creatures inside.
- **Area effects** (area card, `AreaEffectsEditor.tsx`; logic `src/lib/areaEffects.ts`): optional name; **damage**
  (dice + one of 13 damage types) and **movement limit** (difficult terrain = steps into it cost double, automatic on
  trails/ruler via `TrailPoint.difficult`; or a speed-reduction note), each with its own duration (Until removed /
  rounds / minutes; 1 min = 10 rounds of 6 s, `DurationInput.tsx`). **Caster** + count down at **start (default) or
  end** of the caster's turn (no caster: start/end of each round), ticked in `nextTurn` via `tickAreas`. Expired
  effects drop; an area with no effects left is removed (Undo restores). Map: hatch for difficult terrain and a label
  box listing each active effect with time left (one line at small zoom). Turn-start reminder banner with **Roll**
  (dice tray `request` prop) when a creature starts its turn in a damaging area; Roll damage in the card; token card
  "In: …". Players get effects but not `caster`; labels hidden while the area's origin is fogged.
- **Speed and movement range**: token card "Speed (ft per turn)" (`Token.speed`). During combat the active creature
  with a speed shows a green dashed range of every square it can still reach (speed − feet moved this turn), plus a
  "moved / speed ft" tag. Dijkstra in `src/lib/reach.ts` (`reachableCells`, binary heap) uses the same costs as
  dragging: diagonal rule + per-turn limit (and 5-10-5 parity), walls/doors (`stepRule`, low walls climbed or flown
  over), ground heights + climbing cost, difficult terrain, map bounds, other creatures (below).
  Speed-reduction notes of areas it stands in apply (`applySpeedNote`: "halved", "−10 ft", "0"). Players see it
  (only over seen squares, only if the creature is visible; toggle "Show the movement range on each turn",
  `PlayersSettings.showReach`).
- **Other creatures as obstacles** (`src/lib/creatures.ts`, `creatureRule` / `creatureRuleFor`, composed with walls via
  `combineSteps` / `combineDifficult`; used by token drag in `CombatCanvas` and by `reachableCells`): token **Side**
  (`Token.side`: party/ally/enemy/neutral/summon/object; absent = from palette colour, custom colour = neutral; the
  colour swatches set it) and **Size category** (`Token.creatureSize` Tiny…Gargantuan; Tiny/Small/Medium = 1 square;
  absent = from squares). Teams: party+ally+summon vs enemy; neutral hostile to no one. Settings under Measuring:
  "Other creatures block movement" (`Scenario.creaturesBlock`, absent = on), **2014 | 2024 rules**
  (`creatureRules`, absent = 2014), "Creatures can end a move in another creature's space" (`endInOccupied`, absent =
  no: the drag goes back along the trail to the last free square, `trimToEndable`; the range doesn't offer occupied
  squares). 2014: pass non-hostile, or hostile 2+ sizes apart; every creature space difficult. 2024: pass ally (same
  team or same side), Tiny, Incapacitated, or 2+ sizes apart; difficult unless Tiny or ally. Extras: downed (dead,
  unconscious, paralyzed, petrified, stunned, incapacitated) never block; dead ones can be stood on; "Can move through
  larger creatures" (`Token.nimble`); objects always block; creatures only count when heights overlap (flyers pass
  over). Players' range is computed with only the creatures they can see (`MovementReach.playerCells`, stripped in
  `toPlayerScene`; `tokensPlayersSee`). Tests in `creatures.test.ts`.
- **Conditions**: 15 standard 5e + exhaustion levels 1–6 + extras (Concentrating, Bloodied, Dead, Hidden, Blessed,
  Hasted, Burning) + custom; icon badges on the rim, popup with names on hover/select; optional **rounds**
  duration ("Poisoned · 2 rds") that counts down at the start of that creature's turns.
- **Dice** (D, v1.48 quick-roll popover, chosen from 4 mockups; `DiceTray.tsx`, `DieIcon.tsx`): glass popover under the
  toolbar's `#dice-button` (measured, arrow; fixed to the bottom on phones). Die grid d4 d6 d8 d10 / d12 [wide d20] d%
  (SVG polyhedra). Click = roll that die now (+ Mod, Dis/Normal/Adv for d20); **Shift-click, right-click or hold** adds
  to a **pool** (count badges; once a pool exists every click adds); pool chips `2d6 − ✕` (remove one / that kind),
  "Roll 2d6 + 1d4 + 5", Clear. Helpers in `dice.ts`: `addToPool`, `removeDie`, `poolSize`, `poolFormula`. Result: total
  big, die chips (dropped struck), nat 20 green / nat 1 red. Formula input (`parseDice`, e.g. `4d6kh3`), Earlier rolls
  (fold-out, last 30 in localStorage, ↻), area-damage `request` (with `tokenId`). Crypto RNG.
- **Shared rolls** (split): result button **Show players** and footer switch **Share all rolls** (`shareAllRolls`, off
  by default). `CombatPage.sharedRolls` (last 3, pruned after `ROLL_SHOW_MS` = 8 s) → `usePlayersBroadcast(…, rolls)` →
  `toPlayerScene` ui `rolls` → `PlayerScene.rolls` (`toPlayerRoll`: who = name players know, "DM" for hidden tokens
  or no token; dice + mod + natural). Only while Ready. Players screen `RollCards.tsx`: bottom-right glass cards, up to
  3, fade after 8 s.
- **Undo/redo** covers tokens, templates, fog, walls, combat. Autosave to IndexedDB (`keyval-store` /
  `battlegrounds:scenario`), flushed on pagehide/hashchange. Save file / Copy JSON / Open file.
- **Initiative**: Start combat (adds everyone, forgets "discovered"), type players' rolls, Roll for monsters
  (d20+bonus for non-party without a value), sort (value, then bonus, then manual ▲▼), Next turn (button,
  toolbar badge "Round N · Name", key N) selects + pans to the active creature with a gold double ring, resets
  its trail and ticks its timed conditions; wrapping to a new round resets **all** trails and counts rounds;
  Prev; End combat. In split mode, creatures hidden from players keep their place but are **skipped**.

### Sidebar and Settings (v1.41, task #28)
- **Theme "Midnight glass"** (chosen from 4 mockups): `:root` variables in `styles.css` (bg `#070b14`, surface `#0c1322`,
  accent teal `#2dd4bf` with dark text `--accent-fg`, gold `#facc15`, translucent `--glass` + `--blur` on floating
  panels). Token side colours and the canvas drawing are unchanged. Button states (v1.42): main actions
  (`button.primary`) solid teal, hover lighter teal; selected options (`button.active`, toolbar tools, token list,
  top tabs) translucent teal `--accent-sel*` with outline and light teal text, and they keep it on hover (the
  generic `button:hover` used to override it, hiding the selection); pressed buttons shift 1 px.
- **Sidebar = play-time only** (`CombatSidebar.tsx`): players strip (split: connection, Open, "Follow me" + Show this
  view / Whole map; `PlayersStrip`), initiative (in combat on top; otherwise just Start combat), selected card, Tokens list
  (+ "New round: clear all trails" in its header), Areas (folded group), Add token (folded once tokens exist).
- **Token card**: header (glyph, name, side pill, Duplicate ⧉, Delete 🗑) + folding groups (`Group.tsx`, body stays
  mounted, `foldState` per group name in sidebar state, in memory): Basics (open by default), Movement, Vision &
  light, Conditions (n), Players screen (split). Each folded group shows a one-line summary.
- **Settings drawer** (`SettingsDrawer.tsx`, toolbar "⚙ Settings" or key **S**, Esc/✕ closes; slides over the map's
  right side, toolbar and dice tray move left of it): tabs Rules (measuring + creatures), Lighting, Elevation, Players
  (split: share toggles + fog of war + TV help; `PlayersSettings`), File (name, save/copy/open, credit). Tab kept
  while the page is open. All control ids are unchanged.
- **Token files** (v1.43, task #37; `src/lib/tokenIO.ts`, `TokenFileSection.tsx` in Settings › File): checkbox list
  (Party ticked by default; Party / All / None), Save tokens (`<name>.tokens.json`, `{app, kind:'tokens', version:1,
  tokens}`), Copy tokens JSON, Load tokens…. Saved: abilities and looks (`toSaved`, KEEP list) — not position, trail,
  height, conditions, `discovered`. Load: `planTokenLoad` matches names (trimmed, any case); clashes need an inline
  confirm ("Update and add" / Cancel); updates keep id, place, trail, height, conditions; new tokens placed near the view
  centre with `freeSpotNear`; one undo step. Scenario and token files reject each other with a clear message.
  `src/lib/download.ts` (`downloadText`, `safeName`) shared with Save file.
- **Players loading screen** (v1.45, task #31): `LoadingScreen.tsx` (picture `src/assets/loading.webp`, a normal asset on Pages;
  `scripts/build-artifact.mjs` embeds image assets as data URLs so the artifact stays one file; slow zoom; title + status + dots; tip band rotating every 20 s
  from 32 tips (20 silly/pointless + 12 D&D in-jokes, v1.46) in `src/lib/tips.ts`, `nextTip` never repeats). Shown on `#players` while waiting, in **standby**, or
  when the DM screen is lost (the last picture is no longer kept). DM sidebar strip: toggle `#players-ready`
  ("Players see the loading screen · Show the map" / "Players see the map · Show loading screen"), state
  `playersReady` in `CombatPage` — starts off, resets when the map blob changes (another scenario), not saved. While
  off, `usePlayersBroadcast(…, ready)` sends only `{type:'standby'}` (new `SyncMessage`) + heartbeats — no map or scene
  leaves the DM screen; turning on sends map + scene. Discovery and light "entered" only count while ready.
- **Resizable sidebar**: drag handle `.panel-resize` (260–560 px, default 340), saved in localStorage
  `battlegrounds:sidebarWidth`; hidden on phones. `.panel` is `position: relative` so `.sr` labels don't make the page
  scroll.
- Browser checks: scratchpad `ui-shim.cjs` (init script auto-opens folded groups and presses `#players-ready`;
  `openTab` / `closeSettings` for drawer controls) used by the older e2e scripts.

### Elevation
- **Height tool** (E, all modes): paint ground height per square (`Scenario.elevation`, "x,y" → ft, negative = pit),
  brush 1/3/5/9 (`[` `]`), Shift-drag rectangle, Alt = ground, Ctrl-click picks; tint (warm high, cool pits),
  outlines and a label on each region's top-left square; "Show painted elevation" toggle (DM sidebar and players panel).
- **Token elevation** = feet above the ground (`Token.elevation`); absolute = highest ground under the footprint +
  elevation. Token card −5/+5 field, PageUp/PageDown; changes are added to the trail (count as movement). Badge
  "↑30 ft" on the token's lower-left rim (sky blue when flying). **Token heights: Absolute | Above ground** toggle
  (`Scenario.elevationMode`, absent = absolute; only in the sidebar Elevation section) controls the badge and the
  token card field (also sent to players).
  **Climb speed** checkbox per token (`climbSpeed`) waives climbing cost.
- **3D movement**: trail points carry `z`, `climb` (ground height walked up/down) and `over` (low wall). The grid rule
  is extended to height (no official rule; common ruling): 5-5-5 = longest leg, 5-10-5 = multi-axis steps count as
  diagonals. **Climbing on foot costs extra** (PHB: +1 ft per ft; `climb + 2×over`, rounded up to 5 ft): setting
  "Climbing costs extra movement" (`climbCost`, absent = on; `false` = off). Flying (token elevation > 0) never
  climbs. Example: walking onto a 10 ft ledge = 5 + 5 (3D) + 10 climbing. Diagonal limit stays horizontal only.
- **Flyers keep their absolute height** while moving (`tokenZAt`: max(ground, start z); `keepAbsoluteHeight`
  recomputes `elevation` after the move): crossing lower ledges/pits costs nothing extra; ground higher than the
  flyer lifts it (3D movement, no climbing) and it then stands there. Walkers follow the ground. Used by dragging,
  `stepRule` (walls, `zAt` param) and the movement range. The Absolute/Above ground toggle is display-only.
- **Walls with height** (`Wall.height`, absent = full): toolbar Height Full/3/5/10/15/20/custom, "Set height" mode;
  low walls drawn dashed with a tag. Base = higher ground of the two squares (parapets sit on ledges). Sight: eyes at
  creature top (size×5 ft), squares looked at 5 ft above their ground; low walls block only below their top.
  Movement: fly over if at/above the top, climb over if the top is ≤ 5 ft above the feet (extra = 2×height, rounded
  up to 5 ft), else blocked. Walls tool and movement blocking now work in **all modes**; doors toggle in all modes.
- **Measure tool**: Squares (walks the ground heights; label "15 ft (↑10 ft)") or **Tokens** (drag token → token:
  nearest squares and 5 ft vertical layers, e.g. hovering just above = 5 ft; height difference; "straight line N ft"
  (true Euclidean) when the gap spans two or more axes; **cover** from walls by
  the DMG corner method, low wall hiding only the lower half = half cover). Cover is DM-only (stripped in
  `toPlayerScene`); token measures are shared only if players can see both tokens. Players get elevation only for
  revealed/explored squares.
- Code: `src/lib/elevation.ts`, `src/lib/cover.ts`, `walls.ts` (`crossingT`, `wallTopAt`, `stepRule`),
  `distance.ts` (`moveCostFt`, `pathDistanceFt` options, `climbOverFt`), `scenario.ts` (`moveToken` zAt,
  `setTokenElevation`, `tokenZAt`); tests in `elevation.test.ts` and `players.test.ts`.

### Lighting (`src/lib/lighting.ts`, `vision.ts` `visibility`)
- **Ambient light** Bright (default) / Dim / Dark (`Scenario.ambientLight`), sidebar "Lighting" section, plus
  "Show lighting on my screen" (DM tint: dim light, dark navy, magical darkness near-black with a purple edge).
- **Light tool** (L): *Place light* with a preset picker grouped Equipment / Spells / Scenery (official ranges:
  candle 5+5, torch 20+20, lamp 15+30, hooded lantern 30+30 or lowered dim 5, bullseye lantern 60 ft cone + 60,
  Light / Continual Flame 20+20, Produce Flame / Flame Blade 10+10, Dancing Lights / Faerie Fire dim 10, Moonbeam
  dim 5, Daylight 60+60; scenery campfire 20+20, brazier 10+10, crystals dim 10 = DM's choice) or Custom; drag to
  move, cones aimed by dragging (15° steps). *Paint* Bright / Dim / Dark / Magical darkness / Clear (brush, Shift
  rectangle, Alt clears) into `Scenario.lightAreas`. Map lights `Scenario.lights` (MapLight: preset, bright, dim,
  on, name, angle); selected-light card (`LightCard.tsx`): name, Lit toggle, preset/custom ranges, direction, Delete.
- **Token card**: "Carries a light" (same catalog, `Token.light`) and Senses: darkvision, blindsight, Devil's Sight /
  Truesight (`Token.senses.magicSight`).
- `lightLevels`: painted else ambient, raised by lights (circle from the light / the token's edge, cone for bullseye,
  walls block via `clearLine`), magical darkness never lit; null when no lighting is set up (= old behaviour).
  `visibility`: clear = bright, dim within darkvision, anything within blindsight / magic sight; dim = dim without
  darkvision or darkness within darkvision; unseen = darkness / magical darkness otherwise. Players get the result
  only: fog from `visible`, `PlayerScene.dimCells` drawn with a light veil. Light areas and senses never sent.
- **Light sources on the players screen** (`PlayerScene.lights`, names stripped): a lit light is shown when a party
  vision token has a clear line to it within its sight range, even across darkness (`lightsInSight`); an unlit one
  only on a seen square. Its warm **glow** is drawn only once a party member has stood in its light
  (`MapLight.entered`, set by `lightsEnteredBy` while a players screen is connected; "Hide glow again" on the light
  card). Carried lights always glow around visible tokens.
- **Dark squares aren't remembered**: explored squares whose light level is dark / magical darkness show as unknown
  (black) on the players screen once no one sees them (`effectiveFog(fog, visible, levels)`); they stay in
  `fog.explored`, so they show as explored again if lit later. Lit explored squares keep the grey veil.
- **Has vision** = whose eyes reveal the fog (the party); its range is a hard cap on top of light (use Unlimited with
  lighting). Senses only matter on vision tokens; carried lights light squares on any token.

### Split screen specifics
- DM is the source of truth; the players window never reads IndexedDB and only draws the `PlayerScene` sent by
  `toPlayerScene` (`src/lib/playerView.ts`), which strips DM-only data.
- Hide tokens/areas, "Name players see", secret conditions, share ruler/trails toggles, camera follows DM or a
  pinned view, conditions popup mirrored for the DM's hovered/selected token.
- **Fog of war**: brush (1/3/5/9, `[` `]`), Shift-drag rectangle, Alt to cover, reveal/cover all.
- **Token vision**: per-token "Has vision" + range (unlimited/30/60/90/120 ft, round, measured from the token
  edge); **Walls tool** (W: wall/door/set height/erase); click doors with Move to open/close; explored areas dimmed;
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
- `src/hooks/` – `useScenario` (state, autosave, undo), `useCampaigns`, `useCloud`, `useViewport`, `usePlayersBroadcast`.
- `src/storage/` – `localStore` (campaigns in IndexedDB), `googleAuth`, `drive`, `driveSync`, `cloudQueue`, `fakeDrive`.
- `src/sync/` – `transport.ts` interface, `localChannel.ts` (BroadcastChannel). Remote play should add a transport.
- `src/pages/` – `WelcomePage`, `CampaignsPage`, `CampaignPage`, `SetupPage`, `CombatPage` (wiring, shortcuts, vision/explored, discovery),
  `PlayersPage`. `src/main.tsx` renders `PlayersPage` for `#players`, otherwise `App`.
- `src/components/combat/` – `CombatCanvas` (interaction), `CombatSidebar`, `ToolBar`, `IconPicker`,
  `ConditionEditor`, `DiceTray`, `PlayersPanel`, `InitiativePanel`; `src/components/TurnStrip.tsx`.
- `scripts/build-artifact.mjs` – inlines the build into one HTML page for the artifact.
- `.github/workflows/pages.yml` – test, build, deploy on push to `main`.

## Testing approach
- `npm test` (Vitest, ~170 tests). Browser checks were ad-hoc Playwright scripts in the session scratchpad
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

## Current state (2026-12-20)
- Pushed through v1.93: v1.75 remote players step 1, v1.76 Firebase config + unreachable-server message, v1.77 Firebase
  Hosting (battlegrounds-vtt.web.app), v1.79 explicit canvas clear in `prepareCanvas` (iPhone Safari kept old frames,
  sheet #52 Done — confirmed by the user), v1.81 players-screen **Fit** button (`#players-fit`, `fitN` prop → `fitView`
  with 0 padding, turns off Follow DM; remote always, split TV when the DM isn't sharing; controls wrap; Full screen
  hidden where `requestFullscreen` is missing, i.e. iPhone; sheet #53), v1.82 join page code placeholder "Code from
  your DM" instead of an example code (sheet #54), v1.84 plan revision, v1.85 remote step 2 (players move their own
  token), v1.86 summary, v1.87/v1.88 browser tab title from the mode (App.tsx effect: "Battlegrounds – DM" in split
  screen / remote players, "Battlegrounds" on one screen; players "Battlegrounds – Players", join page "Battlegrounds –
  Join a game"; sheet #55), v1.89 summary, **v1.90** (sheet #56–#58): fixed room code per campaign
  (`Campaign.roomCode`; `useRemoteRoom(enabled, code, onCode)`, `RoomHost(..., fixed=true)` throws RoomError 'taken'
  "already open in another window"; **New code** `#room-new-code` + confirm ends the old room via `close(true)`;
  a closing host removes the room only if `createdAt` still equals its own `claimedAt`; fake `roomDb()` now one client
  per tab), **pings** (`src/components/PingLayer.tsx`: `holdToPing` 550 ms / 8 px, `PingLayer` DOM pulses with name,
  3 s; DM: Move tool only, gold, `onPing` on CombatCanvas only when split/remote; players: token colour, own id kept
  so no duplicate; message `{type:'ping', id, x, y, by?, color?}` relayed by the DM to all; `usePlayersBroadcast`
  returns `send`), **player dice** (players page `#dice-button` → `DiceTray player split`: private by default, "Show
  everyone" button/switch → `{type:'roll', roll}` → DM `sharedRolls` with `by` (player name; tokenId only if their
  own) → all players + DM `RollCards`; player history key `battlegrounds:dice-history:player`) and **Roll initiative**
  (`you.initiative {bonus}` while their entry is empty; `rollInitiative`/`playerInitiative` in initiative.ts; never
  overwrites a value). Turn strip moved below the remote player's buttons (`.with-controls`). v1.91 summary, v1.92
  Roll initiative button centred with auto margins (the global `button:active` translateY replaced its translateX(-50%)
  and it jumped sideways; sheet #59) — don't centre buttons with transform. v1.93 this summary.
  **v1.94** (sheet #29, #60, #61): **join/leave notices** (`RoomHost.onPlayerEvent` joined/left/lost/back (back = within
  `BACK_MS` 2 min), `RoomNotices.tsx` bottom-left of the DM map, 5 s, max 3; "give them a token" hint), **Remove player**
  (`RoomHost.remove(uid)` sends `{type:'removed'}`, deletes `signal/<uid>`; guest status `removed`, loading screen with
  `#join-again` → join form; can rejoin; × + inline confirm in the DM strip), **private views** (`src/lib/privateView.ts`:
  `privateViewsOn` = remote + fog vision + `PlayersSettings.privateView !== false`; `tokenSight` per assigned token (eye even
  if vision off, hidden = blind), `viewerFor`, `exploreFogBy` → `FogState.exploredBy[tokenId]` (never sent);
  `toPlayerScene(..., {viewer})`, `tokensPlayersSee(..., viewer)` (own token, allies if `showAllies`, else only while
  seen), `viewerFog`; per-player scenes via `RoomHost.sendScene(uid, msg|null)` (kept for reconnect replay, camera patched;
  shared scene = no-token view so nothing leaks first); CombatPage `sights`/`viewers`/`reachFor`; settings `#players-private`,
  `#players-allies`, `#players-rulers` in Settings › Players, remote only), **players' ruler** (`#players-measure`, `#players-ruler-share`
  localStorage `battlegrounds:shareRuler`, `{type:'ruler'}` coalesced/paced, cleared 5 s after release; DM keeps
  `playerRulers`, draws `SceneData.extraRulers` in the player's colour, sends `PlayerScene.rulers`; `PlayersSettings.playerRulers`
  false → `you.shareRuler:false` and a note `#players-ruler-hidden`; label logic `src/lib/rulerLabel.ts` `squareRuler`
  shared with the DM ruler). Fixes: guest close removes its signal entry only after the bye (Leave showed as "lost");
  a relayed guest reconnects after its database link blinks. Tests `privateView.test.ts`, room tests; e2e scratchpad
  `e2e-privacy.cjs`. Still to check on real phones: touch drag, long-press ping, measuring by touch.
  v1.95 summary. **v1.96** (sheet #62) slow-browser warning: `src/lib/slowCheck.ts` (`measureFps` 3 s of rAF only while
  visible, `slowVerdict` ≤ `SLOW_FPS` 35, `slowMessage`), `SlowWarning.tsx` in App on setup/combat pages, 2 s after
  opening: "This browser draws the map slowly (about N fps[, software graphics]). Panning and pinch may lag." + Details
  (fps, renderer, browser), Don't show again (localStorage `battlegrounds:slowWarning`), ×. Meant to flag the work
  computer's remote browser isolation (the user confirmed pinch and 60 fps are fine on a personal computer).
  **v1.97** (#63) `newScenario` starts with `fog: {enabled, vision}` on (existing scenarios unchanged). **v1.98** (#64)
  players screen: `move` cursor over their own token when they may move it. **v1.99** (#65) players' own token card:
  the DM card is now `src/components/combat/TokenCard.tsx` (props change/edit/setElevation/trackEdit/folds, optional
  onDuplicate/onDelete/onClearTrail/onAddToInitiative/onClose, `player` hides the Players screen group); players page
  `PlayerCard` bottom-left chip `#player-card-chip` ↔ `#player-card` (localStorage `battlegrounds:playerCard`, pending
  edits shown until the DM's copy confirms or 2.5 s); `you.card` = `cardToken(t)` (no hidden/playerName/
  secretConditions/discovered, conditions dropped if secret); player → DM `{type:'token-edit', tokenId, patch|checkpoint}`
  (undefined sent as null), DM applies via `applyPlayerEdit` (`src/lib/playerCard.ts`, whitelist + validation, height
  via `setTokenElevation` only when `moveBlockReason` allows); tests `playerCard.test.ts`; e2e `e2e-card.cjs`.
  v1.100 summary. **v1.101** (#66) a player controls several tokens: `PlayersSettings.assign` = key → id[] (old single
  id still read); `assignedTokens`, `ownsToken`, `mainToken`, `assignToken` (adds; one player per token),
  `unassignToken`, `tokenPlayer` in playerMoves.ts; `moveBlockReason`: in combat a token in the order moves on its
  turn, one not in it on the turn of another of the player's tokens. `you` = `{tokens: OwnToken[], shareRuler?}`
  (OwnToken {id, canMove, note, reach, initiative, card} in transport.ts); player → DM `{type:'select', tokenId}`
  (CombatPage `selectedBy`, `workingToken` for ping/ruler colour). Private view: `eyeTokens` = non-party tokens + the
  selected party token; `viewerFor(s, tokens, eyes, sights)` unions sight/dim/lights/explored; `Viewer.tokenIds`.
  DM strip `PlayerTokens` (chips `.room-chip` + "+ token" select). Players page: `mine`/`picked`/`current`, tapping
  own token selects, `PlayerCard` tabs `.player-card-tabs` (keyed by token), Roll initiative for the selected or first
  token needing one. e2e `e2e-multi.cjs` (and `e2e-moves.cjs` updated for the new `you`).
  v1.102 summary. **v1.103** (#70, crash with 4 remote players): players only counted whole messages as "DM still
  there", so a long map transfer made them reconnect and each reconnect re-sent the map (endless loop); now every
  frame counts (`readPipe(pipe, fn, onFrame)`, both sides). Long messages are cut into 16 KB pieces (`wire.ts`
  `TEXT_PIECE`, frame `tp`); scenes send revealed/explored/dimCells as row runs (`packCells`/`unpackCells`, frame
  flag `p`). Load test scratchpad `e2e-load.cjs` (DM + 4 players, big map). Sheet #70 "In progress" until the user
  confirms. **v1.104** (#68) players' measuring tools: `src/lib/measures.ts` (`PlayerMeasure` = {ruler}|{area}|{range},
  `rangeCells`, `tokenRulerLabel` (also used by the DM ruler), `areaCaught`, `cleanMeasure`, `shownMeasure`);
  message `{type:'measure'}` replaces `ruler`; `PlayerScene.measures` (SharedMeasure {by,color,measure}),
  `SceneData.measures` (ShownMeasure with label/cells; areas and range rings drawn under tokens, labels on top);
  players page Measure → `#players-measure-bar` (`#measure-squares|token|area|range`, `#measure-area-kind`,
  `#measure-area-size`, `measure-range`, "Caught: …" `#measure-caught`), prefs localStorage
  `battlegrounds:measureTool`. e2e `e2e-measure.cjs`.
  v1.105 summary. **v1.106/1.107** (#71): `cellsInTemplate` — a cube counts each direction on its own (≥½ width and ≥½
  height, so a cube from a square's middle includes its corner squares); a cone counts squares ≥¼ covered (15 ft
  cone = 1,3,3 squares; 30 ft = 1,3,3,5,5,7); circles/lines stay ≥½. Range tool without a token shows
  `#measure-range-note`. Players' planned areas/range rings are drawn over the fog, under the tokens.
  v1.108 summary. **v1.109** (#69 step 1, after a game where all 4 home players ended on the relay): `src/sync/netCheck.ts`
  reads each side's ICE candidates (`netFromSdp`: none = direct links off / local = STUN lookup blocked / strict = same
  socket gets different public ports (symmetric NAT; Chrome grouped by foundation, Firefox by raddr:rport) / open);
  `relayReason` → `LinkWhy` (trying, dm-off, player-off, dm-local, player-local, dm-strict, player-strict, both-strict,
  failed, no-reply), `whyText(why, 'dm'|'player')`, `netDetails`. rtc.ts Offer/AnswerSide have `net` and `ice()`;
  `fakeRtc({blocked, delayMs, offerNet, answerNet})`. Host answers write `answer.net` (allowed by the existing rules); a
  DM without WebRTC answers sdp '' so players go to the relay at once. Guest: after `DIRECT_WAIT_MS` it moves to the
  relay but the try continues `BACKGROUND_MS` (60 s); a link that opens later upgrades (`goDirect`: relay closed, relay
  data and signal entry removed, offline); on the relay a new try every `RETRY_MS` (3 min) with `{type:'rtc-offer'}` /
  `{type:'rtc-answer'}` sent over the relay; reasons go to the DM as `{type:'link', why, player, dm}`. Host `tryDirect`
  (per-peer `tries`, grace before dropping a relayed player whose entry vanished while a try runs); `attach` swaps the
  pipe before closing the old one. `relayPipe` holds frames that arrive before a listener. UI: `.room-why` line (a
  `<details>` with the details) in the DM's player list; player relay chip shows the reason (`guest.onWhy`). Dev flag
  `?blockDirect`. e2e scratchpad `e2e-why.cjs`. Next: the user reads the reason after a real game; step 2 = a TURN server
  (Cloudflare with a small Worker, or metered.ca) if networks are the cause.
  v1.110 summary. **v1.111** (#72) the DM strip's Remove player button is an outlined red "Remove" (`small danger
  room-remove`, 28 px) on the name row (chosen from 4 options: round ×, Remove text, icon + Remove, ⋯ menu).
  v1.112 summary. **v1.113** (#73) room password (chosen from mockups: DM lock pop-up B, players asked only when
  needed, link carries only the code): `Campaign.roomPassword` (App → CombatPage `roomPassword`/`onRoomPassword`, local
  fallback without a campaign) → `useRemoteRoom(..., password)` → `RoomHost.setPassword` (set before `open()`).
  `src/sync/roomKey.ts`: `roomKey(code, uid, pw)` = SHA-256 hex, `cleanPassword` (trim, 64). Player writes `key` in its
  signal entry; host `judge` (once per sid|key|pw) → `passed` or writes `denied: 'password'|'wrong'`; players already in
  stay when it changes. Guest statuses `password` / `wrong-password` (`usePassword(pw)` reconnects; owner watcher leaves
  them alone; a repeated wrong one is re-announced). DM UI `RoomPassword` in PlayersPanel (`#room-password` 🔓/🔒 gold,
  tooltip shows it; pop-up `#room-password-pop` input/Save/Remove/Cancel). JoinPage second screen `#join-password-card`
  (`#join-password`, `#join-password-go`, Back), password kept per tab in sessionStorage
  `battlegrounds:roomPassword:<code>`. **Rules**: new `key` and `denied` fields in `database.rules.json` — the user
  pastes them into the console (shown in chat). e2e scratchpad `e2e-pass.cjs`.
- The site is live on Firebase Hosting at the new address (sheet #51 Done). Deploy account
  `github-deploy@battlegrounds-517410.iam.gserviceaccount.com` needs Firebase Hosting Admin + **Firebase Viewer** + Cloud
  Run Viewer + API Keys Viewer (the user ran a gcloud script in Cloud Shell; the sandbox can't touch the user's Google
  Cloud, Chrome or consoles). First real remote join from the user's iPhone worked (via relay). The sandbox can't open
  web.app/Firebase hosts; deploy success is read from the Actions job log.
- Next: Google sign-in on the new address needs `https://battlegrounds-vtt.web.app` in the OAuth client's Authorised
  JavaScript origins (user does it by hand; no API); the user checks step 2 on phones; turn off Pages.
- Lag (#46) / pinch (#47): the user's work computer opens unknown sites (github.io) through the company's remote
  browser isolation (SwiftShader, ~24 fps, shows as "Chrome" in Edge) — not an app bug; on a personal device it should
  be fine. Still "In progress" until tested there.
- The OAuth client ID is in `src/config.ts` (v1.52; project in Testing mode, test users = allow-list for #39). Real
  Google sign-in is verified only by the user on the website (Google is unreachable from the sandbox and sign-in can't
  work in the artifact); fix what the user reports.
- Sheet rows #44–#48 = the bugs/changes after the Drive release (map upload silent failure, vanishing new campaign,
  laggy panning, pinch zoom, 10 s beat).
- **Task list** (not in the repo): Claude Sheet https://claude.ai/artifact/6yNziGKfZ9DWejAN8WYaDZ, sheet "Tasks"
  (#, Task, Status, Area, Priority, Version, GitHub = Not committed / Committed / Uploaded, Notes). Keep it updated:
  add new asks, set Version + GitHub "Committed" on commit and "Uploaded" on push. Open: #2 remote players mode, #29 player privacy, #39 user management (owner approves users), #40 auto save to
  file/cloud; ideas #30, #32, #33, #41 (example scenarios).

## Backlog / ideas raised
- Remote players (phase 2): reuse `standby` / LoadingScreen; PeerJS room code, players move their own tokens (DM authoritative), local cameras.
- Smooth (non-stepped) vision circle edge; HP was declined for now. Lighting follow-ups: light from areas/spells
  cast as areas, colours of light, dim-light Perception reminders.
- Elevation follow-ups not built: spell areas in 3D, terrain itself blocking sight (use walls on cliff edges),
  difficult terrain, falling automation, creatures as cover obstacles.
- Movement range follow-ups: Dash (double), separate fly/climb/swim speeds. Creature follow-ups: squeezing into a
  smaller space, shoving/grapple automation, a warning marker when a creature ends in an occupied space.
- Artifact: optional `downloads` capability for Save file.
