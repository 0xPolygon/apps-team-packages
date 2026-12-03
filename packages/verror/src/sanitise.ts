/**
 * RPC fetch errors — the ones a JSON-RPC client throws when an HTTP
 * request to a node fails — embed the full request URL (including any
 * `?token=<secret>`, and for some gateways a key in the URL *path*) in
 * multiple places on the error. Shape differs by library:
 *
 *   - **ethers v6** nests it at `err.info.requestUrl` and on the
 *     top-level `err.request`/`err.response` pair; `err.shortMessage`
 *     is a safe summary ("server response 401 Unauthorized", "timeout",
 *     etc.); `err.message` and `err.stack` echo the full URL in their
 *     compound text.
 *   - **ethers v5** exposes it at top-level `err.url`; `err.reason` is a
 *     safe summary ("bad response", "missing response", etc.);
 *     `err.message` and `err.stack` echo the full URL the same way.
 *   - **viem** carries it on a plain `err.url` property, inside its
 *     multi-line compound `message`, and in the `metaMessages` array
 *     that its `BaseError` builds. Every wrapping viem error
 *     (`ContractFunctionExecutionError`, `EstimateGasExecutionError`,
 *     etc.) echoes the URL too because viem builds each parent's
 *     `message` from the child's compound text.
 *
 * If an RPC call fails anywhere a service serialises the error to log
 * output, persisted state (Firestore, status routes), Sentry events, or
 * HTTP response bodies, the token lands wherever that data lands. The
 * leak is independent of which path the error reached: HTTP request
 * handler, cron tick, background consumer, `unhandledRejection`,
 * startup failure — anywhere errors go.
 *
 * Services often wrap the RPC error with a `VError`/`WError` for
 * contextual context ("Failed to fetch block number: <cause>"). The
 * sanitiser walks the `.cause` chain so the detection fires whether the
 * RPC error is the outermost throw or nested one or more levels deep,
 * and the full wrapping chain is preserved in the sanitised clone so
 * operators still see what the service was attempting.
 *
 * ## Redact, don't re-describe
 *
 * The sanitised clone keeps each library's **own field names and
 * structure** — same keys, scrubbed values. A consumer reads
 * `err.response.statusCode` on an ethers v6 error or `err.status` on a
 * viem one exactly as those libraries document, so nothing here invents
 * a parallel vocabulary that would have to be learned, kept in sync, and
 * mapped back.
 *
 * What forces the clone rather than in-place redaction is that the
 * hazardous members are **class instances**: ethers' `FetchRequest`
 * holds the tokenised URL, the auth headers and the request body, and
 * both it and `FetchResponse` keep everything in `#private` fields — so
 * they survive neither `JSON.stringify` nor a spread as anything but
 * `{}`, and their contents are reachable only through getters. viem's
 * `headers` is a fetch `Headers` instance with the same problem. Each is
 * therefore **projected** to a plain object under the same key with the
 * same sub-keys, carrying only the members that cannot hold a
 * credential.
 *
 * This projection is an **egress** step, applied where an error leaves
 * the process (the pino `err` serializer, `serializeError`,
 * `VError.toJSON`). In-process code keeps the genuine ethers/viem
 * instance with its full behaviour; only what gets written out is
 * projected.
 *
 * Lives in `@polygonlabs/verror` rather than `@polygonlabs/logger`
 * because it is an Error primitive — peer with `cause()`, `info()`,
 * `fullStack()` — not a logging concern. Logger was historically the
 * first consumer and remains a consumer (re-exporting for the existing
 * import path), but `serializeError` and `VError.toJSON` now invoke it
 * automatically so any persistence path (not just logs) gets URL
 * stripping by default.
 *
 * Detection is deliberately structural rather than `instanceof`-based, so
 * this package does not depend on ethers or viem. Extend the detectors
 * below when adopting a new RPC library with a similar fingerprint.
 */

/**
 * Reduce any URLs found in a string to their origin (protocol + host).
 * WebSocket URLs are included: viem's socket errors carry a `ws://` or
 * `wss://` endpoint, and a gateway key sits in its path or query exactly as
 * it does over HTTP.
 */
function stripUrlsInPlace(text: string): string {
  return text.replace(/(?:https?|wss?):\/\/[^\s"',)]+/g, (url) => {
    try {
      return new URL(url).origin;
    } catch {
      return '[redacted]';
    }
  });
}

