# Septica, plan 1 of 3: rules and the two proofs

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A fully tested, pure Blood `rules` package for 2 vs 2 Septica to 100 points, plus two short proofs that settle how the server and the browser screen get built.

**Architecture:** One Blood workspace. `rules` is pure (no network, clock, files, UI) and is later used by both the native server and the WebAssembly screen. Two throwaway programs under `proofs/` test the risky library paths: a WebSocket echo server on `pkg/http`, and a card-drawing screen on `pkg/ui` + `pkg/ui/web`. Their findings are written down and decide plans 2 (server) and 3 (screens).

**Tech Stack:** Blood 0.0.23 (`~/.blood/bin/blood`), `pkg/verify` for property tests, `pkg/http`, `pkg/ui`, `pkg/ui/web`, `wasm-ld` (Homebrew `lld`), Node 22 for the WebSocket check, headless Chrome for screenshots.

**Spec:** `docs/superpowers/specs/2026-12-26-septica-design.md`

**Why three plans:** the server and screen tasks depend on what the proofs find (WebSocket upgrade or the SSE fallback, how cards are drawn). Plans 2 and 3 are written after Task 7 of this plan.

## Global Constraints

- Blood version is pinned: `toolchain: "0.0.23"` in `workspace.blood`.
- Read `~/.blood/toolchains/v0.0.23/share/skill/SKILL.md` before writing Blood. Language rules are in `references/language.md` and `references/traps.md` beside it. Library signatures are in `pkg.sig` and `std.sig`.
- Signatures in this plan use the notation of `pkg.sig` (`fn Type.name(self: Type, ...)`). Confirm the source form against `references/language.md` before the first method.
- Inner loop is `blood test`. Before each commit run `blood check` and `blood lint`.
- Tests live in sibling `*_tests.blood` files.
- `rules` has `caps: []` and must never need a service (`needs { ... }`).
- 32 cards: ranks 7, 8, 9, 10, J, Q, K, A in four suits. Four players, four cards each, 16 in the pile.
- A card cuts if it has the rank of the first card of the trick, or is a 7.
- Each 10 and each ace is 1 point. 8 points per hand. First team to 100 wins.
- Seats 0 and 2 are team 0. Seats 1 and 3 are team 1.
- Visible text is English. Romanian letters ă, â, î, ș, ț must draw correctly.
- The server never sends one player's cards to another player.

## Review Focus

1. A seat number outside 0 to 3 arrives from the network: the move is refused with `BadSeat`, nothing traps. (Task 3)
2. A player plays a card they do not hold, or the same card twice: refused with `CardNotInHand`, state unchanged. (Task 3)
3. The other team is winning but the leader holds no cut: the trick ends by itself and never waits for a choice the leader cannot make. (Task 3)
4. The pile runs out: the last four tricks are played with no drawing, hands shrink together, and the hand ends with every card accounted for. (Task 4)
5. A browser sends text that is not a valid message: decoding fails with an error value, nothing traps. (Task 6)

---

### Task 1: Workspace and cards

**Files:**
- Create: `workspace.blood`, `.gitignore`, `rules/package.blood`, `rules/cards.blood`
- Test: `rules/cards_tests.blood`

**Interfaces:**
- Produces (namespace `rules`):
  - `@derive(Copy, std.Eq, std.Hash, std.Show, std.Json) pub enum Rank { Seven, Eight, Nine, Ten, Jack, Queen, King, Ace }`
  - `@derive(Copy, std.Eq, std.Hash, std.Show, std.Json) pub enum Suit { Clubs, Diamonds, Hearts, Spades }`
  - `@derive(Copy, std.Eq, std.Hash, std.Show, std.Json) pub struct Card { pub rank: Rank, pub suit: Suit }`
  - `pub struct BadCard { pub text: str }`
  - `pub fn full_deck() -> Vec<Card>`: 32 cards, suits in enum order, ranks in enum order inside each suit.
  - `pub fn points(c: Card) -> u64`: 1 for `Ten` and `Ace`, else 0.
  - `pub fn parse_card(text: str) -> Card fails { BadCard }`: rank `7 8 9 10 J Q K A` then suit letter `C D H S`, for example `10H`.
  - `pub fn parse_cards(text: str) -> Vec<Card> fails { BadCard }`: cards separated by spaces.
  - `pub fn card_text(c: Card) -> str`: the inverse of `parse_card`.
  - `pub fn stacked_deck(top: str) -> Vec<Card> fails { BadCard }`: the cards in `top` first, in order, then the rest of `full_deck()` in its order. Fails on a repeated card.
  - `pub fn shuffled_deck(seed: u64) -> Vec<Card>`: Fisher-Yates over `full_deck()` driven by a small pure generator (xorshift64 seeded from `seed`, with seed 0 mapped to a fixed non-zero value). Same seed, same deck.
  - `pub fn team_of(seat: u8) -> u8`: `seat % 2`.

