param([int]$SerialPort = 49371, [switch]$ResetDisk)
$ErrorActionPreference = 'Stop'
if ($SerialPort -lt 49152 -or $SerialPort -gt 65535) { throw 'Use a high unprivileged loopback port.' }
$taskDesktopRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\..\..'))
$taskEmulatorRoot = Join-Path $taskDesktopRoot 'tmp\emulator'
$taskDisk = [IO.Path]::GetFullPath((Join-Path $taskEmulatorRoot 'retech-routeros-qa.qcow2'))
if (-not $taskDisk.StartsWith($taskEmulatorRoot + [IO.Path]::DirectorySeparatorChar, [StringComparison]::OrdinalIgnoreCase)) { throw 'QA disk must stay inside the test workspace.' }
$taskExecutable = Join-Path $taskEmulatorRoot 'qemu\qemu-system-x86_64.exe'
if (-not (Test-Path -LiteralPath $taskExecutable)) { throw 'Run prepare.ps1 first.' }
$taskExisting = Get-CimInstance Win32_Process -Filter "Name = 'qemu-system-x86_64.exe'" | Where-Object { $_.ExecutablePath -eq $taskExecutable }
if ($taskExisting) { throw 'A QEMU process from this workspace is still running. Shut down that test VM first.' }
if (-not (Test-Path -LiteralPath $taskDisk) -or $ResetDisk) {
  & (Join-Path $taskEmulatorRoot 'qemu\qemu-img.exe') create -f qcow2 -F raw -b (Join-Path $taskEmulatorRoot 'chr-source\chr-7.25.2.img') $taskDisk
  if ($LASTEXITCODE -ne 0) { throw 'Unable to create isolated copy-on-write QA disk.' }
}
$taskArguments = @('-no-user-config','-nodefaults','-machine','pc','-accel','tcg','-cpu','max','-smp','2','-m','1024','-L',(Join-Path $taskEmulatorRoot 'qemu\share'),'-display','none','-monitor','none','-serial',("telnet:127.0.0.1:${SerialPort},server=on,wait=off"),'-drive',('file=' + $taskDisk + ',if=virtio,format=qcow2'),'-netdev','user,id=wan,restrict=on','-device','virtio-net-pci,netdev=wan,mac=52:54:00:12:34:01','-device','virtio-net-pci,mac=52:54:00:12:34:02','-device','virtio-net-pci,mac=52:54:00:12:34:03','-boot','c','-no-reboot')
$taskProcess = Start-Process -FilePath $taskExecutable -ArgumentList $taskArguments -WindowStyle Hidden -PassThru -RedirectStandardError (Join-Path $taskEmulatorRoot 'qemu-stderr.log') -RedirectStandardOutput (Join-Path $taskEmulatorRoot 'qemu-stdout.log')
[PSCustomObject]@{ pid=$taskProcess.Id; serialPort=$SerialPort; arguments=$taskArguments; disk=$taskDisk; startedAt=[DateTime]::UtcNow.ToString('o') } | ConvertTo-Json -Depth 4 | Set-Content -LiteralPath (Join-Path $taskEmulatorRoot 'vm-launch.json') -Encoding UTF8
Write-Output ('Started isolated headless test VM PID ' + $taskProcess.Id)
