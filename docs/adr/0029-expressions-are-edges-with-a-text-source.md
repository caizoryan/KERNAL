---
status: accepted
---

# Expressions are edges with a text source

Typing `=` in an input's Inspector row starts an **Expression**: `=1+1`, `=@circle.x + 15`, `="Page " + @page.number`, `=mix(@a.colour, #fff, 0.5)`. Its value feeds the input as a wired value does. It is stored as an edge into the input whose source is its text, `from: { expression: "@circle.x + 15" }` (without the `=`), marked `reference: true` like any Reference. Code: `core/expression.js`.

ADR 0011 kept References out of node data because every consumer of edges would need a second path that parses field values. An Expression has to be text (people and agents type it, and it holds numbers and operators no edge can), but as an edge it fills the input the way a Reference does: it replaces what fed the input, takes the input's edge order, shows as a chip, and outlives its sources. Its References are found by one parser, `expressionReferences`, and evaluation turns each into a dependency edge (`evaluationEdges`), so ordering, cycles, dirtiness and the Outline follow without knowing about Expressions.

## Decisions

- **Language**: numbers, string literals in double quotes, colour literals (`#rgb`, `#rrggbb`, `#rrggbbaa`), References (`@node.output`, `@variable`; a name that isn't letters, digits, `_` and `-` is quoted, `@"my node".x`), `+ - * / % ^`, parentheses, unary minus, and the functions `min max abs round floor ceil sqrt sin cos rgb hsl mix alpha` and the constant `pi`. `+` joins text when either side is text. Colour functions return a hex colour. No JavaScript `eval`: our own parser, so an Expression is pure and can't reach anything but its References. A `-` right after a Reference's name is part of the name (node ids look like `circle-1a2b3c4d`), so subtracting from a Reference needs a space: `@x - 1`.
- **Field References**: `#node.field` reads a node's field, for the values a component holds but doesn't output (`#circle.x`). It is the value the node received for that field, wired or its own, so it follows an Expression or edge feeding that field. Typing `#` in a row opens the field search (nodes, then their fields of the input's kind); the pick is an edge `from: { node, field }`, a Reference in every other way. Inside an Expression it is text like any Reference. `#` followed by a name and a dot is a Field Reference; `#` with hex digits and no dot is a colour, so a node named `fff` is written `#fff.x` and a colour `#fff`.
- **Kinds**: number, string and colour inputs. The result must fill the input: a finite number for a number, text or a number (as text) for a string, a colour (a literal `parseColour` reads, or a CSS colour name) for a colour. An input declaring no kind takes any value.
- **Broken**: an Expression whose text doesn't parse is refused in the Inspector and never stored; one stored anyway (by raw Operations) is broken as `syntax`. When any Reference in it is missing, the whole Expression is broken as `missing` and the input falls back to the node's own value, as with a broken Reference; it works again once the name exists. A result that can't fill the input breaks it as `kind` (wrong kind) or `value` (`NaN`, `Infinity`). A Reference whose source has no value yet (errored) delivers nothing, as a drawn edge does.
- **Rename** rewrites the References in every Expression's text, so a rename can bring a broken one back. **Copy, paste and duplicate** carry Expressions with their input, like References; a Reference to a node copied along points at the copy.
- **Board**: the input is marked `=` instead of `@`, red when broken; clicking it selects the first Reference's source. Each node Reference inside it is drawn faintly from its source to the input while either end is selected, like a Reference; an Expression of only numbers draws nothing.
- **Inspector**: the row shows the Expression as a chip, `=@circle.x + 15`, with its value as the chip's title. Clicking the text edits it in place: Enter commits, Escape cancels, `@` inside it opens the Reference search and inserts the picked name. × removes it and the Control comes back. Number fields start one with `=` anywhere; string and colour fields when `=` is the first thing typed into an empty or fully selected field, so text that merely contains `=` stays text. Colour fields, whose swatch takes no typing, get an `=` button beside the `@` one.
- **Undo**: making, editing and removing an Expression is one Transaction each (`set expression`, `edit expression`, `remove connection`), undone like any other.
- **Agents** see the edge as stored, `from: { expression }`, and make one with the `connect` transaction; `connect` refuses text that doesn't parse. `get_outputs` shows the value the input received.

## Considered Options

- **A hidden expression node** with ordinary References into it: every edge feature for free, but the Document grows nodes nobody placed, which must be cleaned up with their input and kept out of the Board, Outline and Focus.
- **Text in node data** (`{ expression: "…" }` as a field's value): the field stops matching its kind, and every consumer of edges needs a parsing path. ADR 0011 rejected it for References.
- **Broken References counted as 0**: keeps something on screen, but quietly gives wrong numbers.

## Consequences

- An edge's `from` is `{ node, output }`, `{ node, field }`, `{ variable }` or `{ expression }`. Code reading `edge.from.node` sees `undefined` for an Expression and must skip it (the Board, ties, routes) or ask `expressionReferences` (evaluation, rename, paste, Focus).
- Spec decision 13 of `.scratch/references/spec.md` ("text is never read as a Reference") still holds for field values: References inside an Expression are text, but only because the person chose to start an Expression.
- What an Expression's result fails is known only after evaluation, so evaluation adds `kind` and `value` breakage to a node's `broken` list alongside the static reasons.
