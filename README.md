# Septica

Romanian Septica for four friends, two against two, first team to 100.
The server and the card table are both written in [Blood](https://github.com/anomalyco/blood) 0.0.23.

## Play

```
scripts/dev.sh
```

Open http://127.0.0.1:8787, type a name, press **New table**, and send the address
(`/t/CODE`) to three friends. Teams are drawn at random when the fourth player joins.

To play by yourself, press **Play alone**: three computer players take the other seats.
To test the four-player flow alone, open the address in four tabs with a different name in each.

## Friends on other computers

The server only listens on this computer. To let friends in, put a tunnel in front of
port 8787 (for example `cloudflared tunnel --url http://127.0.0.1:8787`) and share the
address it prints. Tables live in memory: stopping the server ends every game.

## If someone drops out

Refreshing the page puts a player back in their seat. If they closed the tab, joining
again with the same name on the same browser does too. If neither works, any other
player can press **Release seat** next to their name, and the next person to open the
link takes that seat and its cards.

## Layout

- `rules/` the game itself: cards, tricks, scoring, messages. No I/O.
- `server/` tables, invites, seats, and the WebSocket program.
- `table/` the screens, drawn by Blood and compiled to WebAssembly.
- `web/host/` Blood's browser host, fetched unmodified by `scripts/fetch-ui-host.sh`.
- `proofs/` the two throwaway experiments the design was checked with.

## Checks

```
blood test && blood check && blood lint
node server/e2e.mjs        # plays a whole match against a running server
```

## Not built yet

Video calling, phone layout, and picture-card art.

## Putting it online

The whole game is one container: the server, which also serves the page.

    docker build -t seven-cuts .
    docker run --rm -p 8787:8787 seven-cuts

`fly.toml` holds the settings for Fly.io (`fly launch --copy-config`, then `fly deploy`).
Run exactly one machine: tables live in the server's memory and two machines would not share them.
A restart or redeploy ends the games in progress.

The server keeps at most 200 tables and 1000 connected browsers.