- [ ] **Step 1: Scaffold.** `git init`. Write `workspace.blood` as `Workspace { members: ["rules"], toolchain: "0.0.23" }`, `rules/package.blood` as `Package { name: "rules", caps: [], test_deps: [Dep { name: "verify", source: .Blood }] }`, and a `.gitignore` covering `.blood/`, `target/`, `out/`. Run `blood pkg lock`.

- [ ] **Step 2: Write the failing tests** in `rules/cards_tests.blood`:

```blood
namespace rules

test "the deck has 32 different cards worth 8 points" {
    let deck = full_deck()
    assert deck.len() == 32
    let seen: Set<Card> = Set.new()
    let total = 0
    for c in deck {
        seen.insert(c)
        total += points(c)
    }
    assert seen.len() == 32
    assert total == 8
}

test "card text round trips" {
    for c in full_deck() {
        assert parse_card(card_text(c))? == c
    }
    assert parse_card("10H")? == Card { rank: .Ten, suit: .Hearts }
    assert parse_cards("7S AC")?.len() == 2
}

test "bad card text is refused" {
    assert (try parse_card("11H")).is_err()
    assert (try parse_card("7X")).is_err()
    assert (try parse_card("")).is_err()
    assert (try stacked_deck("7S 7S")).is_err()
}

test "a stacked deck starts with the named cards and keeps all 32" {
    let deck = stacked_deck("9C 9D 8H KS")?
    assert deck.len() == 32
    assert deck[0] == parse_card("9C")? && deck[3] == parse_card("KS")?
}

test "shuffling is repeatable and keeps all 32 cards" {
    let a = shuffled_deck(7)
    assert a == shuffled_deck(7)
    assert a != shuffled_deck(8)
    assert a != full_deck()
    let seen: Set<Card> = Set.new()
    for c in a { seen.insert(c) }
    assert seen.len() == 32
    assert shuffled_deck(0).len() == 32
}

test "partners sit across" {
    assert team_of(0) == team_of(2) && team_of(1) == team_of(3) && team_of(0) != team_of(1)
}
```

- [ ] **Step 3: Run** `blood test rules/` and confirm the tests fail because the names are undefined.
- [ ] **Step 4: Implement** `rules/cards.blood` to the Interfaces block.
- [ ] **Step 5: Run** `blood test rules/`, then `blood check` and `blood lint`. Expected: all pass, no diagnostics.
- [ ] **Step 6: Commit** `feat(rules): cards, deck, parsing and shuffling`.

---

### Task 2: Dealing and reading a hand

**Files:**
- Create: `rules/hand.blood`
- Test: `rules/hand_tests.blood`

**Interfaces:**
- Consumes: Task 1.
- Produces:
  - `@derive(Copy, std.Eq, std.Show, std.Json) pub enum Phase { Play, LeaderChoice, Done }`
  - `@derive(Copy, std.Eq, std.Show) pub enum MoveError { BadSeat, BadDeal, NotYourTurn, CardNotInHand, NotACut, WrongPhase }`
  - `@derive(Copy, std.Eq, std.Show, std.Json) pub struct Played { pub seat: u8, pub card: Card }`
  - `pub struct Hand` with private fields.
  - `pub fn Hand.deal(move deck: Vec<Card>, leader: u8) -> Hand fails { MoveError }`: needs exactly 32 cards (`BadDeal`) and a leader in 0 to 3 (`BadSeat`). `deck[i]` for `i < 16` goes to seat `(leader + i) % 4`. `deck[16..]` is the pile, drawn from the front.
  - `pub fn Hand.phase(h: Hand) -> Phase`
  - `pub fn Hand.leader(h: Hand) -> u8`: who led the current trick.
  - `pub fn Hand.turn(h: Hand) -> u8`: the seat that must act. In `LeaderChoice` it is the leader. Meaningless in `Done`.
  - `pub fn Hand.cards_of(h: Hand, seat: u8) -> Vec<Card>`: empty for a bad seat.
  - `pub fn Hand.trick(h: Hand) -> Vec<Played>`: cards of the trick in play, oldest first.
  - `pub fn Hand.pile_len(h: Hand) -> u64`
  - `pub fn Hand.team_points(h: Hand, team: u8) -> u64`
  - `pub fn Hand.won_count(h: Hand, team: u8) -> u64`: how many cards the team has taken.

- [ ] **Step 1: Write the failing tests:**

