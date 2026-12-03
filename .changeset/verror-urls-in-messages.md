---
'@polygonlabs/verror': patch
---

Error serialisation reduces every URL in the message and stack of every error in a chain to its origin, not only in recognised ethers and viem fetch errors

`serializeError`, `VError.toJSON` and `sanitiseRpcFetchError` apply this to every error in a cause chain and to every member of an `AggregateError` or `MultiError`. They also apply it to JSON-RPC errors that echo the request URL, such as an ethers v6 `UNKNOWN_ERROR` raised for a node's `-32000` response, and to ethers v6 `info.responseBody` and the `info.error` of a `CALL_EXCEPTION`.

An error that is not recognised keeps its string, number and boolean fields, with string values reduced the same way. An axios error serialises as its name, message, `code`, `response.status` and the origin of `config.url`, without its request config, headers or body.
