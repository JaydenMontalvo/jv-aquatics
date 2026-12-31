# JV Aquatics web interface

The interface for JV Aquatics: stock, sales, propagation, imports, insights and an
assistant that suggests changes for the shop owner to approve. It is built for a phone
first, because that is where the owner uses it, and the same app simply has more room on
a computer. It talks to the local backend described in [`../docs/api.md`](../docs/api.md).

![Home on a phone](screenshots/phone-home.png)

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

To try it at phone size on a computer, open the browser's device toolbar and pick a phone.

## Fixture mode

`npm run dev:fixtures` sets `VITE_FIXTURES=1`, which swaps the HTTP transport for a mock
server in `src/api/mock/`. It answers every endpoint in the contract, including the
writes and phone pairing. The data is about five months of trading for a small shop,
generated from a fixed seed and dated relative to today. It lives in memory, so a reload
resets it.

Add `?scenario=` before the `#` in the address to see the other states:

- `?scenario=empty`: a brand-new shop with nothing in it
- `?scenario=offline`: the backend cannot be reached
- `?scenario=no-assistant`: the assistant has not been set up
- `?scenario=phone`: seen from a phone that is already paired
- `?scenario=unpaired`: a phone that has not entered the PIN yet (the fixture PIN is `246810`)

The mock is loaded with a dynamic import behind the `VITE_FIXTURES` check, so a normal
build does not include it.

## How the code is laid out

```
src/
  types.ts        every type in the API contract, copied from docs/api.md
  api/            typed client (one function per endpoint), transport, and the mock
  lib/            pure logic: money, units, dates, router, tabs, the three quick flows,
                  PIN entry, toasts, Markdown, contrast
  hooks/          data loading, the hash route, theme, row effects, sliding highlight
  components/     shell and tab bar, cards and rows, sheet dialog, fields, charts
  dialogs/        one file per sheet (log a sale, count stock, batches, and the rest)
  screens/        one file per screen, plus the pairing screen
  styles/         design tokens and base styles
```

Runtime dependencies are React, React DOM and the two IBM Plex font packages, bundled so
the app works with no internet. There is no router, chart or component library.

## Design decisions

The owner is not technical and mostly uses a phone at home. They asked for something
simple that shows what matters first, with detail one tap away.

- **Phone first.** Layout is written for a 360 to 430px screen and widened with media
  queries, never the other way round. Five tabs sit along the bottom (Home, Plants,
  Sales, Growing, More) clear of the home indicator; from 900px the same list is a
  sidebar and cards sit in a grid.
- **Home is a dashboard.** Three large buttons for the three everyday jobs (log a sale,
  count stock, start a batch), a "Needs you" card that lists only what is waiting, two
  figures and one chart, then short lists with "See all".
- **No tables.** Every list is rows of at most two lines, a name and a few facts, and the
  whole row is the tap target at 56px or taller. A test fails if a screen draws a table.
  Tables the assistant writes are stacked into labelled lines on a phone.
- **Three flows in a few taps.** Each opens as a sheet from the bottom: pick a plant from
  a searchable list, then one number. Logging a sale has a stepper for bundles, the price
  filled in, and the total beside a Save button pinned to the bottom of the sheet.
  Counting stock shows "Was 120 stems, now 96 stems" before saving.
- **Sheets, not pop-ups.** Dialogs use the native `<dialog>` element. On a phone they
  slide up as a sheet, close when the backdrop is tapped, and lift above the on-screen
  keyboard; on a wide screen they are centred.
- **Built for thumbs.** Inputs are 16px so iOS does not zoom, number fields bring up the
  number pad, targets are at least 44px, and nothing depends on hover.
- **Pairing.** A phone that has not been paired sees only a PIN screen. One input takes
  the six digits and is drawn as six boxes; a wrong PIN shakes and clears. Settings on the
  computer shows the address and PIN.
- **Few words.** Each screen has a title and at most one line. Longer explanations sit
  behind "What is this?".
- **One accent, status as a word.** A single green-teal in OKLCH marks actions and
  selection. Amber means running low and orange-vermilion means out, each with its own
  shape and always with the word. `src/styles/tokens.test.ts` checks contrast at 4.5:1.
- **Nothing happens by surprise.** Imports show a preview first, removing anything asks
  first, and a suggestion from the assistant leads with the backend's own statement of
  what will change, with the assistant's wording below it.
- **Something always says what just happened.** Every action ends in a toast above the
  tab bar, announced to screen readers.

### Motion

Every change of state is eased, using three durations (120, 200 and 320ms) and two curves
defined in `tokens.css`.

- Screens fade out and ease in: going into detail slides in from the right, coming back
  from the left, and switching tabs rises.
- The tab highlight, tab underlines and segmented controls are single elements that slide.
- Sheets slide up and down; a lifeless copy plays the exit so focus returns at once.
- Collapsible sections animate their height. Changed rows glow, removed rows fold away,
  and figures tick over.
- Chart bars grow once.
- With `prefers-reduced-motion`, distances collapse to zero and sliding is switched off,
  so everything is a short fade.

### Add to Home Screen

The page has a web app manifest, an Apple touch icon and theme colours, so adding it to a
phone's home screen gives a proper icon and opens without browser bars. There is no
service worker: the app is served over plain HTTP on the home network, where one would
not register.
