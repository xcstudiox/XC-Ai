# XC 0.18.0

XC is a hands-free AI assistant for Windows and Android. Ask questions, revisit past conversations, open apps and control supported device features by voice. The animated reactor responds as XC listens, thinks and speaks.

Choose Gemini, OpenAI, Claude or Grok for conversation. Open **XC Flight** to explore Blue Meridian, race through the city or take on a harbor rescue with an offline copilot.

**New in 0.18.0** — Choose **XC Flight → Suit motions** to play, pause or scrub through all 106 suit clips. Travel clips play in place. In game, the suit blends authored movement with live controls for walking, running, crouching, banking and hard landings.

![XC listening on the full-screen reactor display](docs/XC-listening.png)

The round XC mascot appears in the HUD, game, tray and native launchers. The central reactor keeps the XC wordmark. To rebuild the icon from the hand-drawn vector in `www/assets/xc-mark.svg`, run `npm run brand:build` with the brand tool’s Python dependencies installed.

[Startup and sound preview](docs/XC-boot.webm) · [4K icon](docs/XC-icon-4K.png) · [4K wordmark](docs/XC-logo-4K.png)

XC opens in a full-screen voice session on Windows and Android. During the ten-second boot the instrument assembles around the original XC wordmark. Chat, Activity, microphone, clock, flight and Settings are in the lower strip. Escape or Android Back closes the top panel. On the home screen Escape pauses the mic. Ctrl+1 opens voice, Ctrl+2 opens Activity, Ctrl+3 opens Chat and Ctrl+, opens Settings.

The [reactor turns amber while thinking](docs/XC-thinking.png). Coral [Local only](docs/XC-local-only.png) means that no AI provider is connected. A failed provider shows **AI unavailable** until a successful retry. After a minute without input, [Idle](docs/XC-idle.png) slowly rotates in violet and shows whether local mode is active. The mic can accept a question during startup. Speaking during boot skips the automatic online greeting. Existing names and custom greeting recordings are preserved.

**Windows tray** — Close, Alt+F4 and the Hide button leave XC running. Click the XC tray icon or launch XC again to restore the same window. Right-click the icon and select **Quit XC** to stop it. Start with `XC.exe --background` to open directly in the tray. Alt by itself leaves the menu hidden. To open XC in the tray automatically at Windows sign-in, enable **Settings → Personalization → Start XC in the tray when I sign in to Windows** in the installed app. This is off by default. The setting is independent of background listening.

Switching apps or opening Settings keeps desktop questions and replies active. The clock uses 12-hour AM/PM. The tray badge is green for microphone on, cyan for hearing speech, gold for speaking and purple for processing when the mic is inactive. A second red badge indicates camera or screen sharing. Hiding to the tray pauses the microphone by default and lets the current reply finish. To keep voice questions active, leave the microphone on and check **Listen while in tray** in the Windows tray menu. This resets to off after you quit. While enabled, spoken requests can still go to your selected provider. XC suppresses desktop actions and HUD commands in the tray. Return to the window for those controls. On Android, Hide or Back from the main screen moves XC into Recents. The microphone and voice pause until you return. Android may reclaim a background process to free memory.

**Settings → HUD motion** offers Full motion, Follow device and Reduced motion. In full motion independent rings, particles and the energy beam keep moving in standby. The dial uses microphone levels and frequency data during speech detection. Wide screens show input and output traces. Device speech uses estimated word timing. Recorded and cloud playback use measured levels.

**Settings → Sound mixer** controls master volume, mute, ARC, ambience, interface, notifications, flight engines and voice. The reactor preset sets the overall ARC and ambience intensity. Choose Quiet, Standard or Off. The synthesizer follows the actual ring, button and speech events. The underlying motor sample plays its attack once and loops its sustained section. Recordings and cloud voices use this mixer too. Device speech receives the current combined voice and master volume at the start of each phrase. Mute interrupts playback. XC's panels and game use the same renderer and mixer.

## XC Vision

[Local highlighting on the generated test card](docs/XC-vision.png)

Open the **eye** beside the clock or say “XC, open my camera.” Choose **Use camera** or **Share screen** to begin. The red dot and source label stay visible while capture runs. You can still talk to XC. Your existing microphone and voice-provider settings apply to spoken commands.

