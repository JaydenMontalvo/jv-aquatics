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

The owner is not a developer and is not always comfortable with computers, so the two
aims are that it is always clear where you are and what to do, and that nothing on screen
changes abruptly.

- **A working tool, not a dashboard.** Home opens with one sentence about the last 30
  days and then short lists of what needs attention. There are no stat tiles. Tables are
  plain `<table>` elements on the page background with hairline rules.
- **One obvious action per screen.** Every screen starts with a title, one plain
  sentence, and a single filled button for the main thing people do there. That button is
  a size larger than every other control. Rows that open something are clickable across
  their whole width and end in a chevron.
- **Navigation in the owner's terms.** Items are grouped as "Your shop", "Help me
  decide" and "Set up", each with a drawn line icon beside its label, and Sales and
  Assistant carry a small count when something is waiting.
- **One accent, used sparingly.** Greys and a single deep green-teal are defined in OKLCH
  in `src/styles/tokens.css`. The accent marks primary actions, selection and focus.
- **Status is a word.** "Running low" is amber with a diamond, "Out of stock" is
  orange-vermilion with a square, healthy is the accent with a dot. Shape and word carry
  the meaning, so it holds for colour-blind readers, and red is never set against green.
- **Contrast is tested.** `src/styles/tokens.test.ts` reads the token file, converts
  OKLCH to sRGB and checks every text and surface pairing at 4.5:1 in both themes.
- **The owner's words.** Stock reads as "12 bundles · 60 stems". Codes from the API are
  translated in `src/lib/labels.ts` and `src/lib/tools.ts`; nothing on screen shows a
  field name. Money is typed as `4.50` behind a currency sign and parsed on its digits.
  Forms do the arithmetic as you type ("4 bundles of 5 stems = 20 stems; 60 stems will be
  left").
- **Nothing happens by surprise.** Imports show a preview first. Anything that removes
  data asks first and says exactly what will happen. A suggestion from the assistant leads
  with "What will change", a statement written by the backend from the suggestion's
  details, and puts the assistant's own wording below it as supporting text.
- **Something always says what just happened.** Every action ends in a toast at the
  bottom of the screen, announced to screen readers. Problems use the same place and stay
  until dismissed. The queue behind it is plain data in `src/lib/toasts.ts`.
- **First run.** Home shows a four-step "Getting started" list that ticks itself off
  from what the shop already holds (`src/lib/gettingStarted.ts`).
- **Every screen has three honest states.** A skeleton shaped like the content, an empty
  state with a small drawing, one sentence and the button that fixes it, and an error
  state for when the backend is not running.

### Motion

Every change of state is eased; nothing cuts or jumps. There are three durations (120,
200 and 320ms) and two curves, all tokens in `tokens.css`.

- Screens: the old one fades out, the new one fades in and rises 8px
  (`ScreenTransition`). Skeletons wait 160ms before appearing, so a fast load never
  flashes one.
- The navigation highlight, the tab underline and the period picker are single elements
  that slide to the current item (`useSlidingIndicator`).
- Dialogs scale up from 0.97 and fade. On close, the real dialog is removed at once so
  focus returns immediately, and a lifeless copy plays the exit.
- Collapsible sections animate their height with `grid-template-rows`, and the chevron
  turns.
- A row that was just added or changed glows and settles; a removed row folds away.
  Figures that change in place tick over (`useTicker`).
- Bars grow from the axis and trend lines draw themselves, once.
- With `prefers-reduced-motion`, distances and scales become zero and sliding
  transitions are switched off, so everything is a short fade.

### Accessibility

Dialogs use the native `<dialog>` element for focus trapping and Escape, and return
focus to what opened them. Fields have labels above them and errors tied to the field.
Tables have header scopes. Icons are decoration beside a label, never the only signal.
The theme follows the computer by default; Settings has a manual choice.
