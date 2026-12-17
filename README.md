# 🌲 Survivor Valley

A top-down 2D battle royale in a single HTML file. You and 23 bot survivors drop into a
rural valley town of houses, split-rail fences, wrecked cars and one lonely gas station —
and only one of you walks out.

Grab glowing loot from the ground: the **Shotgun** sprays a shotgun-style spread, the
**Hunting Rifle** is a slow, heavy-hitting long shot, the **Pistol** is fast and sneaky,
and the **Machete** settles things up close. Meanwhile a toxic green **gas** circle keeps
shrinking in stages — stand outside it and your health drains faster and faster. Roam,
loot, fight, stay ahead of the gas, and be the **Last One Standing in the Valley**.

Everything is original and drawn in code: vanilla JavaScript + canvas, zero dependencies,
no external assets. Just open `index.html` in a browser and play.

## How to play

1. Click **DROP INTO THE VALLEY** to start. You spawn somewhere in the valley with 23 bots.
2. Walk over glowing pickups to grab weapons (walking over a new one swaps and drops your old one) and **Bandages** to heal.
3. Fight bots — they loot, roam, fight each other, and flee the shrinking gas just like you.
4. Watch the **Alive** counter: win by being the last survivor alive. If you go down, your placement (# of 24) and kill count are shown.
5. Hit **DROP AGAIN (RESTART)** to play again.

## Controls

| Action | Desktop | Mobile (touch) |
| --- | --- | --- |
| Move | `W` `A` `S` `D` or Arrow Keys | Left virtual joystick |
| Aim | Mouse | Right virtual joystick (or direction of movement) |
| Attack / use weapon | Left mouse click (hold to keep firing) | **FIRE!** button, or push the aim stick all the way |
| Dash | `Shift` or `Space` | **DASH** button |
| Pick up loot / bandage | Walk over it | Walk over it |
| Restart | Click **DROP AGAIN (RESTART)** | Tap **DROP AGAIN (RESTART)** |

## The valley

- A U-shaped block of buildings, a walled gas station (with a doorway), split-rail
  fences, trees, rocks, and wrecked cars all block movement and bullets — use them as cover.
- The minimap (bottom-right) shows the safe circle, where it's shrinking to, points of
  interest (gas station, store block, the wrecked cars) and every living survivor.
- The kill feed (top-right) announces every takedown and how it happened.

## Tech

- Single self-contained `index.html` — no build step, no dependencies, no assets.
- Bot survivors run a simple state machine: seek loot → fight → flee to the zone → heal.
- The gas zone shrinks through 6 stages, from a 4 HP/s tickle to a 30 HP/s finisher.
- Fixed-timestep simulation (120 Hz accumulator) so gameplay speed is identical on
  60 Hz and 120 Hz screens, with rendering on every animation frame.
- Scenery (ground + obstacles) is pre-rendered once to an offscreen canvas and blitted
  per frame; obstacles live in a spatial grid so collision, bullet and sight-line checks
  only test nearby scenery; bullets, particles and floaters are object-pooled.
- All sound is synthesized live with WebAudio — per-weapon gunshots with distance
  falloff and stereo pan, hit markers, kill confirms, gas warnings, a low-health
  heartbeat — zero audio files.
- The end screen reports placement, kills, damage dealt/taken, gun accuracy and time
  survived; your best placement is remembered between visits (localStorage).

## License

MIT — see [LICENSE](LICENSE).

Made by [SensiCode99](https://github.com/SensiCode99).
