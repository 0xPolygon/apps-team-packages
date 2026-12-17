---
'@polygonlabs/dependency-dashboard': patch
---

A site can word the blast-radius leaderboard's subtitle itself

The new optional `launchpad.blastChainLabel` replaces the generated list of counting edge kinds
in the leaderboard's subtitle, so a site that counts many kinds can say, for example, "runtime
dependencies" instead of a sentence that runs on. Left unset, the subtitle is unchanged.
