# XC 0.8.0

![XC listening on the full-screen reactor display](docs/XC-listening.png)

[Startup and sound preview](docs/XC-boot.webm) · [4K icon](docs/XC-icon-4K.png) · [4K wordmark](docs/XC-logo-4K.png)

XC opens in a full-screen voice session on Windows and Android. During the seven-second boot the instrument assembles around the original XC wordmark. Chat, Activity, microphone, clock, flight and Settings are in the lower strip. Escape or Android Back closes the top panel. On the home screen Escape pauses the mic. Ctrl+1 opens voice, Ctrl+2 opens Activity, Ctrl+3 opens Chat and Ctrl+, opens Settings.

**Settings → HUD motion** offers Full motion, Follow device and Reduced motion. In full motion independent rings, particles and the energy beam keep moving in standby. The dial uses microphone levels and frequency data during speech detection. Wide screens show input and output traces. Device speech uses estimated word timing. Recorded and cloud playback use measured levels.

**Settings → Sound mixer** controls master volume, mute, ARC, ambience, interface, notifications and voice. The reactor preset sets the overall ARC and ambience intensity. Choose Quiet, Standard or Off. The synthesizer follows the actual ring, button and speech events. The underlying motor sample plays its attack once and loops its sustained section. Voice uses the same graph for recordings and Gemini. Device speech receives the current combined voice and master volume at the start of each phrase. Mute interrupts playback. XC's panels and game use the same renderer and mixer.

## Blue Meridian

![Blue Meridian flight trial](docs/XC-flight.png)

Select the wing-shaped flight control next to the clock or say “Open flight game”. Launch starts an 85-second time trial along ten gates. W accelerates, S brakes or reverses, A and D steer, Space climbs, C descends and Shift boosts. On touchscreens hold the direction and altitude pads. The amber and cyan hoops mark the route. The direction prompts help you realign when you miss a gate. Escape, Android Back or Exit flight returns to XC and restores your microphone preference. Flight needs WebGL 2. The model loads on demand and all assets are local.

## Conversation memory

With memory enabled XC saves recent chats on this device. Ask “Remember that my dog is named Pepper” and later “What’s my dog’s name?” or “What did we discuss last time?” Simple facts and prior topics can be recalled locally. For more complex replies XC includes a limited selection of older messages from the same provider. Retrieval uses recency, shared words and explicit facts. It can miss paraphrases and is limited to 1,200 messages or a smaller amount for lengthy chats. Audio queries use a preselected context because transcription and answering happen in one turn.

**Settings → Conversation memory → This session only** starts a temporary conversation. Existing saved chats remain on disk without being consulted. Re-enable memory to return to them. **Clear** in Chat erases the saved history and current conversation, including memories. Notes, API keys and voice recordings are managed separately. Local chat files are not encrypted by XC. Avoid dictating passwords or secrets.

## Hands-free replies

With microphone access allowed, XC starts listening during startup. Speaking first skips the spoken greeting. Speak during playback to interrupt XC. If you see **No signal**, check the headset mute switch, microphone permission and input selection in Settings. The mic stays ready during silence.

XC uses the first complete phrase to begin device speech while the rest of an answer arrives. This version switches existing Gemini speech preferences to Fast device voice once to remove the extra speech request. You can reselect a Gemini voice in Settings. The recordings-only option still respects your choice to hear only matching recordings.

For spoken questions on Gemini, XC prefers a compatible Flash-Lite model and uses a low thinking setting for interactive responses. Network time, provider availability and the selected device voice affect the time to the first spoken word. The local Windows recognizer stays ready for follow-ups when using Claude or local commands.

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

1. Open Settings with the gear below the orb. Choose a provider and paste a personal API key or one KEY=value line in its field.
2. Choose **Test & use key**. XC requests a short streamed answer before storing the new key. If this fails, any previous working connection is retained. If you’ve already saved a key for that provider, leave the field empty when testing it again.
3. Return to Assistant and grant microphone permission. Speak normally or use Chat to type. Start talking during a reply to interrupt it. A tap on the mic pauses or resumes automatic listening.
4. Choose a greeting name, voice and text size in Settings. Select **Save preferences**.

| Provider | Accepted variable | Voice input |
| --- | --- | --- |
| Google Gemini | GEMINI_API_KEY | Audio sent with the question to a compatible Flash model |
| OpenAI | OPENAI_API_KEY | Audio sent with the question to gpt-audio-1.5 |
| Claude | ANTHROPIC_API_KEY or CLAUDE_API_KEY | Windows or Android recognizes speech first. Claude Haiku 5.5 gets text |