function tryOrigin(url: string): string {
  try {
    return new URL(url).origin;
  } catch {
    return '[redacted]';
  }
}

/**
 * Response headers that are redacted. Everything else is kept.
 *
 * A denylist, not an allowlist, because the job here is to leave the
 * library's own surface alone and remove only what we know is dangerous.
 * We know an `authorization` or `set-cookie` value is a credential; we do
 * *not* know that `x-request-id`, `server`, `age`, `cf-ray` or
 * `x-envoy-upstream-service-time` are unsafe — they are ordinary debug
 * metadata, and dropping them because they weren't on a list nobody
 * maintains loses real diagnostic value for no security gain.
 *
 * The asymmetry with *request* headers is deliberate and load-bearing:
 * a request header set is small and credential-bearing by design (that
 * is where the token is sent), so `projectRequest` drops all of them.
 * Response headers are the opposite — mostly metadata, with a short and
 * well-known sensitive set.
 *
 * Values are URL-stripped regardless, so a header echoing a tokenised
 * URL back is covered by that pass rather than by this list.
 */
const SENSITIVE_HEADER_NAMES = new Set([
  'authorization',
  'proxy-authorization',
  'cookie',
  'set-cookie',
  'set-cookie2',
  'www-authenticate',
  'proxy-authenticate'
]);

/**
 * Substrings that mark a header name as carrying a credential whatever
 * the provider chose to call it — `x-api-key`, `x-amz-security-token`,
 * `x-refresh-secret`. Costs a dropped debug field in the rare false
 * positive; the alternative costs a leak.
 */
const SENSITIVE_HEADER_PATTERNS = [
  'token',
  'secret',
  'api-key',
  'apikey',
  'password',
  'credential'
];

function isSensitiveHeaderName(name: string): boolean {
  return (
    SENSITIVE_HEADER_NAMES.has(name) || SENSITIVE_HEADER_PATTERNS.some((p) => name.includes(p))
  );
}

/**
 * The fetch `Headers` shape viem hands us. ethers uses a plain record, so
 * `forEach` is the discriminator: enumeration (not `get`) is what the
 * prefix match needs.
 */
interface HeadersLike {
  forEach(callback: (value: string, key: string) => void): void;
}

function isHeadersLike(value: object): value is HeadersLike {
  return typeof (value as { forEach?: unknown }).forEach === 'function';
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' ? (value as Record<string, unknown>) : null;
}

/**
 * Project a header bag — a fetch `Headers` instance or a plain record —
 * to a plain record, minus the sensitive names. Names are lowercased so
 * the result is uniform across libraries and case-insensitive lookup
 * isn't needed downstream.
 */
function projectHeaders(headers: unknown): Record<string, string> | undefined {
  const bag = asRecord(headers);
  if (!bag) return undefined;

  const safe: Record<string, string> = {};
  const keep = (value: unknown, key: string): void => {
    const name = key.toLowerCase();
    if (isSensitiveHeaderName(name) || typeof value !== 'string') return;
    safe[name] = stripUrlsInPlace(value);
  };

  if (isHeadersLike(bag)) bag.forEach(keep);
  else for (const [key, value] of Object.entries(bag)) keep(value, key);

  return safe;
}

/**
 * ethers' `FetchResponse` → a plain object under the same key with the
 * same sub-keys. The body is excluded: it is the one member whose size is
 * unbounded, and v6 already exposes the text safely at
 * `info.responseBody`.
 */
function projectResponse(response: unknown): Record<string, unknown> | undefined {
  const source = asRecord(response);
  if (!source) return undefined;

  const projected: Record<string, unknown> = {};
  if (typeof source.statusCode === 'number') projected.statusCode = source.statusCode;
  if (typeof source.statusMessage === 'string') {
    projected.statusMessage = stripUrlsInPlace(source.statusMessage);
  }
  const headers = projectHeaders(source.headers);
  if (headers) projected.headers = headers;
  return projected;
}

/**
 * ethers' `FetchRequest` → a plain object under the same key. Only the
 * URL's origin and the HTTP method: the request headers hold the
 * `authorization` credential and the body holds the JSON-RPC payload,
 * neither of which is ours to republish. The URL is reduced to a bare
 * origin rather than merely having its query stripped, because some
 * gateways put the key in the *path*.
 */
