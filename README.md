# SLICE

SLICE is a 3D fruit-slicing arcade game for a shared screen. Use a phone as a motion controller, or play directly with a mouse or touchscreen. The console and controller are static pages. All artwork, models used as placeholders, and synthesized game sounds are local to this project.

## Play on this device

Open the site, choose **Arcade** or **Classic**, then choose **Or play on this device**. Hold the primary mouse button and drag, or swipe with one finger. Fast strokes cut every fruit along their path. Lift your finger or release the mouse button to start a new stroke.

## Play with phones

1. Open SLICE on the shared display. Scan its QR code with a phone camera.
2. On the phone, tap **Tap to start** and grant motion permission. Hold the phone upright like a sword handle. Point toward the middle of the display and press **B** to center.
3. Use the D-pad to choose a mode. Press **A** to start. Turn your wrist to move the blade tip and make a quick stroke through fruit. Press **B** again whenever the aim needs centering.
4. For **Duel**, pair two to four phones before starting. Each player has a distinct blade color. The console awards each fruit to the first blade it receives crossing it.
5. The phone’s Home button or the on-screen pause button pauses the round. Press **A** to resume or Home again to return to the lobby. A disconnected player can reload the same controller tab to reclaim their seat.

The shared display may require a click on **Enable sound** when a phone starts the first round. Haptic feedback depends on the phone’s browser. The D-pad and A work on a desktop controller page with arrows and Space. B recenters and H acts as Home.

## Rules

| Mode | Round | Bomb |
| --- | --- | --- |
| Arcade | Score as much as possible in 60 seconds | Lose 10 points, down to zero |
| Classic | Start with three lives. A missed wave costs one, however many of its fruit fall | Ends the round |
| Duel | Compete for the same fruit for 60 seconds. Ties are allowed | The player who hit it loses 10 points, down to zero |

A fruit earns one point. A critical cut earns two. Three fruits in one continuous slash earn a three-point combo bonus and brief slow motion. Each additional fruit in that slash earns another bonus point. Frozen fruit slows the action for three seconds. Golden fruit starts a five-second frenzy. The round clock keeps running during both effects and during the 40 ms slice hit-stop. Each mode saves its personal best in this browser’s local storage.

**Hits and misses.** A fruit's hit area is its whole model as drawn, crown, stem and long ends included. It is the outline of its outermost vertices, rotated exactly as the fruit is on screen. A fruit only leaves play once all of it, crown included, is below the screen. A sliced fruit can never count as missed. In Classic, one event takes at most one life: a wave falling together, or several fruit leaving in the same instant, costs one.

**Blade.** Touch and mouse use every coalesced pointer sample, so nothing between frames is lost. The predicted samples extend only the drawn tip. A phone sends each motion reading, stamped with its own sensor time, up to about 100 times a second. The console filters them with a One Euro filter (steady when still, quick when slashing) and shows the blade a few milliseconds behind real time. Each frame then falls between two readings and the blade keeps moving smoothly when packets arrive late or bunched. Every blade is a centripetal Catmull-Rom curve through its samples, drawn as a tapered ribbon rebuilt each frame from timestamps. The newest piece is drawn at once and is exactly what the round cuts along, so fruit is cut where the player sees the blade.

**Time Stop.** Each player has a meter, drawn as a ring around their score in their colour. Every sliced fruit fills it by 1/15 and every combo adds a little more, so it is full after about fifteen fruit. A bomb empties it. When it is full, press A on the phone (Space or the on-screen button when playing on this device) to stop time for three seconds. Fruit, halves, juice, bombs and the round clock freeze, and the screen turns grey-blue. Only the player who stopped time can move. Each fruit they cut is marked with a glowing line but stays whole. When time resumes, every marked fruit bursts at once and scores as one combo: one point per fruit, plus a bonus of three for three fruit and one more for each extra fruit. Touching a frozen bomb still costs the penalty and restarts time at once. From 20 seconds, some waves are crowded: seven or eight fruit packed into one block with bombs hidden between them. In Classic, letting a crowded wave fall costs no life. In `?trailer=1` time stops every 20 seconds over a crowded wave, and the end-of-round replay favours a time stop over any other moment.

