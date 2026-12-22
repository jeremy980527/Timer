# 讀取 / 控制 Windows 系統媒體（SMTC）。
# 用途：顯示官方汽水正在播放的歌曲，並轉送播放控制。唯讀，不碰音訊資料。
param([string]$Action = 'status')

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Runtime.WindowsRuntime | Out-Null

$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
  $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
})[0]

function Await($op, $resultType) {
  $task = $asTaskGeneric.MakeGenericMethod($resultType).Invoke($null, @($op))
  if (-not $task.Wait(4000)) { throw 'timeout' }
  $task.Result
}

$managerType = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media, ContentType = WindowsRuntime]
$manager = Await ($managerType::RequestAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager])
$session = $manager.GetCurrentSession()
if (-not $session) { '{}'; exit 0 }

if ($Action -ne 'status') {
  $op = switch ($Action) {
    'playpause' { $session.TryTogglePlayPauseAsync() }
    'next'      { $session.TrySkipNextAsync() }
    'prev'      { $session.TrySkipPreviousAsync() }
    default     { $null }
  }
  if ($null -eq $op) { '{"ok":false}'; exit 0 }
  $ok = Await $op ([bool])
  (@{ ok = $ok } | ConvertTo-Json -Compress); exit 0
}

$props = Await ($session.TryGetMediaPropertiesAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties])
$info = $session.GetPlaybackInfo()
@{
  title  = [string]$props.Title
  artist = [string]$props.Artist
  album  = [string]$props.AlbumTitle
  app    = [string]$session.SourceAppUserModelId
  status = [string]$info.PlaybackStatus
} | ConvertTo-Json -Compress
