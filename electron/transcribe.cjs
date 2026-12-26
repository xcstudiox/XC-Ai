const { createInterface } = require("node:readline");
const { speechProcess } = require("./speech.cjs");

// Keep the recognizer and its dictation grammar warm across turns. Input is
// validated mono PCM from the renderer, never the system microphone.
const script = `
$ErrorActionPreference = 'Stop'
[Console]::InputEncoding = [Text.UTF8Encoding]::new($false)
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
Add-Type -AssemblyName System.Speech
$installed = [System.Speech.Recognition.SpeechRecognitionEngine]::InstalledRecognizers()
$culture = [Globalization.CultureInfo]::CurrentUICulture
$local = $installed | Where-Object { $_.Culture.Name -eq $culture.Name } | Select-Object -First 1
if (!$local) { $local = $installed | Select-Object -First 1 }
if (!$local) { exit 1 }
$engine = [System.Speech.Recognition.SpeechRecognitionEngine]::new($local.Id)
try {
  $dictation = [System.Speech.Recognition.DictationGrammar]::new()
  $engine.LoadGrammar($dictation)
  # General dictation can confuse short time and date questions after the
  # microphone's noise processing. Add the app's offline queries as alternatives.
  # Never bias the recognizer towards launching a program or writing a note.
  if ($local.Culture.TwoLetterISOLanguageName -eq 'en') {
    $queries = [System.Speech.Recognition.Choices]::new([string[]]@(
      'what time is it', 'what is the time', 'tell me the time', 'what is the current time',
      'what day is it', 'what is the date', 'what day is it today', 'what is the date today'
    ))
    $builder = [System.Speech.Recognition.GrammarBuilder]::new()
    $builder.Culture = $local.Culture
    $builder.Append($queries)
    $localQuestions = [System.Speech.Recognition.Grammar]::new($builder)
    $engine.LoadGrammar($localQuestions)
    # Some Windows speech packs reject alternatives before the app can
    # check their confidence. This setting applies only to fixed grammars.
    try { $engine.UpdateRecognizerSetting("CFGConfidenceRejectionThreshold", 30) } catch {}
    $localQuestions.Enabled = $false
  }
  [Console]::WriteLine("ready")
  while ($null -ne ($line = [Console]::In.ReadLine())) {
    $inputWav = [IO.MemoryStream]::new([Convert]::FromBase64String($line))
    try {
      $engine.SetInputToWaveStream($inputWav)
      $result = $engine.Recognize()
      # A second pass is limited to short, uncertain "what" and "tell me"
      # questions. Device actions always require normal dictation.
      if ($localQuestions -and $inputWav.Length -lt 160000 -and
          (!$result -or ($result.Confidence -lt 0.12 -and $result.Text -match '^(what|tell me)( |$)'))) {
        $engine.SetInputToNull()
        $inputWav.Position = 0
        $localQuestions.Enabled = $true
        $dictation.Enabled = $false
        try {
          $engine.SetInputToWaveStream($inputWav)
          $alternative = $engine.Recognize()
          if ($alternative -and $alternative.Confidence -ge 0.45) { $result=$alternative }
        } finally {
          $dictation.Enabled = $true
          $localQuestions.Enabled = $false
        }
      }
      $words = if ($result) { $result.Text } else { "" }
      [Console]::WriteLine([Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes([string]$words)))
    } finally {
      $engine.SetInputToNull()
      $inputWav.Dispose()
    }
  }
} finally { $engine.Dispose() }
`;
const encoded = Buffer.from(script, "utf16le").toString("base64");
let current;

function cancelTranscription(shutdown = false) {
  if (!current || (!shutdown && !current.pending)) return;
  const old = current;
  current = null;
  old.pending?.("");
  old.child.kill();
}
function prepareTranscription() {
  if (current || process.platform !== "win32") return;
  const child = speechProcess(encoded);
  const session = current = { child, pending:null };
  const lost = () => { if (current === session) cancelTranscription(true); };
  child.on("error",lost);
  child.on("close",lost);
  child.stdin.on("error",lost);
  createInterface({input:child.stdout,crlfDelay:Infinity}).on("line",line=>{
    if (current !== session || line === "ready") return;
    session.pending?.(Buffer.from(line,"base64").toString("utf8").trim());
  });
}

// Only accept the mono 16-bit PCM layout emitted by voice.js.
function validWav(wav) {
  if (wav.length < 46 || wav.length % 2 !== 0) return false;
  const rate = wav.readUInt32LE(24);
  return wav.toString("latin1", 0, 4) === "RIFF" && wav.readUInt32LE(4) === wav.length - 8 &&
    wav.toString("latin1", 8, 16) === "WAVEfmt " && wav.readUInt32LE(16) === 16 &&
    wav.readUInt16LE(20) === 1 && wav.readUInt16LE(22) === 1 && rate >= 8000 && rate <= 96000 &&
    wav.readUInt32LE(28) === rate * 2 && wav.readUInt16LE(32) === 2 && wav.readUInt16LE(34) === 16 &&
    wav.toString("latin1", 36, 40) === "data" && wav.readUInt32LE(40) === wav.length - 44;
}

async function transcribeWav(base64) {
  if (process.platform !== "win32" || typeof base64 !== "string" || base64.length > 12 * 1024 * 1024) return "";
  const wav = Buffer.from(base64, "base64");
  if (!validWav(wav)) return "";
  cancelTranscription();
  prepareTranscription();
  if (!current) return "";
  const session = current;
  return new Promise(resolve => {
    const timer = setTimeout(() => {
      if (session === current) cancelTranscription(true);
    },12000);
    session.pending = words=>{
      clearTimeout(timer);
      session.pending = null;
      resolve(words);
    };
    session.child.stdin.write(wav.toString("base64")+"\n");
  });
}

module.exports = { transcribeWav, prepareTranscription, cancelTranscription };