```blood
namespace rules

fn table_a() -> Hand fails { BadCard, MoveError } {
    // seat 0: 9C 9H JC QC   seat 1: 9D 8C JD QD
    // seat 2: 8H 8D JH QH   seat 3: KS 8S JS QS
    Hand.deal(stacked_deck("9C 9D 8H KS 9H 8C 8D 8S JC JD JH JS QC QD QH QS")?, 0)
}

test "dealing gives four cards each and a pile of sixteen" {
    let h = table_a()?
    assert h.phase() == .Play
    assert h.leader() == 0 && h.turn() == 0
    assert h.cards_of(0) == parse_cards("9C 9H JC QC")?
    assert h.cards_of(3) == parse_cards("KS 8S JS QS")?
    assert h.pile_len() == 16
    assert h.trick().is_empty()
    assert h.team_points(0) == 0 && h.won_count(1) == 0
}

test "the first card goes to the leader" {
    let h = Hand.deal(stacked_deck("9C 9D 8H KS")?, 2)?
    assert h.turn() == 2
    assert h.cards_of(2)[0] == parse_card("9C")?
    assert h.cards_of(1)[0] == parse_card("KS")?
}

test "a bad deal is refused" {
    assert (try Hand.deal(parse_cards("9C 9D")?, 0)).err() == .Some(MoveError.BadDeal)
    assert (try Hand.deal(full_deck(), 4)).err() == .Some(MoveError.BadSeat)
    assert table_a()?.cards_of(9).is_empty()
}
```

- [ ] **Step 2: Run** `blood test rules/hand_tests.blood`. Expected: fails, `Hand` undefined.
- [ ] **Step 3: Implement** the types and readers in `rules/hand.blood`.
- [ ] **Step 4: Run** `blood test rules/`, `blood check`, `blood lint`. Expected: pass.
- [ ] **Step 5: Commit** `feat(rules): deal a hand`.

---

### Task 3: Playing a trick

**Files:**
- Modify: `rules/hand.blood`
- Test: `rules/trick_tests.blood`

**Interfaces:**
- Consumes: Task 2.
- Produces:
  - `pub fn Hand.cuts(h: Hand, c: Card) -> bool`: true if the trick is empty, or `c` has the rank of the trick's first card, or `c` is a 7.
  - `pub fn Hand.winning_seat(h: Hand) -> Option<u8>`: player of the last cut in the trick in play. `.None` when the trick is empty.
  - `pub fn Hand.legal_cards(h: Hand, seat: u8) -> Vec<Card>`: empty unless it is `seat`'s turn. In `Play`, the whole hand. In `LeaderChoice`, only the cuts.
  - `pub fn Hand.play(mut h: Hand, seat: u8, card: Card) fails { MoveError }`
  - `pub fn Hand.end_trick(mut h: Hand, seat: u8) fails { MoveError }`
  - `pub fn Hand.last_trick(h: Hand) -> Vec<Played>`: the most recent finished trick, for showing it after it is taken.
  - `pub fn Hand.last_winner(h: Hand) -> Option<u8>`

**Behaviour the tests pin:**
- `play` checks in this order: seat in range (`BadSeat`), phase not `Done` (`WrongPhase`), seat is `turn()` (`NotYourTurn`), card held (`CardNotInHand`), and in `LeaderChoice` the card cuts (`NotACut`). A refused move changes nothing.
- After each fourth card of a round: if the winning seat is on the other team and the leader holds a cut, the phase becomes `LeaderChoice`. Otherwise the trick ends by itself.
- In `LeaderChoice`, `play` by the leader starts another round, and `end_trick` by the leader ends the trick. `end_trick` in any other phase is `WrongPhase`.
- Ending a trick: all its cards and points go to the winner's team, it becomes `last_trick`, players draw (Task 4), and the winner leads.

- [ ] **Step 1: Write the failing tests** (reuse `table_a` from Task 2 by moving it to a shared test helper file `rules/fixtures_tests.blood`):

