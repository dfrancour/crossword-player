# Rooms

How a room works, from its link being made to its puzzle being solved. What its WebSocket carries is in `core/protocol.mjs`, and voice chat has its own page, `docs/voice-chat.md`.

## Rooms and players

`POST /api/rooms` takes a puzzle, or an `.ipuz` or `.puz` file, and returns the room's link, whose id is 128 random bits, so links can't be guessed. Each IP address (for IPv6, each /64) can create 10 rooms a minute.

The whole site can create `ROOMS_PER_DAY` (2000) a day, counted by UTC day, and each address (for IPv6, each /48) `ROOMS_PER_ADDRESS_PER_DAY` (200) of them. Once half the site's are gone, an address that has had `ROOMS_PER_ADDRESS_ONCE_BUSY` (30) gets no more that day. So an AI service opening rooms for many people from a few addresses has space to, on all but a busy day, and what it takes leaves the second half for everyone else. An upload and a daily puzzle count the same (`worker/quota.mjs`).

Players are a random id kept in their browser plus a name they type. They can change the name at any time from their own badge: their name in the lobby, their initials in the top bar, or their name in the chat. Chat already sent keeps the old name.

A name is written in crossword squares, the same way to join and to change it: the yellow square is the cursor, and fills with each letter as the next one opens. A space is a black square. Its letters then go to the player's place in the lobby's crossword, or to their badge once the puzzle has started. A real field lies over the squares and takes the keys. Names are letters, digits, spaces and `. _ ' -`, up to 24 characters, and two players can share one.

Someone following a link has a name to write before they're in the room. Till then they see its title and, under the squares they write in, the names of whoever's there, as the lobby has them: blank for someone still waiting, in their color once they're ready or the solve has started. One name alone has an empty one across it, as its player sees on their own screen. Theirs is written in the color the room will give them (`next` in the room's summary). The board, the clues and how far anyone has got aren't shown, and a link's preview in a chat has no names. With nobody there, or if that can't be had within two seconds, they're only asked for a name.

Changes are saved at most every 2 seconds, and right away when the last player leaves. If the room crashes or a deploy restarts it in between, each page still open sends the letters it typed since the last save again when it reconnects; checks, reveals, chat and pauses from that moment are lost. After `ROOM_IDLE_SECONDS` (3 days) with nobody connected, a room deletes everything it stored, or after `SOLVED_ROOM_SECONDS` (3 days) once its puzzle is solved; a room nobody ever joined goes `UNJOINED_ROOM_SECONDS` (1 day) after it was made. The count of new rooms per address is deleted at the end of each UTC day.

Anyone in a room can delete it for everyone, from the More menu, after a confirmation. Everyone in it is told who did, and the room deletes what it stored as expiring would. After that its link finds no such room, and the home page treats it as expired.

Anyone in a room can download its puzzle from the More menu (`GET /api/room/<id>/ipuz`): an `.ipuz` file built from what the room stored, answers included, whether the room was opened from a `.puz` or an `.ipuz`. The original upload isn't kept.

Each browser keeps a list of the rooms it has played (`localStorage`, newest 400). The home page shows the unfinished ones, and `/my-puzzles` those and the solved. Both ask `GET /api/room/<id>/summary` for each one's current progress and who is in it now. That request doesn't count as activity, so it doesn't keep a room alive. Expired rooms drop off the list; solved ones stay as history. Opening one grows its picture into the board, and going back shrinks the board into its row, by the browser's own transitions between pages (a browser without them just opens the page). A puzzle that hasn't been started, or is paused, only fades in: its grid isn't to be seen.

## Waiting: the lobby and a pause

A new room opens in a lobby: players see the invite link and who has joined, their names crossing as a crossword, but not the board, the clues or a running clock. Someone coming from one of the site's lists sees the puzzle's picture there grow to the size of the board first, and their names come out of it: the list has already shown its shape. For someone who has yet to write a name, the square it starts in comes out of the picture's first. A name is blank squares until its player says they're ready, then fills with their color. Once everyone there is ready, the same button is Start puzzle. Nothing starts by itself, as they may be waiting for someone still to come: any of them presses Start, and the puzzle starts after a 3-second countdown. Anyone can stop it, and someone new coming in does too; a player who drops out and is back within a minute is as ready as they were. Someone alone starts at once. The start sends the names' letters flying and grows the grid from where they land. The clues, the player's square and the keys come together once the grid is in; till then nothing can be typed or moved. Pausing turns every square face down, in rings from whoever paused, with PAUSED spelled on the backs; Resume is where the clue was, beside who paused, and the board itself is only to play with. The letters and clues are hidden outright, not only covered.

While everyone waits, a press on someone's name in the lobby makes the names' letters hop, and one on a paused board rocks the squares in a ripple, in the presser's color, on every screen. The room only passes a press on (`poke` in `core/protocol.mjs`): it's checked like any other message, limited to one every 200 ms a player, never stored, and can't resume, start or change anything.

## Playing

