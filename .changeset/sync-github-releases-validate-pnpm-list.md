---
'@polygonlabs/sync-github-releases': patch
---

Validate the package list that `pnpm m ls --json` returns before reading it

The output must be an array of entries, each with a string `path` (and a `name` that is a string, null or absent). Output of any other shape now aborts the run for that repository with an error that names its local clone path. Before, some of these shapes failed with a `TypeError` partway through building the changelog map, and others passed silently: an entry without a `name` was skipped whatever its `path`, and a non-string `name` was used as given.
