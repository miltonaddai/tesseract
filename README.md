# Tesseract: Lunar Mining

A moon mining sim in 3D (Three.js). The surface is a procedurally cratered 12×12 grid of plots, and each plot holds one ore (regolith, ice, iron, titanium, helium-3, platinum) with its own richness and a finite reserve. Spend sim credits to buy plots and place drills, then watch ore stream out and sell it. Two NPC companies compete with you for land.

Every movement of credits and ore goes through a local **double-entry ledger** (`packages/shared/src/ledger.ts`). Ore deposits and starting credits are minted at genesis, and every later transaction has to balance per asset. The HUD shows a live "Ledger balanced ✓" check. It is fully offline, with no chain, network, or CDN.

## Layout (Yarn workspaces monorepo, TypeScript)
- `apps/server`: **backend**. A JSON API on `http://localhost:3003` that owns the world and ledger, runs drills and NPC companies, and serves the world state.
- `apps/web`: **frontend**. Three.js surface, drills, plot panel, cargo, leaderboard, and ledger feed. It rebuilds the terrain shape from the shared seed.
- `packages/shared`: typed code shared by both apps: world generation, double-entry ledger, plots, drills, depletion, NPC companies, and Vitest tests.

## Requirements
- Node.js 18 or newer
- Yarn 1 (classic). If `yarn` isn't installed, run `npm install -g yarn` or `corepack enable`.

Everything is TypeScript with a strict shared `tsconfig.base.json`. The backend runs through `tsx` (`tsx watch` in dev), the frontend uses Vite, and tests use Vitest.

## Run (Windows / macOS / Linux)
```
yarn install
yarn dev
```
(`yarn run dev` works too.)
This starts the backend and frontend together. Open the URL Vite prints (usually http://localhost:5173).

- `yarn typecheck`: strict TypeScript check of all three workspaces (`tsc --noEmit`)
- `yarn test`: ledger and economy tests (including a 3,000-tick run that checks the ledger stays balanced)
- `yarn build`: production build

## Controls
Drag to orbit, scroll to zoom, and click a plot to select it. Buy it, place a drill, upgrade the drill, and sell your cargo from the panel.

## License

MIT. See [LICENSE](LICENSE).
