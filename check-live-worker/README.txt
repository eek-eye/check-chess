CHECK LIVE RELAY (for the Share button)

This small Cloudflare Worker lets friends watch your board live.
It's free on Cloudflare's Workers Free plan. You only set it up once.

ONE-TIME SETUP (Windows)
1. Install Node.js (LTS) from https://nodejs.org if you don't have it.
2. Open this check-live-worker folder, click the address bar, type  cmd  and press Enter.
3. Run:   npx wrangler login
   (a browser opens: log in to the same Cloudflare account as your license server)
4. Run:   npx wrangler deploy
5. It prints your address, like  https://check-live.YOUR-NAME.workers.dev
   Check already expects  https://check-live.fuchendeonze.workers.dev
   If yours is different, open Check.html (and play.html) in a text editor,
   search for CHECK_LIVE and paste your address there.

That's it. Press Share in Check, then Go live, and send the link to friends.

HOW IT WORKS
- Share creates a private room with a random link (like blundered.fyi/Check.html#watch=k3m8pq2x).
- Only the person who created the room can send moves. Watchers can only watch.
- Up to 200 people can watch one game. Rooms delete themselves 12 hours after the last move.
- It stores only the board position and move list, nothing about anyone's account.