- Ask “Highlight my phone”, “Track my hand”, “What color is it?” or “What is on my desk?” Tap an item to select it. A local model recognizes a limited set of common objects. Tapping uses a segmentation model and an appearance tracker. Glare, occlusion or similar-looking items can cause a lost or incorrect match. No depth or distance estimate is displayed.
- Choose **Face mesh** and approve local landmark processing with the subject’s consent. The display tracks eye, brow and lip positions and estimates head angle and scene brightness. Face data stays in memory for that mode.
- Use **Gestures** to enable and assign local actions. A palm pauses scanning and a fist resumes it. Hand input remains active for these shortcuts while paused. Point, swipe, pinch, two fingers and thumbs can select items or change the view. Gestures cannot approve capture or cloud sharing.
- **Read text / codes** uses local English OCR and barcode recognition. Printed, high-contrast text works best. A scanned link or instruction is only text. Use **Crop** to narrow the area, or pinch to zoom. Focus, light and camera switching depend on device capabilities.
- On desktop, select a display or window before sharing. Full-display selections with a matching display ID support a click-through overlay. Other selections show marks in the preview. Cropping limits analysis after capture. The operating system still supplies the selected source. **Stop visual sharing** is available from the tray.
- **Review a still with AI** lets you inspect and edit the question before sending one picture to the connected provider. Use this for outfit advice, translation, code review, troubleshooting or objects outside the local vocabulary. Image-capable accounts and models are required. Any returned labels refer to the approved still. Click one to try following that item live.
- **Clear session** erases the visual context and returns to preview. **Stop & close** ends the stream, releases the models and removes the overlay. Closing to the tray stops camera and screen sharing. Visual results are excluded from conversation memory. The app does not create a video archive.

Local recognition uses MediaPipe Tasks, Tesseract and ZXing. See [the bundled credits](www/vendor/vision/NOTICE.txt). Recognition requires WebAssembly and a compatible WebGL implementation in a worker. Screen sharing depends on OS and WebView support. There is no native mobile screen recorder or OS accessibility-tree automation. The desktop and mobile test procedures use generated inputs, so verify permissions and tracking on each target device before distributing a build.

## Blue Meridian

Open **Suit motions** from the flight menu. Choose a clip from the list or step through it with the arrows. Drag the timeline to pause on a pose. Press **Play** to resume or **Back to modes** to fly. The viewer keeps the character centered even for clips that include forward travel.

![The suit motion viewer showing a landing above Blue Meridian](docs/XC-018-motion.png)

[Phone controls](docs/XC-018-phone-motion.png)

See the [XC 0.17 flight and rig report](docs/XC-0.17-flight.md) for the Blender project, export instructions, tests and graphics measurements.

XC 0.18 loads the animation tracks from `www/assets/xc-motion.bin` when you open Flight. The game and viewer share one textured suit. The packed tracks are included in this repository. If you have the local rig kit, run `node tools/bake-motion.cjs --check` to compare them with `release/IronRig/XC-Animated.glb`. Run `node tools/bake-motion.cjs` to rebuild them after changing the export. Both commands accept a path to a different copy of the exported GLB.

**Harbor rescue** is a separate mission. Two shore guns fire at the suit. Change targets with **T**. Hold **K** for palm pulses or **G** for the chest beam. **H** strikes within five metres. Mobile pilots can tap the equivalent controls. Allow power to recharge between attacks. Once both guns are disabled, slow to less than 8 m/s and hold within 13 metres of the ferry for 1.6 seconds. Press **R** for a new sortie. The flight copilot is a local game character.

Free flight spans 3,100 × 3,620 metres, five times the original playable area. The upper flight limit is 700 m. From the start, head east for Eastbank or west to find the winding river and cedar forest. The northern ridge has two passages running north to south, centred at (−710, −975) and (−240, −1790) on the X/Z plane. Fly through at about 18 m. The lowland towns and beaches lie south of the city.

The flight engine follows the display refresh rate with adaptive resolution. In wide free-flight views the lower right shows the measured FPS. The turbine, fan, wind and combustion layers follow throttle, boost and speed. The airframe settles to silence on landing.


