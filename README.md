![Survivor Valley](assets/banner.svg)

**▶ [Play free](https://games.sensicode99.com/survivor-valley/)** · 🎯 [Play direct](https://games.sensicode99.com/survivor-valley/play.html) · 📱 Mobile ready · [MIT License](LICENSE) · [All SensiCode99 games](https://games.sensicode99.com)

# 🌲 Survivor Valley

**24 drop in. Only one walks out.**

A top-down 2D battle royale in a single HTML file. You and 23 bot survivors drop into a rural valley town of houses, split-rail fences, wrecked cars and one lonely gas station — and only one of you is leaving.

Grab glowing loot from the ground: the **Shotgun** sprays a wide spread, the **Hunting Rifle** is a slow, heavy-hitting long shot, the **Pistol** is fast and sneaky, and the **Machete** settles things up close. Meanwhile a toxic green **gas** circle keeps shrinking in stages — stand outside it and your health drains faster and faster. Roam, loot, fight, stay ahead of the gas, and be the **LAST ONE STANDING IN THE VALLEY**.

▶ **Play it free in your browser: https://games.sensicode99.com/survivor-valley/**
🎯 **Straight to the game: https://games.sensicode99.com/survivor-valley/play.html**

No downloads, no accounts, no ads. Desktop or phone.

![The valley at dusk — sun low, gas ring closing in](assets/art.svg)

---

## Features

- **24 survivors, one winner** — you plus 23 bots who loot, roam, fight *each other*, heal and flee the gas on the same rules you play by
- **Four-weapon loot set** — Shotgun, Hunting Rifle, Pistol and Machete, plus **Bandages** to heal; walk over a new weapon to swap, and every grab is once-only (no pickup spam, no instant re-grabs)
- **Six-stage toxic gas** — the circle shrinks in stages, from a 4 HP/s tickle to a 30 HP/s finisher, so every match ends in a duel, not a camp-out
- **You can't lose yourself** — you spawn in an ivory-and-gold double ring with a light-pillar beacon and a 2.5-second grace window while you get your bearings
- **Kill feed** (top-right) announcing every takedown and how it happened, plus kill banners and a **FINAL DUEL** callout when the valley narrows to two
- **Minimap** (bottom-right) with the safe circle, the *next* circle, points of interest and every living survivor
- **Game feel** — hitmarkers, bullet tracers, screen shake, a low-health heartbeat, and end-of-match stats: placement, kills, damage dealt and taken, accuracy and time survived
- **Global leaderboard** — every finished match reports a placement-first score to the shared SensiCode99 tracker (a win banks a 1000 base, +25 per placement step above last place, +50 per survivor dropped); crack the Top 10 and you can sign the board with your name
- **All sound synthesized live** — per-weapon gunshots with distance falloff and stereo pan, hit markers, kill confirms, gas warnings — zero audio files

## How to play

1. Click **DROP INTO THE VALLEY** to start. You spawn somewhere in the valley with 23 bots — look for your gold ring and beacon.
2. Walk over glowing pickups to grab weapons (walking over a new one swaps and drops your old one) and **Bandages** to heal.
3. Fight bots — they loot, roam, fight each other, and flee the shrinking gas just like you.
4. Watch the **Alive** counter: win by being the last survivor alive. If you go down, your placement (# of 24) and kill count are shown.
5. Hit **DROP AGAIN (RESTART)** to play again. Your best placement is remembered between visits.

## Controls

| Action | Desktop | Mobile (touch) |
| --- | --- | --- |
| Move | `W` `A` `S` `D` or Arrow Keys | Left virtual joystick |
| Aim | Mouse — you aim at the point in the world under your cursor | Right virtual joystick (when you're not aiming, you face the way you move) |
| Attack / use weapon | Left mouse click (hold to keep firing) | **FIRE!** button, or push the aim stick all the way |
| Dash | `Shift` or `Space` | **DASH** button |
| Pause | `P` or `Esc` | ⏸ button in the HUD |
| Mute | `M` | 🔊 button in the HUD (remembered between visits) |
| Pick up loot / bandage | Walk over it | Walk over it |
| Restart | Click **DROP AGAIN (RESTART)** | Tap **DROP AGAIN (RESTART)** |

## The valley

- A U-shaped block of buildings, a walled gas station (with a doorway), split-rail fences, trees, rocks, and wrecked cars all block movement and bullets — use them as cover.
- The minimap (bottom-right) shows the safe circle, where it's shrinking to, points of interest (gas station, store block, the wrecked cars) and every living survivor.
- The kill feed (top-right) announces every takedown and how it happened.

## Tech

- Single self-contained `index.html` — vanilla JavaScript + canvas, no build step, no dependencies, no external assets. Everything is original and drawn in code.
- Bot survivors run a simple state machine: seek loot → fight → flee to the zone → heal.
- The gas zone shrinks through 6 stages, from a 4 HP/s tickle to a 30 HP/s finisher.
- Fixed-timestep simulation (120 Hz accumulator) so gameplay speed is identical on 60 Hz and 120 Hz screens, with rendering on every animation frame.
- Scenery (ground + obstacles) is pre-rendered once to an offscreen canvas and blitted per frame; obstacles live in a spatial grid so collision, bullet and sight-line checks only test nearby scenery; bullets, particles and floaters are object-pooled.
- All sound is synthesized live with WebAudio — per-weapon gunshots with distance falloff and stereo pan, hit markers, kill confirms, gas warnings, a low-health heartbeat — zero audio files.
- The end screen reports placement, kills, damage dealt/taken, gun accuracy and time survived; your best placement is remembered between visits (localStorage).

### Tests

A headless test harness in [`tests/harness.mjs`](tests/harness.mjs) loads the real game script out of `index.html` into a stubbed sandbox and drives the actual simulation — spawn-identity, pickup once-only and per-weapon aim regressions, three scripted full matches against the 23 bots, and one marathon match through all six gas stages. **88 checks, no dependencies:**

```bash
node tests/harness.mjs
```

## Development

To run it locally, just open `index.html` in a browser, or serve the folder:

```bash
python3 -m http.server 8000
```

The live site serves this exact build: the store page at [games.sensicode99.com/survivor-valley/](https://games.sensicode99.com/survivor-valley/) loads the game in-page, and [play.html](https://games.sensicode99.com/survivor-valley/play.html) is the game file itself.

## License

MIT — see [LICENSE](LICENSE).

---

*Built by [SensiCode99](https://github.com/SensiCode99) · More free games at [games.sensicode99.com](https://games.sensicode99.com)*
