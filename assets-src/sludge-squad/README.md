# Sludge Squad Audio Sources & Licensing

The 226 clips in `src/games/sludge-squad/assets/audio/` are declared in `audio.json`. Recorded clips are
cut by one script; everything else is generated from the prompt and seed stored in `audio.json`.

```bash
uv run --with numpy --with scipy assets-src/sludge-squad/scripts/cut_cc0_sfx.py [clip-id-prefix ...]
yarn audio:build --game sludge-squad
```

## Recorded sources (all CC0 1.0 Universal)

- **Guns, pumps, bolts, magazines, dry fire:** _The Free Firearm Sound Effects Library_ (Still North
  Media / Ben Jaszczak and contributors), read from
  `https://github.com/buddingmonkey/FreeFirearmsSFXLibrary`; its `LICENSE` file is the CC0 1.0 legal
  text. The table below names every file the script reads. Other guns in the library (for example its
  1911 and Ruger Mark III folders) are not used.
- **OpenGameArt CC0 packs:** `swishes-sound-pack` by artisticdude (player-dodge, grenade-throw, melee-swing),
  `40-cc0-water-splash-slime-sfx` by rubberduck (hit-body), `chain-winch-sounds` by bart
  (winch-ratchet).
- **Freesound:** the page of every sound below showed CC0 1.0 (checked 2026-12-30). The public
  high-quality previews are used, not the original uploads.

| Gun recording (library folder) | Files (`Master Tracks/<gun>/`)           | Used for                                                            |
| ------------------------------ | ---------------------------------------- | ------------------------------------------------------------------- |
| AK-47                          | C\_19                                    | squad-rifle                                                         |
| AR-15                          | D\_25, D\_26, D\_27, D\_29, D\_31, D\_32 | ar-shot                                                             |
| AR-15                          | D\_4, D\_5, D\_14, D\_16                 | ar-reload-mag-in, reload-mag-out, reload-bolt-rack, weapon-dry-fire |
| Charles Daly shotgun           | H\_16, H\_17                             | squad-shotgun; H\_17 also shotgun-shot, gl-thump                    |
| Winchester Model 12            | K\_19, K\_20, K\_21, K\_22               | shotgun-shot; K\_19 and K\_20 also gl-thump                         |
| Winchester Model 12            | K\_17                                    | squad-shotgun                                                       |
| Winchester Model 12            | K\_0, K\_1, K\_2, K\_3                   | thumper-open, thumper-close, shotgun-pump, reload-shell-insert      |
| Mosin Nagant                   | M\_19, M\_20, M\_21                      | turret-hmg-shot                                                     |
| Mossberg                       | N\_26                                    | shotgun-shot, squad-shotgun                                         |
| Benelli Nova                   | O\_17, O\_18, O\_19, O\_20, O\_21        | shotgun-shot; O\_17 to O\_19 also gl-thump                          |
| Benelli Nova                   | O\_16, O\_17                             | squad-shotgun                                                       |
| Benelli Nova                   | O\_6, O\_7                               | shotgun-pump, thumper-load                                          |
| PPSh                           | P\_12, P\_24, P\_25, P\_30, P\_31        | smg-shot; P\_24 and P\_30 also drone-shot                           |
| PPSh                           | P\_14                                    | squad-smg                                                           |
| PPSh                           | P\_0, P\_6, P\_7                         | smg-bolt, smg-mag-in, smg-mag-out                                   |
| Smith & Wesson 642             | V\_21, V\_23, V\_24, V\_25, V\_26, V\_27 | revolver-shot                                                       |
| Smith & Wesson 642             | V\_14, V\_15, V\_18                      | revolver-open, revolver-close, revolver-load                        |
| Tikka                          | W\_23, W\_25                             | sniper-shot, turret-hmg-shot                                        |
| Tikka                          | W\_26, W\_27, W\_28                      | sniper-shot                                                         |
| Tikka                          | W\_4, W\_5, W\_15, W\_16                 | sniper-mag-in, sniper-mag-out, sniper-bolt                          |

