# Docker restart: stale API address caused gateway errors

The production API and PostgreSQL were healthy while nginx was unhealthy. Requests to `/api/me` and `/healthz` returned 502 because nginx was still connecting to `172.19.0.2:3000`. Docker DNS and the API container showed the API at `172.19.0.3`. Reloading nginx immediately restored JSON 200 responses for both routes. API/worker logs also recorded transient DNS failures during Docker startup; they had recovered with their existing restart policy.

The permanent fix is an nginx shared upstream with Docker DNS, `resolve`, a five-second DNS validity period, and bounded connection/resolution timeouts. The installed nginx version is 1.30.6, which supports this configuration. See [official nginx upstream documentation](https://nginx.org/en/docs/http/ngx_http_upstream_module.html#resolve). Gateway-generated availability/timeout errors now return JSON with 503/504 and no-store caching. Application errors are not intercepted.

The frontend handles non-JSON gateway responses and network failures with clear Arabic messages, preserves cancellation and session expiration, and does not retry writes automatically.

Validation:
- Full web suite: all tests except the previous English `offline` message assertion passed. Updated that assertion to the new Arabic message; all four focused error/recovery tests passed afterward.
- `tools/network/proxy-recovery-test.cjs` starts isolated containers without production ports, volumes, secrets or data. It verified startup without the API, later API availability, an outage, and recovery after moving the mock API from `.10` to `.11`, without restarting/reloading nginx. Query strings, request bodies, forwarded protocol, and application 409 errors were preserved.
- The outage test allows both 503 connection failures and 504 connection timeouts: a removed Docker endpoint can silently time out instead of rejecting a connection. Both produce structured JSON.
- The test removes its isolated containers/network in a finally block.

Only the web image/container is updated for deployment; no database migrations or business data edits are required.
