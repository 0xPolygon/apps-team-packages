---
'@polygonlabs/sync-github-releases': patch
---

Validate the package list that `pnpm m ls --json` returns before reading it

Output that is not an array of entries with a string `path` now fails with an error naming the repository, instead of a `TypeError` partway through building the changelog map.
