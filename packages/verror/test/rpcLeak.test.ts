import type { AddressInfo } from 'node:net';
import type { Duplex } from 'node:stream';

import { createHash } from 'node:crypto';
import http from 'node:http';

import { Contract, FetchRequest, JsonRpcProvider, Network } from 'ethers';
import ethersV5 from 'ethers-v5';
import {
  createPublicClient,
  SocketClosedError,
  TimeoutError,
  http as viemHttp,
  webSocket,
  WebSocketRequestError
} from 'viem';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { sanitiseRpcFetchError } from '../src/sanitise.ts';
import { serializeError, VError } from '../src/verror.ts';

/**
 * End-to-end leak regression: drives the *real* ethers v5, ethers v6 and
 * viem clients against a local node that fails in every way a node fails,
 * and asserts no credential reaches the serialised error.
 *
 * Hand-written error fixtures cannot answer "does a key leak?" — they only
 * prove the sanitiser handles the shape the author imagined. Two real leaks
 * were found this way and would not have been found otherwise: viem's
 * `TimeoutError` fell outside the fingerprint, and ethers v5 nests its
 * inner error under `.error` rather than `.cause`, hiding the node that
 * carried the URL. Re-run this whenever the sanitiser changes or any of the
 * three clients takes a major bump.
 *
 * The credential is planted in all three places a gateway puts one: the URL
 * path (our node gateway's style), the query string, and a request header.
 *
 * Out of scope, deliberately: a provider that prints a bare, non-URL secret
 * as prose inside its own response body. `stripUrlsInPlace` rewrites URLs;
 * it cannot recognise an arbitrary credential in free text, and response
 * bodies are carried by design (ethers v6 exposes `info.responseBody`).
 */
const PATH_KEY = 'PATHKEY-9f2b41c8';
const QUERY_TOKEN = 'QUERYTOKEN-77ab3e10';
const AUTH_HEADER = 'AUTHBEARER-c41d9f22';
// Planted in the JSON-RPC request body and in credential-named response
// headers. ethers v5 composes its message from both; viem writes the request
// body into `metaMessages` and the message.
const REQUEST_MARKER = '0xREQBODY5e1f0a3d';
const RESPONSE_SECRET = 'RESPSECRET-a83c27e4';
const SECRETS = { PATH_KEY, QUERY_TOKEN, AUTH_HEADER, REQUEST_MARKER, RESPONSE_SECRET };

const ABI = [
  {
    name: 'balanceOf',
    type: 'function',
    stateMutability: 'view',
    inputs: [{ name: 'a', type: 'address' }],
    outputs: [{ name: '', type: 'uint256' }]
  }
] as const;
const ADDRESS = '0x1111111111111111111111111111111111111111';
const CLIENT_TIMEOUT_MS = 400;

type Mode =
  | 'unauthorised'
  | 'rateLimited'
  | 'serverErrorHtml'
  | 'gatewayTimeoutEmpty'
  | 'malformedJson'
  | 'jsonRpcError'
  | 'revert'
  | 'connectionReset'
  | 'slow'
  | 'credentialHeaders';

/**
 * Fails the way a node fails. `eth_chainId` is always answered so each
 * client gets past its handshake and issues the call under test.
 */
