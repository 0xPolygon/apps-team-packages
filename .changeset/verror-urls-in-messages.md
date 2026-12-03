---
'@polygonlabs/verror': patch
---

Error serialisation reduces every URL in the message and stack of every error in a chain to its origin, not only in recognised ethers and viem fetch errors

`serializeError`, `VError.toJSON` and `@polygonlabs/logger` apply this to JSON-RPC errors that echo the request URL, such as an ethers v6 `UNKNOWN_ERROR` raised for a node's `-32000` response, and to ethers v6 `info.responseBody`. An error that is not recognised keeps its string, number and boolean fields, with string values reduced the same way.
