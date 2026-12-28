# XC Flight 0.17.0

The existing Blue Meridian game runs in the XC WebGL view on Electron and Capacitor. The opening assistant screen, separate offline copilot, map, game clock, settings, race, walking start, water flight, collisions and ragdoll systems remain in place. **Harbor rescue** is available only when selected. This update introduces no patrol drone.

![XC flight mode selection](XC-017-menu.png)

## What to open

| Deliverable in the local workspace | Purpose |
| --- | --- |
| `release/XC-Setup-0.17.0.exe` | Standalone Windows installer for this revision |
| `release/0.17.0/win-unpacked/XC.exe` | Windows program. Keep the adjacent resources and DLLs together |
| `release/XC-0.17.0-debug.apk` | Android development build |
| `release/XC-IronRig-0.17.0.zip` | Rig kit with source scripts, a guide, validation data and per-file checksums |
| `release/IronRig/XC-Animator.blend` | Blender authoring project |
| `release/IronRig/XC-Deform.fbx` | Game skeleton and baked takes |
| `release/IronRig/XC-Animated.glb` | Skinned character with the full clip library |
| `release/IronRig/XC-Suit.glb` | Runtime skin without animation tracks |
| `release/IronRig/Clips` | Individual glTF skeletal animation files. Bind them to the suit |
| `release/IronRig/backup` | Original OBJ, five texture maps, previous game GLB and prior bind script |

## Rig and export

![Twelve poses from the exported GLB](XC-017-motion.png)

The available Blender installation was 5.3.1. The Blender MCP connector was unavailable, so Blender ran locally in background mode via its Python API. The unmodified OBJ imported as one mesh with 71,983 vertices, 72,465 polygons, one UV set, no modifiers, no vertex groups and no skeleton. The companion MTL was missing. The supplied texture images provided the material channels. The prior runtime mesh had 21 joints. `inspection.json` records the inspection.

The exporter classifies 335 connected sections in the source mesh. It uses rigid assignments for distinct plates and finger sections, short blend zones across flexible areas and a separate twist influence. It preserves the original topology and UV layout before triangulation and splits render vertices at seams. It converts source millimetres to metres. The 84-bone game skeleton has 74 weighted transforms, a motion root and nine unweighted oriented sockets. The 163-bone animator rig adds control, offset and IK mechanism bones. The back fins use the small existing rear sections. They have limited travel. The faceplate moves as a rigid group.

The Blender project contains 13 named organization collections, five functional bone collections, custom control shapes, four IK solvers with poles and switch drivers, a hidden clean bound copy, an imported bind reference and an optional sidebar script. The slider-driven hand, armor, head and flight offsets are additive. Actions and pose assets live in Blender's action database. The organization collections carry indexes of their names. The embedded script does not auto-run. See `release/IronRig/README.md` for snapping and authoring.

The 106 reusable actions include all 69 requested names, 11 additional transitions, 16 combat actions, one helmet action and nine root-travel variants. Eleven separate pose assets cover idle, running, hover, forward, reverse, banking, ascent, descent, braking, combat and landing. The scene rate is 60 fps. A support solver computes convex hulls from rigid finger, knee and boot sections and adjusts the vertical pelvis track for ground contact. Takeoff and landing tracks are sampled at each authoring frame. Timing curves use key samples across each motion. The FBX pass samples at one-frame intervals with curve simplification. The runtime GLB packs base color, normal, emissive and combined roughness/metallic images. The original high-resolution maps remain in the backup.

**Runtime integration.** The game loads the clean skin. The procedural controller uses the same anatomy with live velocity, terrain and collision inputs. It does not load 106 animations on each launch. Standalone clips are available for animation mixers, blend spaces or further editing. They use the full export hierarchy. Use a spine and arm track mask for an upper-body combat layer. Blender-only control properties are not baked into the game skeleton as editable sliders.

## Game systems and modified files

