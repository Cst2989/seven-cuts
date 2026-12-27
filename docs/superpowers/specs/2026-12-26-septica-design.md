# Septica online, 2 vs 2: design

Date: 2026-12-26. Status: approved by the owner on 2026-12-26 ("go").

Two questions were left unanswered at approval and are settled here as
the designer's calls **(my call)**:

- **Language on screen:** English, with every visible string kept in one
  place so Romanian can be swapped in. Romanian letters (ă, â, î, ș, ț)
  must still draw correctly, because friends type their own names.
- **Phones:** the friends' phones are unknown. The phone proof is run on
  the owner's phone first, and the owner is asked to try the oldest phone
  in the group before the server work starts.

Lines marked **(decided)** came from the owner. Lines marked **(my call)** were
filled in by the designer and are open to correction.

## Additions from the owner, 2026-12-26 (during the build)

- **Very nice graphics, like a professional poker game.** **(decided)**
- **Players can video call in while they play.** **(decided)** Deferred by the owner later the same day: "skip video for now, and test the game without it". Video is out of the first playable version and comes back afterwards.
- **Desktop browsers first.** Mobile comes later, so the phone check no
  longer gates the first version. **(decided)**

How these are met **(my calls, to be confirmed before plans 2 and 3)**:

- Video uses the browser's own WebRTC, in JavaScript. Blood in the browser
  has no imports and cannot reach a camera. The four browsers connect to
  each other directly, and the Blood server only passes the setup messages
  between them. Each player's video sits at their seat as an HTML video
  element laid over the Blood-drawn table. Camera access needs HTTPS,
  which the tunnel already provides.
- The look (felt table, real card faces, shadows, dealing and trick
  animation) is drawn by Blood's UI library. The card-drawing proof is
  raised to test that look, because it is the hardest thing asked of a
  pre-alpha library. If it cannot reach that standard, the owner decides
  between a simpler look in Blood and a plain web page for the table.
- This replaces "chat" in the non-goals: text chat stays out, video is in.

## Additions from the owner, 2026-12-27

- **Animations.** **(decided)** The deck is shuffled and the cards are dealt
  out one at a time. A played card moves from the player to the table, so
  everyone sees that the turn has ended. A finished trick moves to the
  player who won it, which also shows who leads next.
- **A marker for whose turn it is, and a clock.** **(decided)** Ten seconds
  per turn at most.

How these are met **(my calls)**:

- The server keeps the clock, so it holds for everyone and cannot be
  stopped from a browser. A seat that runs out of time has a card played
  for it by the same logic the computer players use; a leader who is
  choosing whether to go on has the trick ended. The clock gets extra time
  after a deal (3.2 s) and after a trick (1.9 s) so the animations are not
  taken out of anyone's ten seconds. It stands still while nobody is
  connected. A player who is away is played for in the same way, so one
  closed laptop no longer stops the table.
- The animations are the table's own: it shows each server message in
  steps (card at the seat, card on the table, trick held, trick to the
  winner, new cards from the deck) and makes later messages wait until the
  step before has been seen. The moves use Blood's shared-element motion.
- "Last trick" is no longer shown on the table; the trick going to its
  winner replaces it.

## Intent

Build something fun with the Blood language: an online table where four
friends play Romanian Septica, two against two. It is 100% for friends.
The second purpose is to push Blood as far as it goes, so both the server
and the screen the friends look at are written in Blood. **(decided)**

## Goals

- One friend creates a table and invites three others. **(decided)**
- When the fourth joins, the four are put into two teams at random. **(decided)**
- The game keeps score across hands. The first team to 100 points wins the
  night. **(decided)**
- Score is for tonight only. Nothing is stored after the table closes. **(decided)**
- Runs in a browser on phone or laptop, with nothing to install. **(my call)**
- A player who drops can come back to the same seat. **(my call)**

## Non-goals

Accounts, passwords, matchmaking with strangers, lasting statistics,
chat, spectators, computer players, turn timers, more or fewer than four
players, native desktop or phone apps.

## Anti-goals

- A player ever seeing a card they should not see. The server never sends
  another player's hand to a browser.
- A table that dies when one phone locks its screen.
- Rules enforced only in the browser. A modified page must not be able to
  play an illegal card.

## Constraints

- Blood 0.0.23, pre-alpha: no backward compatibility, and library gaps are
  likely. The compiler version is pinned in `workspace.blood`.
- Blood's TLS is unaudited. The server speaks plain HTTP and sits behind
  something that provides HTTPS (see Hosting). **(my call)**
