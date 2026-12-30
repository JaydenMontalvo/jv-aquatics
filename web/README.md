# JV Aquatics web interface

The browser interface for JV Aquatics: inventory, sales, propagation, imports, insights
and an assistant that suggests changes for the shop owner to approve. It is a single-page
app that talks to the local backend described in [`../docs/api.md`](../docs/api.md).

## Running it

Requires Node 20 or newer.

```sh
npm install
npm run dev:fixtures   # the whole app on sample data, no backend needed
npm run dev            # against the real backend on http://127.0.0.1:8420
```

| Command                | What it does                                                                       |
| ---------------------- | ---------------------------------------------------------------------------------- |
| `npm run dev`          | Dev server on port 5173. Requests to `/api` are proxied to the backend.            |
| `npm run dev:fixtures` | Dev server with an in-browser stand-in for the backend (see below).                |
| `npm run build`        | Type-checks, then builds into `../backend/jvaq/web_dist` for the backend to serve. |
| `npm test`             | Unit tests (Vitest).                                                               |
| `npm run lint`         | ESLint with typescript-eslint and the React hooks rules.                           |
| `npm run format`       | Prettier.                                                                          |

## Fixture mode

`npm run dev:fixtures` sets `VITE_FIXTURES=1`, which swaps the HTTP transport for a mock
server that lives in `src/api/mock/`. It answers every endpoint in the contract, including
the writes: adding a plant, logging or matching a sale, adjusting stock, harvesting a
batch, the two-step import, sending an assistant message and approving a suggestion all
work and show up on the other screens. The data is about five months of trading for a
small shop, generated from a fixed seed and dated relative to today. It lives in memory,
so a reload resets it.

Add `?scenario=` before the `#` in the address to see the other states:

- `?scenario=empty`: a brand-new shop with nothing in it
- `?scenario=offline`: the backend cannot be reached
- `?scenario=no-assistant`: the assistant has not been set up

The mock is loaded with a dynamic import behind the `VITE_FIXTURES` check, so a normal
build does not include it.

## How the code is laid out

```
src/
  types.ts        every type in the API contract, copied from docs/api.md
  api/            typed client (one function per endpoint), transport, and the mock
  lib/            pure logic: money, bundles and units, dates, router, Markdown, contrast
  hooks/          data loading, the hash route, theme, form submission
  components/     small shared pieces: dialog, field, table styles, states, charts
  dialogs/        one file per form dialog
  screens/        one file per screen in the navigation
  styles/         design tokens and base styles
```

Runtime dependencies are React, React DOM and the two IBM Plex font packages, which are
bundled so the app works with no network. There is no router, chart or component library:
the hash router is about fifty lines in `src/lib/router.ts`, and charts are inline SVG.

## Design decisions

- **A working tool, not a dashboard.** The home screen opens with one sentence about the
  last 30 days and then short lists of what needs attention. There are no stat tiles.
  Tables are plain `<table>` elements on the page background with hairline rules and 36px
  rows.
- **One accent, used sparingly.** Greys and a single deep green-teal are defined in OKLCH
  in `src/styles/tokens.css`. The accent marks primary actions, selection and focus, and
  nothing else.
- **Status is a word.** "Running low" is amber with a diamond mark, "Out of stock" is
  orange-vermilion with a square, healthy is the accent with a dot. The shape and the word
  carry the meaning, so it holds up for colour-blind readers, and red is never set against
  green.
- **Contrast is tested, not eyeballed.** `src/styles/tokens.test.ts` reads the token file,
  converts OKLCH to sRGB and checks every text and surface pairing at 4.5:1 in both
  themes.
- **The owner's words.** Stock reads as "12 bundles · 60 stems". Codes from the API are
  translated in one place, `src/lib/labels.ts`, and nothing on screen shows a field name.
  Money is entered as `4.50` and parsed on its digits, never through floating point.
- **Nothing happens by surprise.** Imports show a preview and say that nothing is saved
  until confirmed. The assistant's suggestions are boxes with what would change, why, and
  two buttons; the chat states that it can only suggest.
- **Every screen has three honest states.** A skeleton shaped like the content, an empty
  state that says what to do next, and an error state for when the backend is not running.
- **Accessible by construction.** Dialogs use the native `<dialog>` element for focus
  trapping and Escape, and return focus to what opened them. Fields have labels above
  them and errors tied to the field. Motion stays under 150ms and is switched off for
  `prefers-reduced-motion`.
- **Light and dark.** The theme follows the computer by default; Settings has a manual
  choice that is remembered in local storage.
