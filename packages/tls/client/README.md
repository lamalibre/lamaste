# @lamalibre/lamaste-tls

TLS connections for Lamaste's Node clients through `lamaste-tls`, a small helper program that
verifies the server **inside the TLS handshake**, before the client certificate is sent. Node's
own TLS client checks the server only after the handshake, so a listener that holds a panel's
address sees the client certificate first.

The helper binary comes in a platform package, installed by npm as an optional dependency:

| Platform    | Package                               |
| ----------- | ------------------------------------- |
| macOS arm64 | `@lamalibre/lamaste-tls-darwin-arm64` |
| macOS x64   | `@lamalibre/lamaste-tls-darwin-x64`   |
| Linux arm64 | `@lamalibre/lamaste-tls-linux-arm64`  |
| Linux x64   | `@lamalibre/lamaste-tls-linux-x64`    |

Before it runs anything, the client checks the binary against the SHA-256 this package lists
(`digests.json`) and runs a private copy from `~/.lamalibre/lamaste/tls-helper/`.

## Usage

```js
import { locateTlsHelper, helperConnector, runRequest } from '@lamalibre/lamaste-tls';
import { Agent, request } from 'undici';

const verdict = await locateTlsHelper();
if (verdict.status !== 'verified') {
  // 'absent': the helper cannot run here (no package, no usable cache, …) — use another path.
  // 'refused': its bytes or package are wrong — fail.
  console.error(verdict.status, verdict.reason, verdict.detail);
}

// A whole undici dispatcher:
const agent = new Agent({
  connect: helperConnector({
    trust: { anchors: caPem }, // or { system: true }: the store curl reads
    identity: { kind: 'pem', certChain: certPem, key: keyPem }, // or p12, keychain, none
  }),
});
const response = await request('https://panel.example.com/api/health', { dispatcher: agent });

// Or one request (needs undici ^7.8.0 installed, and so Node 20.18.1 or later):
const { status, body } = await runRequest({
  url: 'https://panel.example.com/api/health',
  trust: { anchors: caPem, pinSha256: pin },
  identity: { kind: 'p12', data: p12Bytes, password },
});
```

The package runs on Node 20.4.0 or later; `runRequest` alone loads undici, an optional peer
dependency, which needs Node 20.18.1 or later.

Failures are `TlsHelperError`s (`err.code === 'ERR_LAMASTE_TLS'`), with the helper's verdict in
`err.lamasteTlsCode` (`untrusted`, `pin`, `name`, `expired`, `connect`, `timeout`, `identity`,
`config`, `tls`, the process-boundary codes, or `absent` / `refused`) and `err.reason`.

The design, including what each check is for, is in the repository at
`packages/core/docs/tls-client-helper-design.md`.

## License

[PolyForm Noncommercial 1.0.0](LICENSE.md)