function createNode(mode: Mode): http.Server {
  return http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString();
      const parsed: unknown = raw === '' ? {} : JSON.parse(raw);
      const first = Array.isArray(parsed) ? parsed[0] : parsed;
      const call = (first ?? {}) as { id?: number; method?: string };
      const id = call.id ?? 1;

      const send = (status: number, body: unknown, headers: Record<string, string> = {}): void => {
        res.writeHead(status, { 'content-type': 'application/json', ...headers });
        res.end(typeof body === 'string' ? body : JSON.stringify(body));
      };

      if (call.method === 'eth_chainId' && mode !== 'connectionReset' && mode !== 'slow') {
        send(200, { jsonrpc: '2.0', id, result: '0x1' });
        return;
      }

      switch (mode) {
        case 'unauthorised':
          send(401, { error: { code: -32001, message: 'unauthorized' } });
          return;
        case 'rateLimited':
          // Alongside the retry hints, two response headers that must be
          // dropped and one that echoes the tokenised URL back at us.
          send(
            429,
            { error: { code: -32005, message: 'rate limit exceeded' } },
            {
              'retry-after': '30',
              'credits-rate-reset': '12',
              'x-request-id': 'req-8f21',
              'set-cookie': `sess=${PATH_KEY}`,
              'x-api-key': PATH_KEY,
              'x-upstream-url': `http://127.0.0.1:1/rpc/${PATH_KEY}?token=${QUERY_TOKEN}`
            }
          );
          return;
        case 'serverErrorHtml':
          send(500, '<html><body>upstream failure</body></html>', { 'content-type': 'text/html' });
          return;
        case 'gatewayTimeoutEmpty':
          res.writeHead(504, { 'content-type': 'application/json' });
          res.end();
          return;
        case 'malformedJson':
          send(200, '{ not json ');
          return;
        case 'jsonRpcError':
          send(200, { jsonrpc: '2.0', id, error: { code: -32000, message: 'internal error' } });
          return;
        case 'revert':
          // No `data`: the shape that makes ethers v5 raise a real
          // CALL_EXCEPTION wrapping the fetch error under `.error`.
          send(200, {
            jsonrpc: '2.0',
            id,
            error: { code: -32000, message: 'execution reverted: Insufficient balance' }
          });
          return;
        case 'connectionReset':
          res.socket?.destroy();
          return;
        case 'slow':
          setTimeout(() => send(200, { jsonrpc: '2.0', id, result: '0x1' }), CLIENT_TIMEOUT_MS * 8);
          return;
        case 'credentialHeaders':
          // A 5xx (not 429, which ethers v5 retries until it times out) so
          // ethers v5 raises 'bad response' with the headers in its message.
          send(
            500,
            { error: 'upstream unavailable' },
            {
              'retry-after': '30',
              'www-authenticate': `Bearer error="${RESPONSE_SECRET}"`,
              'x-auth-token': RESPONSE_SECRET,
              'set-cookie': `sess=${RESPONSE_SECRET}`
            }
          );
          return;
      }
    });
  });
}

/** Every secret found anywhere in a serialised structure. */
function leaks(value: unknown, found = new Set<string>(), seen = new Set<object>()): string[] {
  if (typeof value === 'string') {
    for (const [name, secret] of Object.entries(SECRETS)) {
      if (value.includes(secret)) found.add(name);
    }
    return [...found];
  }
  if (value === null || typeof value !== 'object' || seen.has(value)) return [...found];
  seen.add(value);
  for (const nested of Object.values(value)) leaks(nested, found, seen);
  return [...found];
}

const CLIENTS = {
  'ethers v5': async ({ url, revert }: { url: string; revert: boolean }): Promise<unknown> => {
    const provider = new ethersV5.providers.StaticJsonRpcProvider(
      { url, headers: { authorization: `Bearer ${AUTH_HEADER}` }, timeout: CLIENT_TIMEOUT_MS },
      1
    );
    if (revert) return new ethersV5.Contract(ADDRESS, ABI, provider).balanceOf(ADDRESS);
    return provider.getBlockNumber();
  },
  'ethers v6': async ({ url, revert }: { url: string; revert: boolean }): Promise<unknown> => {
    const request = new FetchRequest(url);
    request.setHeader('authorization', `Bearer ${AUTH_HEADER}`);
    request.timeout = CLIENT_TIMEOUT_MS;
    const provider = new JsonRpcProvider(request, Network.from(1), {
      staticNetwork: true,
      batchMaxCount: 1
    });
    if (revert) return new Contract(ADDRESS, ABI, provider).balanceOf(ADDRESS);
    return provider.getBlockNumber();
  },
  viem: async ({ url, revert }: { url: string; revert: boolean }): Promise<unknown> => {
    const client = createPublicClient({
      transport: viemHttp(url, {
        timeout: CLIENT_TIMEOUT_MS,
        retryCount: 0,
        fetchOptions: { headers: { authorization: `Bearer ${AUTH_HEADER}` } }
      })
    });
    if (revert) {
      return client.readContract({
        address: ADDRESS,
        abi: ABI,
        functionName: 'balanceOf',
        args: [ADDRESS]
      });
    }
    return client.getBlockNumber();
  }
} as const;

const MODES: Mode[] = [
  'unauthorised',
  'rateLimited',
  'serverErrorHtml',
  'gatewayTimeoutEmpty',
  'malformedJson',
  'jsonRpcError',
  'revert',
  'connectionReset',
  'slow',
  'credentialHeaders'
];

