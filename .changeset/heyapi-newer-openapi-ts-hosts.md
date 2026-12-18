---
'@polygonlabs/zod-to-openapi-heyapi': patch
---

Fix code generation crashing with newer versions of `@hey-api/openapi-ts`

Generation failed with "Illegal mutation of stub symbol" on `@hey-api/openapi-ts` 0.98.2 and with "Symbol finalName has not been resolved yet" on 0.99.0. The plugin now resolves the SDK, `Data` and `Options` symbols it references from other hey-api plugins once they are registered, and no longer filters those lookups on the `tool` meta key that 0.99.0 renamed. Generated output is unchanged. Generation is verified on 0.97.3, 0.98.1, 0.98.2 and 0.99.0.