```blood
namespace rules

fn c(text: str) -> Card fails { BadCard } { parse_card(text) }

test "a seven cuts and the last cut wins" {
    let h = Hand.deal(stacked_deck("9C 8D 7H KS")?, 0)?
    h.play(0, c("9C")?)?
    assert h.winning_seat() == .Some(0)
    h.play(1, c("8D")?)?
    assert h.winning_seat() == .Some(0)
    h.play(2, c("7H")?)?
    assert h.winning_seat() == .Some(2)
    h.play(3, c("KS")?)?
    // seat 2 is the leader's partner, so the trick ends by itself
    assert h.phase() == .Play
    assert h.last_winner() == .Some(2)
    assert h.last_trick().len() == 4
    assert h.leader() == 2 && h.turn() == 2
    assert h.trick().is_empty()
    assert h.won_count(0) == 4 && h.team_points(0) == 0
}

test "tens and aces score for the team that takes them" {
    let h = Hand.deal(stacked_deck("10C AD 10H 9S")?, 0)?
    h.play(0, c("10C")?)?
    h.play(1, c("AD")?)?
    h.play(2, c("10H")?)?
    h.play(3, c("9S")?)?
    assert h.last_winner() == .Some(2)
    assert h.team_points(0) == 3 && h.team_points(1) == 0
}

test "the leader may continue when the other team is winning" {
    let h = table_a()?
    h.play(0, c("9C")?)?
    h.play(1, c("9D")?)?
    h.play(2, c("8H")?)?
    h.play(3, c("KS")?)?
    assert h.phase() == .LeaderChoice
    assert h.turn() == 0 && h.winning_seat() == .Some(1)
    assert h.legal_cards(0) == parse_cards("9H")?
    assert h.legal_cards(1).is_empty()
    h.play(0, c("9H")?)?
    assert h.phase() == .Play && h.turn() == 1 && h.winning_seat() == .Some(0)
    h.play(1, c("8C")?)?
    h.play(2, c("8D")?)?
    h.play(3, c("8S")?)?
    assert h.last_winner() == .Some(0)
    assert h.last_trick().len() == 8
    assert h.won_count(0) == 8 && h.won_count(1) == 0
}

test "the leader may end the trick instead" {
    let h = table_a()?
    h.play(0, c("9C")?)?
    h.play(1, c("9D")?)?
    h.play(2, c("8H")?)?
    h.play(3, c("KS")?)?
    h.end_trick(0)?
    assert h.phase() == .Play
    assert h.last_winner() == .Some(1) && h.turn() == 1
    assert h.won_count(1) == 4
}

test "a leader with no cut is not asked to choose" {
    // seat 0 holds 9C JC QC KC: no second nine and no seven
    let h = Hand.deal(stacked_deck("9C 9D 8H KS JC 8C 8D 8S QC JD JH JS KC QD QH QS")?, 0)?
    h.play(0, c("9C")?)?
    h.play(1, c("9D")?)?
    h.play(2, c("8H")?)?
    h.play(3, c("KS")?)?
    assert h.phase() == .Play
    assert h.last_winner() == .Some(1) && h.turn() == 1
}

test "refused moves change nothing" {
    let h = table_a()?
    assert (try h.play(7, c("9C")?)).err() == .Some(MoveError.BadSeat)
    assert (try h.play(1, c("9D")?)).err() == .Some(MoveError.NotYourTurn)
    assert (try h.play(0, c("KS")?)).err() == .Some(MoveError.CardNotInHand)
    assert (try h.end_trick(0)).err() == .Some(MoveError.WrongPhase)
    assert h.trick().is_empty() && h.cards_of(0).len() == 4
    h.play(0, c("9C")?)?
    assert (try h.play(0, c("9C")?)).err() == .Some(MoveError.NotYourTurn)
    h.play(1, c("9D")?)?
    h.play(2, c("8H")?)?
    h.play(3, c("KS")?)?
    assert (try h.play(0, c("JC")?)).err() == .Some(MoveError.NotACut)
    assert (try h.end_trick(1)).err() == .Some(MoveError.NotYourTurn)
    assert (try h.end_trick(9)).err() == .Some(MoveError.BadSeat)
    assert h.phase() == .LeaderChoice && h.trick().len() == 4
}
```

- [ ] **Step 2: Run** `blood test rules/trick_tests.blood`. Expected: fails, `play` undefined.
- [ ] **Step 3: Implement** `cuts`, `winning_seat`, `legal_cards`, `play`, `end_trick`, `last_trick`, `last_winner`. Drawing after a trick may be left as a stub that Task 4 replaces, so `cards_of` lengths after a finished trick are not asserted here.
- [ ] **Step 4: Run** `blood test rules/`, `blood check`, `blood lint`. Expected: pass.
- [ ] **Step 5: Commit** `feat(rules): play tricks, cuts and the leader's choice`.

---

### Task 4: Drawing, the end of a hand, and random playthroughs

**Files:**
- Modify: `rules/hand.blood`
- Test: `rules/hand_end_tests.blood`

**Interfaces:**
- Consumes: Task 3.
- Produces: no new names. Pins this behaviour:
  - After a trick ends, players draw one card at a time from the front of the pile, starting with the trick winner and going clockwise, until everyone holds four or the pile is empty.
  - When the pile and all hands are empty after a trick, the phase is `Done`. `play` and `end_trick` then fail with `WrongPhase`.

- [ ] **Step 1: Write the failing tests:**

