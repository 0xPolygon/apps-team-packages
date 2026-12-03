---
'@polygonlabs/logger': patch
---

The error passed to the Sentry adapter has every URL in its message and stack reduced to its origin, the same as the logged error
