# 16: Clock

**What to build:** One animation-frame loop, the clock, provides the current time as an input to any node that declares it, runs per-frame functions components hand it, and redraws Frames only when needed. It can play, pause, scrub and step to exact times.

**Blocked by:** 05 (Evaluation core); 06 (Marks and renderers)

**Status:** ready-for-agent

- [ ] Exactly one animation-frame loop runs in the app
- [ ] A node can take the current time as an input; transforms stay pure (same time, same marks)
- [ ] Play, pause and scrub controls; stepping to an exact time yields the same marks every time
- [ ] Components can hand the clock a per-frame function for drawing or simulation work
- [ ] Idle Documents (nothing changed, clock paused) do no per-frame work
- [ ] A seam-1 test covers time as an input