A word that fills up washes across the board, each square in the color of whoever typed it. It means the word is full, not right. What each player's color looks like, and where it goes, is in `docs/player-colors.md`. A partner's badge stands on their square and by the clue they're on, and an outline in their color goes around their word. Players on the same word share its outline in equal lengths, and more than four badges on a square are three and a count.

A letter typed over someone else's pushes it out of its square, the way the word is going, and one that's erased slides out backward (`client/shove.mjs`). It's the only sign that a letter of theirs was changed, and it stays in the square. Putting one's own letter right moves nothing.

A grid that's full but wrong gets a wave from the last square filled that dies within three squares, and the board shakes, with no wash for the words it filled. It starts where the last letter went, whatever is wrong, so it doesn't point at the mistake.

A check marks the squares it looked at for everyone. To a screen reader it also says what it found, to whoever asked for it (`client/marks.mjs`), as nothing else on the page tells them; the others hear who checked what. The grid's own label says how the player's square is marked.

On a screen with room for the board and the clues and a mouse or trackpad, the chat opens under the clues and the solve goes on beside it; elsewhere, and in the lobby, it's a sheet over the page.

A message names a clue as "#14A", or "#D" in an acrostic, and only so: without the # it's words. The button in the field writes the name of the clue the player is on. A name is a chip, in the chat and in the top bar, and so is whatever someone pinged, checked or revealed ("Word" and "Acrostic", in an acrostic, and "Square" can't be written, so they have no #). A press on a chip goes there. In the top bar a press on the rest of a message opens the chat, and the rest of any other goes where its chip does.

What a message names is pinged for everyone as it arrives, in the sender's color, up to four of them, without a notice of its own. While the clues are hidden it's plain text, and messages from before a page opened never light anything.

A ping says "look here": at the player's word, on the board and by its clue (`client/lights.mjs`). The room passes it on, as `point`, to everyone and keeps nothing (`ping` is the connection's own). It can be sent once the puzzle has started, solved or not, but not while it's paused. A few go at once, and then one a second (`takePing` in `core/players.mjs`), counted by the page and the room alike, but for a little slack in the room, as they don't all take as long to get there. It never moves anyone: on a board that scrolls their pin on the edge of the view points to it for five seconds, as it does to the first thing a message names. The notice says it once however often it comes, and never takes the place of another: it comes up after it.

When someone in voice opens another puzzle, or is the first to come to one by its link, the room their friends in voice are in says so in its chat, with a link, so the others can follow. A press on the message while it's in the top bar goes there too.

What just happened shows in the top bar for a few seconds, and that the connection is down for as long as it is, so neither covers a square.

Voice chat is opt-in per player and peer to peer: browsers in voice connect to each other through Cloudflare's TURN relay, so no player sees another's IP address, and the call's Durable Object only passes their connection setup along. Everyone in voice in a room is in one call, which goes on with them to the next puzzle and out to the home page, where a bar leads back to the room. See `docs/voice-chat.md`.

## What the room keeps

Each square is credited to whoever first typed its answer, and stays theirs: clearing it and typing it again moves nothing. Given squares belong to nobody; squares a reveal filled before anyone typed them right count as revealed. Players who have left still count, under the last name the room saw. The room also counts wrong letters typed and checks, and stamps each square with the second of the solve it was solved in.

The room keeps every change to the board: each letter typed or erased, check and reveal, with who made it, when on the solve's clock and which way they were going (`history` in `core/room.mjs`). It's stored with the grid and deleted with it. Players' browsers get its letters, without whose they were, only once the puzzle is solved, for the replay.

## The score and the results

A solve gets one score, for the group: 100 at par, 40 more each time the time halves and 40 less each time it doubles. Par is a regular solver's time: the squares to fill times a pace for the puzzle's difficulty, a weekday (the puzzle's own `difficulty`, else the weekday of its date): from 2.6 seconds a square on a Monday to 8 on a Saturday, Wednesday's 3.5 when the puzzle has no difficulty. An acrostic's is 10 seconds a square, whatever its difficulty. Wrong letters cost nothing; a revealed square adds 8 squares' worth of par time, and a square a check showed wrong 2. See `core/score.mjs`.

When the last square goes in, a wave spreads from it across the grid in the solvers' colors, lifting the letters off. The results then replay the solve, each square filling in its solver's color at its moment, the wrong letters coming and going in red (each for long enough to see, however soon it was put right: `client/replay.mjs`), while the clock runs up to the time and each player's bar fills with their squares; then the score counts up beside the run of recent scores. The end of it comes out of the last square (`client/finale.mjs`): yellow runs from it through the words that cross it, and those that cross them, faster and faster, till the board is full; the board draws in toward that square, which swells; and it lets go, the solvers' colors coming out in a ring and the black squares knocked off the page. An acrostic's row goes along. A press or a key has it over with. It all happens on the board itself, at full size: with room beside it (900 pixels across) the results stand where the clues were, and the clues come back under them at the end if there's height for both (if not, a button switches between them); on a phone they're under the board, or beside it when it's on its side, where the clue and the keys were. A grid that scrolls during the solve is shown whole for them. Once the board has come to rest any badges are stamped onto their players' rows, each lighting its squares on the board: Found it (typed the fix when the grid was full but wrong), Unstuck (the first square after the solve's longest quiet), Marquee (all of the longest answer), a corner (nearly all of a quarter of the grid) and Assist (the last square of a word a partner nearly had, after it sat a good while). Pressing one lights its squares again and says what it was for where the clue is ("Broke a 4-minute lull at 23-Across"), until something else is pressed. One a player, none in a solo game; see `core/badges.mjs`. An acrostic has badges of its own (`docs/acrostics.md`). Each browser keeps two records from the solves its player was in: the highest score on a full-size grid, and the fastest solve without reveals of each kind of puzzle (difficulty and size). A solve that beats one says so. Once solved, the clock opens the results again, as does coming back to the room, and Replay replays it, wave and all. The board stays in its solvers' colors (`docs/visual-system.md`). The home page shows each solved room's score, who solved it, and its grid in the same colors.