![Blue Meridian flight menu](docs/XC-017-menu.png)

[Walking](docs/XC-walk.png) · [On-foot controls](docs/XC-walk-phone.png) · [Test camera profile](docs/XC-flight-profile.png) · [Left bank](docs/XC-left.png) · [Right bank](docs/XC-right.png) · [Street level](docs/XC-street.png) · [Night](docs/XC-night.png) · [Touch layout](docs/XC-017-phone.png) · [Harbor rescue](docs/XC-017-rescue.png) · [Free flight at boost](docs/XC-boost.png) · [Barrel roll](docs/XC-roll.png) · [Stereo engine preview](docs/XC-flight-sound.wav)

Select the wing-shaped flight control next to the clock or say “Open flight game”. Choose **Start on foot** to walk the waterfront, **Free flight** to start in the air or **Time trial** to clear ten gates in 85 seconds. In the trial, steering moves you sideways and the suit slows for missed gates. In free flight, the mouse or a swipe looks around the suit. Hold forward to steer toward your view. Hold the right mouse button or Alt to look around independently. If mouse capture is unavailable, drag across the game. Your helmet, shoulders, arms, legs and jet trails react to the flight controls.

The original OBJ is bound to an 84-bone game skeleton with weighted transitions at the spine, neck, forearms and limbs. The shipping GLB uses the supplied base colour, normal, emissive and packed roughness and metallic maps. An animated startup panel follows real asset loading and stays up until the first WebGL frame is ready. The district streams instanced blocks around the player. Low, Medium, High, Ultra and Cinematic control draw distance, street detail, cloud sampling, shadow resolution, anisotropic filtering and planar reflections. High and above also sample nearby architecture for reflected glass. The renderer can reduce pixel density during sustained slow frames. Start on Medium for touch devices or High on desktop, then adjust in **Modes**.

**Time of day** offers a 14-minute cycle, dawn, midday, sunset or night. Both choices are saved locally. The sky uses a ray-marched cloud field, height fog and a moving sun. The HDR lighting map rotates with the light. Surface maps use JPEG compression and combined occlusion, roughness and metalness channels. This is a bounded waterfront district with simulated traffic and walkers. They provide ambient movement and sound. Buildings, roads, ramps and bridges provide the flight collision surfaces.

In **Free flight**, slow down and descend over land or a roof to settle onto it. You can walk on the ground and roofs after landing. Use **Space** or **FLY** to lift off. Over open water, release the descent control when **SKIMMING** appears to fly along the surface. The stride follows distance traveled, with separate knee bends and footfalls. Walking stops at steep drops. Sprinting off a ledge or pitching into water at high speed without the descent control can send the suit tumbling.

**Underwater flight** is available in Free flight. Hold **C** or **DN** through the short surface hover to dive. Use the same forward, turning and boost controls underwater. Water drag limits speed and the suit rises gently at rest. Hold **Space** or **UP** to resurface. The display switches from altitude to depth underwater. Jet pressure generates local waves and foam, while the hand and foot thrusters leave bubbles below the waterline.

[Surface pass](docs/XC-skim.png) · [Splash after a fall](docs/XC-splash.png) · [Underwater flight](docs/XC-submerged.png)

**Impacts and recovery** use a 120 Hz simulation with 15 joint positions linked to the animated skeleton. The suit braces in the path of an obstacle. Wall strikes, tree collisions, bridge or highway hits, hard landings and water entries transfer momentum differently. Hold **Space** or **UP** after the first half-second to reignite the jets. The suit also recovers automatically when it settles. **R** resets the current mode.

**Copilot voice** plays 29 scripted reactions from local WAV files. The flight character uses “sir” in the game. Your preferred name and voice stay with the main XC assistant. The game needs no API key, internet connection or installed speech voice. The microphone stays paused, and the engine volume drops during warnings. Press **V** to switch to captions only. Free flight and the time trial are peaceful. The time trial keeps its steering assistance and has no ragdoll impacts.

