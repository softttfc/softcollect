$ProgressPreference='SilentlyContinue'
$ProgressPreference = 'SilentlyContinue'
# 读取本机已保存的 GitHub 凭据（仅内存使用，不落盘、不打印）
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
$localDir = "D:\project\LXSourceForge\repo-upload\LXSourceForge"
$remotePrefix = "LXSourceForge"

$token = [Cred]::Get("git:https://$owner@github.com")
if (-not $token) { throw "未找到可用凭据" }
$headers = @{ Authorization = "Bearer $token"; Accept = "application/vnd.github+json"; "User-Agent" = "LXSourceForge" }
$api = "https://api.github.com/repos/$owner/$repo/contents"

function Get-RemoteSha([string]$path) {
    try {
        $r = Invoke-RestMethod -Uri "$api/$path`?ref=$branch" -Headers $headers -Method Get -TimeoutSec 30
        return $r.sha
    } catch { return $null }
}

$ok = 0; $fail = 0
Get-ChildItem $localDir -File | Sort-Object Name | ForEach-Object {
    $name = $_.Name
    $remote = "$remotePrefix/$name"
    $b64 = [Convert]::ToBase64String([IO.File]::ReadAllBytes($_.FullName))
    $body = @{ message = "add $name"; content = $b64; branch = $branch }
    $sha = Get-RemoteSha $remote
    if ($sha) { $body.sha = $sha }
    try {
        Invoke-RestMethod -Uri "$api/$remote" -Headers $headers -Method Put `
            -Body ($body | ConvertTo-Json -Compress) -ContentType "application/json" -TimeoutSec 180 | Out-Null
        if ($sha) { Write-Output "UPDATE $remote" } else { Write-Output "CREATE $remote" }
        $script:ok++
    } catch {
        Write-Output ("FAIL   $remote -> " + $_.Exception.Message.Split([char]10)[0])
        $script:fail++
    }
}
Write-Output "---- 完成: 成功 $ok, 失败 $fail ----"
try {
    $tree = Invoke-RestMethod -Uri "https://api.github.com/repos/$owner/$repo/git/trees/$branch`?recursive=1" -Headers @{ "User-Agent" = "LXSourceForge" } -TimeoutSec 30
    Write-Output "仓库现有文件:"
    $tree.tree | Where-Object { $_.type -eq 'blob' } | ForEach-Object { Write-Output ("  " + $_.path + "  " + $_.size) }
} catch { Write-Output ("tree 读取失败: " + $_.Exception.Message) }
