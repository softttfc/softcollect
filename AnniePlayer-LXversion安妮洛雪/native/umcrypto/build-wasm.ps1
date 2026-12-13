# umcrypto wasm 交叉编译 + 落盘
#
# 用法（任意目录）：powershell -ExecutionPolicy Bypass -File .\build-wasm.ps1
#
# 产物：annie/main/streaming/native/umcrypto.wasm
# 说明：主进程用 WebAssembly.instantiate 直接加载，与 temari.wasm 同一套做法；
#       不需要 Node 原生模块，也不依赖任何 .node ABI。
$ErrorActionPreference = "Stop"

$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$outDir = Join-Path $here "..\..\annie\main\streaming\native"
$outWasm = Join-Path $outDir "umcrypto.wasm"

$localCargoHome = if ($env:ANNIE_CARGO_HOME) { $env:ANNIE_CARGO_HOME } elseif (Test-Path "D:\Rust\cargo") { "D:\Rust\cargo" } else { "" }
$localRustupHome = if ($env:ANNIE_RUSTUP_HOME) { $env:ANNIE_RUSTUP_HOME } elseif (Test-Path "D:\Rust\rustup") { "D:\Rust\rustup" } else { "" }
if ($localCargoHome) {
    $env:CARGO_HOME = $localCargoHome
    if ($localRustupHome) { $env:RUSTUP_HOME = $localRustupHome }
    $env:PATH = "$env:CARGO_HOME\bin;$env:PATH"
}

if (-not (Get-Command cargo -ErrorAction SilentlyContinue)) {
    if (Test-Path $outWasm) {
        Write-Warning ("cargo not found; reusing the committed umcrypto.wasm ({0} KB)." -f [math]::Round((Get-Item $outWasm).Length / 1KB))
        exit 0
    }
    throw "Rust toolchain not found (https://rustup.rs) and no committed umcrypto.wasm to fall back to."
}

Push-Location $here
try {
    & rustup target add wasm32-unknown-unknown
    & cargo build --release --target wasm32-unknown-unknown -p umcrypto-wasm -j 1
    if ($LASTEXITCODE -ne 0) { throw "cargo build 失败（exit=$LASTEXITCODE）" }
} finally {
    Pop-Location
}

$wasm = Join-Path $here "target\wasm32-unknown-unknown\release\umcrypto.wasm"
if (-not (Test-Path $wasm)) { throw "没找到 cargo 产物：$wasm" }

New-Item -ItemType Directory -Force -Path $outDir | Out-Null
Copy-Item $wasm $outWasm -Force
Write-Host ("copied -> {0} ({1} KB)" -f $outWasm, [math]::Round((Get-Item $outWasm).Length / 1KB))