function projectRequest(request: unknown): Record<string, unknown> | undefined {
  const source = asRecord(request);
  if (!source) return undefined;

  const projected: Record<string, unknown> = {};
  if (typeof source.url === 'string') projected.url = tryOrigin(source.url);
  if (typeof source.method === 'string') projected.method = source.method;
  return projected;
}

/**
 * The library-native fields to project onto the sanitised clone: the same
 * key names the library used, with scrubbed values. A `null` detection
 * means "not this library's shape".
 */
type Projection = Record<string, unknown>;

type ErrorLike = Error & Record<string, unknown>;

/**
 * The clones `sanitiseNode` produced. Only these are safe to spread onto a
 * serialised record; an aggregate's members that needed no sanitising stay
 * the caller's own errors in the same list.
 */
const clones = new WeakSet<Error>();

export function isSanitisedClone(err: Error): boolean {
  return clones.has(err);
}

/**
 * A node can echo the request URL back in a response body or in the
 * JSON-RPC error ethers v6 keeps at `info.error`, so URLs in both are
 * reduced to their origin.
 */
function reduceInfoUrls(info: Record<string, unknown>): Record<string, unknown> {
  const safe = { ...info };
  if (typeof safe.responseBody === 'string')
    safe.responseBody = stripUrlsInPlace(safe.responseBody);
  const inner = asRecord(safe.error);
  if (typeof inner?.message === 'string') {
    safe.error = { ...inner, message: stripUrlsInPlace(inner.message) };
  }
  return safe;
}

/**
 * An ethers v6 `CALL_EXCEPTION` raised for a JSON-RPC error carries that
 * error under `info.error` and has no `requestUrl`, so no fingerprint matches.
 */
function isV6CallException(err: ErrorLike): boolean {
  return err.code === 'CALL_EXCEPTION' && asRecord(err.info) !== null;
}

/**
 * Ethers v6 fingerprint: `err.info` is an object containing `requestUrl`.
 * Preserves all other info fields (e.g. `responseStatus`, `responseBody`) so
 * operators keep useful debug context; `requestUrl` is rewritten to its
 * origin, and a node can echo the request URL back in `responseBody`, so
 * URLs in it are reduced to their origin too.
 *
 * `err.response` and `err.request` are the `FetchResponse`/`FetchRequest`
 * instances, projected to plain objects under their own names. Projecting
 * them is the only way they survive at all: their fields are `#private`,
 * so a serialiser sees `{}` where `err.response.statusCode` should be.
 */
function detectV6(err: ErrorLike): Projection | null {
  const info = err.info;
  if (!info || typeof info !== 'object' || !('requestUrl' in info)) return null;

  const safeInfo = reduceInfoUrls(info as Record<string, unknown>);
  if (typeof safeInfo.requestUrl === 'string') {
    safeInfo.requestUrl = tryOrigin(safeInfo.requestUrl);
  }

  const projection: Projection = { info: safeInfo };
  if (typeof err.code === 'string') projection.code = err.code;

  const response = projectResponse(err.response);
  if (response) projection.response = response;
  const request = projectRequest(err.request);
  if (request) projection.request = request;

  return projection;
}

/**
 * Ethers v5 fingerprint: top-level string `err.url` alongside an error code
 * that the v5 web layer raises for RPC HTTP failures. Unlike v6, v5 attaches
 * every `Logger.throwError` param — `url`, `body`, `responseText`,
 * `serverError`, etc. — as top-level properties on the error, so the
 * projection names the safe ones explicitly instead of copying the lot:
 * `url` reduced to its origin, plus `code`, `reason`, `status`,
 * `requestMethod` and the allowlisted `headers`. `body`, `responseText`
 * and `requestBody` sit right next to them and stay out — the request
 * payload is not ours to republish, and the response body is already
 * unbounded text the v5 path never promised to carry.
 */
const V5_CODES = new Set(['SERVER_ERROR', 'TIMEOUT', 'NETWORK_ERROR']);

/**
 * Splits an ethers v5 message — the text the error was raised with (`head`),
 * an optional ` [ See: <docs link> ]`, then every param as `key=<JSON>`, then
 * `code` and `version` — into its head, link and version. String searches
 * rather than one regex: the message is library-supplied and a pattern with
 * overlapping repetitions backtracks badly on a crafted one.
 */
const V5_PARAM_START = /\w+=/y;
const V5_LAST_PARAM = ', version=';

