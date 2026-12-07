# Vendored libraries

SWING serves its libraries from this folder instead of a CDN. That keeps the page working on the
strict Content-Security-Policy (`script-src 'self'`, no third-party script hosts), makes every
version exact, and means a CDN compromise cannot change what runs on the console.

| File | Package | Source | SHA-256 (base64) |
|---|---|---|---|
| `GLTFLoader.js` | three 0.170.0 (MIT) | npm `three@0.170.0`, `examples/jsm/loaders/GLTFLoader.js`, with the sibling utility import adjusted | `nvx1QhDKzLOKVCFehTmlCIxce1/Ht+iAviAcO5Raon4=` |
| `BufferGeometryUtils.js` | three 0.170.0 (MIT) | npm `three@0.170.0`, `examples/jsm/utils/BufferGeometryUtils.js` | `wlt5MOVw6exWFzzTuGbsjS4QAWYw2zk377Q52vHO2/Y=` |
| `three-0.170.0.js` | three 0.170.0 (MIT) | `https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js` | `zh+kGN4WoZSVqfcklVgOMBXXdFwpbTzgSFiX+QLd7fs=` |
| `cannon-es-0.20.0.js` | cannon-es 0.20.0 (MIT) | `https://cdn.jsdelivr.net/npm/cannon-es@0.20.0/dist/cannon-es.js` | `8HAMvTpIKVSUm51YwbD3bcx0dndQKXZHo52MQN1j03w=` |
| `peerjs-1.5.5.js` | peerjs 1.5.5 (MIT) | npm `peerjs@1.5.5`, `dist/peerjs.min.js`, wrapped as an ES module | `ihZbpVaua4DjQFpQVr807NcRagKh/4sJ+EO1PRv+U4c=` |
| `qrcode-1.5.4.js` | qrcode 1.5.4 (MIT) | `https://esm.sh/qrcode@1.5.4` bundle | `RR8nDyADF06eN4iuXgyInezweYTDk2QIsGRPuHWcXZs=` |
| `goatcounter-count.js` | GoatCounter count.js (ISC) | `https://gc.zgo.at/count.js`, fetched 2026-12-07, unmodified (loaded by `stats.js` as a classic script) | `eSt6vSbB+2rmKQaDPgmjASUeJkGBbmnk+Vq6UY8/4/A=` |

Check them any time:

    openssl dgst -sha256 -binary vendor/three-0.170.0.js | openssl base64 -A

## Updating a library

1. Download the new version, save it as `vendor/<name>-<version>.js`, delete the old file.
2. Change the path in the import map of `index.html` (and `remote.html` for PeerJS).
3. **Recompute the import map hash.** The CSP allows the inline import map by its SHA-256, so any
   edit to that `<script type="importmap">` block (even whitespace) needs a new hash in the
   `Content-Security-Policy` meta tag of the same page:

       node -e "const s=require('fs').readFileSync('index.html','utf8');const m=s.match(/<script type=\"importmap\">([\s\S]*?)<\/script>/)[1];console.log('sha256-'+require('crypto').createHash('sha256').update(m).digest('base64'))"

4. Update the table above, then run the test pages and look for CSP errors in the browser console.

## Why not Subresource Integrity?

SRI (`integrity="sha384-…"`) works on `<script src>` and `<link>`, but browsers do not apply it to
ES modules pulled in through an import map or `import()`. Vendoring gives the same guarantee: the
bytes that run are the bytes committed here, and the CSP only lets scripts load from this origin.