## Connections and errors

Each connection can send 60 messages a second (more closes it) and 2 chat messages a second (more are handed back to the sender, unsent).

Clients send a keep-alive every 20 seconds, and one as soon as the page is looked at again, as a phone that slept may have lost its connection without hearing. A page that hears nothing back for 8 seconds, from that, from a letter typed or from a new WebSocket, gives the connection up and opens another, as a dead one can look open for minutes. It tries again after 1 second, then 2, up to 10, and at once when the browser is back on a network or the page is looked at. Connections that are silent for a minute are closed, so a phone that went to sleep doesn't keep the clock running.

### Cut off

An online game isn't made to be played offline (`docs/offline.md` has games that are): its room decides everything, and a page without it keeps only what its player types. It says so, and puts that right once it's back.

- **After 3 seconds** without an answer the top bar says "Reconnecting…", and after 10, or if the browser knows there's no network, "Offline. Keep typing." A drop that's over sooner isn't mentioned. Check, Reveal, Ping, Pause, Resume and Delete are dimmed, and partners' badges too, as they're only where they were last seen. Typing never stops. A grid that fills says "Full, but offline.", as nobody can say yet whether it's right.
- **Letters go in once it's back**, except over a letter someone else has put there that the player hadn't seen when they typed: each says what was in its square (`was` in `core/protocol.mjs`). It's the same for any letter, as one can be seconds on its way without its page knowing: of two typed in a square at once, the first to get there stays. One the room had taken and then lost, as it restarted before its next save, goes back in over what the room has from before. Nobody is told of one that loses: they see the grid as it is.
- **A page that's gone** before then, reloaded or dropped by a phone, leaves its letters in the browser (`client/unsent.mjs`). The next one to open the room sends them.
- **Under a pause** they go in too, and the pause goes on. If they fill the grid, it's looked at on Resume, when everyone's there to see it end.
- **The clock.** With someone else in the room it went on, and nothing changes. With nobody there it stopped, and would leave out what a player alone did meanwhile, so the page says as it connects what its own clock reads (`client/clock.mjs`), which from then on counts only while the page is in view and the device awake. The room takes that as far as there has been time with nobody in it since the last pause (`caughtUp` in `core/room.mjs`). In the replay, letters typed while cut off come together.
- **A room that's gone** by then, expired or deleted, says so over the board as its player left it, which can only be looked at. The installed app keeps that for two weeks, in Your puzzles. Nothing can go on from it: the room had the answers.
- **Chat** that was sent as the connection went, and never got there, is put back in the field.

A page that has never been in the room says "Connecting…" after a second, and why after two failed tries, with a button to try again, and goes on trying behind it (`client/trouble.mjs`). It asks for the room's summary over HTTP: if that comes, the network is likely blocking WebSockets, and the page reports it as below, so the logs show how often that happens; if not, there's no reaching the site.

A room that can't be loaded in the first place says so with a button to try again: a request gets 10 seconds, and if the page's own script didn't load, `client/report.mjs`, which loads by itself, says it and reports it.

Each page sends errors it doesn't catch, and rejected promises nothing handles, to `POST /api/log` (`client/report.mjs`), at most 5 a page load and each message once. The Worker writes them to the Workers logs with `console.error('client error', …)`: the page (game, home, crosswords, acrostics, mine or about), the message (300 characters), where it was thrown, the stack (2 KB), the browser's user agent, and what the page was showing: the window's size and, in a room, the kind of puzzle and the phase. Nothing says whose room it was: the site's address, room links and query strings are taken out, by the page and again by the Worker, and neither the IP address nor the request's URL is logged. Only JSON from a page on this site, up to 4 KB, 20 a minute from each address.

## For crossword-player-admin

The room object has three methods for crossword-player-admin alone, called through a Durable Object binding: `inspect()`, which reads who has been in the room and when it expires; `played()`, which reads how the solve went, finished or not: the puzzle, its history and its result, with players only as numbers; and `destroy()`, which deletes it as a player can. The Worker never calls them, so nothing on the site reaches them.