describe('RPC credential leaks — real clients against a failing node', { timeout: 30000 }, () => {
  let server!: http.Server;
  let url!: string;

  const start = async (mode: Mode): Promise<void> => {
    server = createNode(mode);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as AddressInfo;
    url = `http://127.0.0.1:${port}/rpc/${PATH_KEY}?token=${QUERY_TOKEN}`;
  };
  const stop = async (): Promise<void> => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  };

  for (const mode of MODES) {
    describe(mode, () => {
      beforeAll(async () => start(mode));
      afterAll(stop);

      for (const [client, call] of Object.entries(CLIENTS)) {
        it(`${client}: no credential survives serialisation`, async () => {
          let caught: unknown;
          try {
            // credentialHeaders runs a contract call so ethers v5 nests the
            // fetch error (headers and request body included) in a
            // CALL_EXCEPTION whose message stringifies it.
            await call({ url, revert: mode === 'revert' || mode === 'credentialHeaders' });
          } catch (error) {
            caught = error;
          }
          // ethers v5 decodes some error responses into a result rather than
          // throwing; nothing to assert when the call resolved.
          if (!(caught instanceof Error)) return;

          // The raw error is expected to carry the credential — that is the
          // whole reason the sanitiser exists. Guards the fixture itself:
          // if this stops holding, the scenario stopped exercising the leak.
          const wrapped = new VError('fetching block number', {
            cause: caught,
            info: { attempt: 1 }
          });
          expect(leaks(serializeError(caught))).deep.equal([]);
          expect(leaks(serializeError(wrapped))).deep.equal([]);
          expect(leaks(JSON.parse(JSON.stringify(wrapped)))).deep.equal([]);
        });
      }
    });
  }
});

describe('RPC credential leaks — the unsanitised error really does carry the secret', () => {
  // Without this, every assertion above could pass because the scenarios
  // stopped reaching the node at all.
  let server!: http.Server;
  let url!: string;

  beforeAll(async () => {
    server = createNode('rateLimited');
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as AddressInfo;
    url = `http://127.0.0.1:${port}/rpc/${PATH_KEY}?token=${QUERY_TOKEN}`;
  });
  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it('ethers v6 raw error carries the URL credentials before sanitisation', async () => {
    const request = new FetchRequest(url);
    request.timeout = CLIENT_TIMEOUT_MS;
    const provider = new JsonRpcProvider(request, Network.from(1), {
      staticNetwork: true,
      batchMaxCount: 1
    });
    let caught: unknown;
    try {
      await provider.getBlockNumber();
    } catch (error) {
      caught = error;
    }
    expect(caught).instanceOf(Error);
    expect(leaks(caught)).members(['PATH_KEY', 'QUERY_TOKEN']);
  });
});

/** One raw JSON-RPC call per client, with the marker in the request params. */
const RAW_CALLS = {
  'ethers v5': async (url: string): Promise<unknown> => {
    const provider = new ethersV5.providers.StaticJsonRpcProvider(
      { url, timeout: CLIENT_TIMEOUT_MS },
      1
    );
    return provider.send('eth_getBalance', [REQUEST_MARKER, 'latest']);
  },
  'ethers v6': async (url: string): Promise<unknown> => {
    const request = new FetchRequest(url);
    request.timeout = CLIENT_TIMEOUT_MS;
    const provider = new JsonRpcProvider(request, Network.from(1), {
      staticNetwork: true,
      batchMaxCount: 1
    });
    return provider.send('eth_getBalance', [REQUEST_MARKER, 'latest']);
  },
  viem: async (url: string): Promise<unknown> => {
    const client = createPublicClient({
      transport: viemHttp(url, { timeout: CLIENT_TIMEOUT_MS, retryCount: 0 })
    });
    return client.request({ method: 'eth_getBalance', params: [REQUEST_MARKER, 'latest'] });
  }
} as const;

async function caughtFrom(call: () => Promise<unknown>): Promise<Error> {
  try {
    await call();
  } catch (error) {
    if (error instanceof Error) return error;
  }
  throw new Error('expected the call to fail with an Error');
}

