# Final v1 visual comparison

The same Number → Rect → Frame graph was opened in Chrome at 1440 × 900 in both versions. The check used a read-only archive of v1 and fresh Documents in temporary local Workers. It captured the Board, Inspector, command bar, Radial Menu, and Tune mode.

## Matches

- The Board fills the viewport in both versions. Board and node colours, node borders, and wire stroke styles match across all nine themes.
- Both wires have identical SVG path data in all four routing modes. The Frame paper sits at the same position and size.
- Number and Rect titles, icons, ports, and selection styling follow the v1 layout. The rewrite restores the Number value and the Frame export footer.
- The Radial Menu disc has the same size and position when opened at the same pointer location.
- The rewrite opened and interacted with the captured views without console errors. The archived v1 reported a missing favicon.

## Observed differences

- Number and Rect nodes are 5–6 px shorter in the fixture. The Frame is 1 px shorter, with the same paper and port positions.
- The rewrite Inspector is narrower and sits below the toolbar. The command palette uses the shared UI SDK and presents a shorter list at this viewport.
- The rewrite uses two editor modes, on-demand History, a compact Tune Outline, and four Radial Menu groups. The legacy screenshots show a third mode button, a minimap, and the more granular radial groups.

## Captures

| View | v1 | Rewrite |
| --- | --- | --- |
| Board | [v1 Board](/private/tmp/lp-visual-check.QxpiAX/final/v1-board.png) | [Rewrite Board](/private/tmp/lp-visual-check.QxpiAX/final/v2-board.png) |
| Inspector | [v1 Inspector](/private/tmp/lp-visual-check.QxpiAX/final/v1-inspector.png) | [Rewrite Inspector](/private/tmp/lp-visual-check.QxpiAX/final/v2-inspector.png) |
| Command bar | [v1 command bar](/private/tmp/lp-visual-check.QxpiAX/final/v1-command.png) | [Rewrite command bar](/private/tmp/lp-visual-check.QxpiAX/final/v2-command.png) |
| Radial Menu | [v1 Radial Menu](/private/tmp/lp-visual-check.QxpiAX/final/v1-radial.png) | [Rewrite Radial Menu](/private/tmp/lp-visual-check.QxpiAX/final/v2-radial.png) |
| Tune | [v1 Tune](/private/tmp/lp-visual-check.QxpiAX/final/v1-tune.png) | [Rewrite Tune](/private/tmp/lp-visual-check.QxpiAX/final/v2-tune.png) |

[Computed v1 measurements](/private/tmp/lp-visual-check.QxpiAX/final/v1.json) and [computed rewrite measurements](/private/tmp/lp-visual-check.QxpiAX/final/v2.json).
