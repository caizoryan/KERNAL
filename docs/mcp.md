# MCP tools

The Worker serves Streamable HTTP at `/mcp`. With `npm start`, the local endpoint is `http://localhost:4173/mcp`. The cloud endpoint requires a key from **Account → API keys**, sent as `Authorization: Bearer <key>`. A key uses its Account's assigned Roles and Library. Sharing and Account management require a browser session.

## Documents

| Tool | Result |
| --- | --- |
| `list_documents` | Documents you own or hold a Role on, including their ids. |
| `create_document` | A new blank Document. Pass its `id` as `document` to other tools. |
| `get_document` | The graph and pinned component versions. An optional `position` selects the state after that many Log entries. |
| `get_log` | Recent Log entries in order, including Transactions and Undo. |
| `list_components` | Component versions and their stored schemas, inputs, and outputs. With no `document`, this lists the current Core versions. |
| `apply_transaction` | The Log entry for an atomic list of operations. Each operation has `type` and `path`. A `set` or `insert` also requires `value`. |
| `undo` | The Log entry that reverts the Account's latest undoable Transaction. |

Pass `{"type":"set","path":["nodes","width","data","value"],"value":320}` as an operation to change the `value` field on the `width` node. A Wire's `from` is either `{ "node": "...", "output": "..." }` or `{ "expression": "..." }`. Within an Expression, `@width.value` reads an output and `#width.value` reads a field.

## Connected viewers

| Tool | Result |
| --- | --- |
| `list_viewers` | Your Account's connected tabs for a Document. |
| `get_view_state` | The camera, selection, and panels for a tab named by `viewer`. |
| `get_outputs` | A connected tab's evaluated outputs. Pass `node` to read one node. |
| `screenshot` | A PNG of the tab's viewport, or a Frame when `target` is `frame` and `node` names the Frame. |
| `export_frame` | A Frame's SVG, PNG, or JPEG. Pass its node id as `node`, its output format as `format`, and optionally a raster `dpi`. |

Evaluation and capture tools require an open tab of the Account used to connect to MCP. Pass `viewer` to select a particular tab. If the requested tab is unavailable, the tool reports `no viewer connected`.

## Library

`list_files` lists a folder, and `find_files` matches file paths. `read_file` returns text or base64. `write_file`, `make_folder`, `copy_file`, `move_file`, and `remove_file` edit files in your Library. `duplicate_component` makes a Draft from an existing component or version. `publish_component` makes an immutable version from the Draft and the supplied manifest.

To use a published component in a Document, set or insert its version id at `["components", "owner/name"]` in a Transaction. Add nodes with that same `owner/name` as their `component`.
