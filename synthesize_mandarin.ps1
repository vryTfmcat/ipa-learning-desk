param([Parameter(Mandatory=$true)][string]$OutputPath)
$ErrorActionPreference = 'Stop'
[Console]::InputEncoding = New-Object System.Text.UTF8Encoding($false)
$ipaText = [Console]::In.ReadToEnd().Trim()
if ($ipaText.Length -eq 0 -or $ipaText.Length -gt 40) { throw 'Invalid example text' }
$ipaSpeaker = New-Object -ComObject SAPI.SpVoice
$ipaVoiceList = $ipaSpeaker.GetVoices()
$ipaSelectedVoice = $null
for ($ipaIndex = 0; $ipaIndex -lt $ipaVoiceList.Count; $ipaIndex++) {
  $ipaCandidate = $ipaVoiceList.Item($ipaIndex)
  if ($ipaCandidate.GetAttribute('Language').Split(';') -contains '804') { $ipaSelectedVoice = $ipaCandidate; break }
}
if ($null -eq $ipaSelectedVoice) { throw 'No installed zh-CN SAPI voice' }
$ipaSpeaker.Voice = $ipaSelectedVoice
$ipaSpeaker.Rate = -2
$ipaStream = New-Object -ComObject SAPI.SpFileStream
$ipaStream.Format.Type = 22
try {
  $ipaStream.Open($OutputPath, 3, $false)
  $ipaSpeaker.AudioOutputStream = $ipaStream
  $null = $ipaSpeaker.Speak($ipaText, 0)
} finally { $ipaStream.Close() }