The hand emitters follow the circular palm plates, including through wrist rotations. The outside arm opens and the inside elbow tucks into the turn. On a straight flight, ordinary forward thrust approaches 72 m/s. Hold forward and boost in clear air for about four seconds to cross the sound barrier. In a 60 Hz straight-line simulation from the starting point, speed reached 545 km/h after one second and the sound barrier at 3.71 seconds. Sustained thrust targets 430 m/s. Start braking well before the district edge. Turning hard cuts the extra thrust. The time trial retains its own speed range and steering assistance.

| Control | Action |
| --- | --- |
| Mouse / swipe | Look around. Hold forward to follow the view in free flight. |
| Right mouse / Alt | Look independently of travel while held |
| F | Center the camera |
| Tab | Release the captured cursor. Click the game to capture it again. |
| V | Toggle the flight voice |
| W / S | Walk forward or back on land. In the air, thrust or brake and reverse. |
| A / D | Steer left / right |
| Space / C | Take off, surface, climb or recover / descend, land or hold to dive |
| W + Shift | Run on land or boost in flight |
| Q / E | Roll at flight speed or dodge on foot |
| Z / X | Strafe left or right in free flight and on foot |
| B | Brake to hover |
| N / J | Hold to crouch or press to jump |
| T / K / G / H | Rescue target / pulse / beam / close strike |
| R | Restart the current mode |

On touchscreens use **RUN** and **FLY** on foot. In the air, hold the direction and altitude pads and tap **Roll** at speed. **Modes** returns to the flight menu. Escape releases the captured cursor. With the cursor free, Escape, Android Back or **Exit flight** returns to XC and restores your microphone preference. Flight needs WebGL 2. The model loads on demand and all assets are local.

The packaged English game lines are synthesized once during development. If the script changes, run `tools/build-copilot.ps1` on a Windows development machine with Microsoft David Desktop installed. The script only writes audio files for events in `www/flight-copilot.js`. The mute confirmation uses a caption.

## Conversation memory

With memory enabled XC saves recent chats on this device. Ask “Remember that my dog is named Pepper” and later “What’s my dog’s name?” or “What did we discuss last time?” Simple facts and prior topics can be recalled locally. For more complex replies XC includes a limited selection of older messages from the same provider. Retrieval uses recency, shared words and explicit facts. It can miss paraphrases and is limited to 1,200 messages or a smaller amount for lengthy chats. Audio queries use a preselected context because transcription and answering happen in one turn.

**Settings → Conversation memory → This session only** starts a temporary conversation. Existing saved chats remain on disk without being consulted. Re-enable memory to return to them. **Clear** in Chat erases the saved history and current conversation, including memories. Notes, API keys and voice recordings are managed separately. Local chat files are not encrypted by XC. Avoid dictating passwords or secrets.

## Hands-free replies

With microphone access allowed, XC starts listening during startup. Speaking first skips the spoken greeting. **Settings → Voice → When XC speaks** defaults to **Finish replies**. XC ignores the microphone through the last spoken phrase and resumes listening automatically. Use the square **Stop reply** control or Escape to stop it sooner. Choose **Let me interrupt by speaking** to bring back hands-free interruption. If you see **No signal**, check the headset mute switch, microphone permission and input selection in Settings. The mic stays ready during silence.

XC uses the first complete phrase to begin device speech while the rest of an answer arrives. This version switches existing Gemini speech preferences to Fast device voice once to remove the extra speech request. You can reselect a Gemini voice in Settings. The recordings-only option still respects your choice to hear only matching recordings.

For spoken questions on Gemini, XC prefers a compatible Flash-Lite model and uses a low thinking setting for interactive responses. Network time, provider availability and the selected device voice affect the time to the first spoken word. The local Windows recognizer stays ready for follow-ups when using Grok, Claude or local commands.

## Voice controls

The dial opens with both panels hidden. Use the chat and clock buttons in the bottom strip, or say or type “Hey XC, show the chat and clock.” To hide them, say “Close both panels.” You can also say “Close the clock and show the chat.” Expand Chat with the diagonal arrows. Escape or Android Back closes one panel at a time.

The panels use a small set of built-in English commands. XC applies a chain only when it recognizes every part. When a provider processes your audio, XC acts once the transcript arrives. Typed commands work offline. Windows can also use installed speech recognition without a key. Device speech uses timing cues for the waveform. Microphone input, recordings and Gemini audio drive the waveform through measured audio levels.

