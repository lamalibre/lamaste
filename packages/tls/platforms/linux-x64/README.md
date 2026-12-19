# @lamalibre/lamaste-tls-linux-x64

The `lamaste-tls` helper binary for Linux x64, static (musl), built from `packages/tls/helper` by the
release's CI at its tag, with a build provenance attestation.

`@lamalibre/lamaste-tls` lists this package as an optional dependency, so npm installs it only
on Linux x64. It is not used directly: `@lamalibre/lamaste-tls` checks the binary against the
SHA-256 its `digests.json` lists for this platform, and runs a private copy of it.
