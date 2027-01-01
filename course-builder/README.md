# Check course builder

Builds the opening courses in Learn → Openings with Stockfish.

- `courses.js` — course list: name, side you learn, starting moves, how many lines, and optional preferred moves.
- `build.js` — builds each course into `out/<name>.json`. Run `node build.js 0 2` and `node build.js 1 2` to use two cores. Set the path to Stockfish at the top.
- `assemble.js` — turns `out/*.json` into the `CHECK_COURSES` data that goes into play.html / Check.html.

How a course is built: on your moves it plays Stockfish's best move (or your preferred system move if it's within the margin); on the opponent's moves it branches into every reasonable reply (Stockfish MultiPV, within 0.9–1.6 pawns of the best), shallowest first, until the course has enough lines. A line ends after about 6–10 of your moves, or as soon as you're clearly winning.
