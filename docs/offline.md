# Solving with no connection

The installed app opens with no connection, and has puzzles to solve there. A browser tab does neither, except that on Android and computers the app and the browser share what's kept. But a tab can have a game on the device too, where WebSockets are blocked (below).

In this order, for when two of them pull apart:

1. **Never lose or misreport a solve**: its letters, its time, its score.
2. **Playing together stays as good as it is.** Whoever opens a link gets a live board at once.
3. **A whole solve with no connection**: checks, reveals and the finale too.
4. **Nothing to manage.** No modes, and nothing to choose about syncing.

**One game has one room or one device, never both** (the owner, 2027-01-01). An online game isn't taken offline: its room decides everything, its page has no answers, and what it does while it's cut off is in `docs/rooms.md`. The app opens one as it was last seen, and is then cut off in the same way.

## A game on the device

Pressing Play with no connection, or opening a file, starts a game with no room (`client/device.mjs`). The page runs the room's own rules over it (`core/room.mjs`, `client/solo.mjs`) and talks to them as it would to the server, in messages, so a rule is written once and the rest of the page can't tell.

**Where WebSockets are blocked** and the site answers all the same, no room would let its maker in. So Play, and opening a file, tries a socket first (`client/socket.mjs`, `GET /ws/test`), and if it's refused twice, or takes more than 8 seconds while the site answers, asks whether to play alone (`client/alone.mjs`). That's a game on the device like any other, in any browser, its puzzle fetched then. How the connection was is never kept: each press that needs a socket tries one. With no answer from the site either, it's as with no connection.

- **A puzzle that's open in a room already** goes to that room, offline too, where it can be typed in but not checked or finished. Online, Play always makes a room, unless sockets are blocked.
- **Removed from Your puzzles**, it's deleted, after a question: nobody else has it.
- **It's saved at every change**, in IndexedDB, as a phone doesn't always say when it drops a page. If the device won't take it, it's tried again each second, and the top bar says "Can’t save this game." till it does. It stays till its player removes it, as there's no other copy.
- **The clock** stops while the page is out of sight or the computer's asleep, and never goes back when the device's is corrected.
- **Two tabs**: the last to open it has it, as in a room.
- **Versions.** A saved game says which version of the rules it's from, and a page older than that leaves it alone. `VERSION` in `client/device.mjs` goes up when an older page would get a game wrong.
- **Being back online changes nothing.** Made a room by itself, it would change hands while someone's typing, and go after 3 days untouched.
- **A daily puzzle finished here** is sent in when the home page or an archive next opens with a connection, so that how it was solved is kept as any other's is. It gets a room under its id, like Invite's, which goes in 3 days; the game stays here.

**Invite makes it a room**, under the id it has had all along (128 random bits, as a room's is), so its address stays. The page sends the puzzle and all that was done (`POST /api/rooms/<id>`), the room's own object goes through that by its rules (`core/retell.mjs`), and the page drops its own and joins. Sent again, as when the answer was lost, it's the same room, which takes what it lacks. It sends the puzzle and not only its date, as one corrected since could credit a wrong letter. First it tries a socket (`client/socket.mjs`): where those are blocked its player couldn't follow the game into its room, so it stays here and the page says why. A browser shares or copies only just after a press, so if making the room took too long for that, there's another to press. The browser had the answers, so its score can be made up; nothing compares them.

## The puzzles on the device

`GET /api/daily/puzzles?of=<kind>/<date>,…` gives puzzles' files, answers and all, which are public in crossbot-puzzles anyway. Only the app asks, and a page starting a game where sockets are blocked, and they read them themselves (`core/read-daily.mjs`), as a month of them is more than one request to the Worker should do.

- **The newest crossword and acrostic** are there by themselves, fetched again whenever the home page or an archive opens, so a correction gets there. Once a newer one is there the last goes, unless its month is kept.
- **A month** is kept by the button beside it in an archive, an arrow that's a check once the month is there, and taken off by pressing it again, which leaves any game that was started. What has come out in it since is fetched when the app opens; nothing is fetched while it's closed. The button says what's there and not what was asked for, as a browser can drop it. A puzzle whose file can't be read is no part of that.
- **A correction to an older puzzle** isn't noticed: the index doesn't say that one has changed. Taking its month off and putting it back gets it.
- **With no connection** the home page, the archives and Your puzzles say "Offline" along the bottom, and the big buttons "Play offline" and "Resume offline". Whatever isn't on the device is dimmed, months that aren't have no button, and the home page leads with the newest that opens. A page knows from the browser, or from having come from the device itself (`cutOff` in `client/common.mjs`): a network can be there and go nowhere.

## Opening with no connection

A service worker (`client/sw.js`) that only the installed app registers, at `/sw.js`.

- **Pages come from the network first**, for 3 seconds at most, and then from what was kept. Whatever the site answers will do, unless it's in trouble (a 5xx, or Cloudflare's 429): so a deploy of a version from before all this is seen too. Over HTTPS a Wi-Fi network's sign-in page can't come in its place.
- **One whole version is kept**, without the files for voice. A new one is fetched beside it, and takes over once the old one's pages are closed. It's refused if any page or file in it is another version's, as can happen for a few minutes after a deploy (`docs/versioned-files.md`): each file is checked against its hash. The pages' own `.html` files aren't among them, as Cloudflare can add its analytics to HTML on the way.

Safari clears a site's storage after 7 days of use without a visit, but not an installed app's (a game in a tab goes then, if it isn't opened meanwhile), and the app asks the browser to keep it (`navigator.storage.persist()`), which may be refused. On an iPhone the app shares nothing with Safari, so it starts with none of the games played there. What iOS does with an app left in the background for days, or when it's short of space, hasn't been seen: only a real iPhone can show it.
