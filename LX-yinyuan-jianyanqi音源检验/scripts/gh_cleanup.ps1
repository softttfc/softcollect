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
$owner = "pojianhuaidao"
$repo  = "LX-yinyuan-jianyanqi"
$branch = "main"
$rootReadme = "D:\project\LXSourceForge\repo-upload\README-root.md"
$token = [Cred]::Get("git:https://" + $owner + "@github.com")
if (-not $token) { throw "no credential found" }
$headers = @{ Authorization = ("Bearer " + $token); Accept = "application/vnd.github+json"; "User-Agent" = "LXSourceForge" }
$api = "https://api.github.com/repos/" + $owner + "/" + $repo + "/contents"

function Get-Sha([string]$path) {
    try {
        $r = Invoke-RestMethod -Uri ($api + "/" + $path + "?ref=" + $branch) -Headers $headers -Method Get -TimeoutSec 30
        return $r.sha
    } catch { return $null }
}

# 1) 先替换根 README
$b64 = [Convert]::ToBase64String([IO.File]::ReadAllBytes($rootReadme))
$shaReadme = Get-Sha "README.md"
$body = @{ message = "docs: README for LXSourceForge distribution repo"; content = $b64; branch = $branch }
if ($shaReadme) { $body.sha = $shaReadme }
try {
    Invoke-RestMethod -Uri ($api + "/README.md") -Headers $headers -Method Put -Body ($body | ConvertTo-Json -Compress) -ContentType "application/json" -TimeoutSec 90 | Out-Null
    Write-Output "REPLACE README.md"
} catch { Write-Output ("FAIL README.md -> " + $_.Exception.Message.Split([char]10)[0]) }

# 2) 删除 Python 项目文件
$victims = @("lx_toolkit_app.py", "lx_source_updater.py", "build_exe.py", "app_icon.ico", ".gitignore")
foreach ($v in $victims) {
    $s = Get-Sha $v
    if (-not $s) { Write-Output ("SKIP   " + $v + " (not found)"); continue }
    $d = @{ message = ("chore: remove obsolete python project file " + $v); sha = $s; branch = $branch } | ConvertTo-Json -Compress
    try {
        Invoke-RestMethod -Uri ($api + "/" + $v) -Headers $headers -Method Delete -Body $d -ContentType "application/json" -TimeoutSec 60 | Out-Null
        Write-Output ("DELETE " + $v)
    } catch { Write-Output ("FAIL   " + $v + " -> " + $_.Exception.Message.Split([char]10)[0]) }
}

Start-Sleep -Seconds 2
try {
    $tree = Invoke-RestMethod -Uri ("https://api.github.com/repos/" + $owner + "/" + $repo + "/git/trees/" + $branch + "?recursive=1") -Headers @{ "User-Agent" = "LXSourceForge" } -TimeoutSec 30
    Write-Output "remote files now:"
    $tree.tree | Where-Object { $_.type -eq 'blob' } | ForEach-Object { Write-Output ("  " + $_.path + "  " + $_.size) }
} catch { Write-Output ("tree read failed: " + $_.Exception.Message) }
