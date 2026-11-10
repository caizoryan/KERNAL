# 26: Split `core/handles.js` into geometry and mounting

Status: ready-for-agent

**Phase:** 3 (Box Handle, architecture candidate 3). **Effort:** S–M.

## What to build

The box-Handle consolidation is mostly done: seven Components share `mountBox`/`boxHandle`. `core/handles.js` still mixes two things:

- DOM-free maths: `movedFields`, `moveXY`, `lockAxis`, `groupMoveFields`, `nudgeParticipants`, `nudgeStep`, `resizedCircle`, `resizedImage`, `resizedRect`, `markBounds`, `unionBounds`, `pathPoints`, `scaledGroup`, `rotatedGroup`;
- DOM mounting: `drag`, `mountBox` and the layer helpers, which call `document.createElement`.

Move the maths to `core/handle-geometry.js`, a pure module tested in plain Node, and the mounting to `app/handle-mount.js`, or keep it in `core/handles.js` as a thin DOM layer. Update every import. Behaviour is unchanged.

Also check the dot-style Handles (`dither`, `grain`, `swirl`, `lens-blur`, `line`) for any copy of the drag scaffolding that `drag` already provides, and route them through it where the gesture is the same.

## Acceptance

- [ ] The geometry module imports nothing from the DOM, and its existing tests move with it.
- [ ] No Component re-implements pointer capture or drag lifecycle that `drag` provides.
- [ ] `npm test`, `npm run test:board` (Handle drags, group move and nudge pass unchanged), `git diff --check`.

## Comments
