$ProgressPreference = 'SilentlyContinue'
if (-not ("Cred" -as [type])) {
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public class Cred {
  [DllImport("advapi32.dll", SetLastError=true, CharSet=CharSet.Unicode)]
  public static extern bool CredRead(string target, int type, int flags, out IntPtr credential);
  [DllImport("advapi32.dll")] public static extern void CredFree(IntPtr cred);
  [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)]
  public struct CREDENTIAL {
    public int Flags; public int Type; public string TargetName; public string Comment;
    public long LastWritten; public int CredentialBlobSize; public IntPtr CredentialBlob;
    public int Persist; public int AttributeCount; public IntPtr Attributes;
    public string TargetAlias; public string UserName;
  }
  public static string Get(string target) {
    IntPtr p;
    if (!CredRead(target, 1, 0, out p)) return null;
    var c = (CREDENTIAL)Marshal.PtrToStructure(p, typeof(CREDENTIAL));
    string s = Marshal.PtrToStringUni(c.CredentialBlob, c.CredentialBlobSize / 2);
    CredFree(p);
    return s;
  }
}
"@
}
$targets = @("git:https://pojianhuaidao@github.com", "git:https://github.com")
foreach ($t in $targets) {
    $secret = [Cred]::Get($t)
    if (-not $secret) { Write-Output "MISS $t"; continue }
    Write-Output ("HIT  $t  (len=" + $secret.Length + ", user=" + "n/a" + ")")
    try {
        $r = Invoke-RestMethod -Uri "https://api.github.com/user" -Headers @{
            Authorization = "Bearer $secret"; "User-Agent" = "LXSourceForge"; Accept = "application/vnd.github+json"
        } -TimeoutSec 25
        Write-Output ("AUTH OK login=" + $r.login + " scope-check next")
        $env:LSF_GH_TOKEN = $secret
        break
    } catch {
        Write-Output ("AUTH FAIL " + $_.Exception.Message.Split([char]10)[0])
    }
}
if ($env:LSF_GH_TOKEN) { Write-Output "token captured in env LSF_GH_TOKEN (not written to disk)" } else { Write-Output "NO USABLE TOKEN" }
