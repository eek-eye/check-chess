CHECK TRAPPER: Check's own chess engine (about 2000 Elo)

It plays like the trap book: it opens with trap lines, then hunts for moves that
set traps, sacrifice material, and bait the opponent into tempting mistakes.

FILES
  engine.js     the board and move generator (verified with perft)
  search.js     the search, the evaluation and the trap personality
  match.js      test matches against Stockfish:  node match.js <elo> <games> <ms> <nodes>
  traptest.js   shows which trap or sacrifice it picks in a few test positions

HOW IT PLAYS
  1. Opening book: the 20 trap lines from the Learn section plus extra trap openings
     (Fried Liver, Danish, Evans, Smith-Morra, Stafford, Traxler, Englund, Budapest,
     Albin, From's, Fishing Pole...). It picks one at random when your move fits.
  2. After the book: a normal alpha-beta search finds the best move, then the trap
     layer looks at nearly-as-good moves and asks "what would a greedy opponent grab
     here, and does that lose?" Moves with a tempting losing reply, real sacrifices,
     and checks get a bonus, as long as the move isn't more than about 0.7 pawns worse
     (1.5 pawns for a big trap or a real sacrifice).
  3. Strength is set by a node limit (60,000 positions per move), so it plays the same
     on fast and slow computers. In test matches against Stockfish's own strength
     limiter that's roughly 2000 (more nodes = stronger: 35,000 tested weaker, around 1700-1900).

The panel runs it in a background worker (the "trapperSrc" script in Check.html), so
the board never freezes while it thinks.
