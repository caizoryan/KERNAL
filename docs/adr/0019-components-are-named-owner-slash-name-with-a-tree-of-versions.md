# Components are named `owner/name`, and their versions form a tree

A component's identity is its `owner/name`: the username of the person who first made it and a name they chose. Adding someone else's component to your Library keeps that name, and anyone holding it can make new versions of it; each version records the version it came from and who made it. A Document holding a version is offered updates only to versions that descend from it, so two people's separate changes to `alice/ribbon` are siblings, and moving between them is a deliberate swap. A readable name doubles as the component's path in the virtual file system (ADR 0017) and keeps two people's same-named components apart.

## Considered Options

- **A hidden lineage id per component**: robust to renames, but unreadable to people and agents browsing files.
- **Matching by bare name**: offers to "update" one person's `ribbon` to an unrelated `ribbon` of someone else's.
- **Only the owner makes versions; anyone else's change is a Duplicate**: linear version numbers, but a collaborator's improvement to a shared component could never be offered as an update.

## Consequences

- Usernames can never change, and renaming a component makes a new component (a Duplicate under the new name).
- Versions are labelled by who made them and when, not by number: a number cannot say which of two siblings is newer.
- Writing files does not make versions. Each component in a Library has a Draft that agents and people write freely; a version is made from it only when a Document takes it (reloading components for a Document, or adding or updating the component in one). Several file writes then make one version, other Documents are never offered a half-written one, and a Document never holds anything mutable (ADR 0018).
