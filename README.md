# 21 · Bolt

224 fasteners perform Verdi’s *Va, pensiero* around the origin. The ten profiles are hex, socket cap, carriage, button, flange, countersunk, square head, double-ended stud, set screw and shoulder bolt. The helical threads, chamfers and recessed drives are modeled in 3D. Each bolt has compound Box3D hulls fitted to its head, neck and shaft where applicable. The hulls use the threads’ outer diameter for contact.

White faces and black linework sit against a uniform paper color. Outer contours carry more weight than the fine lines around the thread crests, head rims and hexagonal sockets. Each family shares an instanced surface and an instanced set of strokes. The bolts land on an invisible Box3D floor. The lens stays at 42° through the ground shots and the bone-mounted flight sequence.

## Music

The sketch plays a complete wordless Strudel arrangement of **Va, pensiero**, the Chorus of the Hebrew Slaves from Act III of Verdi’s *Nabucco*. The 51 measures run about 3 minutes 47 seconds at 54 quarter notes per minute. After the instrumental introduction and its full bar of silence, the voices enter about 52 seconds in. The melody begins in octaves, opens into chords at *Arpa d’or*, and returns over a rippling upper part before the quiet final cadence. The arrangement follows the [1877 Ricordi vocal score, pp. 192–201](https://commons.wikimedia.org/wiki/File:Verdi_Nabucco_-_vocal_score_-_III_4_Chorus_of_Hebrew_Slaves_-_Va_pensiero.pdf).

## Motion states

- **Drop.** All 224 bolts fall individually into a compact Box3D heap over three seconds. The release ticks run at 120 Hz, with the last bolt released at 2.38 seconds.
- **Standing.** After Drop, the standing lift eases in at each bolt’s light end over the selected transition time. The pull is capped below the bolt’s weight and eases as the tip rises. Box3D collisions determine how the bolts pivot and find support. The balanced double-ended stud uses the same threaded end for lift on every release.
- **Marching.** At bar 6 the head sweeps across the floor. The noodle grows over eight beats. **March bone length (%)** defaults to 33% of the original marching spacing. At full growth each link reaches 1.32 times its standing length and the tube reaches eight times its standing width. At the default **March bone height** of 45%, it reaches 1.8 times its standing height. The lowered spine keeps the bottom face on the floor and brings the attached bolt tips down with it. Its 23 bones use the capsule bodies, spherical joints and parent forces from `04-tangle-drafting`. Each bolt follows its own point along the growing chain. The pull acts toward the bolt’s light end so it leans as the head changes direction. In bars 6–8 the head moves on three beats and holds on the fourth while the tail catches up. It drives through all four beats of bar 9, then eases back to standing size. The bone length, stride, sway and noodle pull controls are under **Physics**.
- **Rollercoaster.** On the first vocal pickup in bar 12, the head climbs into a pair of crossing turns at different heights. Springs along the jointed chain wind it into a helix that tightens and opens over two bars. Each bolt’s light end follows its own moving point. A camera boom on the fourth bone looks toward the head and holds the horizon level. A kinematic sphere at the lens clears space among the bolts. The last three beats of flight descend into the Landing cue at bar 21.
- **Spread.** During “Arpa d’or” in bars 29–36, the noodle takes flight again. At the default Spread size, each ring opens to 18 times its Rollercoaster width and height. Once the transition finishes the chain holds that pose, and the bolts continue settling against their surface targets. The spacing between bones doubles. The opening winding defaults to 30% of Rollercoaster’s turn count and rotation speed. The camera rides a wider boom to frame the bolts across the surface. Adjust both values under **Motion**.

**Motion → State transition (seconds)** sets the blend time for the forces and camera, from 0.1 to 5 seconds. The default is one second. Drop and Standing use the saved orbit composition. Marching tracks the middle of the chain and both flight states mount the camera for the ride. Landing restores the saved ground view.

In **Motion → Flight motion**, **Turns at full coil** sets the peak winding along the body. **Coil width** sets how much of the chain length wraps around the coil. **Winding speed** is measured in turns per bar and negative values reverse the rotation. **Flight height** sets the height of the travelling coil.

**Physics** has separate gravity sliders for Drop, Standing, Marching, Rollercoaster and Spread. Both flight states default to 1.2. **Flight point stiffness** tightens each light-end spring and **Flight point damping ratio** controls how quickly it settles relative to its moving target. The existing **Noodle pull** remains the overall multiplier.

The wireframe noodle starts on the floor at the origin. Each bolt’s light end pulls toward its own fixed spot on a wireframe triangle. The target follows the same three vertices as the tube bends, grows and coils. During the opening drop the pull acts horizontally. Standing and Marching follow the surface height within the remaining weight budget, so the standing lift can keep the heavy end grounded. Both flight states use the full three-dimensional point spring.

Click the canvas to activate the chorus. Click a named cue to tween the live pile into that movement at the current musical position. The next scheduled cue resumes the choreography. Selecting Drop restores its gravity and attraction on the existing bolts. Drag the timeline scrubber to reconstruct the seeded performance at a particular bar. **P** pauses playback and holds the current pose. After the final bar, **P** replays the performance. **M** holds the musical position while the selected motion continues. Motion speed scales the score tempo and physics clock. With audio enabled and volume at zero, the timeline advances silently at the score tempo.

For the music alone, paste the entire contents of [va-pensiero.strudel](src/va-pensiero.strudel) into a fresh Strudel REPL and press Play. It uses built-in synths and plays once from cycle zero.

## Studio

The canvas, drawer, orbit camera, player bridge, palette workshop and settings workflow come from `20-cocoon`. The following features use the studio modules shared by `20-cocoon` and `19-erosion`, with their origins in `02-shatter-drafting` and `04-tangle-drafting`.

| Feature | Inherited implementation |
| --- | --- |
| Key, fill, hemisphere and spotlights, shadows, contact shading and softbox reflections | Cocoon studio lighting, shadow and scene effects modules |
| Editable materials, bloom and tilt blur | Cocoon material controls, scene effects and tilt focus |
| Camera, palette workshop, PNG export, FPS and keyboard shortcuts | Cocoon camera, drawer, palette editor and application shell |
| Save, Reload and Reset | Cocoon setup API and JSON validation, under the `21-bolt` identifier |
| Box3D and Strudel | Cocoon rigid-body stepping, lifecycle and audio activation, with a physical transition between Drop and Standing |

Drag to orbit, right-drag to pan and scroll to zoom. **H** opens the inherited drawer. Under **Physics**, Noodle pull scales the inward force from 0× to 3×. Bolt friction sets the material on each bolt, and Ground friction sets it on the floor. Box3D combines both surfaces’ friction values at contact. Existing saves with one friction value use it for both controls.

Use **Minimum ground width** under Physics to set the starting width of the invisible floor. The collider expands as bolts approach its edge. **Copy settings** copies the current setup as JSON, including unsaved edits and the current view. Development Save and Reload use `/api/setup` and `public/settings.json`. Reload rebuilds the starting arrangement. Reset restores the defaults in memory. Partial setups are filled from the defaults, with legacy motion and background fields migrated. Production uses the inherited per-device settings workflow.

## Run

Install dependencies with `pnpm install --frozen-lockfile` on a fresh checkout. Run `npm run dev` from this folder in VS Code and use `http://127.0.0.1:1234/`. Run `npm run check` for the tests and production build.