function splitV5Message(message: string): { head: string; link: string; version: string } | null {
  if (!message.endsWith(')')) return null;
  const versionAt = message.lastIndexOf(V5_LAST_PARAM);
  if (versionAt === -1) return null;
  const version = message.slice(versionAt + V5_LAST_PARAM.length, -1);
  if (!/^[^\s,()]+$/.test(version)) return null;

  for (
    let at = message.indexOf(' (');
    at !== -1 && at < versionAt;
    at = message.indexOf(' (', at + 1)
  ) {
    V5_PARAM_START.lastIndex = at + 2;
    if (!V5_PARAM_START.test(message)) continue;
    const before = message.slice(0, at);
    const linkAt = before.lastIndexOf(' [ See: ');
    const hasLink = linkAt !== -1 && before.indexOf(']', linkAt) === before.length - 1;
    return hasLink
      ? { head: before.slice(0, linkAt), link: before.slice(linkAt), version }
      : { head: before, link: '', version };
  }
  return null;
}

function hex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * A v5 param with the request body and credential-named headers taken out.
 * A nested `Error` (the fetch error a `CALL_EXCEPTION` carries under
 * `error`) is reduced to its own enumerable fields, which is what v5's
 * `JSON.stringify` of it printed, minus the same two.
 */
function redactV5Param(key: string, value: unknown): unknown {
  if (key === 'headers') return projectHeaders(value) ?? value;
  if (value instanceof Error) return redactV5Params(value);
  return value;
}

function redactV5Params(err: Error): Record<string, unknown> {
  const params: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(err)) {
    if (key !== 'requestBody') params[key] = redactV5Param(key, value);
  }
  return params;
}

/**
 * ethers v5 composes `message` from every param it raised the error with,
 * so a fetch error's message carries the request body and the full response
 * header set — credentials included — even though the projected fields do
 * not. Rebuild it the way v5 does, from the same params minus the request
 * body and the credential-named headers, so the reason, status, method,
 * URL (origin-stripped afterwards), response body and retry-pacing headers
 * stay readable. Returns `null` for a node that is not a v5 error message.
 */
function rebuildV5Message(err: ErrorLike): string | null {
  const { reason, code } = err;
  if (typeof code !== 'string') return null;
  const parsed = splitV5Message(err.message);
  if (!parsed) return null;
  const { head, link, version } = parsed;

  // `reason` is the head unless the error was also raised with a `reason`
  // param, which overwrites it and is then part of the details.
  const details: string[] = [];
  for (const [key, value] of Object.entries(redactV5Params(err))) {
    if (key === 'code' || (key === 'reason' && reason === head)) continue;
    details.push(
      value instanceof Uint8Array
        ? `${key}=Uint8Array(0x${hex(value)})`
        : `${key}=${String(JSON.stringify(value))}`
    );
  }
  details.push(`code=${code}`, `version=${version}`);
  return `${head}${link} (${details.join(', ')})`;
}

function detectV5(err: ErrorLike): Projection | null {
  const code = typeof err.code === 'string' ? err.code : null;
  const url = typeof err.url === 'string' ? err.url : null;
  if (!code || !url || !V5_CODES.has(code)) return null;

  const info: Record<string, unknown> = { requestUrl: tryOrigin(url) };
  if (typeof err.status === 'number') info.responseStatus = err.status;

  const projection: Projection = { code, info, url: tryOrigin(url) };
  if (typeof err.reason === 'string') projection.reason = stripUrlsInPlace(err.reason);
  if (typeof err.status === 'number') projection.status = err.status;
  if (typeof err.requestMethod === 'string') projection.requestMethod = err.requestMethod;
  const headers = projectHeaders(err.headers);
  if (headers) projection.headers = headers;

  return projection;
}

/**
 * viem writes the request payload into `metaMessages` — and from there into
 * `message` and `stack` — as a single `Request body: <JSON>` line.
 */
const VIEM_REQUEST_BODY_PREFIX = 'Request body:';
const VIEM_REQUEST_BODY_LINE = /^Request body: .*(?:\n|$)/gm;

