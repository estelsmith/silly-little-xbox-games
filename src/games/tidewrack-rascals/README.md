# Tidewrack Rascals — Gameplay & Design Document

A side-on raft voyage drawn like a hand-printed storybook. You are an otter captain with a ladle, a
raft made of household furniture and a crew of animals who mostly know what they are doing. Dame
Hester Quillfeather, a very tidy heron, means to pull the Great Stopper out of the sea and be done
with all this wet. Sail three regions, build as you go, and stop her. A voyage takes 15 to 20
minutes.

---

## Controls

| Where             | Action                                 | Xbox Gamepad                          | Keyboard / Mouse                  |
| :---------------- | :------------------------------------- | :------------------------------------ | :-------------------------------- |
| **Raft**          | Walk and climb                         | Left Stick                            | `WASD` or Arrow Keys              |
|                   | Man or leave a gun, unjam it           | `A`                                   | `Space` / `Enter`                 |
|                   | Aim, then fire (hold to keep firing)   | Right Stick (or Left Stick up / down) | Mouse (or `W` / `S`), Left Click  |
|                   |                                        | `RT`                                  | or `E`                            |
|                   | Patch, bail or bash, as needed (hold)  | `X`                                   | `R` / `X`                         |
|                   | Hop, or leave a gun                    | `B`                                   | `B` / `Backspace`                 |
|                   | Flee a fight (hold, after 15 seconds)  | `B`                                   | `B` / `Backspace`                 |
|                   | Board a wavering rival                 | `Y`                                   | `Q`                               |
|                   | Whistle: All Hands, Shipshape          | `D-Pad` Up, Right                     | `1`, `2`                          |
|                   | Whistle: Take Five, Repel              | `D-Pad` Down, Left                    | `3`, `4`                          |
|                   | Meet the crew                          | `LB`                                  | `Shift`                           |
| **While sailing** | Hook flotsam                           | `RT`                                  | Left Click or `E`                 |
|                   | Build                                  | `RB`                                  | `F`                               |
| **Brawls**        | Move, swing (hold for a heavy one)     | Left Stick, `X`                       | `A` / `D`, `R` / `X`              |
|                   | Hop                                    | `A`                                   | `Space`                           |
| **Digs**          | Move, dig or shoo a goose              | Left Stick, `X`                       | `A` / `D`, `R` / `X`              |
|                   | Hop. Stand by the raft to cast off     | `A`                                   | `Space`                           |
| **Building**      | Move, place                            | Left Stick or `D-Pad`, `A`            | Arrow Keys or Mouse, `Enter`      |
|                   | Take apart (hold), undo                | `X`, `LT` + `X`                       | `R`, `E` + `X`, or the buttons    |
|                   | Previous / next part, next kind        | `LB` / `RB`, `Y`                      | `Shift` / `F`, `Q`, or click      |
|                   | Reach cells where the part does not go | `LT` (hold)                           | `E` (hold)                        |
| **Menus**         | Move, choose, back                     | Left Stick or `D-Pad`, `A`, `B`       | Arrow Keys, `Enter`, `Esc`, Click |
| **Everywhere**    | Pause                                  | `Menu` / `View`                       | `Esc`                             |

`Esc` closes whatever is open first and pauses when nothing is. Pulling out the controller you are
using pauses the game.

---

## The Voyage

1. **Quay.** Two animals, a small raft and a few planks to spend.
2. **Chart.** Pick one of two or three stops. Thorns show how dangerous each is; more thorns pay
   better.
3. **Sailing leg.** Twenty-five seconds to hook drifting crates, planks and fruit, mend the raft and
   build on it.
4. **The stop itself**: a **fight**, a **dig** or an **oddity**.
5. **Harbour**, after every second stop. Share out the pips, hire, trade, mend, build, and cast off.
6. After three regions, the **finale** in three stages against Dame Hester's mill.

| Region              | Harbour      | Rivals                    | What is different                                |
| :------------------ | :----------- | :------------------------ | :----------------------------------------------- |
| Pippin Shallows     | Ladder's End | Buttoned Gulls, Stoats    | Nothing. Learn the ropes.                        |
| The Stooping Lights | Wickhouse    | Gumboot Stoats, Hushmoths | A lighthouse beam: whoever it lights is hit more |
| Bellwether Steps    | Last Orders  | Buttoned Gulls, Hushmoths | Gusts bend every shot, two seconds after a bell  |

## The Raft

- Twelve parts on a grid of ten by six: floats, decks, wardrobes to sleep in, guns, and fixtures.
- It must float, hold together in one piece, and let everyone reach everything. The builder says why
  when a part does not fit.
- Hits hole the floats, holes let in **Water**, and everyone can patch and bail. At 100 Water a
  **Lucky Cork** pops the raft back up at the last quay. With no Corks left, the voyage is over.
- The last float, deck and gun can be wrecked but never lost, so there is always something to mend.

## The Crew

- Otter captain, plus up to five puffins, crabs, toads, hedgehogs and otters. Each species is good at
  one job and each animal has one habit.
- They choose their own work. A badge shows the job; the crew card gives the reason in a sentence.
- One whistle leans the whole crew towards guns, repairs, rest or boarders. Whistle again to let them
  decide for themselves.
- They get hungry and glum, and work more slowly when they are. Food, singing, wins and a fair
  share-out help. Nobody ever dies: they go **Soggy** and get fished out.

## Fights, Digs and Oddities

- Rivals are beaten by scaring them: hits drop the flags on their washing line. Under half, throw the
  grapnel for a **brawl** on their deck, which pays more if you win and floods you if you lose.
- Digs are a race with the tide. Chests slow you down, geese steal them, and whatever you are still
  carrying when the water comes back is halved.
- Oddities are short encounters with a choice. The first option is always free.

## Weather, Saving and Score

- **Breezy**, **Blustery** and **Barmy** weather change how hard rivals hit and how many Corks you get.
- The voyage saves itself each time the chart opens, and **Continue** on the title picks it up there.
- The score counts pips, stops, regions and crew aboard, with a bonus for stopping the heron and for
  every Cork left when you do.

---

## Code Map

| Folder        | What lives there                                                                       |
| :------------ | :------------------------------------------------------------------------------------- |
| `simulation/` | All the rules. Plain data and functions with fixed steps and a seeded dice, no drawing |
| `scene/`      | Input mapping, the frame loop, saving, rumble and the debug handle                     |
| `world/`      | Everything on the water, drawn from the state without changing it                      |
| `ui/`         | HUD, screens, builder and pause cards                                                  |
| `art/`        | The paper-cut print recipe and every drawing, baked to cached canvases                 |
| `audio/`      | Music and effects synthesised with Web Audio                                           |

The scene changes a game in two ways only: `applyCommand` for choices and `stepGame` for time. All
art and sound is made in code; the game ships no image or audio files apart from its launcher card.