## Levels and looks

A completed round earns five XP plus its score and combo bonuses. The shared display keeps one progression profile, including the combined score in Duel. The results bar shows progress toward level 30. Open **Looks** in the lobby to equip an unlocked trail or dojo.

Flame, Ice, Lightning, Sakura petals and Gold unlock at levels 2, 4, 9, 15 and 24. A secret trail unlocks at 30. Cherry Blossom Garden opens at level 6, Snowy Temple at 12 and Neon City at 19.

## Power fruit and bosses

Look for a glowing ring and a power name above the fruit. Double Blade adds a second cutting edge for eight seconds. Magnet draws nearby fruit toward your blade for five seconds. Bomb Shield absorbs your next bomb. Fire Slash ignites nearby fruit for seven seconds, awarding points when they burst. Each player keeps their own powers during Duel.

Arcade rotates its thirty-second boss encounter across rounds. The Giant Watermelon takes five strokes. The Pineapple King also takes five, but its crown blocks a stroke that enters through the leaves. The Golden Orange splits into three, then nine. Cut the small oranges to finish the encounter. The rotation is saved on the shared display.

Each countdown ends with **HAJIME!** and a gong. The game uses the optional local recording at `assets/audio/hajime.mp3`, or requests Japanese speech from the browser when the recording is unavailable.

## Run and publish

Serve the repository root with a static file server. For example, with Python installed:

```sh
python -m http.server 8080
```

Open `http://localhost:8080/` for local play. Phone motion needs a secure context. Use an HTTPS address reachable from the phone for pairing, such as the published GitHub Pages site. A QR code created on localhost points back to the scanning device.

The repository root is the GitHub Pages publish directory. It includes `index.html`, `remote.html`, `.nojekyll`, local ES modules and versioned libraries. No build step, application server, account, or API key is required. Paths are relative so repository subpaths work.

Pairing uses the public PeerJS signaling service and browser WebRTC data channels. The generated QR code carries a fresh 80-bit room code. Pairing needs internet access and a network that permits WebRTC. Local mouse and touch play remain available when signaling is offline. The console validates input, rate-limits connections and messages, locks the roster during play, and assigns identities and colors locally. Both pages use a Content Security Policy.

## Visitor stats