/**
 * viem fingerprint: any `BaseError` subclass that carries a URL. All five
 * hold it on a plain `err.url` property as well as in `message` and the
 * `metaMessages` array, and viem's own `getUrl` strips only basic-auth
 * credentials — not a `?token=` query or a key in the path — so every one
 * of them leaks without this. `TimeoutError` and `SocketClosedError` in
 * particular are the shapes a failing endpoint produces most often.
 *
 * `metaMessages` being an array is a viem `BaseError`-specific marker;
 * it makes the fingerprint specific enough that an unrelated library
 * happening to share a class name (`TimeoutError` is not a rare one)
 * won't falsely match.
 *
 * The projection keeps viem's own names: `status` (HTTP status, on
 * `HttpRequestError`), `code` (the numeric JSON-RPC code, on
 * `RpcRequestError`), `details` (which for `RpcRequestError` is the
 * JSON-RPC error message), the URL-stripped `metaMessages`, and `url`
 * reduced to its origin. `err.body` is the *request* payload and stays
 * out, and so does the `Request body:` line viem adds to `metaMessages`;
 * `info` stays the empty object viem errors have always serialised with,
 * since viem has no such field of its own.
 */
const VIEM_URL_BEARING_ERRORS = new Set([
  'HttpRequestError',
  'RpcRequestError',
  'TimeoutError',
  'SocketClosedError',
  'WebSocketRequestError'
]);

function detectViem(err: ErrorLike): Projection | null {
  if (!VIEM_URL_BEARING_ERRORS.has(err.name)) return null;
  if (!Array.isArray(err.metaMessages)) return null;

  const projection: Projection = {
    info: {},
    metaMessages: err.metaMessages
      .filter(
        (line: unknown) => !(typeof line === 'string' && line.startsWith(VIEM_REQUEST_BODY_PREFIX))
      )
      .map((line: unknown) => (typeof line === 'string' ? stripUrlsInPlace(line) : line))
  };
  if (typeof err.url === 'string') projection.url = tryOrigin(err.url);
  if (typeof err.status === 'number') projection.status = err.status;
  if (typeof err.code === 'number') projection.code = err.code;
  if (typeof err.details === 'string') projection.details = stripUrlsInPlace(err.details);
  const headers = projectHeaders(err.headers);
  if (headers) projection.headers = headers;

  return projection;
}

/**
 * axios fingerprint: `isAxiosError`. An `AxiosError` carries its whole
 * request `config` — the tokenised URL, the `Authorization` header and the
 * request body — and `toJSON()` returns it, so none of it is copied. The
 * projection keeps axios's own names for what is safe: `response.status` and
 * the origin of `config.url`.
 */
function detectAxios(err: ErrorLike): Projection | null {
  if (err.isAxiosError !== true) return null;

  const projection: Projection = {};
  const url = asRecord(err.config)?.url;
  if (typeof url === 'string') projection.config = { url: tryOrigin(url) };
  const status = asRecord(err.response)?.status;
  if (typeof status === 'number') projection.response = { status };
  return projection;
}

/**
 * Walk an error's chain of nested errors into a flat, cycle-safe array.
 *
 * `.cause` covers `VError` and native `new Error(msg, { cause })`. `.error`
 * is followed as a fallback because **ethers v5 nests under `.error`, not
 * `.cause`**: a contract revert surfaces as a `CALL_EXCEPTION` whose
 * `.error` is the `SERVER_ERROR` that actually carries `url` with the
 * credential in it. Following only `.cause` left that node unreachable, so
 * no detector ever saw the fingerprint, nothing was stripped, and the outer
 * error's `message` — which v5 builds by stringifying every param, the
 * nested error included — published the token. Verified against a real
 * ethers 5.8 contract call against a reverting node.
 *
 * This only makes the nodes reachable; what counts as a hit is decided in
 * `sanitiseChain`.
 */
function walkCauseChain(err: Error): Error[] {
  const chain: Error[] = [];
  const visited = new Set<Error>();
  let current: Error | null = err;
  while (current && !visited.has(current)) {
    visited.add(current);
    chain.push(current);
    const link: unknown =
      (current as { cause?: unknown }).cause ?? (current as { error?: unknown }).error;
    current = link instanceof Error ? link : null;
  }
  return chain;
}

type TextScrub = (text: string) => string;

/**
 * The scrub applied to every node's `message`, `stack` and
 * `shortMessage`. Wrappers fold their cause's message into their own
 * (`VError` appends it; v5 stringifies a nested error into its params), so
 * the redactions below run on every node of the chain, not only the
 * detected one:
 *
 *   - each ethers v5 message in the chain is swapped for its rebuilt form
 *     wherever it appears verbatim (`rebuildV5Message`);
 *   - when viem was detected, its `Request body:` lines are dropped;
 *   - every URL is then reduced to its origin.
 */
