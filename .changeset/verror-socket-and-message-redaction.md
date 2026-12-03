---
'@polygonlabs/verror': patch
---

Error serialisation reduces `ws://` and `wss://` URLs to their origin, the same as `http://` and `https://` URLs, keeps request bodies and credential-named response headers out of the messages of recognised ethers v5 and viem errors, and does not throw when sanitising fails.

- **WebSocket URLs** — viem's socket errors (`SocketClosedError`, `WebSocketRequestError`, and a `TimeoutError` raised over a socket) carry a `ws://` or `wss://` endpoint in `url`, `message`, `stack` and `metaMessages`. Each is reduced to its origin wherever URLs are reduced.
- **ethers v5 messages** — ethers v5 composes an error's message from every parameter it raised the error with, including the request body and the full response header set. The sanitised message is composed the same way without the request body and without the credential-named headers (`authorization`, `cookie`, `set-cookie`, `www-authenticate` and relatives, and any name containing `token`, `secret`, `api-key`, `password` or `credential`). The reason, status, request method, origin, response body and retry-pacing headers such as `retry-after` remain. This applies to the fetch error itself and to an error that embeds it, such as a `CALL_EXCEPTION` from a contract call or an `UNPREDICTABLE_GAS_LIMIT` from gas estimation.
- **viem messages** — the `Request body:` line is removed from `metaMessages`, `message` and `stack`. The other lines remain.
- **Single pass** — `serializeError` and `VError.toJSON` sanitise an error once and serialise the result as it is. An ethers v5 error under a `VError` wrapper serialises with the same `message`, `status`, `reason`, `requestMethod`, `headers` and `url` as it does at the top level.
- **Sanitising failures** — if sanitising an error throws, `serializeError` returns a record with the error's `name` and its `message` with URLs reduced to their origin; the cause chain is omitted.
