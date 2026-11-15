# Undo reverts your Account's changes, and keeps fields others changed since

Undo reverts the latest not-yet-undone transaction made by your Account, from any of your tabs or agents, by applying its inverse as a new transaction. Any field someone else has changed since your transaction keeps their value: your undo never destroys another person's later work. This replaces ADR 0003's "one Log, one undo order, whoever made it", which assumed one person per Document; with sharing, ⌘Z would undo a collaborator's edit.

## Considered Options

- **Per tab** (as in Figma): more precise, but a person could no longer undo their agent's edit from the Board, the workflow the old rule existed for.
- **Undo overwrites regardless**: simpler, but silently reverts a collaborator's newer value.
