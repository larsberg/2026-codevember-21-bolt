# 21 · Bolt

Twenty-four fasteners drift inward, collide and settle around the origin. The ten profiles are hex, socket cap, carriage, button, flange, countersunk, square head, double-ended stud, set screw and shoulder bolt. The helical threads, chamfers and recessed drives are modeled in 3D. Each bolt has compound Box3D hulls fitted to its head, neck and shaft where applicable. The hulls use the threads’ outer diameter for contact.

White faces and black linework sit against warm paper. Outer contours carry more weight than the fine lines around the thread crests, head rims and hexagonal sockets. The opening lens frames the scattered bolts and moves closer as they gather.

## Music

The sketch plays a complete wordless Strudel arrangement of **Va, pensiero**, the Chorus of the Hebrew Slaves from Act III of Verdi’s *Nabucco*. The 51 measures run about 3 minutes 47 seconds at 54 quarter notes per minute. After the instrumental introduction and its full bar of silence, the voices enter about 52 seconds in. The melody begins in octaves, opens into chords at *Arpa d’or*, and returns over a rippling upper part before the quiet final cadence. The arrangement follows the [1877 Ricordi vocal score, pp. 192–201](https://commons.wikimedia.org/wiki/File:Verdi_Nabucco_-_vocal_score_-_III_4_Chorus_of_Hebrew_Slaves_-_Va_pensiero.pdf).

Click the canvas to activate sound. The music continues after the pile settles. **P** pauses and resumes both the sketch and the score. After the final bar, **P** replays them from the beginning. **M** mutes the sketch and holds the musical position. The Audio drawer’s volume controls the whole mix. Its impact tone settings shape the metallic notes produced by collisions.

For the music alone, paste the entire contents of [va-pensiero.strudel](src/va-pensiero.strudel) into a fresh Strudel REPL and press Play. It uses built-in synths and plays once from cycle zero.

## Studio

The canvas, drawer, orbit camera, player bridge, palette workshop and settings workflow come from `20-cocoon`. The following features use the studio modules shared by `20-cocoon` and `19-erosion`, with their origins in `02-shatter-drafting` and `04-tangle-drafting`.

| Feature | Inherited implementation |
| --- | --- |
| Key, fill, hemisphere and spotlights, shadows, contact shading and softbox reflections | Cocoon studio lighting, shadow and scene effects modules |
| Editable materials, bloom and tilt blur | Cocoon material controls, scene effects and tilt focus |
| Camera, palette workshop, PNG export, FPS and keyboard shortcuts | Cocoon camera, drawer, palette editor and application shell |
| Save, Reload and Reset | Cocoon setup API and JSON validation, under the `21-bolt` identifier |
| Box3D and Strudel | Cocoon rigid-body stepping, lifecycle and audio activation, with a radial force and impact score for Bolt |

Drag to orbit, right-drag to pan and scroll to zoom. **H** opens the inherited drawer. The drawer keeps Apply Seed, New Seed and PNG export under **Bolts**, speed under **Motion**, and the impact tone under **Audio**.

Development Save and Reload use `/api/setup` and `public/settings.json`. Save records the seed, camera and studio settings. Reload rebuilds the starting arrangement. Reset restores the defaults in memory. Partial setups are filled from the defaults, with legacy motion and background fields migrated. Production uses the inherited per-device settings workflow.

## Run

Install dependencies with `pnpm install --frozen-lockfile` on a fresh checkout. Run `npm run dev` from this folder in VS Code and use `http://127.0.0.1:1234/`. Run `npm run check` for the tests and production build.
