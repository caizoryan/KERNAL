# Ask before running other people's component code; no origin isolation

Component code runs on the app's own page, signed in as whoever opened the Document (and on the Local server, with everything that server can do as them). Before running component versions made by someone else, the app asks the person whether they trust the Accounts that made them; until they agree, those nodes are marked as not run and downstream nodes see no value (principle 8). Trust is remembered per Account and follows who made each version, not the `owner/` in a component's name: anyone can make a version of `alice/ribbon` (ADR 0019), so trusting the name would run a stranger's code under Alice's name. This was chosen as the lighter option over isolating each Document on its own origin.

## Considered Options

- **Each Document on its own origin** (`<id>.<app-domain>`, `<id>.localhost` locally) holding only a token for that Document at the person's Role: limits hostile code to what the person could already do in that Document, at the cost of a wildcard subdomain and a token handoff. Not ruled out; it can be added later without changing anything here.
- **Sandboxing only component code in an iframe**: evaluation, Displays and Handles (ADR 0008) all run in the page, so this would mean rebuilding the Board around messages between frames.

## Consequences

- Once a person agrees, the code can do anything their Account can: read and share their other Documents, change their Library, make API keys. On the Local server it can also use the cloud API key the server holds.
