# Offline game voice assets. Regenerate from the game script on Windows.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Speech
$root = Split-Path -Parent $PSScriptRoot
$directory = Join-Path $root 'www\assets\copilot'
[void][IO.Directory]::CreateDirectory($directory)
Push-Location $root
try {
    $script = node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --input-type=module -e "import {lines,clipName} from './www/flight-copilot.js'; console.log(JSON.stringify(Object.entries(lines).filter(([k])=>k!=='mute').map(([id,[text]])=>({file:clipName(id),text:text.replaceAll(/\u2019/g,String.fromCharCode(39))}))));"
    if ($LASTEXITCODE -ne 0) { throw 'Unable to read the game script.' }
    $clips = $script | ConvertFrom-Json
    if ($args -contains '-Missing') { $clips = @($clips | Where-Object { -not (Test-Path -LiteralPath (Join-Path $directory $_.file)) }) }
    $synth = [System.Speech.Synthesis.SpeechSynthesizer]::new()
    try {
        $synth.SelectVoice('Microsoft David Desktop')
        $synth.Rate = 1
        $format = [System.Speech.AudioFormat.SpeechAudioFormatInfo]::new(22050, [System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen, [System.Speech.AudioFormat.AudioChannel]::Mono)
        foreach ($clip in $clips) {
            if ($clip.file -notmatch '^[a-z-]+\.wav$') { throw 'Invalid game cue name.' }
            $buffer = [IO.MemoryStream]::new()
            try {
                $synth.SetOutputToAudioStream($buffer, $format)
                $synth.Speak([string]$clip.text)
                $synth.SetOutputToNull()
                $pcm = $buffer.ToArray()
            } finally { $buffer.Dispose() }
            # Trim the long OS pauses so an urgent warning starts immediately.
            $first = 0
            $last = $pcm.Length
            while ($first -lt $last -and [Math]::Abs([int][BitConverter]::ToInt16($pcm,$first)) -lt 128) { $first += 2 }
            while ($last -gt $first -and [Math]::Abs([int][BitConverter]::ToInt16($pcm,$last-2)) -lt 128) { $last -= 2 }
            if ($last - $first -lt 4000) { throw "Empty cue $($clip.file)" }
            $first = [Math]::Max(0, $first - 880)
            $last = [Math]::Min($pcm.Length, $last + 3088)
            $length = $last - $first
            $path = Join-Path $directory $clip.file
            $file = [IO.BinaryWriter]::new([IO.File]::Open($path,[IO.FileMode]::Create))
            try {
                $file.Write([Text.Encoding]::ASCII.GetBytes('RIFF'))
                $file.Write([int]($length + 36))
                $file.Write([Text.Encoding]::ASCII.GetBytes('WAVEfmt '))
                $file.Write([int]16)
                $file.Write([int16]1)
                $file.Write([int16]1)
                $file.Write([int]22050)
                $file.Write([int]44100)
                $file.Write([int16]2)
                $file.Write([int16]16)
                $file.Write([Text.Encoding]::ASCII.GetBytes('data'))
                $file.Write([int]$length)
                $file.Write($pcm, $first, $length)
            } finally { $file.Dispose() }
        }
        Write-Output "Created $($clips.Count) offline game clips."
    } finally { $synth.Dispose() }
} finally { Pop-Location }