- Browser builds need `wasm-ld` (installed through `brew install lld`).
- Blood in the browser has zero imports and one thread. It cannot open a
  network connection itself, so a small JavaScript shim owns the socket.
- Blood's WebSocket support is the handshake plus frame encode and decode
  (`http.write_websocket_upgrade`, `http.ws_encode_frame`,
  `http.ws_decode_frame`). Connection handling is ours to write.

## Approaches

1. **Blood server, plain HTML and JavaScript page.** Lowest risk and works
   on any phone, but the visible part is not Blood.
2. **Blood everywhere.** Blood server, and the card table written with
   Blood's `ui` library, compiled to WebAssembly. Most fun as a Blood
   project and the rules code is shared by both sides. Blood's browser UI
   is the least proven piece.
3. **Blood desktop app.** Dropped: every friend would have to install it,
   and only newer Macs and Linux are supported.

**Picked: 2 (decided).** A throwaway test on 2026-12-26 built Blood's own
sample screen to WebAssembly (10 seconds, 750 KB) and rendered it in
Chrome at phone width. Not yet proven: touch input on a real phone, and
drawing cards. Both are tested first in the build (see Build order).

## The rules (decided)

1. 32 cards: 7, 8, 9, 10, J, Q, K, A in four suits. Each player gets four
   cards. The other 16 form the draw pile.
2. The leader plays any card. The other three then play any one card each,
   in seat order. A card **cuts** if it has the same rank as the first card
   of the trick, or if it is a 7. The player of the last cut is winning the
   trick. The first card counts as the first cut.
3. After a full round of four cards, the leader may **continue** by playing
   another cut, whichever team is winning. Everyone then plays one more card
   each. If the leader holds no cut, the trick ends by itself.
   (Changed by the owner on 2026-12-26 after playing: the first version only
   offered this when the other team was winning.)
4. The winner's team takes all cards in the trick. Players draw back up to
   four cards and the trick winner leads next.
5. Each 10 and each ace is worth 1 point, so a hand holds 8 points. Points
   add up across hands until a team reaches 100.

Details the rules leave open **(my calls)**:

- **Continuing is optional**, and only possible if the leader holds a cut.
  It can repeat for as long as the condition holds and players have cards.
- **Drawing** starts with the trick winner and goes round one card at a
  time until everyone has four or the pile is empty. Card counts stay
  equal across players.
- **A hand ends** when the pile and all four hands are empty.
- **Seats** alternate teams: seats 0 and 2 against seats 1 and 3, so
  partners sit across from each other.
- **First leader** of the first hand is random. The lead for each later
  hand passes one seat clockwise.
- **Teams are fixed** for the whole match.
- **Both teams pass 100 in the same hand:** the higher total wins. If the
  totals are equal, play another hand.

## How it fits together

One Blood workspace with three packages. **(my call)**

| Package | Runs | Job |
|---|---|---|
| `rules` | server and browser | Cards, the state of a hand, legal moves, scoring, the match to 100. Pure: no network, clock, files or UI. Also holds the message types both sides exchange. |
| `server` | native program | Serves the page and its files, holds the tables in memory, owns the WebSocket connections, applies moves through `rules`, and sends each player their own view. |
| `table` | browser, WebAssembly | The screens, drawn with Blood's `ui` library on `ui.web.Surface`. Holds only what the server sent. |

Plus a `web/` folder: `index.html`, Blood's own browser host scripts
(copied from `pkg/ui/web/js` at the pinned version), and a short script of
ours that owns the socket.

### The server decides everything

The server is the only place a move becomes real. A browser sends an
intent ("play this card", "continue", "end the trick"). The server checks
it with `rules`, applies it, and sends every player a fresh view. A view
holds that player's own hand, how many cards the others hold, the cards in
the current trick, whose turn it is, pile size, tricks won, and scores.
Other players' cards are never in it.

The browser also uses `rules`, but only to show which cards would cut and
whether "continue" is available. It is a convenience, not the check.

### Invites and seats

- "New table" makes a table with a short random code and shows a link,
  `/t/CODE`, to share. The creator takes the first seat.
- Opening the link asks for a name, then takes the next free seat.
- At four players the server shuffles them into seats, which sets the
  teams, picks the first leader, and deals.
- Each player gets a secret seat token, kept in the browser's local
  storage. Opening the link again with that token returns the same seat.
- A fifth visitor sees "table is full".
- A table with nobody connected for two hours is removed.
- **In the lobby**, before the fourth player arrives, a seat is freed as
  soon as its player disconnects. **(my call)**
- **Lost seat token** (different browser, private window, dead phone):
  any connected player can release a seat whose player is disconnected.
  The next visitor to the link without a token then takes that seat and
  its hand. Seats are never claimed by name alone. **(my call)**

