# 01: Movable Handles

**What to build:** Handles may offer a pure `move(origin, dx, dy, wired) → fields` beside `hit` and `mount` (ADR 0012). Add it to `boxHandle` (so rect, speech-bubble, text, dimension… get it), `circle`, `path`, and the other `movedFields` users where a move makes sense; their mounted boxes call it for their own body drag. No behaviour change yet beyond refactor. Spec: `.scratch/group-move/spec.md`.

**Blocked by:** None (can start immediately)

**Status:** resolved

- [x] `move` exists on the listed Handles, is pure and works unmounted
- [x] Wired fields are left out; all-wired returns `{}`
- [x] `path` returns `{}` while point editing
- [x] Each mounted box's body drag goes through its Handle's `move`
- [x] Tests cover `move` for rect/box, circle, path and speech-bubble, with and without wired fields
- [x] `npm test` passes

## Answer

Handles may now carry a pure `move(origin, dx, dy, wired) → fields`. Added `moveXY` to `core/handles.js` (x/y translation via `movedFields`); `boxHandle` (rect, speech-bubble, text, dimension), circle, path, image, group, union, columns and tiny-stroke use it as `move: moveXY`, and each mounted box's body drag calls `moveXY(origin, dx, dy, wired())` through the same path. Path's pure `move` always moves x/y; its mounted body drag still returns `{}` while editing. Line gets its own `move` translating `x1,y1,x2,y2` (`{}` when `points` is wired or fed). Skipped: dither/grain handles (dots set effect parameters such as origin/focus/size, not a node translation). Tests in `test/movable-handles.test.js`; `npm test` passes (509).
