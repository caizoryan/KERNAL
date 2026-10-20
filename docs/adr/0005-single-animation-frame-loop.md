# One shared clock

The app runs exactly one `requestAnimationFrame` loop, the clock. Components never start their own; when they need per-frame work (live drawing, simulation steps) they hand the clock a function to run. This replaces the old app's permanent per-node rAF loops, which kept running for every canvas node even when nothing changed.

Time is a value the clock provides: any node can take the current time as an input, and transforms stay pure (same time in, same marks out). Live playback feeds real time; renderers such as MP4 step the clock to exact times as fast as they can render, so time-based output is reproducible. Functions handed to the clock draw or step simulations; they never compute values for the graph.

The clock can also run in whole frames (`step: "frames"`, at `fps` a second): time is still seconds, but it only ever holds 0, 1/fps, 2/fps... Playing advances one frame per 1/fps of real time and never more, so a slow draw plays slower instead of skipping frames. The stepping maths is `core/clock-step.js`.
