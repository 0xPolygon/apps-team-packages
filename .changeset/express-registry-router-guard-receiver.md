---
'@polygonlabs/express': patch
---

`RegistryRouter#toExpress()` checks its receiver at runtime instead of asserting its type

Called normally it behaves exactly as before. Invoked on something that is not a `RegistryRouter` (for example through `toExpress.call(other)`), it now throws a clear error instead of reading handlers off the wrong object. A detached call (`const f = router.toExpress; f()`) now throws an `Error` instead of a `TypeError`.