```blood
namespace rules

test "players draw back to four, winner first" {
    let h = table_a()?
    h.play(0, c("9C")?)?
    h.play(1, c("9D")?)?
    h.play(2, c("8H")?)?
    h.play(3, c("KS")?)?
    h.end_trick(0)?
    assert h.pile_len() == 12
    for seat in 0..4u8 { assert h.cards_of(seat).len() == 4 }
    // seat 1 won, so seat 1 took the first card of the pile
    let first = stacked_deck("9C 9D 8H KS 9H 8C 8D 8S JC JD JH JS QC QD QH QS")?[16]
    assert h.cards_of(1).contains(first)
}

fn play_out(mut h: Hand, mut t: std.Tape) -> u64 fails { MoveError } {
    // plays random legal moves, returns how many moves it took
    loop (moves: u64 = 0) {
        if h.phase() == .Done || moves > 400 { break moves }
        let seat = h.turn()
        let options = h.legal_cards(seat)
        if h.phase() == .LeaderChoice && t.pick(2) == 0 {
            h.end_trick(seat)?
        } else {
            h.play(seat, options[t.pick(options.len())])?
        }
        continue(moves + 1)
    }
}

test "every random hand ends with all cards and all 8 points taken" {
    verify.property(seed: 1, trials: 500) { mut t =>
        let h = Hand.deal(shuffled_deck(t.draw<u64>()), t.pick(4).to_u8()) catch { _ => return false }
        let moves = play_out(mut h, mut t) catch { _ => return false }
        h.phase() == .Done
            && moves <= 400
            && h.pile_len() == 0
            && h.won_count(0) + h.won_count(1) == 32
            && h.team_points(0) + h.team_points(1) == 8
            && h.cards_of(0).is_empty() && h.cards_of(3).is_empty()
    }
}

test "cards are never lost or copied mid hand" {
    verify.property(seed: 2, trials: 200) { mut t =>
        let h = Hand.deal(shuffled_deck(t.draw<u64>()), 0) catch { _ => return false }
        let steps = t.pick(40)
        for _ in 0..steps {
            if h.phase() == .Done { break }
            let seat = h.turn()
            if h.phase() == .LeaderChoice { h.end_trick(seat) catch { _ => return false } }
            else { h.play(seat, h.legal_cards(seat)[0]) catch { _ => return false } }
        }
        let held = h.cards_of(0).len() + h.cards_of(1).len() + h.cards_of(2).len() + h.cards_of(3).len()
        let equal = h.cards_of(0).len() >= h.cards_of(3).len()
        equal && held + h.pile_len() + h.trick().len() + h.won_count(0) + h.won_count(1) == 32
    }
}

test "a finished hand refuses more moves" {
    verify.property(seed: 3, trials: 20) { mut t =>
        let h = Hand.deal(shuffled_deck(t.draw<u64>()), 0) catch { _ => return false }
        let _ = play_out(mut h, mut t) catch { _ => return false }
        (try h.play(0, Card { rank: .Seven, suit: .Clubs })).err() == .Some(MoveError.WrongPhase)
            && (try h.end_trick(0)).err() == .Some(MoveError.WrongPhase)
    }
}
```

The control-flow forms inside the closures (`return false`, `catch { _ => ... }`) are a sketch of intent. Adjust them to what `references/language.md` allows, keeping every assertion.

- [ ] **Step 2: Run** `blood test rules/hand_end_tests.blood`. Expected: fails on draw counts.
- [ ] **Step 3: Implement** drawing and the `Done` phase.
- [ ] **Step 4: Run** `blood test rules/`, `blood check`, `blood lint`. Expected: pass.
- [ ] **Step 5: Commit** `feat(rules): drawing and the end of a hand`.

---

### Task 5: The match to 100

**Files:**
- Create: `rules/game.blood`
- Test: `rules/game_tests.blood`

**Interfaces:**
- Consumes: Tasks 1 to 4.
- Produces:
  - `pub const TARGET: u64 = 100`
  - `@derive(Copy, std.Eq, std.Show, std.Json) pub enum MatchStatus { Playing, HandOver, Won { team: u8 } }`
  - `pub struct Match` with private fields.
  - `pub fn Match.start(seed: u64, first_leader: u8) -> Match fails { MoveError }`: deals `shuffled_deck(seed)`.
  - `pub fn Match.resume(score0: u64, score1: u64, hands_played: u64, seed: u64, first_leader: u8) -> Match fails { MoveError }`: same, starting from given scores. Used by tests.
  - `pub fn Match.hand(m: Match) -> view Hand`: the hand in play or just finished.
  - `pub fn Match.status(m: Match) -> MatchStatus`
  - `pub fn Match.score(m: Match, team: u8) -> u64`: finished hands only. Points of the hand in play are read from `hand()`.
  - `pub fn Match.hands_played(m: Match) -> u64`
  - `pub fn Match.play(mut m: Match, seat: u8, card: Card) fails { MoveError }` and `pub fn Match.end_trick(mut m: Match, seat: u8) fails { MoveError }`: pass through to the hand while `Playing`, else `WrongPhase`. When the hand reaches `Done`, add its points to the scores and set the status.
  - `pub fn Match.next_hand(mut m: Match, seed: u64) fails { MoveError }`: only in `HandOver`, else `WrongPhase`. The new hand's leader is `(first_leader + hands_played) % 4`.
