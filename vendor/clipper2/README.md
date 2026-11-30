`clipper2.js` is @countertype/clipper2-ts 1.5.4 (a TypeScript port of Angus Johnson's Clipper2, https://github.com/countertype/clipper2-ts), bundled as an ES module with esbuild 0.28.2. Only what the app uses is exported: `inflatePathsD`, `unionD`, `simplifyPathsD`, `JoinType`, `EndType`, `FillRule`. Boost Software License 1.0, in `LICENSE`.

To rebuild: `npm pack @countertype/clipper2-ts@1.5.4`, unpack it, then bundle an entry file that re-exports those names from `package/dist/index.js` with `esbuild --bundle --format=esm --minify`.
