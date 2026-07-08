# 3↑ Threesup

A browser-based prototype of **Threesup** — a PvP card gambling game. Pure client-side
(no server), written in TypeScript, playable against simulated rivals with **play money only**.

## The game

- The deck is cards **1–100**, exactly one of each. 2–5 players.
- Everyone holds 3 cards, which sort themselves into **LOW / MID / HIGH**.
- Each round every player antes the stake `$S`. The house rolls a **prize** from a
  lognormal-shaped distribution with **median = total staked** and **minimum = $S** —
  some pots are trash, some are jackpots.
- Each player plays one card **face-down**. Which slot it came from stays secret while
  players commit, so there is no advantage to playing first or last.
- Cards flip, revealing each card **and** its slot (LOW, MID or HIGH). That announcement
  is the core information leak: play 50 as your MID and the table knows your remaining
  high is above 50. **Highest card takes the whole prize.** Played cards shuffle back
  into the deck and everyone draws back up to 3. Repeat until someone can't cover the ante.

### Intel overlays

Both toggle on/off from the top bar and stay rendered on the table itself:

- **💡 Hint** — each rival's seat shows Monte-Carlo distribution strips for their
  LOW/MID/HIGH cards, derived only from their public announcements (constraint
  tracking compounds across rounds). The slot they're currently playing face-down is
  highlighted, and your own cards get win-chance chips ("H 31%" = beats everyone if
  they all play their HIGH).
- **🔍 Leak** — the same engine pointed at *you*: blue strips under your cards show
  what the table can legitimately deduce about them, with your actual value marked.

## Development

```bash
npm install
npm run dev      # dev server on http://localhost:5173
npm test         # engine unit tests (vitest)
npm run build    # typecheck + production build into dist/
```

## Deploying to GitHub Pages

The repo ships with a workflow ([.github/workflows/deploy.yml](.github/workflows/deploy.yml))
that tests, builds, and publishes on every push to `main`:

1. Push this repository to GitHub.
2. In the repo settings, set **Settings → Pages → Source** to **GitHub Actions**.
3. Push to `main` (or run the workflow manually). The game deploys to
   `https://<user>.github.io/<repo>/`.

The Vite config uses a relative `base`, so the build works at any path — no
configuration needed for project pages.

## Project layout

```
src/
  engine/          pure, seedable rules engine (unit-tested)
    game.ts        deck, antes, plays, reveal, redraw
    rng.ts         seedable RNG + house prize distribution
    ai.ts          rival decision-making + personalities
    knowledge.ts   public-info constraint tracking + Monte-Carlo sampling
  ui/              DOM rendering, animation, sound
    table.ts       round choreography / game loop
    intel.ts       inline Hint & Leak overlay widgets
    setup.ts       table configuration screen
```

*Prototype — play money only, no real gambling.*
