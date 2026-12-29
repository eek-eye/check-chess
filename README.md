# Check

Check is a chess analysis tool. Play against Stockfish, review your games, and explore chess openings.

- Live site: https://check-chess.pages.dev
- License worker: https://check-license.fuchendeonze.workers.dev

## Files

- `index.html`: landing page.
- `play.html`: the chess analysis app.
- `Check.html`: standalone build of `play.html` with the openings data inlined.
- `openings.json`, `openings-list.json`, `openings-data.js`, `openings-list-data.js`: openings data.
- `firebase-config.js` and `firestore.rules`: Google sign-in inside the online chess panel, saving each player's games to Firestore.
- Google sign-in before checkout on the landing page uses `CHECK_FIREBASE` in `index.html` (Firebase project `check-chess`).
- `check-license-worker.js`: Cloudflare Worker that verifies Stripe subscriptions and issues license keys.

## Configuration

Secrets `STRIPE_SECRET_KEY` and `LICENSE_SECRET` live only in the Cloudflare Worker settings. Set them there, along with `DOWNLOAD_URL`. Do not commit secret values to this repository.

## Local use

Serve this folder with a local web server, for example `python3 -m http.server 8000`, and open http://localhost:8000.