| Used for                                              | Freesound title                                              | Author              | Page                              |
| ----------------------------------------------------- | ------------------------------------------------------------ | ------------------- | --------------------------------- |
| ambience-church-dusk                                  | Ambience : Night in nature (South of France) - 7             | SamuelGremaud       | <https://freesound.org/s/437004/> |
| ambience-church-dusk                                  | wind\_forest\_08\_strong\_l\_02.wav                          | teadrinker          | <https://freesound.org/s/403050/> |
| ambience-daylight-wind                                | Ambiance\_Wind\_Trees\_Leaves\_Moderate\_Loop\_Stereo.wav    | Nox\_Sound          | <https://freesound.org/s/546759/> |
| casing-drop                                           | Brass bullet shell casing drop onto concrete, multiple takes | GrayJoy             | <https://freesound.org/s/210102/> |
| church-bell                                           | bec low bell solo.wav                                        | HMTSCCSound         | <https://freesound.org/s/554655/> |
| emp-blast                                             | EMP Blast                                                    | Qvantor             | <https://freesound.org/s/881278/> |
| extraction-chopper                                    | Helicopter Flyby / Pass                                      | mil0001             | <https://freesound.org/s/241190/> |
| footstep weight layer, player-jump                    | Footsteps Boots - Wood stairs, walk & run                    | Vrymaa              | <https://freesound.org/s/735343/> |
| footstep-concrete, footstep-wood                      | Footsteps boots concrets                                     | YannSauvin          | <https://freesound.org/s/777607/> |
| footstep-dirt                                         | footsteps boots shoes dirt gravel walk short stop scuff.wav  | kyles               | <https://freesound.org/s/452633/> |
| footstep-grass                                        | Foley walk through grass using Tascam 70D by Filmnic         | outoftheboxcm       | <https://freesound.org/s/846017/> |
| footstep-grass                                        | Walking though grassy field (15cm high grass ish)            | Sadiquecat          | <https://freesound.org/s/802068/> |
| footstep-metal                                        | FOLEY\_Footsteps\_Metal\_002.wav                             | conleec             | <https://freesound.org/s/149454/> |
| footstep-mud                                          | Footsteps rainboots in mud                                   | YannSauvin          | <https://freesound.org/s/816760/> |
| footstep-wood                                         | Boot Footsteps on wooden surface                             | jb\_stems           | <https://freesound.org/s/614291/> |
| generator-loop                                        | MOTRComb\_Diesel Generator 03\_KVV AUDIO\_FREE               | KVV\_Audio          | <https://freesound.org/s/748274/> |
| hit-body, hit-crit                                    | Blunt Force Trauma (Clean and Juicy)                         | TheFilmLook         | <https://freesound.org/s/365574/> |
| hit-body, melee-hit                                   | BPS-BOXING-PUNCHES-Realistic-Various Body Hits.wav           | bspiller5           | <https://freesound.org/s/478155/> |
| hit-crit                                              | Gore Impact - "LOT OF HEART"                                 | magnuswaker         | <https://freesound.org/s/641046/> |
| hit-crit, melee-hit                                   | Skull Shot                                                   | magnuswaker         | <https://freesound.org/s/699699/> |
| maverick-rev                                          | v8 engine rev.wav                                            | overmedium          | <https://freesound.org/s/651534/> |
| melee-hit                                             | Meaty Splosh                                                 | magnuswaker         | <https://freesound.org/s/528834/> |
| player-land                                           | Footsteps\_Mountain\_Boots\_Rock\_Jump\_Sequence\_Mono.wav   | Nox\_Sound          | <https://freesound.org/s/558477/> |
| player-land, player-jump, player-dodge, grenade-throw | Person Rolling on Floor Clothing Rustle                      | KoimeMatsuchiya     | <https://freesound.org/s/872226/> |
| shell-drop                                            | Shotgun shell ejection.aif                                   | JohnDelayniKIng     | <https://freesound.org/s/147261/> |
| thunder-clap                                          | Closeup Thunder Strike 01                                    | loganzsound         | <https://freesound.org/s/840628/> |
| thunder-clap                                          | Thunder big crack explosive close ms 77mel 190903.flac       | TRP                 | <https://freesound.org/s/574412/> |
| thunder-clap                                          | Thunderstorm lightning strike                                | foad                | <https://freesound.org/s/243614/> |
| thunder-distant                                       | Rolling thunder closer rain drops ms 77mel 190903.flac       | TRP                 | <https://freesound.org/s/574386/> |
| v8-idle-loop                                          | FORD LTL 9000\_engine start and idle.wav                     | YellowJacketStudios | <https://freesound.org/s/435656/> |
| v8-load-loop                                          | V-8HotRodApproachRevUpsDrivePast-cut-DR087.wav               | Ears68              | <https://freesound.org/s/213977/> |

## Generated sources

66 clips from **TangoFlux** (creatures, sci-fi, some UI and vehicle one-shots) and 6 from
**ACE-Step 1.5** (music and stingers), both run locally. Prompts, seeds and trims are in `audio.json`.

## Level plan

`targetMomentaryLufs` is how loud the loudest 0.4 s of a clip sounds. Runtime gains stay near 1 and
only express context (distance, crouching, squad fire at 0.56 under a 5.2 kHz low-pass). Clips played at the listener come
out 3 dB louder than listed. Music and loops use whole-clip `targetLufs`.

| Layer                                                | Clip level (LUFS) |
| ---------------------------------------------------- | ----------------- |
| Boss roar and slam, heavy explosion                  | -15 to -17        |
| Grenade, sniper, shotgun, revolver, grenade launcher | -16 to -21        |
| Turret, assault rifle, SMG, drone                    | -22 to -28        |
| Squad guns (then x0.56)                              | -26 to -27        |
| Enemy voices and tells                               | -19 to -25        |
| Melee and flesh hits                                 | -23 to -30        |
| Pump and bolt                                        | -27               |
| Reload steps, dry fire                               | -29 to -31        |
| Footsteps                                            | -34               |
| Casings and shells                                   | -35 to -37        |
| Music: horde and boss / hub / explore                | -23 / -26 / -29   |
| Rain, wind, generator                                | -33 to -34        |

At runtime: trim 0.85, then a limiter at -3.5 dBFS and a ceiling at -1.5 dBFS (`audio.ts`). A horde
fight should record at about -15 to -20 LUFS with peaks below -1 dBFS and the limiter almost idle.
