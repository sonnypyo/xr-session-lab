# Contributing

Use Node 22+ and Chrome. Run `npm ci --ignore-scripts` and `npm test`. Serve the static playground with `python3 -m http.server 8080 -d docs`.

To report a regression, include the smallest event sequence, the browser version, whether WebGL was available and a sanitized JSON trace. State which results came from a real device and which came from the lab.

Good first patches include a test for cancelled callbacks inside a frame, a keyboard-only reproduction guide and a test for unavailable WebGL. Use deterministic steps and callbacks. Keep the browser module self-contained for Playwright injection. Avoid adding hardware assumptions to simulated tests. Include your test command and result in the PR.