Use an API key from [Google AI Studio](https://aistudio.google.com/apikey), [OpenAI](https://platform.openai.com/api-keys) or [Anthropic](https://platform.claude.com/settings/keys). API requests, including connection tests, may incur charges. Check your provider’s API credits, quota and model access. A key error indicates a credential or project access problem. A network error calls for checking the internet connection, proxy and firewall. Check the device clock if certificate verification fails.

## Speech and privacy

Fast device speech is the default. It uses the system synthesizer, favoring installed voices. Device support, quality, language availability and latency vary. In Settings, record your own greeting or a short phrase, or import an audio file, then save it. Matching human recordings take priority over the default voice. **My recordings only** plays only saved clips and shows other replies as text. Open Chat for the complete answer. Optional Gemini voices are synthesized in the cloud and may add latency.

The local microphone detector retains the opening of a question and requests echo cancellation. During playback, about 100 ms of sustained speech interrupts the current reply. Under normal conditions the detector sends a completed utterance after about 360 ms of quiet. Native Android recognition uses the device’s own timing. Windows recognition for Claude needs an installed speech recognizer. Android recognition may use a network service. Headphones can reduce unwanted interruptions from speaker echo. The mic pauses in Settings and Activity and when the app is hidden. The recording button in Settings activates the mic for that recording only.

XC sends requests, your preferred name, device time and recent and relevant earlier messages from the selected provider to that service. The installed apps send requests to fixed provider endpoints through native HTTPS. Recordings, preferences and chat remain in the local profile. Clear Chat and remove any recordings separately in Settings. Keys use Electron safeStorage on Windows and Android Keystore on Android. **Remove key** deletes the selected in-app key. To revoke a key, use its provider’s console. The Windows app also checks environment variables and %APPDATA%\XC\.env for the selected provider. Remove those separately if needed. Keep all keys private.

## Build and checks

Use Node 22.12 or newer. Install dependencies with `npm ci`. Run `npm run desktop` for the desktop app. During development the optional .env file lives in the project folder. Run `npm start` for a local browser preview at http://127.0.0.1:4317. Browser preview uses session-only keys and direct browser requests. Claude voice recognition requires the installed app.

- `node --test tools/voice.test.cjs tools/commands.test.cjs tools/device.test.cjs tools/memory.test.cjs` runs offline provider, microphone, device, command and interruption tests.
- On Windows, run `node tools/check-listening.cjs` to check quiet speech and steady hum against Windows recognition in memory. The test never opens a real mic.
- Run `npm run brand:build` with Python, NumPy, Pillow and SciPy to render the 4096 px masters and native launcher icons from the original contours. The Android splash is black so the live reactor starts without a duplicate opening.
- `python tools/rig-suit.py "path/to/iron-man"` rebuilds `www/assets/Octane.glb` with the same Python dependencies. It expects the supplied Octane and textures directories. The rig is calibrated for this mesh. Only redistribute the character and textures where you have permission.
- `node tools/vendor-flight.cjs` refreshes the offline Three.js runtime from the pinned development package. Its license is under www/vendor.
- Run `tools/preview-motion.cjs` and then `tools/preview-sound.cjs` with Electron for the 16-second launch and voice-state demo. The first pass saves the actual event timeline. The second renders the mix in an offline audio context and packages the result as `release/XC-boot.webm`.
- Run `tools/check-flight.cjs` with Electron for a hidden WebGL playtest with no cloud or real microphone access.
- Run `tools/check-native-voice.cjs` with Electron on Windows to send a generated question through Chromium’s virtual microphone, Windows recognition and the XC reply queue. This isolates the profile and blocks external network requests.
- Run `tools/check-layout.cjs` with Electron for a hidden interface test with mock providers and a virtual microphone.
- Run `tools/check-gemini-network.cjs` with Electron to check all three API endpoints using deliberately invalid test keys and no personal data.
- `npm run dist:win` produces an unsigned Windows installer in `release/XC-Setup-0.8.0.exe`. Keep the unpacked XC.exe with its adjacent files.
- With Android Studio, Android SDK and the appropriate JDK installed, run `npm run cap:sync`, then run `.\gradlew.bat assembleDebug` from the android directory. The debug APK is in `android/app/build/outputs/apk/debug/app-debug.apk`. Use a release signing key for distribution.

