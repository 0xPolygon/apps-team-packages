---
'@polygonlabs/dependency-dashboard': patch
---

A site can word the blast-radius leaderboard's subtitle itself

The new optional `launchpad.blastChainLabel` replaces the whole generated phrase in the
leaderboard's subtitle, including its last word "dependencies", so a site that counts many kinds
can say, for example, "runtime dependencies" instead of a sentence that runs on. Left unset,
empty or blank, the subtitle is unchanged.