### After a team reaches 100

The result screen has "Play again", which any player can press. It starts
a new match on the same table and link, scores back to zero, with the
four players drawn into new random teams. **(my call)**

### When someone drops

The game waits. Everyone sees who is missing. Nothing times out and
nobody plays for them. When they return, they get the current view and
play goes on.

### Messages

JSON text over the WebSocket, with types defined once in `rules` and
derived with `@derive(std.Json)`. Browser to server: join, play a card,
continue, end the trick, start the next hand. Server to browser: your
view, table lobby state, an error with a reason.

The JavaScript shim opens the socket, hands each incoming message to an
exported Blood function, and sends whatever the Blood side queued after
each step. It holds no game logic.

### Screens

Four screens: start ("New table"), lobby (four seats filling in, the
link to share), the table, and the result. The table, roughly:

```
            [ partner: Ana  ####  ]

  [ Ion ]      7♠  10♥  7♦  A♣       [ Mara ]
   ####          (the trick)           ####

     Us 34  ·  Them 41       pile: 8
   -----------------------------------
      [ 9♣ ]  [ 10♦ ]  [ 7♥ ]  [ K♠ ]      <- your hand
              [ Continue ]  [ End ]
```

Cards are drawn in code (rank and suit symbol on a rounded shape), with
no image files. French suits. The exact look is tuned on a real phone
once cards are on screen. **(my call)**

### Hosting

For the first version the server runs on the owner's Mac, and a tunnel
service gives the friends an HTTPS link to it. The server also builds for
Linux, so moving to a small rented server later needs no code change.
**(my call)**

## Testing

- `rules` gets the heaviest testing: named cases for each rule, plus
  property tests that play thousands of random hands and check that 32
  cards are always accounted for, each hand awards exactly 8 points, no
  illegal move is ever accepted, and every hand ends.
- Message types: encode then decode gives back the same value.
- `server`: table logic (join, seat, rejoin, full table, expiry) tested
  without sockets. WebSocket connection handling tested against recorded
  byte sequences.
- `table`: state updates tested through its message handler. The look is
  checked by eye.
- A full game is played by four browser tabs before friends are invited.

## Risks

- **WebSocket handling on the server is the biggest unknown.** If Blood's
  HTTP server cannot hand over an upgraded connection cleanly, the
  fallback is its built-in server push (SSE) for server to browser, and
  ordinary POST requests for browser to server. The rest of the design
  does not change.
- **Blood's browser UI on phones.** If touch or card drawing proves
  unworkable, the fallback is approach 1: a plain page speaking the same
  messages to the same server.
- **Pre-alpha churn.** The compiler is pinned. Upgrades are deliberate.

No date was given for the first game. "Tonight" in this document means
one sitting, not today. Falling back to approach 1 reverses the owner's
choice, so the builder reports the problem and the owner decides. The
messages are kept independent of the screen so that a plain page could
replace the Blood one. **(my call)**

## Build order

1. `rules`, fully tested. No dependencies on the risky parts.
2. Two short proofs, in parallel: a Blood server that echoes one WebSocket
   message, and a Blood browser screen that draws a hand of cards and
   reacts to a tap on a real phone.
3. `server` with tables, invites and the game.
4. `table` screens.
5. Four-tab playthrough, then friends through the tunnel.

## Left to the builder

File layout inside each package, the exact message field names, the
table-code format, how the server loop is structured, colours and
spacing, and the choice of tunnel service.

## Reactions, 2026-12-27

The owner asked for an emoji chat at the table, to spam emojis and card numbers.

- Sixteen fixed reactions: eight faces and the eight card ranks. No free text.
- A press goes to the server, which passes it to all four players.
- The server drops unknown reactions and anything faster than one per 100 ms from one seat. Reactions never touch the game or the turn clock.
- Only during a game, not in the lobby. Computer players do not react.

## Chat panel, 2026-12-27

The owner asked for a side panel chat like a streaming site's, with names, and emojis that fly up.

- A panel right of the table: lines as "Name: text", each seat in its own colour, newest at the bottom.
- Typed lines of 1 to 80 letters, sent with Enter or the Send button. The server trims them and drops empty, long or multi-row text.
- The reaction buttons live in the panel. A player's run of reactions shares one chat line, up to ten.
- Every reaction also floats up the right side of the table for 2.6 seconds and fades. Clicks pass through.
- One limit for both: a seat may speak once per 100 ms.
- The chat is kept by each browser only: the newest 60 lines since it joined. A reload starts empty.
- This replaces the reactions shown at each seat.