## Device controls

Keep the installed XC app in front and speak, or type in Chat. The browser preview can operate XC panels only. Device controls start enabled. Turn them off under **Settings → Device controls**. Anyone near an active microphone can make requests.

| Say or type | Result |
| --- | --- |
| “Go to settings” | Opens the device’s Settings app. “Open XC settings” opens XC preferences. |
| “Open Wi-Fi settings” | Opens a specific page. Other options include Bluetooth, display, sound, battery, storage, privacy, notifications and accessibility. Page availability varies by OS. |
| “Open Google” or “Open YouTube” | Opens the site through the OS. Android may use an installed app. |
| “Search YouTube for ocean sounds” or “Google nearby cafés” | Opens search results. YouTube playback requires selecting a result. |
| “Search Google” or “Search YouTube” | XC asks for the search phrase. Speak the phrase within 45 seconds or say “Cancel search”. |
| “Open Spotify” | Looks up a launcher app by its installed name. Use its exact name if XC cannot find it. Duplicate names are skipped. |
| “Open Calculator” or “Open Camera” | Requests the corresponding app on this device. |
| “Open Downloads” | Opens Downloads. Windows also supports Documents, Pictures, Music, Videos and Desktop. |
| “Open Notes and type Pick up coffee and milk” | Opens the note with the full text after “type”. |
| “Take a note” | Wait for “What should I write?”, then dictate one utterance within 45 seconds or say “Cancel”. |
| “Show saved notes” | Opens the XC Notes folder on Windows or the local XC editor on Android. |

Windows saves each dictated note as a new UTF-8 text file in **Documents → XC Notes** and opens it in Notepad. On Android, XC hands drafts to an app that accepts the create-note intent. Finish saving in that app. If none accepts the text, use **Save note** in the built-in XC editor. Its notes are private to the Android app and are lost if you clear its data or uninstall. Notes in another app stay there.

Finish the request before switching apps. Windows minimizes XC when it hands off to another app. Return to XC to give the next command. XC uses normal device permissions. It does not run arbitrary shell instructions, type into an unrelated focused window or control a second device remotely.

Typed device commands are handled locally. With cloud audio, the selected provider receives the audio, including any dictation, for transcription. Only the labeled transcript can initiate an external action from that stream. Recognition can make mistakes. XC leaves note bodies out of its conversation history. Device actions require no API key when typing or when the installed speech recognizer is available without a provider. If a cloud request fails before transcription on Windows, XC also tries the Windows speech recognizer for device commands. For Google and YouTube, the search phrase is included in the destination URL and may be saved in browser history.

## Connect your account

[View the key picker with ten example keys](docs/XC-keys.png)

1. In **Settings → AI connection**, choose Gemini, OpenAI, Claude or Grok. Each provider has 10 key slots. Paste one key per line into the first field or choose **+ Add field**. Each line accepts a raw key or a matching assignment such as `GEMINI_API_KEY=value`.
2. Choose the test button. Each entered key receives a short test request, which may incur provider charges. XC saves the group only when all tests pass. The first entered key becomes active. The other keys stay available for manual selection.
3. Return to Assistant and grant microphone permission. Speak normally or use Chat to type. The mic button pauses or resumes automatic listening. When XC is finishing a reply, it changes to Stop.
4. To switch keys, leave the new fields empty, choose a masked entry under **Saved keys** and select **Test & use selected**. To delete one entry, choose **Remove** and confirm. Removing the active key disconnects that provider until you select another key. Grok chat and voice share the selected Grok key.
5. Choose a greeting name, voice and text size in Settings. Select **Save preferences**.

**Answer length** — XC requests a direct opening sentence and a fuller explanation of open-ended questions, usually three to five paragraphs with everyday examples. Ask for a summary or a one-sentence answer whenever you want a shorter response. Speech starts as the first part of the answer arrives.

