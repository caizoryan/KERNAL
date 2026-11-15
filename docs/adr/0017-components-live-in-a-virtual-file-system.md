# Components live in a virtual file system, not on disk

Component source (folders of JS modules and SVG icons) is kept by the server in a virtual file system, locally and in the cloud alike, not in a folder on disk. Agents change it through the server's API with file-like commands (ls, find, read, write, mkdir, cp, mv, rm), using an API key; a person can download a whole folder. This replaces "components are written as files directly on disk, not through MCP, so they stay visible to git" (principles.md): a Durable Object has no disk, and one way of changing components everywhere was worth more than git seeing them.

## Consequences

- People's components are no longer under git; a downloaded folder is a copy, not the source of truth. Core components stay in the repo (ADR 0024).
- Browsers load component modules from the server's virtual file system, so reloading components keeps its `/modules/<generation>/…` URLs but no longer reads disk.
- Drafts are synced between a Local server and the cloud file by file. A file changed on only one side takes that side; a file changed on both while apart keeps both, the other saved beside it as `<name>.conflict-<where>-<when>.<ext>`, rather than merged as text: two sensible edits to code can merge into broken or subtly wrong code with no sign. Component versions never change, so they sync by simply collecting them all.
