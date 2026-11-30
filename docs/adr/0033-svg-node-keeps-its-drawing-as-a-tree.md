# The svg node keeps its drawing as a tree, and its text is an import

To make an svg node editable by hand (moving and deleting its elements, editing its paths' points), the node keeps its drawing as a parsed element tree in its Node data, and the `svg` text is only an import: pasting or typing text, or a wired `svg` input changing, parses it and replaces the tree, discarding hand edits. The Inspector shows the tree written back as text. We chose this over rewriting the pasted text in place (which keeps the text the one source of truth but makes every drag a string splice and re-parse) and over keeping hand edits as patches on top of the text (which break as soon as the text changes shape), because a tree makes every edit a small, direct change to Node data.

## Consequences

- While `svg` is wired the editor is read-only, as every Handle leaves wired fields alone; the wired text is drawn, not the tree.
- Re-pasting text is destructive to hand edits; that is the intended meaning of "import".
- The text written back from the tree is normalised SVG, not the bytes that were pasted (comments, formatting and unread features such as text and filters may be lost).