| Provider | Accepted variable | Voice input |
| --- | --- | --- |
| Google Gemini | GEMINI_API_KEY | Audio sent with the question to a compatible Flash model |
| OpenAI | OPENAI_API_KEY | Audio sent with the question to gpt-audio-1.5 |
| [Grok](https://docs.grok.com/developers/model-capabilities/text/generate-text) | GROK_API_KEY or XAI_API_KEY | XC sends the device transcript to Grok 4.3 on Windows and Android |
| Claude | ANTHROPIC_API_KEY or CLAUDE_API_KEY | Windows or Android recognizes speech first. Claude Haiku 5.5 gets text |

Use an API key from [Google AI Studio](https://aistudio.google.com/apikey), [OpenAI](https://platform.openai.com/api-keys) or [Anthropic](https://platform.claude.com/settings/keys). API requests, including connection tests, may incur charges. Check your provider’s API credits, quota and model access. A key error indicates a credential or project access problem. A network error calls for checking the internet connection, proxy and firewall. Check the device clock if certificate verification fails.

## Cloud voices

Select **Settings → Voice → Voice output** and choose a cloud voice. Paste a key or a single `KEY=value` line into its password field. The voice ID is optional. Press **Test & use voice** to play a sample and save a verified voice. To reuse a saved key leave the password field blank. If you change the speaking pace separately press **Save preferences**.

| Voice output | Key | Voice ID |
| --- | --- | --- |
| [Grok](https://docs.grok.com/developers/model-capabilities/audio/text-to-speech) | GROK_API_KEY or XAI_API_KEY | Defaults to `leo`. Uses the same key as Grok chat. |
| [Fish Audio](https://docs.fish.audio/developer-guide/getting-started/quickstart) | FISH_AUDIO_API_KEY or FISH_API_KEY | Leave blank for the service default or enter the 32-character reference ID. |
| [ElevenLabs](https://elevenlabs.io/docs/api-reference/text-to-speech/stream) | ELEVENLABS_API_KEY | Defaults to `JBFqnCBsd6RMkjVDRZzb`. Use an available voice ID from your account. |

The chosen speech service receives the text to be spoken, including greetings and local replies. The test sends a short sample for synthesis. Both may use API credits. Voice generation is independent of the chat provider. Removing the Grok key disconnects both Grok services. **Fast device voice** keeps speech synthesis on the device. XC falls back to the device voice if a cloud voice cannot start.

## Speech and privacy

Fast device speech is the default. It uses the system synthesizer, favoring installed voices. Device support, quality, language availability and latency vary. In Settings, record your own greeting or a short phrase, or import an audio file, then save it. Matching human recordings take priority over the default voice. **My recordings only** plays only saved clips and shows other replies as text. Open Chat for the complete answer. Optional Gemini voices are synthesized in the cloud and may add latency.

The local microphone detector retains the opening of a question and requests echo cancellation. With hands-free interruptions enabled, about 100 ms of sustained sound can interrupt a reply. Leave Finish replies on to avoid interruptions from breathing or background sounds. Under normal conditions the detector sends a completed utterance after 180–300 ms of quiet, allowing extra time for short phrases. Device speech can start on the first complete clause or group of words while the rest of the reply streams. The dial follows the phrase being spoken and the chat retains the full text. Native Android recognition uses the device’s own timing. Windows recognition for Claude needs an installed speech recognizer. Android recognition may use a network service. Headphones can reduce unwanted interruptions from speaker echo. The mic pauses in Settings and Activity and when the app is hidden unless you enable listening in the Windows tray. The recording button in Settings activates the mic for that recording only.

XC sends requests, your preferred name, device time and recent and relevant earlier messages from the selected provider to that service. The installed apps send requests to fixed provider endpoints through native HTTPS. Recordings, preferences and chat remain in the local profile. Clear Chat and remove any recordings separately in Settings. Keys use Electron safeStorage on Windows and Android Keystore on Android. **Remove** deletes the selected in-app key. Only the last four characters appear in the key picker. To revoke a key, use its provider’s console. The Windows app also checks environment variables and %APPDATA%\XC\.env for the selected provider. Remove those separately if needed. Keep all keys private.

## Build and checks

- After building the three targets, run `node tools/check-release.cjs` to compare packaged file names and contents with the workspace. This catches renamed Android resources and missing model files.

- Run `npm run cap:sync:ios` to update the Xcode project. Building and signing for iOS requires a Mac. Electron includes macOS camera and microphone usage descriptions. Only Windows and Android release packages were built in this workspace.
- Run `electron tools/check-vision.cjs` to exercise the bundled models, virtual capture, face consent, OCR and cleanup without external requests. Use `electron tools/check-flight.cjs --benchmark` to sample the Low preset in an isolated offscreen renderer.

Use Node 22.12 or newer. Install dependencies with `npm ci`. Run `npm run desktop` for the desktop app. During development the optional .env file lives in the project folder. Run `npm start` for a local browser preview at http://127.0.0.1:4317. Browser preview uses session-only keys and direct browser requests. Grok and Claude voice recognition require the installed app.

- `node --test tools/flight.test.cjs tools/voice.test.cjs tools/commands.test.cjs tools/device.test.cjs tools/memory.test.cjs` tests flight controls, frame rates, providers, microphone detection, device commands and interruptions offline.
- On Windows, run `node tools/check-listening.cjs` to check quiet speech and steady hum against Windows recognition in memory. The test never opens a real mic.
- Run `npm run brand:build` with Python, NumPy, Pillow and SciPy to render the 4096 px masters and native launcher icons from the original contours. The Android splash is black so the live reactor starts without a duplicate opening.
- `python tools/rig-suit.py "path/to/iron-man"` rebuilds `www/assets/Octane.glb` with the same Python dependencies. It expects the supplied Octane and textures directories. The rig is calibrated for this mesh. Only redistribute the character and textures where you have permission.
- Local environment maps in `www/assets/meridian/` are CC0 from Poly Haven. See [Industrial Sunset 02 Pure Sky](https://polyhaven.com/a/industrial_sunset_02_puresky), [Asphalt 02](https://polyhaven.com/a/asphalt_02), [Concrete](https://polyhaven.com/a/concrete), [Rocky Terrain 02](https://polyhaven.com/a/rocky_terrain_02) and [Brick Wall 001](https://polyhaven.com/a/brick_wall_001). The 1K materials use diffuse colour, OpenGL normals and packed ARM maps.
- `node tools/vendor-flight.cjs` refreshes the offline Three.js runtime from the pinned development package. Its license is under www/vendor.
- Run `tools/preview-motion.cjs` and then `tools/preview-sound.cjs` with Electron for the 16-second launch and voice-state demo. The first pass saves the actual event timeline. The second renders the mix in an offline audio context and packages the result as `release/XC-boot.webm`.
- The offline district pack includes **Glass Skyscraper 01** and **Light Aircraft Cessna** from [Three.js Assets](https://threejsassets.com), downloaded through the authorized account. To rebuild it, put your licensed `glass-skyscraper-01.glb` and `light-aircraft-cessna.glb` in `release/flight-import/` and run `node tools/bake-district.cjs`. Keep original downloads out of the application and observe the [asset license](https://threejsassets.com/license).
- Run `tools/check-tray.cjs` with Electron to verify tray behavior in a temporary profile.
- Run `tools/preview-flight-sound.cjs` with Electron to render and check the stereo engine mix in `release/XC-flight-sound.wav`.
- Run `tools/check-flight.cjs` with Electron for a hidden WebGL playtest with no cloud or real microphone access. Pass `--views` for deterministic GPU-synchronized snapshots of all five presets, including a phone-sized view.
- Run `tools/check-native-voice.cjs` with Electron on Windows to send a generated question through Chromium’s virtual microphone, Windows recognition and the XC reply queue. This isolates the profile and blocks external network requests.
- Run `tools/check-layout.cjs` with Electron for a hidden interface test with mock providers and a virtual microphone.
- Run `tools/check-gemini-network.cjs` with Electron to check all three API endpoints using deliberately invalid test keys and no personal data.
- `npm run dist:win` produces an unsigned Windows installer in `release/XC-Setup-0.18.0.exe`. Keep the unpacked XC.exe with its adjacent files.
- With Android Studio, Android SDK and the appropriate JDK installed, run `npm run cap:sync`, then run `.\gradlew.bat assembleDebug` from the android directory. The debug APK is in `android/app/build/outputs/apk/debug/app-debug.apk`. Use a release signing key for distribution.

