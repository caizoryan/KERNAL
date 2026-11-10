# 25: Lower paper render resolution while orbiting

Status: needs-info

**Phase:** 3. **Blocked by:** 24, and a quality decision. **Effort:** S.

## Question

The ribbon re-renders a 4×-pixel antialiased scene on every orbit drag step (perf audit item 5). The proposal is to render the Display at its plain device pixel ratio, with no supersampling, while an orbit, zoom or edge gesture is under way, and at full quality on release. **The decision needed:** is a visibly softer picture mid-gesture acceptable? Does this apply to the node's *output* bitmap too, which Frames downstream show, or only the Display?

The recommendation is to apply it to the Display only. The output stays at full quality, so exports and Frames never see the drop.

## Acceptance after decision

- [ ] Policy recorded. One switch in the shared paper module from 24, used by both Displays.
- [ ] The full-quality render on release is exact (pixel compare against a fresh render).
- [ ] Orbit drag cost measured before/after on a ribbon Display (ticket 33 harness workload).

## Comments
