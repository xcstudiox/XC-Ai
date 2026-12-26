const { spawn } = require("node:child_process");
const { createInterface } = require("node:readline");

// The local Windows speech engines have no need for remote services' credentials.
function speechProcess(encoded) {
  const env = { ...process.env };
  for (const name of Object.keys(env)) if (/_API_KEY$/i.test(name)) delete env[name];
  return spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-EncodedCommand", encoded],
    { windowsHide: true, stdio: ["pipe", "pipe", "ignore"], env });
}

// Initialize once and read one JSON line per utterance, returning only completion signals.
const script = `
$ErrorActionPreference = 'Stop'
[Console]::InputEncoding = [Text.UTF8Encoding]::new($false)
Add-Type -AssemblyName System.Speech
$synth = [System.Speech.Synthesis.SpeechSynthesizer]::new()
try {
  $culture = [Globalization.CultureInfo]::CurrentUICulture
  $voice = $synth.GetInstalledVoices() | Where-Object {
    $_.Enabled -and $_.VoiceInfo.Culture.TwoLetterISOLanguageName -eq $culture.TwoLetterISOLanguageName
  } | Select-Object -First 1
  if ($voice) { $synth.SelectVoice($voice.VoiceInfo.Name) }
  [Console]::WriteLine("ready")
  while ($null -ne ($line = [Console]::In.ReadLine())) {
    $data = $line | ConvertFrom-Json
    $synth.Volume = [int]$data.volume
    $synth.Rate = [Math]::Max(-5, [Math]::Min(5, [int]([Math]::Round(($data.rate - 1) * 10))))
    $synth.Speak([string]$data.text)
    [Console]::WriteLine("done")
  }
} finally { $synth.Dispose() }
`;
const encoded = Buffer.from(script, "utf16le").toString("base64");
let worker;

function prepareSpeech() {
  if (worker || process.platform !== "win32") return;
  const child = speechProcess(encoded);
  const session = { child, pending: null };
  worker = session;
  function failed() {
    if (worker === session) stopWindowsSpeech(true);
  }
  child.on("error", failed);
  child.on("close", failed);
  child.stdin.on("error", failed);
  const replies = createInterface({ input: child.stdout, crlfDelay: Infinity });
  replies.on("line", signal => {
    if (worker === session && signal === "done") session.pending?.(true);
  });
}

function stopWindowsSpeech(shutdown = false) {
  // A routine "stop" between turns should preserve an idle, prewarmed engine.
  if (!worker || (!shutdown && !worker.pending)) return;
  const previous = worker;
  worker = null;
  previous.child.kill();
  previous.pending?.(false);
  if (!shutdown) prepareSpeech();
}

function speak(text, rate, volume = 1) {
  if (typeof text !== "string" || !text.trim() || text.length > 500) return false;
  // Replace active speech, never queue behind it.
  if (worker?.pending) stopWindowsSpeech(true);
  prepareSpeech();
  if (!worker) return false;
  const session = worker;
  return new Promise(resolve => {
    const timer = setTimeout(() => {
      if (worker === session) stopWindowsSpeech(true);
    }, 90000);
    session.pending = success => {
      clearTimeout(timer);
      session.pending = null;
      resolve(success);
    };
    session.child.stdin.write(JSON.stringify({
      text, volume: Math.round(100 * Math.max(0, Math.min(1, Number(volume) || 0))), rate: Math.max(0.75, Math.min(1.15, Number(rate) || 0.96))
    }) + "\n");
  });
}

module.exports = { speechProcess, prepareSpeech, speak, stopWindowsSpeech };
