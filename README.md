# Battlegrounds

A browser tool for illustrating D&D combat scenarios on your own battle maps.

1. **Map & grid** – upload a map image and align a 5 ft grid to it (zoom, pan, drag the grid, or calibrate from two points).
2. **Combat** – place tokens (color, size, creature shape or picture), mark status conditions (the 15 5e conditions with exhaustion levels, common extras, or your own), measure distances with an optional per-turn diagonal limit, drop spell areas (circle, cone, line, cube), show movement trails, and roll dice (notation like `2d6+3` or `4d6kh3`, advantage/disadvantage, roll history). Undo/redo, autosave in the browser, and save/open scenario files.

Everything runs in the browser; there is no server.

## Development

```sh
npm install
npm run dev     # local dev server
npm test        # unit tests
npm run build   # production build in dist/
```

## Credits

Creature, object and condition icons are from [game-icons.net](https://game-icons.net) by Lorc, Delapouite and contributors, licensed [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/). The selected icons are stored in `src/lib/tokenIcons.ts` and `src/lib/conditionIcons.ts`.