- Status after a hand: if either score is at least `TARGET` and the scores differ, `Won` for the higher team. Otherwise `HandOver`.

- [ ] **Step 1: Write the failing tests:**

```blood
namespace rules

fn finish_hand(mut m: Match, mut t: std.Tape) fails { MoveError } {
    loop (n: u64 = 0) {
        if m.status() != .Playing || n > 400 { break }
        let seat = m.hand().turn()
        if m.hand().phase() == .LeaderChoice { m.end_trick(seat)? }
        else {
            let options = m.hand().legal_cards(seat)
            m.play(seat, options[t.pick(options.len())])?
        }
        continue(n + 1)
    }
}

test "a finished hand adds its 8 points to the scores" (seed: u64, mut t: std.Tape) {
    let m = Match.start(seed, 1)?
    assert m.status() == .Playing && m.score(0) == 0
    finish_hand(mut m, mut t)?
    assert m.status() == .HandOver
    assert m.score(0) + m.score(1) == 8
    assert m.hands_played() == 1
    assert (try m.play(0, Card { rank: .Seven, suit: .Clubs })).err() == .Some(MoveError.WrongPhase)
}

test "the lead passes one seat clockwise each hand" (seed: u64, mut t: std.Tape) {
    let m = Match.start(seed, 3)?
    assert m.hand().leader() == 3
    assert (try m.next_hand(5)).err() == .Some(MoveError.WrongPhase)
    finish_hand(mut m, mut t)?
    m.next_hand(seed + 1)?
    assert m.status() == .Playing && m.hand().leader() == 0
}

test "the first team to reach 100 wins" (seed: u64, mut t: std.Tape) {
    let m = Match.resume(99, 0, 12, seed, 0)?
    finish_hand(mut m, mut t)?
    if m.score(0) >= 100 {
        assert m.status() == .Won { team: 0 }
        assert (try m.next_hand(1)).err() == .Some(MoveError.WrongPhase)
    } else {
        assert m.status() == .HandOver
    }
}

test "both past 100 goes to the higher score, and a tie plays on" (seed: u64, mut t: std.Tape) {
    let m = Match.resume(99, 99, 24, seed, 0)?
    finish_hand(mut m, mut t)?
    assert m.score(0) + m.score(1) == 206
    if m.score(0) == m.score(1) { assert m.status() == .HandOver }
    else if m.score(0) > m.score(1) { assert m.status() == .Won { team: 0 } }
    else { assert m.status() == .Won { team: 1 } }
}

test "a whole match ends with a winner at 100 or more" {
    verify.property(seed: 4, trials: 20) { mut t =>
        let m = Match.start(t.draw<u64>(), 0) catch { _ => return false }
        for _ in 0..60u64 {
            finish_hand(mut m, mut t) catch { _ => return false }
            if m.status() == .HandOver { m.next_hand(t.draw<u64>()) catch { _ => return false } }
        }
        match m.status() {
            .Won { team } => m.score(team) >= 100 && m.score(team) > m.score(1 - team),
            _ => false,
        }
    }
}
```

- [ ] **Step 2: Run** `blood test rules/game_tests.blood`. Expected: fails, `Match` undefined.
- [ ] **Step 3: Implement** `rules/game.blood`.
- [ ] **Step 4: Run** `blood test rules/`, `blood check`, `blood lint`. Expected: pass.
- [ ] **Step 5: Commit** `feat(rules): match to 100 points`.

---

### Task 6: What each player may see, and the messages

**Files:**
- Create: `rules/wire.blood`
- Test: `rules/wire_tests.blood`

**Interfaces:**
- Consumes: Tasks 1 to 5.
- Produces (all `@derive(std.Eq, std.Show, std.Json)`):
  - `pub struct PlayerView { pub seat: u8, pub hand: Vec<Card>, pub legal: Vec<Card>, pub counts: Vec<u64>, pub trick: Vec<Played>, pub last_trick: Vec<Played>, pub last_winner: Option<u8>, pub phase: Phase, pub leader: u8, pub turn: u8, pub winning: Option<u8>, pub pile: u64, pub hand_points: Vec<u64>, pub scores: Vec<u64>, pub status: MatchStatus }`. `counts` has four entries (cards held per seat). `hand_points` and `scores` have two (per team).
  - `pub fn view_for(m: Match, seat: u8) -> PlayerView`
  - `pub enum ClientMsg { Play { card: Card }, EndTrick, NextHand }`
  - `pub struct BadMessage { pub reason: str }`
  - `pub fn decode_client(text: str) -> ClientMsg fails { BadMessage }`: wraps `std.json.decode`, and refuses text longer than 4096 bytes.
  - `pub fn encode_view(v: PlayerView) -> str`
