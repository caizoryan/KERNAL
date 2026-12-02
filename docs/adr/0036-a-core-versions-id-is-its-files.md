---
status: accepted
---

# A Core version's id is its files, and a Document's Core versions travel with it

Every server publishes Core from its own history (ADR 0024). A Local server under `wrangler dev` makes a new version of `core/<name>` each time the component is edited and the server restarts. The cloud makes one per deploy. A version's id was a hash of component, parent, author and files, so after their histories split, the two sides gave the same code different ids. A Document made or edited on a Local server held ids the cloud never made, so in the cloud its Core nodes failed to load (`/api/versions/<id>: 404`), although the cloud had the same code. Account sync uploads only the versions an Account made itself (ADR 0023), so Core versions never moved.

## Decision

- **A Core version's id is a hash of `["core", component, file hashes]`.** The parent is left out of the hash. A record still keeps its own parent, so each server keeps its own history, but the same files have the same id everywhere. If a component's files go back to what they were, it is that earlier version again. Versions made by Accounts keep their parent in the id.
- **Core versions made before this keep their ids.** Documents already hold them, so a store still imports them by the old formula.
- **The cloud takes a Core version from anyone, as long as its files are a Core version the cloud published itself.** It looks the version up by its files (`core-files/core/<name>/<hash>`, written at publish), or walks back from the newest version for versions published before that key was kept. The code is then the cloud's own deploy under another id, so Trust (ADR 0023) is not bypassed. Core code the cloud was never deployed with is refused (403), and such nodes still fail to load until it is deployed.
- **A Document on a Local server makes its Core versions known on both sides.** Before a one-shot sync, when its live link opens, and when it changes, it uploads each held `core/*` version the cloud lacks and fetches each one this server lacks. An id known on both sides is remembered in the Document object and not asked about again.

## Consequences

- After both sides run this code, Core published from the same files agrees without any upload. The upload is only for ids from before, and for intermediate versions that exist on one side only.
- A Document holding Core code that is only on a Local server (an edit not yet deployed) still shows those nodes as failed in the cloud. It now heals by itself once that code is deployed and the Document syncs again (after the Document object restarts, since a refusal is remembered for the object's lifetime).