function textScrubFor(chain: Error[], detections: (Projection | null)[]): TextScrub {
  const replacements: [string, string][] = [];
  for (const node of chain) {
    const rebuilt = rebuildV5Message(node as ErrorLike);
    if (rebuilt !== null && rebuilt !== node.message) replacements.push([node.message, rebuilt]);
  }
  // Longest first, so an outer message is replaced whole before any inner
  // message it might contain.
  replacements.sort(([a], [b]) => b.length - a.length);
  const viem = chain.some((node, i) => detections[i] && VIEM_URL_BEARING_ERRORS.has(node.name));

  return (text) => {
    let scrubbed = text;
    for (const [original, rebuilt] of replacements) {
      scrubbed = scrubbed.split(original).join(rebuilt);
    }
    if (viem) scrubbed = scrubbed.replace(VIEM_REQUEST_BODY_LINE, '');
    return stripUrlsInPlace(scrubbed);
  };
}

/**
 * Produce a safe clone of a single error node. Called once per chain
 * node during sanitisation:
 *
 *   - `message` and `stack` are always scrubbed (`textScrubFor`): URLs
 *     reduced to their origin, ethers v5 request bodies and credential
 *     headers and viem request-body lines removed. Defence in depth: a
 *     wrapping `VError` may have folded its cause's compound message, and
 *     any node could carry a URL in its text for reasons we don't control.
 *   - `shortMessage` is preserved (URL-stripped) so downstream serialisation
 *     — `serializeError`'s plain-Error branch and any consumer reading
 *     `err.shortMessage` directly — keeps the cleaner summary text rather
 *     than collapsing to the full compound `message`.
 *   - If this node is the detected RPC fetch error, the detector's
 *     projection is assigned over it: the library's own keys, carrying
 *     scrubbed values, with class instances replaced by plain objects of
 *     the same shape. Fields the projection doesn't name are dropped, so
 *     v5's `body`/`responseText`/`requestBody` and every library's
 *     request headers never reach the clone.
 *   - If it is not the RPC node, its own enumerable string, number and
 *     boolean fields (`statusCode`, a `url` string) are copied, strings
 *     reduced to their origin; objects stay out, since they may be live
 *     library instances or hold credentials.
 *   - If it is not the RPC node but carries a generic `info` (typical
 *     VError), that info is preserved as-is. We do not deep-scrub VError
 *     info values: callers own that namespace, and collateral URL-stripping
 *     could mangle intentional data.
 *   - `code` is propagated if present, and overridden by the projection
 *     when the library's own code is not a string (viem's numeric
 *     JSON-RPC code).
 *
 * The clone is a plain `Error` with plain-object fields throughout, which
 * is what lets `serializeError` spread it: everything on it is already
 * safe and already serialisable.
 */
function sanitiseNode(e: Error, projection: Projection | null, scrub: TextScrub): Error {
  const clone = new Error(scrub(e.message));
  clones.add(clone);
  if (!projection) {
    for (const [key, value] of Object.entries(e)) {
      if (typeof value === 'string') (clone as ErrorLike)[key] = stripUrlsInPlace(value);
      else if (typeof value === 'number' || typeof value === 'boolean') {
        (clone as ErrorLike)[key] = value;
      }
    }
  }
  clone.name = e.name;
  if (e.stack) clone.stack = scrub(e.stack);

  const source = e as ErrorLike;
  const sourceShortMessage = source.shortMessage;
  if (typeof sourceShortMessage === 'string') {
    (clone as ErrorLike).shortMessage = scrub(sourceShortMessage);
  }
  if (typeof source.code === 'string') (clone as ErrorLike).code = source.code;

  if (projection) {
    Object.assign(clone, projection);
  } else if (source.info && typeof source.info === 'object') {
    (clone as ErrorLike).info = isV6CallException(source)
      ? reduceInfoUrls(source.info as Record<string, unknown>)
      : source.info;
  }
  return clone;
}

