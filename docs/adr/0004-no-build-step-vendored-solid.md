# No build step: Solid's core is vendored as static ES modules, without JSX

The browser runs the source exactly as written: no bundler, no compiler, no JSX, no TypeScript. Reactivity and DOM rendering come from Solid (signals plus its runtime DOM renderer), whose core is extracted once into static `.js` ES modules checked into the repo. Everything happens at runtime, so an agent can write a component file and a browser reload makes it available, with no toolchain in between; the repo stays minimal and easy to traverse.

## Considered Options

- **Keep the hand-written signals/DOM libraries (`chowk.js`, `dom.js`)**: rejected; they were a source of bugs (no batching, leaking subscriptions) that Solid already solves.
- **Solid with its JSX compiler / Vite**: rejected; a build step breaks "write a file, reload, it's there" and adds toolchain fluff.

DOM is written with `solid-js/h` (hyperscript: plain function calls, reactive values passed as functions), not `solid-js/html` tagged templates, so markup is ordinary JS with no runtime string parsing.
