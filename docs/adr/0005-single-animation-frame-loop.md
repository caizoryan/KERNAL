# One shared clock

The app runs exactly one `requestAnimationFrame` loop, the clock. Components never start their own; when they need per-frame work (live drawing, simulation steps) they hand the clock a function to run. This replaces the old app's permanent per-node rAF loops, which kept running for every canvas node even when nothing changed.

Time is a value the clock provides: any node can take the current time as an input, and transforms stay pure (same time in, same marks out). Live playback feeds real time; renderers such as MP4 step the clock to exact times as fast as they can render, so time-based output is reproducible. Functions handed to the clock draw or step simulations; they never compute values for the graph.
