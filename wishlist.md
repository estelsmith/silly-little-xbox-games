# Wishlist

Personal collection of wishlist items I want to implement, so I don't forget about them.

## Riff & Reload

### Gameplay & Combat Feel

- **Rhythm / Beat-Sync Payoff**: Make on-beat shots visually and audibly pop (subtle gold spark/tracer + crisp harmonic chime, or a Beat Streak bonus that charges Amp Blast faster).
- **Railgun Beam Trail**: Add a brief (~120ms) glowing laser beam trail so piercing shots through lines of enemies feel punchy and unmistakable.
- **Sawed-Off Shotgun Kick & Muzzle Flash**: Add subtle recoil kickback on the player and a wider muzzle cone flash.
- **Fast Weapon Switching**: Add a quick-switch / weapon wheel or D-Pad directional weapon select once all 5 weapons are unlocked so players don't have to cycle through all weapons with `Y` mid-wave.
- **Boss Phase Transitions & Variety**: Add a 50% HP enraged phase for The Amp Golem (glowing crimson eyes, strobing lights, sweeping laser or shockwave attack) and/or a second boss archetype on Wave 10+ (e.g., Pyro Stage Rig with mortar telegraphs or twin-boss Feedback Duo).
- **Interactive Stage Hazards & Props**: Add beat-synced stage-edge pyrotechnic flame vents on higher waves, and/or overchargeable Amp Pillars (shooting an Amp Pillar with an Amped shot arcs chain lightning to nearby enemies).
- **Enemy Attack Telegraphs**: Add brief laser-sight flashes before Shooters/Spreaders fire and a ground charge-lane arrow before Brutes/Amp Golem bull-charge.

### Aesthetics & Concert-Stage Juice

- **Weapon-Matched Player Silhouette**: Render a visible gun silhouette on the player matching the currently equipped weapon (Pistol, Sawed-Off, SMG, Assault Rifle, Railgun) with micro-recoil kickback on fire.
- **Dynamic Stage Lighting & Crowd Atmosphere**: Sweep overhead spotlights gently across the floor (tracking player/boss, shifting into strobes during Overdrive/Boss waves) and add subtle beat-synced stage-edge speaker stacks or crowd silhouettes outside the arena border.
- **Damage, Hit-Flash & Low-HP Vignette**: Add a brief red screen-edge vignette pulse when taking damage or sitting below 25% HP, a white hit-flash when enemies take damage, and metallic blue sparks/clank on Shielded Roadie frontal deflections.
- **Pickup Polish**: Add a gentle bob/pulse, slight magnetic pull toward the player within a wider radius, and fast blinking in the final 2.5 seconds before despawning.

### Replayability & Progression

- **End-of-Run Stats on Game Over**: Display compact run stats beneath `Score (Best)` — Wave Reached, Kills, Best Combo, Perfect Reloads, and a `NEW BEST!` badge on new records.
- **Encore Wave Mutators (Wave 6+)**: Occasionally announce themed waves (e.g., _Mosh Pit_ Rusher swarm, _Pyro Show_ extra barrels & Pyro Bombers, _Double Time_ faster spawns + bonus score).
- **2-Player Local Co-op**: Support a second Xbox controller joining the arena (leveraging the existing 4-controller UWP `NativeGamepadBridge`), with shared wave progression and teammate revives.
