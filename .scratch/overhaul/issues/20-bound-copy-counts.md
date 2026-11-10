# 20: Bound repeat and kaleidoscope copy counts

Status: needs-info

**Blocked by:** maximum count and failure/clamping policy. **Effort:** S–M.

## Evidence and decision

`components/repeat.js` and `components/kaleidoscope.js` pass uncapped derived counts to Array.from. Large wired counts can monopolize allocation/rendering; non-finite inputs need deterministic handling. UI schema limits alone are insufficient.

Inventory existing authored/wired counts before selecting a limit. Decide whether over-limit counts clamp or become explicit evaluator errors; prefer visible failure over silently changing compositions, subject to maintainer decision. Specify NaN/Infinity handling too. Preserve normal fractional rounding and distinct minimums: repeat allows zero; kaleidoscope has at least one. Missing/default handling must be tested against existing evaluator behaviour, not changed accidentally.

## Acceptance after decision

- [ ] Approved policy and maximum recorded, including effect on existing Documents and wired values.
- [ ] Shared pure normalization/validation only if semantics genuinely align; both transforms enforce the policy before allocation.
- [ ] Boundary tests: negative, zero, fractions, max, above max, huge, NaN, Infinity, missing/default and wired counts.
- [ ] In-range placement, first-copy position, rotation, mirror alternation, anchor and mark-sharing semantics unchanged.
- [ ] Evaluator/browser shows useful error or documented clamp; scrub recovery works after invalid input.
- [ ] Full suite and representative large-count latency checks pass. Nested repeat graphs are explicitly not claimed to have a global complexity bound.

## Comments

Planning only. No arbitrary maximum is approved by creating this ticket.
