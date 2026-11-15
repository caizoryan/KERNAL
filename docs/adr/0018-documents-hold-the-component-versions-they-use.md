# A Document holds the component versions it uses; a person's Library holds the rest

Each Document carries the code of exactly the component versions its nodes use, and each person has a Library of their components and every version of them. Changing a component in a Library makes a new version and never changes a Document by itself: opening a Document that holds an older version offers to update it. So whoever can open a Document can load and run its components, a shared Document never changes under its readers because its owner kept working elsewhere, and a Document can be synced or downloaded whole.

## Considered Options

- **Documents point at components in their owner's Library**: no copies, but a collaborator needs read access to the owner's whole Library, a component written by an editor who isn't the owner has nowhere to live, and editing a component silently changes every Document that uses it.
- **One component set shared by every Document** (the old model): no notion of whose code it is, which accounts and sharing need.

## Consequences

- Size is not a concern: the 81 existing components total about 730 KB of JS and SVG; a Document's set is about 130 KB at the median and 260 KB at the largest, before compression.
- Component versions are never deleted: any Document may hold any version, and they are small.