/**
 * If `err` — or any error in its `.cause` chain — looks like an ethers v5,
 * ethers v6, or viem RPC fetch error, or carries a URL in its `message`,
 * `stack` or `shortMessage`, returns a sanitised clone of the error: the
 * full cause chain is preserved node-for-node with every URL reduced to its
 * origin, a detected node's own fields projected to scrubbed values under
 * the library's own key names, and intermediate `VError`/`WError` wrappers
 * kept intact with their own `info` and stack traces. A URL in the text
 * is enough because an RPC server can echo the request URL inside a
 * JSON-RPC error message, which the client raises without any library
 * fingerprint. Returns `null` when the chain has neither, letting the
 * caller fall through to default handling.
 *
 * Because the projection keeps native names, a consumer that needs to
 * classify a failure it is about to retry — rate-limited vs upstream 5xx
 * vs an empty-bodied gateway timeout — reads the same fields the library
 * documents (`err.response.statusCode`, `err.status`,
 * `err.response.headers['retry-after']`) rather than fields invented
 * here, and needs no separate capture at the throw site.
 *
 * Preserving the chain matters: a service that wraps an RPC failure with
 * `new VError('failed to fetch block number', { cause: rpcErr })` logs a
 * full picture of "what was being attempted" and "why the RPC refused it".
 * Flattening the chain to a single RPC-only clone throws away the first
 * half — which is exactly the half operators reach for when debugging.
 *
 * @internal
 *
 * Prefer `serializeError` / `VError.toJSON` for any serialisation path —
 * they call this function at their entry, so logs, status routes, Sentry
 * events, Firestore documents, and `JSON.stringify(err)` are all safe by
 * default without the caller knowing this function exists. This export
 * is a building block for the narrow set of pipelines that need an
 * `Error`-in/`Error`-out sanitiser rather than a serialised `Record`:
 * the canonical example is `@polygonlabs/logger`'s pino `err` serializer,
 * which feeds the sanitised clone into pino's `stdSerializers.err` to
 * inherit pino's standard error shape. Adding a new direct call site is
 * a signal to review whether `serializeError` would do — almost always
 * the answer is yes.
 */
export function sanitiseRpcFetchError(err: unknown): Error | null {
  if (!(err instanceof Error)) return null;
  try {
    return sanitiseChain(err);
  } catch {
    // An error this module cannot sanitise must not make serialisation
    // throw, and its text cannot be trusted: keep the name and the message
    // with its URLs reduced to origins.
    const minimal = new Error(stripUrlsInPlace(String(err.message)));
    minimal.name = err.name;
    return minimal;
  }
}

/**
 * The members of an `AggregateError` (`Promise.any`) or `MultiError` are
 * errors in their own right, outside the `.cause` chain. Returns the member
 * list with each one sanitised, or `null` when none of them needed it.
 */
function sanitiseMembers(node: Error): unknown[] | null {
  const { errors } = node as ErrorLike;
  if (!Array.isArray(errors)) return null;
  const safe = errors.map((m: unknown) => (m instanceof Error ? sanitiseRpcFetchError(m) : null));
  return safe.some((m) => m !== null) ? errors.map((m: unknown, i) => safe[i] ?? m) : null;
}

function hasUrlToReduce(node: Error): boolean {
  const { shortMessage } = node as ErrorLike;
  const inner = isV6CallException(node as ErrorLike)
    ? asRecord(asRecord((node as ErrorLike).info)?.error)?.message
    : undefined;
  return [node.message, node.stack, shortMessage, inner].some(
    (text) => typeof text === 'string' && stripUrlsInPlace(text) !== text
  );
}

function sanitiseChain(err: Error): Error | null {
  const chain = walkCauseChain(err);
  // Detect per-node so the rebuild applies only to the RPC node, leaving
  // any intermediate wrappers' info fields intact.
  const detections = chain.map(
    (node) =>
      detectV6(node as ErrorLike) ??
      detectV5(node as ErrorLike) ??
      detectViem(node as ErrorLike) ??
      detectAxios(node as ErrorLike)
  );
  const members = chain.map(sanitiseMembers);
  // A node whose text carries a URL is a hit too: an RPC server can echo the
  // request URL inside a JSON-RPC error message, and the client then raises
  // an error with no library fingerprint at all.
  const hit =
    detections.some((d) => d !== null) ||
    chain.some(hasUrlToReduce) ||
    members.some((m) => m !== null);
  if (!hit) return null;

  const scrub = textScrubFor(chain, detections);
  const clones = chain.map((node, i) => {
    const clone = sanitiseNode(node, detections[i] ?? null, scrub);
    const safeMembers = members[i];
    if (safeMembers) (clone as ErrorLike).errors = safeMembers;
    return clone;
  });
  for (let i = 0; i < clones.length - 1; i++) {
    const link = clones[i];
    const next = clones[i + 1];
    if (link && next) (link as ErrorLike).cause = next;
  }

  return clones[0] ?? null;
}