- Lobby, join and seat messages belong to plan 2 and are added there.

- [ ] **Step 1: Write the failing tests:**

```blood
namespace rules

test "a view holds only the viewer's own cards" {
    verify.property(seed: 5, trials: 200) { mut t =>
        let m = Match.start(t.draw<u64>(), t.pick(4).to_u8()) catch { _ => return false }
        let seat = t.pick(4).to_u8()
        let v = view_for(m, seat)
        let text = encode_view(v)
        let leaked = false
        for other in 0..4u8 {
            if other != seat {
                for card in m.hand().cards_of(other) {
                    if v.hand.contains(card) || v.legal.contains(card) { leaked = true }
                }
            }
        }
        // 16 pile cards and 12 other cards are hidden: only 4 cards may appear in the text
        !leaked && v.hand == m.hand().cards_of(seat) && v.counts.len() == 4 && v.pile == 16
            && text.split("\"rank\"").len() <= 9
    }
}

test "a view shows legal cards only to the player to move" {
    let m = Match.start(11, 2)?
    assert view_for(m, 2).legal.len() == 4
    assert view_for(m, 0).legal.is_empty()
    assert view_for(m, 0).turn == 2 && view_for(m, 0).scores == [0, 0]
}

test "client messages round trip" {
    let msg = ClientMsg.Play { card: Card { rank: .Ten, suit: .Hearts } }
    assert decode_client(std.json.encode(msg))? == msg
    assert decode_client(std.json.encode(ClientMsg.EndTrick))? == ClientMsg.EndTrick
}

test "bad client text is refused without trapping" {
    assert (try decode_client("")).is_err()
    assert (try decode_client("not json")).is_err()
    assert (try decode_client("{\"Play\":{\"card\":{\"rank\":\"Two\",\"suit\":\"Hearts\"}}}")).is_err()
    let long = "x".repeat(5000)
    assert (try decode_client(long)).is_err()
}

test "a view round trips through json" {
    let v = view_for(Match.start(3, 0)?, 1)
    let back: PlayerView = std.json.decode(encode_view(v))?
    assert back == v
}
```

The `"rank"` count in the first test assumes hand and legal cards appear at most 4 + 4 times at the start of a hand. If the JSON shape differs, keep the intent: count the cards in the encoded text and require at most 8.

- [ ] **Step 2: Run** `blood test rules/wire_tests.blood`. Expected: fails, `view_for` undefined.
- [ ] **Step 3: Implement** `rules/wire.blood`.
- [ ] **Step 4: Run** `blood test` for the workspace, `blood check`, `blood lint`. Expected: pass.
- [ ] **Step 5: Commit** `feat(rules): player views and client messages`.

---

### Task 7: The two proofs

These are throwaway programs. They get a manual check, not a test suite, and nothing in `rules` may depend on them. The deliverable is the findings file.

**Files:**
- Create: `proofs/ws_echo/package.blood`, `proofs/ws_echo/main.blood`, `proofs/ws_echo/check.mjs`
- Create: `proofs/cards_ui/package.blood`, `proofs/cards_ui/frame.blood`, `proofs/cards_ui/view.blood`, `proofs/cards_ui/web/index.html`
- Create: `scripts/fetch-ui-host.sh`, `scripts/build-web.sh`
- Create: `docs/superpowers/notes/2026-12-26-proof-findings.md`
- Modify: `workspace.blood` (add both proof packages to `members`)

**Interfaces:**
- Consumes: Task 1 (`Card`, `parse_cards`, `card_text`) for the cards screen.
- Produces: `scripts/build-web.sh PACKAGE OUTDIR`, reused by plan 3. The findings file, which plans 2 and 3 are written from.

**Reference material** (Blood repository at tag `v0.0.23`): `tools/ui-preview/` (`frame.blood`, `package.blood`, `build.sh`, `index.html`) is the working template for a browser screen. `pkg/ui/web/README.md` explains the host. `pkg/http/websocket.blood` and the `http.StreamAction.UpgradeDetach`, `http.Outcome.Upgrade` and `http.RouteKind.Upgrade` entries in `pkg.sig` are the WebSocket path. `blood guide ui` and `blood guide effects` cover the rest.

- [ ] **Step 1: WebSocket echo.** `proofs/ws_echo` is a native program that listens on `127.0.0.1:8787`, answers `GET /` with a line of text, upgrades `GET /ws`, and answers every text message `m` with `echo: m`. It must keep two connections open at once and survive one of them closing. `package.blood` depends on `http` with `source: .Blood`; run `blood pkg add http` and use the `Dep` and `Grant` lines it prints.