| Files | Implemented work |
| --- | --- |
| `tools/rig-suit.py`, `tools/iron_rig.py`, `tools/iron_motion.py`, `tools/iron-actions.json` | Mesh islands, hybrid weights, mapped glove sections, sockets, local motion curves, root variants, named library and single-clip writers |
| `tools/iron-inspect.py`, `tools/iron-artist.py`, `tools/iron-snap.py`, `tools/iron-check.py`, `tools/check-iron.mjs`, `tools/pack-iron.py` | Native inspection and rig construction, snapping UI, Blender and Three.js readback and kit creation |
| `www/assets/Octane.glb`, `www/flight-model.js`, `www/flight-rig.js` | Replaced the old 21-joint skin. Added lateral motion, backwards trim, independent braking, vertical boost, ground dodge, crouch, jumping, controlled running landings, leg reach and ground samples, finger curl, plate offsets, recoil, targeting and thrust effects |
| `www/flight.js`, `www/index.html`, `www/flight.css` | Mode selection, keyboard and touch action controls, reactive emission and mission display, loading and cleanup |
| `www/flight-rescue.js`, `www/flight-copilot.js`, `www/assets/copilot/*.wav`, `tools/build-copilot.ps1` | Rescue state, two destructible shore batteries, swept projectile hits, line-of-sight checks, energy and armor, visible objectives, pulse and beam audio envelopes, seven new offline spoken events |
| `tools/bake-district.cjs`, `www/assets/street.bin`, `www/flight-district.js`, `www/flight-blocks.js` | Geometry packing and local loading, 16- and 32-bit index support, new retail elevations, bridge expansion joints, drainage and beams, shelters, parks and tree collision positions |
| `www/flight-life.js`, `www/flight-city.js`, `www/flight-downwash.js`, `www/flight-region.js` | Near-vehicle models, avenue trees with wind response, pedestrians with segmented joints, varying bodies, limited avoidance, signal-phase crossings and reactions, textured lawns, local grass and dust |
| `tools/flight.test.cjs`, `tools/check-flight.cjs` | Updated binding tests, packed mesh indices and instance counts, movement and rescue logic, offscreen WebGL actions and benchmark telemetry |
| `package.json`, `package-lock.json`, `android/app/build.gradle`, `ios/App/App.xcodeproj/project.pbxproj`, `README.md` | XC 0.17.0, mobile build 23, controls and build notes |

