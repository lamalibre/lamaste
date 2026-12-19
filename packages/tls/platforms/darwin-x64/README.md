# @lamalibre/lamaste-tls-darwin-x64

The `lamaste-tls` helper binary for macOS x64 (Intel), built from `packages/tls/helper` by the
release's CI at its tag, with a build provenance attestation.

`@lamalibre/lamaste-tls` lists this package as an optional dependency, so npm installs it only
on macOS x64 (Intel). It is not used directly: `@lamalibre/lamaste-tls` checks the binary against the
SHA-256 its `digests.json` lists for this platform, and runs a private copy of it.
