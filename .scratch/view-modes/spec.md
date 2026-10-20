# View modes and Focus

Status: ready-for-human (implemented, awaiting review)

- `s` / `v`, or the bottom-centre buttons: normal / view mode (`view.mode`).
- View mode: the arrows move the view grid's cursor the way they point (top-left is everything): → / ← view level down / up (0–7), ↓ / ↑ Focus up / down (`view.focus`, 0–3, see `core/focus.js`).
- Focus: 0 all · 1 linked (directly or not) · 2 one connection away · 3 selection only. Always upstream and downstream both.
- Esc in view mode → normal mode, selection kept. Focus persists across modes; ⌘⌥⇧⏎ resets it.
- Hidden nodes keep their size and can't be reached: band select, ⌘A and copy skip them. Pinned nodes always show.
- Empty selection → everything shows.