The free catalog models are [Car Sedan](https://threejsassets.com/assets/car-sedan-01), [SUV Minivan](https://threejsassets.com/assets/suv-minivan), [Kei Truck](https://threejsassets.com/assets/kei-truck-01), [Japan City Bus](https://threejsassets.com/assets/japan-city-bus-01), [Bus Shelter](https://threejsassets.com/assets/bus-shelter-01), [Plane Tree](https://threejsassets.com/assets/plane-tree-01) and [Zakkyo Building](https://threejsassets.com/assets/zakkyo-building-01). Original downloads remain under `release/flight-import`. Run `node tools/bake-district.cjs --street` with these sources to regenerate the game pack. XC keeps the existing aircraft, glass tower, terrain maps and lighting assets. Review the [library license](https://threejsassets.com/license) before distribution.

## Controls and mission

| Action | Input |
| --- | --- |
| Move, turn and look | W/S and A/D, mouse, swipe or existing directional pads |
| Strafe | Z / X |
| Rise, dive, recover | Space / C. Hold Space to recover after a fall |
| Run or boost | Shift with movement |
| Jump, crouch, dodge | J, hold N, Q/E while grounded |
| Brake, roll | B, Q/E at flight speed |
| Target, pulse, chest beam, close strike | T, K, G, H or the corresponding rescue buttons |
| Reset, copilot voice | R, V |

Harbor rescue selects a ferry position in the channel. Disable both batteries while evading their shots. A palm shot costs 10 power and inflicts 21 damage. A beam costs 48 and inflicts 64. A strike works inside five metres. The reactor recharges between attacks. Each incoming hit costs 14 armor. Clear the channel, approach the ferry within 13 metres and maintain less than 8 m/s for 1.6 seconds. A completed or failed mission can be restarted with R. The previous flight modes remain peaceful. The 29 local copilot clips require no AI connection or speech service during play.

![Rescue in progress](XC-017-rescue.png)

## Verification

The landing preview exposed a toe dipping through the reference plane and a low glove tip. After correcting these, the Three.js checker reconstructed the weighted positions of all 137,453 render vertices at 81 frame times from the start to the end of Flight_Landing_Superhero. The minimum was approximately 3 mm above the plane. This check covers that clip at the sampled frame times. The live XC controller adapts separately to terrain.

- Blender reopened the project, checked normalized weights on all 71,983 vertices and evaluated five sample times in each of 106 actions for finite, changing bone transforms. The rig was exercised with the run, bank, punch and hover poses. The largest endpoint shift across 16 FK-to-IK tests was 0.032 mm. This measures end-effector position and does not certify every joint orientation or intermediate frame.
- FBX readback in an empty Blender session found 84 bones, 106 actions and three images. Each of the 106 takes had at least one changing pose-bone channel. Check material slots before using FBX in another engine. The native project and the animated GLB carry four packed images.
- Three.js parsed 106 individual clips, validated 8,056 channels and sampled 106 distinct transform sets. The maximum seam difference over 53 looping clips, excluding intentional root movement, was below 0.000001. Nine clips move the root. `verified.json` and `three-check.json` record the results.
- All 93 automated game, voice, command, device and memory tests passed. The rescue tests covered obstructed fire, ammo recharge, melee, beam shots, pickup speed, rescue and armor failure.
- The Electron WebGL action run covered mouse look, ragdoll collisions, water entry, underwater motion, resurfacing, rescue target changes, pulse and beam damage, on-foot strafe, jump, ground cover and the phone layout. No external requests or live speech calls were recorded. It loaded all 29 local clips. Screenshots use stepped simulation time, so their on-screen frame counters are unsuitable for benchmarking.

[Ground-level capture](XC-017-park.png) • [390 × 844 layout](XC-017-phone.png)

## Measurements

Two sequential offscreen Electron runs used the local GeForce GTX 960 through ANGLE and Direct3D 11. Each run used a 1,120 × 700 viewport, held W in free flight, warmed up for 3.6 seconds and measured requestAnimationFrame intervals for about eight seconds. Dynamic resolution was enabled. The table gives the actual drawing buffer at the end of the run.

| Quality | Average FPS | Frames measured | 95th percentile frame time | End buffer |
| --- | ---: | ---: | ---: | ---: |
| Low | 69.4 | 556 | 27 ms | 995 × 622 |
| High | 52.5 | 420 | 31 ms | 672 × 420 |

Low reached the 60 FPS target on average. Both runs had slower frames. High reduced resolution and still missed 60 FPS. Choose Low on this GPU for flight speed. These short runs do not predict performance on mobile, in dense ground-level traffic, at native 1080p or during every mission. The timing logs are `release/checks/0.17-low.log` and `release/checks/0.17-high.log`. They measure frame delivery and do not attribute time to individual GPU passes.

### Packaging

The unsigned Windows installer matches the SHA-512 in the release manifest. The Windows application contains all seven icon resolutions. The Android debug APK passed v2 signature verification. `tools/check-release.cjs` checked all 122 web files against the Windows archive, Android package and synced iOS project, and compared Electron code with the Windows archive. The installed XC session was left alone. There was no installer run, physical-device test or iOS binary build.

### Remaining production work

- The mesh has shared shells and joined finger segments. Sockets and plates use measured joint and mesh positions. The keyframes are procedural, and some source surfaces flex across seams. Check arm clearance, grasp poses, rolling ankles and slopes frame by frame. The baked brace uses a flat reference plane. Runtime terrain contact requires a separate solver. Verify IK pole orientation and add transition keys for a particular shot. No motion capture session or manual Graph Editor cleanup was performed.
- The game uses a smaller live set of locomotion, jet, defense and attack behaviors. The export library also contains specialized moves and transitions. A layered animator graph for every take in each target engine remains outside this build. Unity, Godot, Unreal and physical mobile runtimes were not tested. No Roblox export was requested.
- The existing city uses modular and procedural architecture. The extra storefront model appears on selected sites. Distant cars and towers still use reduced geometry. Repeating buildings, simple props and intersections remain visible. High-detail near vehicles have static wheel meshes. There is no new motorcycle model or complete traffic navigation simulation. A suitable free motorcycle or realistic rigged pedestrian was unavailable in the connected catalog search.
- Pedestrians use an articulated instanced system with authored links and paths, local reactions and signal timing. They lack full human character assets and a navigation mesh. More natural gait, avoidance, street detail and crowd variety require further work. The catalog street tree with multiple materials was excluded from the single-primitive pack. The plane tree is the model in use.
- The update retains the existing terrain, water, sky, HDR, material, reflection, fog, shadow, engine, ambient and ragdoll systems. Added detail is concentrated on the waterfront, vegetation, vehicles, movement and mission. The streets use the existing LOD system. The new street pack quantizes geometry and uses vertex color. It does not introduce a new KTX2 texture set, a full terrain replacement, production crowd library or citywide destruction.
- Harbor rescue is one replayable encounter with a varying ferry location and firing times. It has two destructible targets. A broader event campaign, other enemy types and systemic city damage remain future work. Targeting selects a battery and checks range and line of sight. The spoken reactions use local synthesized voice files. The game does not connect to XC's conversational service.
- Check rights to the supplied character and any third-party models before distributing a build. The raw model backup, original street asset downloads and local authoring kit are separate from the app packages.

### Reproducing the checks

Use the existing development dependencies. The source bind script uses Python with NumPy, SciPy and Pillow. The source directory contains `Octane/Octane.obj` and `textures/`. Run the commands from the XC project root. Rebuilding the artist or FBX files replaces derived exports. Keep your own edited .blend under another name.

```text
python tools/rig-suit.py "<source-directory>" --clips
blender --background --factory-startup --disable-autoexec --python-exit-code 1 --python tools/iron-artist.py --
blender --background --factory-startup --disable-autoexec --python-exit-code 1 --python tools/iron-artist.py -- fbx
blender --background --factory-startup --disable-autoexec --python-exit-code 1 --python tools/iron-check.py --
blender --background --factory-startup --disable-autoexec --python-exit-code 1 --python tools/iron-check.py -- fbx
node tools/check-iron.mjs
electron tools/check-suit.cjs
python tools/pack-iron.py
node --test tools/flight.test.cjs tools/voice.test.cjs tools/commands.test.cjs tools/device.test.cjs tools/memory.test.cjs
electron tools/check-flight.cjs --action
electron tools/check-flight.cjs --benchmark
electron tools/check-flight.cjs --benchmark --high
node tools/check-release.cjs
```

The clip check compares the exported clean GLB byte for byte with the runtime asset. Review any newly bound model before replacing `www/assets/Octane.glb`. Blender and GLB validation use derived copies in `release/IronRig`.
