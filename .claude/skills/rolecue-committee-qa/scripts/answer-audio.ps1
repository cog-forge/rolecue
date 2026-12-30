param([Parameter(Mandatory)][string]$Out, [string]$Text = "In my last project I built a REST API with Java and Spring Boot. I used dependency injection to keep services testable, added database indexes to speed up slow queries, and wrapped money updates in a transaction so a failure rolls everything back.")
Add-Type -AssemblyName System.Speech
$s = New-Object System.Speech.Synthesis.SpeechSynthesizer
$s.SelectVoiceByHints('Female', 'Adult', 0, [Globalization.CultureInfo]'en-US')
$f = New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo(48000, [System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen, [System.Speech.AudioFormat.AudioChannel]::Mono)
$s.SetOutputToWaveFile($Out, $f)
$p = New-Object System.Speech.Synthesis.PromptBuilder
$p.AppendBreak([TimeSpan]::FromSeconds(2)); $p.AppendText($Text); $p.AppendBreak([TimeSpan]::FromSeconds(8))
$s.Speak($p); $s.Dispose()
