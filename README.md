<p align="center">
  <img src="table/web/logo-mark.svg" alt="Seven Cuts" width="150">
</p>

<h1 align="center">Seven Cuts</h1>

<p align="center">
  Septica, the Romanian card game, for four friends.<br>
  Two against two, first team to 100.
</p>

<p align="center">
  <a href="https://seven-cuts.fly.dev"><b>Play it at seven-cuts.fly.dev</b></a>
</p>

![The table mid-game: four seats, a trick on the felt, and the chat beside it](docs/img/table.png)

## What it is

Open a table, send one link to three friends, and the cards are dealt when the fourth
player sits down. No accounts and nothing to install.

- **Teams by luck.** Seats are shuffled when the game starts. Your partner sits across from you.
- **Play alone.** Three computer players take the other seats.
- **A 10-second turn clock**, kept by the server. Run out and a sensible card is played for you.
- **Animations that explain the game**: the shuffle and deal, each card landing, and the
  finished trick flying to whoever won it.
- **A chat beside the table**, with emojis and card ranks that float across the felt.
- **Sound. The shuffle, each card dealt, a card laid down, a cut and a trick going to its winner all have their own sound, made in the browser with no audio files. A button on the table turns it off.
- **Works on a phone.** Narrow screens get a one-column table, without the chat, so the game has the room.
- **Drop out, drop back in.** Refresh or reopen the link and you are back in your seat.

The server and the card table are both written in [Blood](https://github.com/anomalyco/blood) 0.0.23.
The table is Blood's UI compiled to WebAssembly and drawn on a canvas.

## The rules, briefly

- 32 cards, from 7 up to the ace. Everyone holds four.
- Only tens and aces are worth anything: one point each, eight points in a hand.
- The leader plays any card and the others follow with any card.
- A card of the same rank as the first one **cuts**. So does any 7. The last cut takes the trick.
- After each round of four cards, the leader may play another cut and everyone plays again.
- The winner's team keeps the cards, all draw back up to four, and the winner leads.
- First team to 100 points wins.

The game has a "How to play" page with example cards.

![The landing page](docs/img/landing.png)

## Run it on your computer

You need [Blood](https://github.com/anomalyco/blood) 0.0.23, `lld` for the WebAssembly build, and Python 3.

```
scripts/dev.sh
```

Open http://127.0.0.1:8787. To try the four-player flow by yourself, open the table's
link in four tabs with a different name in each.

By default only this computer can reach the server. `SEPTICA_ADDR=any scripts/dev.sh`
lets other devices on the network in.

## Put it online

The whole game is one container: the server, which also serves the pages.

```
docker build -t seven-cuts .
docker run --rm -p 8787:8787 seven-cuts
```

`fly.toml` holds the settings for [Fly.io](https://fly.io). To ship a new version:

```
fly deploy --ha=false
```

Three things to know before you do:

- **Run exactly one machine.** Tables live in the server's memory, and two machines would not share them.
- **A restart or redeploy ends every game in progress.**
- The machine sleeps when nobody is connected, and a sleeping machine forgets its tables.

The server keeps at most 200 tables and 1000 connected browsers.

The preview shown when a link is pasted into a chat app points at `seven-cuts.fly.dev`.
On another address, change the `og:image` lines in `table/web/index.html` and `table/web/landing.html`.

## If someone drops out

Refreshing the page puts a player back in their seat. If they closed the tab, joining
again with the same name on the same browser does too. If neither works, any other
player can press **Release seat** next to their name, and the next person to open the
link takes that seat and its cards.

## How the code is laid out

| Folder | What is in it |
| --- | --- |
| `rules/` | The game itself: cards, tricks, scoring, and the messages. No input or output. |
| `server/` | Tables, invites, seats, the turn clock, chat, and the WebSocket program. |
| `table/` | The screens, drawn by Blood and compiled to WebAssembly. `table/web/` holds the pages. |
| `web/host/` | Blood's browser host, fetched unmodified by `scripts/fetch-ui-host.sh`. |
| `proofs/` | The two throwaway experiments the design was checked with. |
| `docs/` | The design notes and the pictures on this page. |

## Checks

```
blood test && blood check && blood lint
node server/e2e.mjs        # plays a whole match against a running server
```

## Not built yet

Video calling and picture-card art. On a phone the game is laid out for holding it upright;
turned sideways it scrolls.
