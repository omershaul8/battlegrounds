# Battlegrounds

A browser tool for illustrating D&D combat scenarios on your own battle maps.

**Campaigns.** The site opens on a welcome screen: **sign in with Google** to keep your campaigns in a "Battlegrounds" folder in your own Google Drive (saved automatically every few seconds while you play, and available on any device; the site can only see the files it made), or continue without signing in to keep them in this browser only. Keep several **campaigns**, each with its own scenarios (one map each), a shared **party** that is added to every new scenario, and a "continue where you left off" button for the last scenario you played. A campaign kept in the browser can be uploaded to Drive later. Earlier autosaves become a campaign called "My campaign". Setting up Google sign-in for the site (owner only, once): [docs/google-setup.md](docs/google-setup.md).

1. **Map & grid** – upload a map image and align a 5 ft grid to it (zoom, pan, drag the grid, or calibrate from two points).
2. **Combat** – place tokens (side, size category, creature shape or picture), mark status conditions (the 15 5e conditions with exhaustion levels, common extras, or your own), measure distances with an optional per-turn diagonal limit, drop spell areas (circle, cone, line, cube) with optional effects (damage with type, difficult terrain or a speed reduction, each with a duration in rounds or minutes counted on the caster's turn, a reminder to roll damage when a creature starts its turn inside), show movement trails, give tokens a speed and see the active creature's movement range (walls, heights, climbing, difficult terrain and other creatures included: allies can be passed at double cost, enemies block unless two sizes apart, 2014 or 2024 rules), paint elevation (ledges and pits) and give tokens a height above the ground (flying), measure square to square or token to token including height with wall cover (half, ¾, total; DMG grid method), light the scene (ambient bright/dim/dark, torches, lanterns and light spells with their official ranges, painted light and magical darkness; darkvision, blindsight and Devil's Sight decide what the party sees), draw walls and doors of any height (low walls can be seen, climbed or flown over), run initiative (type players' rolls, roll for monsters, next turn with round counting, trail resets and condition durations), and roll dice from a quick-roll popover (click a die to roll it, Shift-click to build a pool like 2d6 + 1d4, modifier, advantage/disadvantage, notation like `4d6kh3`, roll history; in split screen a roll can be shown on the players screen). Undo/redo, autosave in the browser, and save/open scenario files. The sidebar holds what you use in play (players screen status, initiative, the selected token in folding groups, the token list, adding tokens; drag its edge to resize it); rules, lighting, elevation, players-screen and file settings are in the Settings drawer (⚙ or S). In split screen, players see a loading screen (with a random, mostly useless tip) until you press **Show the map** in the sidebar, and again whenever they lose the DM screen. Settings › File can also save just some tokens (e.g. the party, with speed, senses, light and the rest) to a token file and load them into another scenario.

Elevation rules: the books have no official 3D distance rule, so heights use the common ruling of extending the grid rule upward (5-5-5: the longest leg; 5-10-5: steps that also change height count as diagonals). A creature is treated as a cube as tall as it is wide. Climbing on foot (up or down painted ground, over low walls) costs 1 extra foot per foot as in the PHB (can be turned off); flying doesn't, and a per-token climb speed removes the extra cost. Token heights can be shown as absolute or as height above the ground.

On a campaign's page, pick how you're playing:

- **One screen** – everyone looks at the same screen.
- **Split screen** – you get a DM screen, and a second window (on a TV or second monitor) shows the players only what you reveal: hide tokens and spell areas, show players a different name for a creature, keep conditions secret, paint fog of war (by hand with a brush, or automatically from what the party's tokens can see, with walls and doors you draw blocking sight), choose whether your measurements and movement trails are shared, and decide whether the players screen follows your view.
- **Remote players** – players join from their own phones, tablets or computers with a room code or link (`#join/CODE`), type their name and see the same players view as split screen, live. Each player can pan and zoom (pinch on phones) or press **Follow DM**; the DM can send **Everyone look here**. The DM gives each player a token (in the player list); players drag their own token and it moves at once with the usual movement rules (walls, doors, other creatures, diagonal limit). In combat they can move only on their own turn, but always see their own movement range (fainter when it isn't their turn). The DM can pause all player movement with one switch. The DM's browser hosts the game: players link directly to it (WebRTC), and Firebase (free plan) is only the meeting point, plus a relay for networks that block direct links (those players see a small "Connected via relay" note). Setup: [docs/firebase-setup.md](docs/firebase-setup.md).

Everything runs in the browser; there is no server (signed-in campaigns go straight from the browser to the DM's own Google Drive). In split screen the two windows talk directly inside the same browser; remote players link directly to the DM's browser.

## Development

```sh
npm install
npm run dev     # local dev server
npm test        # unit tests
npm run build   # production build in dist/
```

## Credits

Creature, object and condition icons are from [game-icons.net](https://game-icons.net) by Lorc, Delapouite and contributors, licensed [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/). The selected icons are stored in `src/lib/tokenIcons.ts` and `src/lib/conditionIcons.ts`.