SLICE counts visits with [GoatCounter](https://www.goatcounter.com) at `bnayadev.goatcounter.com`. It counts page views of `index.html` and `remote.html`, and four events: round started (with the mode), round finished (with the mode), share pressed, and phone connected. GoatCounter sets no cookies.

- **What is sent.** `stats.js` replaces the request count.js would build with a whitelist: a fixed path and title, the event flag, the screen width and a bot flag. No query string (which carries the room code), URL hash, referrer or page title is sent.
- **Where it comes from.** The script is GoatCounter's `count.js`, vendored unmodified in `vendor/`. The CSP allows connections to `bnayadev.goatcounter.com` only.
- **What is skipped.** Trailer recordings (`?trailer=1`) and local hosts are not counted.
- **If it's blocked.** If an ad blocker blocks the script or the endpoint, every call does nothing and the game is unaffected.

## Models

Every model in `assets/` is built in code by the Blender scripts in `tools/blender/`. Shapes, procedural textures (noise, gradients, bumps) baked to 1024 px WebP maps (base colour, normal, roughness), halves, GLB export and `assets/manifest.json` are all generated. Nothing is downloaded. Rebuild with Blender 5.x (one process at a time):

```sh
blender -b --factory-startup --python tools/blender/build_all.py
blender -b --factory-startup --python tools/blender/render_preview.py   # assets/preview.png
python tools/blender/check_glb.py                                       # size, triangles, WebP-only, allowed extensions
blender -b --factory-startup --python tools/blender/wall_relief.py      # media/wall-lit.webp, wall-glow.webp
```

Conventions (glTF, +Y up, 1 unit = 1 m):

- Each fruit has a whole model and two halves cut on the plane x = 0. Half A is the −X side, with its cut face looking +X. Half B is the +X side, with its cut face looking −X. The halves keep the whole fruit's origin, the centre of the fruit body, so they line up with it exactly.
- Stem axes: apple and pineapple +Y; watermelon long axis Z; orange, lemon and kiwi X (so their cut shows the segment wheel or seed ring). Stems, leaves and crown blades are not cut: each goes whole to the half that holds its centre.
- The katana points +Y with the cutting edge toward +X and the flats facing ±Z, with its origin at the bounding-box centre. The bomb's origin is the sphere centre, with the fuse on top.
- `radius` in the manifest is the real radius in metres. `models.js` maps it to the 10-unit playfield (0.38 + 1.6 × r, so a kiwi stays hittable and a watermelon stays big). It scales each model so that radius becomes one unit. When the slice happens, `scene.js` aligns local +X with the normal of the slash, so the halves separate across the blade and turn their cut faces toward the camera.
- Every GLB has 2–6k triangles and is under 700 KB. Textures are 1024 px WebP (`EXT_texture_webp`, the only required extension). The ORM map holds a wet mask in red (cut faces only), roughness in green and metalness in blue.
- Cut faces export a glTF clearcoat (`KHR_materials_clearcoat`) weighted by that wet mask, so the flesh reads wet and glossy in any glTF viewer.

In the game, `models.js` points each fruit's halves at the whole fruit's skin and at one shared cut-face material, so every texture reaches the GPU once (42 textures). On touch-only devices it shrinks them to 512 px, where a fruit is under ~130 px across. `dress()` then adds a soft Fresnel rim to skins (warmer on the lantern side), runs the clearcoat over the flesh's bumps, gives the kiwi sheen and reflects a small prefiltered "lantern room" in every model. `scene.js` compiles every shader and uploads every texture in the lobby, so the first cut of a round never stalls.

The wall is `media/wall.webp`, relit offline by `tools/blender/wall_relief.py`. It derives a normal map from the wood grain and shades it from the lantern with a warm distance falloff (`wall-lit.webp`). It also writes the lantern's light alone (`wall-glow.webp`), which `style.css` screens over the wall with a slow, compositor-only flicker.

Until the manifest loads, SLICE uses textured sphere placeholders with the same half convention. It retries every eight seconds. The title cinematic waits up to 1.6 s for the real models.

## Verification

Run the simulation tests with Node 22 or newer:

```sh
npm test
```

For the browser harness, install Chrome and the development dependencies:

```sh
npm install
npm run test:browser
```

The harness starts a loopback-only server and signaling broker, opens the shipped console and phone pages, and uses actual WebRTC data channels. It drives a mouse through an airborne fruit, dispatches touch and orientation events, checks independent Duel scores, vibration messages, reconnects, results, and late model loading. It serves its glTF fixture from memory. Screenshots are written to the operating system’s temporary directory. `SLICE_BROWSER=msedge` selects Edge. Set `SLICE_HARDWARE=1` to use the browser’s default graphics driver for the short frame-rate sample.

Before filming, check iOS Safari and Android Chrome motion permission, aim direction, centering, responsiveness, Android vibration, and multi-phone latency on the intended Wi-Fi. Measure the 60 fps target on the filming laptop with the final models and display resolution.

## Code map

- `app.js` connects the lobby, HUD, countdown, scores, controllers, and round lifecycle.
- `round.js` implements throws, scoring, model-shaped hit tests, lives, Time Stop, and phone aim filtering and interpolation.
- `blade.js` holds the blade path (Catmull-Rom, drawn and cut), the One Euro filter, and the trail ribbon.
- `scene.js` renders the katana, playfield, fruit, and pooled slice effects. `models.js` builds the placeholders and loads the manifest.
- `net.js`, `input.js`, `remote.html`, `remote.js`, `shared.js`, `swing.js`, and `sfx.js` adapt the SWING platform. Libraries are vendored in `vendor/`.
- `media/` holds SLICE’s original dojo artwork and brand mark. The Blender pipeline owns `assets/` and `tools/blender/`.
