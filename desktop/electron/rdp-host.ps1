param([switch]$Inspect)
$ErrorActionPreference = 'Stop'
[Console]::InputEncoding = New-Object System.Text.UTF8Encoding($false)
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
Add-Type -AssemblyName System.Windows.Forms,System.Drawing
Add-Type -ReferencedAssemblies System.Windows.Forms,System.Drawing -TypeDefinition @'
using System;
using System.Windows.Forms;
using System.Runtime.InteropServices;
using System.Collections.Concurrent;
using System.Threading;
public class ReTechRdpControl : AxHost {
 public ReTechRdpControl() : base("A0C63C30-F08D-4AB4-907C-34905D770C7D") {}
 public object Client { get { return GetOcx(); } }
}
public static class ReTechRdpNative {
 [DllImport("user32.dll")] public static extern IntPtr SetParent(IntPtr child, IntPtr parent);
 [DllImport("user32.dll", EntryPoint="SetWindowLongPtrW")] public static extern IntPtr SetStyle(IntPtr h,int index,IntPtr value);
 [DllImport("user32.dll")] public static extern bool MoveWindow(IntPtr h,int x,int y,int w,int hgt,bool repaint);
 [DllImport("user32.dll")] public static extern bool IsWindow(IntPtr h);
 [DllImport("user32.dll")] public static extern bool SetProcessDpiAwarenessContext(IntPtr value);
 public static ConcurrentQueue<string> Messages = new ConcurrentQueue<string>();
 public static void ReadInput() { var thread = new Thread(delegate(){string line;while((line=Console.ReadLine())!=null)Messages.Enqueue(line);Messages.Enqueue("{\"action\":\"close\"}");});thread.IsBackground=true;thread.Start(); }
}
'@
function Emit($value) { [Console]::WriteLine(($value | ConvertTo-Json -Compress -Depth 5)); [Console]::Out.Flush() }
$form = $null
try {
 [void][ReTechRdpNative]::SetProcessDpiAwarenessContext([IntPtr](-4))
 $form=New-Object System.Windows.Forms.Form
 $form.FormBorderStyle='None';$form.ShowInTaskbar=$false;$form.AutoScaleMode='None'
 $form.StartPosition='Manual';$form.Location=New-Object System.Drawing.Point(-32000,-32000)
 $form.Size=New-Object System.Drawing.Size(800,600)
 $rdp=New-Object ReTechRdpControl
 ([System.ComponentModel.ISupportInitialize]$rdp).BeginInit()
 $rdp.Dock='Fill';$form.Controls.Add($rdp)
 ([System.ComponentModel.ISupportInitialize]$rdp).EndInit()
 $form.Show();$client=$rdp.Client;$form.Hide()
 $advanced=$client.AdvancedSettings7
 $advanced.EnableCredSspSupport=$true
 $advanced.AuthenticationLevel=2
 $advanced.RedirectDrives=$false;$advanced.RedirectPrinters=$false;$advanced.RedirectPorts=$false
 $advanced.RedirectSmartCards=$false;$advanced.RedirectClipboard=$false
 $client.AdvancedSettings2.SmartSizing=$true
 if($Inspect){Emit @{type='ready';installed=$true;connected=$client.Connected;credSSP=$advanced.EnableCredSspSupport;authenticationLevel=$advanced.AuthenticationLevel};exit 0}
 $config=[Console]::ReadLine() | ConvertFrom-Json
 $parent=[IntPtr]([Int64]$config.parent)
 if(-not [ReTechRdpNative]::IsWindow($parent)){throw 'Invalid parent'}
 $client.Server=[string]$config.host
 $login=[string]$config.username
 if($login.Contains('\')){$parts=$login.Split('\',2);$client.Domain=$parts[0];$client.UserName=$parts[1]}else{$client.UserName=$login}
 $client.AdvancedSettings2.RDPPort=[int]$config.port
 $client.AdvancedSettings2.ClearTextPassword=[string]$config.password
 $advanced.RedirectClipboard=[bool]$config.clipboard
 $client.ColorDepth=32;$client.DesktopWidth=1280;$client.DesktopHeight=800
 $config.password=$null
 [void][ReTechRdpNative]::SetParent($form.Handle,$parent)
 [void][ReTechRdpNative]::SetStyle($form.Handle,-16,[IntPtr]0x50000000)
 [ReTechRdpNative]::ReadInput()
 $script:lastState=-1
 $timer=New-Object System.Windows.Forms.Timer
 $timer.Interval=100
 $timer.Add_Tick({
  try {
   if(-not [ReTechRdpNative]::IsWindow($parent)){$form.Close();return}
   $line=$null
   while([ReTechRdpNative]::Messages.TryDequeue([ref]$line)){
    $message=$line | ConvertFrom-Json
    if($message.action -eq 'close'){$form.Close();return}
    if($message.action -eq 'bounds'){
      [void][ReTechRdpNative]::MoveWindow($form.Handle,[int]$message.x,[int]$message.y,[int]$message.width,[int]$message.height,$true)
      if($message.visible){$form.Show()}else{$form.Hide()}
    }
   }
   $state=[int]$client.Connected
   if($state -ne $script:lastState){$script:lastState=$state;Emit @{type='state';state=$state}}
  }catch{Emit @{type='error';message='El control RDP no pudo continuar.'};$form.Close()}
 })
 $form.Add_FormClosing({try{if($client.Connected -ne 0){$client.Disconnect()}}catch{}})
 $timer.Start()
 $client.Connect()
 Emit @{type='ready';installed=$true}
 [System.Windows.Forms.Application]::Run($form)
 $timer.Stop();$timer.Dispose()
}catch{Emit @{type='error';message='No se pudo iniciar el control RDP de Windows. Usa el cliente nativo o revisa los componentes y directivas de Windows.'};exit 1}
finally{if($form){$form.Dispose()}}
