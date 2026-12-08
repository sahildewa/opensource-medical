# MediStore design system (MASTER)

A calm, clinical, high-legibility system for a working pharmacy counter. One accent colour, ink and paper neutrals, no decoration that slows a cashier down.

## Principles

1. **The screen is a tool, not a brochure.** Dense where it helps (stock, bills), generous where it calms (totals, confirmations).
2. **One accent.** Teal `#0f766e` is the only chromatic brand colour. Red/amber/green appear only as semantic status.
3. **Numbers are the interface.** Money and quantities use tabular numerals and fixed alignment.
4. **Touch first.** Minimum 44 px targets; bottom tabs on phones, sidebar on desktop.
5. **Print is a first-class surface.** Receipts are black on white, 80 mm or A4.

## Colour tokens

| Token | Value | Use |
| --- | --- | --- |
| `--paper` | `#f8faf9` | App background |
| `--surface` | `#ffffff` | Cards, sheets |
| `--ink` | `#12211f` | Primary text |
| `--muted` | `#5b6b68` | Secondary text |
| `--line` | `#dbe5e2` | Borders, dividers |
| `--accent` | `#0f766e` | Primary actions, active nav |
| `--accent-soft` | `#e6f3f0` | Selected rows, accents |
| `--danger` | `#b42318` | Expired, destructive |
| `--warn` | `#b54708` | Near expiry |
| `--ok` | `#067647` | Paid, healthy stock |

Expiry chips: expired = danger tint, ≤30 days = warn tint, ≤90 days = amber tint, otherwise neutral.

## Type

- UI: system sans stack (`Inter`, `Segoe UI`, `system-ui`).
- Numbers: same stack with `font-variant-numeric: tabular-nums`.
- Scale: 12 / 14 / 16 / 20 / 28 / 36 px. Headings use 600 weight, never all-caps.
- Line height 1.5 for prose, 1.2 for figures.

## Spacing and shape

- 4 px base; use 4, 8, 12, 16, 24, 32.
- Radius: 10 px controls, 16 px cards, full for pills.
- Shadows: one subtle elevation only (`0 1px 2px rgba(16,24,40,.06)`). No glow.

## Components

- **Button:** primary (accent fill), secondary (surface + line), ghost, danger. 44 px height.
- **Input:** 44 px, 1 px line, accent focus ring, label always visible.
- **Card:** surface + line + 16 px radius; no nested cards.
- **Table:** sticky header, 12 px cell padding, row hover, numeric columns right-aligned.
- **Status pill:** 16 px icon dot + short label. Never colour alone.
- **Empty state:** one sentence + one action.
- **Sheet/modal:** bottom sheet on mobile, centred dialog on desktop.

## Layout

- Desktop: 240 px sidebar, 32 px content gutter, max content width 1440 px.
- Mobile: full-width content, 16 px gutter, fixed bottom tab bar with 4 items + More.
- Billing is a two-column split on desktop (catalogue left, cart right) and a stacked flow on mobile.

## Motion

- 150 ms ease-out for hover/press; 200 ms for sheets. Respect `prefers-reduced-motion`.
- No page transition animations; the counter needs instant feedback.

## Copy

- Short, imperative, specific: "Receive stock", "Hold bill", "Complete sale".
- Errors say what happened and what to do: "Stock changed while billing. Nothing was charged. Retry the bill."
- Never blame the user. Never use jargon like "entity".