function expectNoLeaks(caught: Error): void {
  const wrapped = new VError('fetching balance', { cause: caught });
  expect(leaks(serializeError(caught))).deep.equal([]);
  expect(leaks(serializeError(wrapped))).deep.equal([]);
  expect(leaks(JSON.parse(JSON.stringify(wrapped)))).deep.equal([]);
}

describe('RPC request bodies and credential response headers', { timeout: 30000 }, () => {
  for (const mode of ['credentialHeaders', 'serverErrorHtml', 'slow'] as const) {
    describe(mode, () => {
      let server!: http.Server;
      let origin!: string;
      let url!: string;

      beforeAll(async () => {
        server = createNode(mode);
        await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
        const { port } = server.address() as AddressInfo;
        origin = `http://127.0.0.1:${port}`;
        url = `${origin}/rpc/${PATH_KEY}?token=${QUERY_TOKEN}`;
      });
      afterAll(async () => {
        await new Promise<void>((resolve) => server.close(() => resolve()));
      });

      for (const [client, call] of Object.entries(RAW_CALLS)) {
        it(`${client}: neither the request body nor a credential header survives`, async () => {
          expectNoLeaks(await caughtFrom(() => call(url)));
        });
      }

      if (mode === 'credentialHeaders') {
        it('ethers v5: the message keeps reason, status, retry hint, method and origin', async () => {
          const record = serializeError(await caughtFrom(() => RAW_CALLS['ethers v5'](url)));
          const message = String(record?.message);
          expect(message).match(/^bad response \(/);
          expect(message).include('status=500');
          expect(message).include('"retry-after":"30"');
          expect(message).include('requestMethod="POST"');
          expect(message).include(`url="${origin}"`);
        });

        it('viem: metaMessages keep the status and origin lines', async () => {
          const record = serializeError(await caughtFrom(() => RAW_CALLS.viem(url)));
          expect(record)
            .property('metaMessages')
            .deep.equal(['Status: 500', `URL: ${origin}`]);
        });
      }
    });
  }
});

type SocketMode = 'closeOnRequest' | 'silent';

/**
 * A WebSocket node that completes the handshake and then either closes on
 * the first request (viem raises SocketClosedError) or never answers (viem
 * raises TimeoutError, which carries the request body). The handshake is
 * written by hand so the suite needs no WebSocket server dependency.
 */
function createSocketNode(mode: SocketMode, sockets: Set<Duplex>): http.Server {
  const server = http.createServer();
  server.on('upgrade', (req, socket) => {
    sockets.add(socket);
    const accept = createHash('sha1')
      .update(`${String(req.headers['sec-websocket-key'])}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`)
      .digest('base64');
    socket.write(
      `HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`
    );
    if (mode === 'closeOnRequest') {
      // Close frame, status 1000.
      socket.once('data', () => socket.end(Buffer.from([0x88, 0x02, 0x03, 0xe8])));
    }
  });
  return server;
}

describe('RPC credential leaks — viem over WebSocket', { timeout: 30000 }, () => {
  for (const mode of ['closeOnRequest', 'silent'] as const) {
    describe(mode, () => {
      const sockets = new Set<Duplex>();
      let server!: http.Server;
      let url!: string;

      beforeAll(async () => {
        server = createSocketNode(mode, sockets);
        await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
        const { port } = server.address() as AddressInfo;
        url = `ws://127.0.0.1:${port}/rpc/${PATH_KEY}?token=${QUERY_TOKEN}`;
      });
      afterAll(async () => {
        for (const socket of sockets) socket.destroy();
        await new Promise<void>((resolve) => server.close(() => resolve()));
      });

      it('viem: no credential or request body survives serialisation', async () => {
        const client = createPublicClient({
          transport: webSocket(url, {
            timeout: CLIENT_TIMEOUT_MS,
            retryCount: 0,
            reconnect: false
          })
        });
        const caught = await caughtFrom(() =>
          client.request({ method: 'eth_getBalance', params: [REQUEST_MARKER, 'latest'] })
        );
        expect(caught.name).oneOf(['SocketClosedError', 'TimeoutError']);
        expectNoLeaks(caught);
        expect(serializeError(caught)).property('url').equal(new URL(url).origin);
      });
    });
  }

  it('wss: every viem socket error class is reduced to the origin', () => {
    const wss = `wss://rpc.example.test/rpc/${PATH_KEY}?token=${QUERY_TOKEN}`;
    const body = { method: 'eth_getBalance', params: [REQUEST_MARKER, 'latest'] };
    for (const error of [
      new SocketClosedError({ url: wss }),
      new TimeoutError({ body, url: wss }),
      new WebSocketRequestError({ body, url: wss, details: 'Socket is closed.' })
    ]) {
      expectNoLeaks(error);
      expect(serializeError(error)).property('url').equal('wss://rpc.example.test');
    }
  });
});

/**
 * Every node of a sanitised chain as plain data: name, message, stack and
 * each own field. Two passes must produce the same snapshot.
 */
function chainSnapshot(err: Error | null): unknown[] {
  const nodes: unknown[] = [];
  let node: unknown = err;
  while (node instanceof Error) {
    const fields = Object.entries(node).filter(([key]) => key !== 'cause');
    nodes.push(
      JSON.parse(
        JSON.stringify({
          name: node.name,
          message: node.message,
          stack: node.stack,
          ...Object.fromEntries(fields)
        })
      )
    );
    node = (node as { cause?: unknown }).cause;
  }
  return nodes;
}

/**
 * `serializeError` and `VError.toJSON` sanitise a chain and then sanitise
 * its clones again (the cause recursion, and toJSON handing its clone to
 * serializeError), so a second pass over a sanitised error must change
 * nothing.
 */
function expectIdempotent(caught: Error): void {
  const once = sanitiseRpcFetchError(caught);
  expect(once).instanceOf(Error);
  const twice = sanitiseRpcFetchError(once);
  expect(chainSnapshot(twice)).deep.equal(chainSnapshot(once));
  expect(leaks(chainSnapshot(twice))).deep.equal([]);

  // The paths that do the second pass agree with a single pass.
  const wrapped = new VError('fetching balance', { cause: caught });
  const single = chainSnapshot(sanitiseRpcFetchError(wrapped));
  const viaSerialize = serializeError(wrapped);
  const viaToJson: unknown = JSON.parse(JSON.stringify(wrapped));
  expect(viaSerialize).nested.property('cause.message').equal(once?.message);
  expect(viaToJson).nested.property('cause.message').equal(once?.message);
  expect(viaSerialize)
    .property('message')
    .equal((single[0] as { message: string }).message);
  expect(viaToJson)
    .property('message')
    .equal((single[0] as { message: string }).message);
}

describe('RPC sanitisation is idempotent', { timeout: 30000 }, () => {
  let server!: http.Server;
  let url!: string;
  const sockets = new Set<Duplex>();
  let socketServer!: http.Server;
  let socketUrl!: string;

  beforeAll(async () => {
    server = createNode('credentialHeaders');
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/rpc/${PATH_KEY}?token=${QUERY_TOKEN}`;
    socketServer = createSocketNode('silent', sockets);
    await new Promise<void>((resolve) => socketServer.listen(0, '127.0.0.1', resolve));
    socketUrl = `ws://127.0.0.1:${(socketServer.address() as AddressInfo).port}/rpc/${PATH_KEY}?token=${QUERY_TOKEN}`;
  });
  afterAll(async () => {
    for (const socket of sockets) socket.destroy();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await new Promise<void>((resolve) => socketServer.close(() => resolve()));
  });

  it('ethers v5 fetch error: the rebuilt message survives a second pass', async () => {
    const caught = await caughtFrom(() => RAW_CALLS['ethers v5'](url));
    expectIdempotent(caught);
    expect(serializeError(new VError('x', { cause: caught })))
      .nested.property('cause.message')
      .include('body=');
  });

  it('ethers v5 CALL_EXCEPTION: the nested rebuild and wrapper replacement survive a second pass', async () => {
    expectIdempotent(await caughtFrom(() => CLIENTS['ethers v5']({ url, revert: true })));
  });

  it('viem over HTTP: the request-body line removal survives a second pass', async () => {
    expectIdempotent(await caughtFrom(() => RAW_CALLS.viem(url)));
  });

  it('viem over WebSocket: the ws URL reduction survives a second pass', async () => {
    const client = createPublicClient({
      transport: webSocket(socketUrl, {
        timeout: CLIENT_TIMEOUT_MS,
        retryCount: 0,
        reconnect: false
      })
    });
    expectIdempotent(
      await caughtFrom(() =>
        client.request({ method: 'eth_getBalance', params: [REQUEST_MARKER, 'latest'] })
      )
    );
  });
});
