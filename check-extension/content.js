// Review in Check: adds a button to finished Chess.com and Lichess games that opens them in Check for a full review.
// It reads nothing from the page except the address, and it hides itself while a game is being played.
(() => {
  const CHECK_URL = "https://blundered.fyi/Check.html";

  const LICHESS_PAGES = /^(training|analysis|study|broadcast|tournament|swiss|editor|paste|insights|practice|streamer|coach|tutorial|features|settings|account|preferences|variant|learn|racer|storm|streak)$/i;

  function gameLink() {
    const { hostname, pathname, origin } = location;
    if (hostname.endsWith("chess.com")) {
      const m = pathname.match(/^\/(?:analysis\/)?game\/(?:(live|daily)\/)?(\d+)/);
      return m ? `${origin}/game/${m[1] || "live"}/${m[2]}` : null;
    }
    if (hostname === "lichess.org") {
      const m = pathname.match(/^\/([A-Za-z0-9]{8})(?:[A-Za-z0-9]{4})?(\/(white|black))?\/?$/);
      return m && !LICHESS_PAGES.test(m[1]) ? `${origin}/${m[1]}${m[2] || ""}` : null;
    }
    return null;
  }

  // A clock that is ticking means the game is still going: no button then (fair play).
  function gameRunning() {
    return !!document.querySelector(".clock-player-turn, .clock-running, .rclock.running");
  }

  let btn = null;
  function makeButton() {
    btn = document.createElement("a");
    btn.id = "check-review-btn";
    btn.href = "#";
    btn.innerHTML = '<span aria-hidden="true">♞</span> Review in Check';
    btn.title = "Open this finished game in Check for a full review";
    btn.addEventListener("click", (e) => {
      e.preventDefault();
      const link = gameLink();
      if (!link || gameRunning()) return;
      window.open(`${CHECK_URL}#review=${encodeURIComponent(link)}`, "_blank", "noopener");
    });
    document.body.appendChild(btn);
  }

  function update() {
    const show = !!gameLink() && !gameRunning();
    if (show && !btn) makeButton();
    if (btn) btn.style.display = show ? "" : "none";
  }

  update();
  setInterval(update, 1000); // both sites change pages without reloading
})();