- [ ] **Step 2: Check it.** `proofs/ws_echo/check.mjs` (Node 22, built-in `WebSocket`) opens two sockets to `ws://127.0.0.1:8787/ws`, sends `salut` and `Ștefan` on them, closes the first, sends `again` on the second, and exits 0 only if it received `echo: salut`, `echo: Ștefan` and `echo: again`.

Run: `blood run proofs/ws_echo` in one shell, `node proofs/ws_echo/check.mjs` in another.
Expected: `ok 3/3`, exit 0.

- [ ] **Step 3: If the upgrade path cannot be made to work in two hours**, stop and build the fallback instead in the same package: server push over SSE (`http.Reactor.push_sse`, `http.ResponseHead.sse`) on `GET /events` and `POST /send`, checked by a `check.mjs` using `fetch` and a streamed response. Record which one works.

- [ ] **Step 4: Cards screen.** `scripts/fetch-ui-host.sh` downloads `abi.js`, `trap.js`, `host.js`, `window.js`, `render.js`, `editor.js` from `pkg/ui/web/js/` and `pkg/ui/linux/shaders.wgsl.inc` (saved as `ui.wgsl`) at tag `v0.0.23` into `web/host/`, which is committed. `scripts/build-web.sh PACKAGE OUTDIR` runs `blood build PACKAGE --cdylib --target wasm32-unknown-unknown -o OUTDIR/surface.wasm` and copies `web/host/*` and the package's `web/index.html` into `OUTDIR`.

`proofs/cards_ui/package.blood` (the `allow_callbacks` entry is required, `blood pkg lock` refuses without it):

```blood
Package {
    name: "cards_ui"
    deps: [
        Dep { name: "rules", source: .Path { path: "../../rules" } },
        Dep { name: "ui", source: .Blood, allow_ffi: true, allow_callbacks: ["blood_ui_live_relayout_cb"] },
        Dep { name: "ui.web", source: .Blood },
    ]
    ffi: Ffi { symbols: ["open_surface", "close_surface", "step_surface", "edit_surface", "read_surface_*"] }
}
```

`frame.blood` is `tools/ui-preview/frame.blood` with the namespace changed. `view.blood` supplies `Model`, `Msg`, `draw` and `on`, and shows:
  - a hand of four cards, `9♣ 10♦ 7♥ K♠`, each a rounded white shape with its rank and suit symbol, hearts and diamonds in red;
  - a line of text reading `Ștefan Țăran, în mână: ` followed by the selected card;
  - tapping a card selects it and lifts it by 12 points; tapping it again clears the selection.

- [ ] **Step 5: Check it on a desktop.**

Run: `scripts/build-web.sh cards_ui out/cards_ui`, then `python3 -m http.server 8765 --bind 127.0.0.1 --directory out/cards_ui`, then headless Chrome with `--window-size=390,844 --virtual-time-budget=6000 --screenshot=out/cards.png http://127.0.0.1:8765/`.
Expected: the screenshot shows four readable cards with correct suit symbols and colours, and the Romanian line with every letter drawn (no empty boxes).

- [ ] **Step 6: Check it on a phone.** Serve the same folder with `--bind 0.0.0.0` and open `http://<this Mac's LAN address>:8765/` on the owner's phone. Ask the owner to confirm: the cards draw, a tap selects the tapped card on the first try, the page does not scroll or zoom while tapping. If the page fails only because it is not HTTPS, serve it through a tunnel and note that. The owner is asked to repeat this on the oldest phone among the four friends.

- [ ] **Step 7: Write the findings** in `docs/superpowers/notes/2026-12-26-proof-findings.md`:
  - WebSocket: works or not, which `pkg/http` entry points were used, how a detached connection is read and written, whether the fallback was needed.
  - Screen: works or not on desktop and on each phone tried (model, browser), which renderer the page reported (WebGPU or Canvas 2D), how cards were drawn (canvas, shapes or text), whether Romanian letters and suit symbols drew, module size, and anything that had to be worked around.
  - How a message could be passed from JavaScript into the Blood screen (an extra exported function beside `step_surface`), tried or only planned.
  - A one-line recommendation each for plan 2 and plan 3. If the screen failed on a phone, say so plainly: the owner decides whether to fall back to a plain page.

- [ ] **Step 8: Run** `blood check` and `blood lint` for the workspace, and `blood test rules/`. Expected: pass.
- [ ] **Step 9: Commit** `chore: websocket and card screen proofs, with findings`.

---

## After this plan

Write plan 2 (server: tables, invites, seats, rejoin, release, play again, serving the page) and plan 3 (screens: start, lobby, table, result) from the spec and the findings file.
