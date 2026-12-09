$ErrorActionPreference = 'Stop'
$taskDesktopRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\..\..'))
$taskEmulatorRoot = Join-Path $taskDesktopRoot 'tmp\emulator'
if (-not $taskEmulatorRoot.StartsWith($taskDesktopRoot + [IO.Path]::DirectorySeparatorChar, [StringComparison]::OrdinalIgnoreCase)) { throw 'Test workspace boundary mismatch.' }
New-Item -ItemType Directory -Path $taskEmulatorRoot -Force | Out-Null

# Pinned public artifacts: no installer is executed and no system component is enabled.
# Total downloads are approximately 243 MiB (well below 500 MB).
$taskArtifacts = @(
  @{ Name='7zr.exe'; Url='https://github.com/ip7z/7zip/releases/download/26.06/7zr.exe'; Algorithm='SHA256'; Hash='e80db2dad715a6c5adabe292d31ed54e11f4e9b99ca349827b50573b175891bc' },
  @{ Name='7z2606-x64.exe'; Url='https://github.com/ip7z/7zip/releases/download/26.06/7z2606-x64.exe'; Algorithm='SHA256'; Hash='9b697f65ecc2d9b0152f5ee96d72dde522a7827690349d9307935dacf40f42ec' },
  @{ Name='qemu-w64-setup-20260811.exe'; Url='https://qemu.weilnetz.de/w64/qemu-w64-setup-20260811.exe'; Algorithm='SHA512'; Hash='5bcf9eed634e8575a37b74f445af41a2fe4106da512d0c30c368301d4c105037fdfab40a5287367a28a957624cddebbc8c07e16c88ab6634f554cdf3d16bf543' },
  @{ Name='chr-7.25.2.img.zip'; Url='https://download.mikrotik.com/routeros/7.25.2/chr-7.25.2.img.zip'; Algorithm='SHA256'; Hash='b0df0acb3f2070fb94d9e30bd8a8566bb622034786bb4f759f837cf2aa05bacb' }
)
foreach ($taskArtifact in $taskArtifacts) {
  $taskTarget = Join-Path $taskEmulatorRoot $taskArtifact.Name
  if (-not (Test-Path -LiteralPath $taskTarget)) {
    & curl.exe --fail --location --silent --show-error --max-time 240 --max-filesize 250000000 --output $taskTarget $taskArtifact.Url
    if ($LASTEXITCODE -ne 0) { throw ('Download failed: ' + $taskArtifact.Name) }
  }
  $taskHash = (Get-FileHash -Algorithm $taskArtifact.Algorithm -LiteralPath $taskTarget).Hash.ToLowerInvariant()
  if ($taskHash -ne $taskArtifact.Hash) { throw ('Artifact checksum mismatch: ' + $taskArtifact.Name) }
  Write-Output ($taskArtifact.Name + ': verified ' + $taskArtifact.Algorithm)
}
$taskSevenRoot = Join-Path $taskEmulatorRoot '7zip-full'
if (-not (Test-Path -LiteralPath (Join-Path $taskSevenRoot '7z.exe'))) {
  & (Join-Path $taskEmulatorRoot '7zr.exe') x (Join-Path $taskEmulatorRoot '7z2606-x64.exe') ('-o' + $taskSevenRoot) -y 7z.exe 7z.dll License.txt
  if ($LASTEXITCODE -ne 0) { throw 'Portable full 7-Zip extraction failed.' }
}
$taskQemuRoot = Join-Path $taskEmulatorRoot 'qemu'
if (-not (Test-Path -LiteralPath (Join-Path $taskQemuRoot 'qemu-system-x86_64.exe'))) {
  & (Join-Path $taskSevenRoot '7z.exe') x (Join-Path $taskEmulatorRoot 'qemu-w64-setup-20260811.exe') ('-o' + $taskQemuRoot) -y qemu-system-x86_64.exe qemu-img.exe '*.dll' 'share\*' VERSION COPYING COPYING.LIB README.rst -r
  if ($LASTEXITCODE -ne 0) { throw 'Portable QEMU extraction failed.' }
}
$taskChrRoot = Join-Path $taskEmulatorRoot 'chr-source'
if (-not (Test-Path -LiteralPath (Join-Path $taskChrRoot 'chr-7.25.2.img'))) { Expand-Archive -LiteralPath (Join-Path $taskEmulatorRoot 'chr-7.25.2.img.zip') -DestinationPath $taskChrRoot }
$taskArtifacts | ConvertTo-Json -Depth 3 | Set-Content -LiteralPath (Join-Path $taskEmulatorRoot 'verified-downloads.json') -Encoding UTF8
& (Join-Path $taskQemuRoot 'qemu-system-x86_64.exe') --version
Write-Output 'Preparation complete inside desktop/tmp/emulator; no host installation or networking changes.'
