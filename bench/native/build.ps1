$ErrorActionPreference='Stop'
if ((Get-Location).Path -ne $PSScriptRoot) { throw 'Run this script from the bench/native directory' }
lld-link /lib /def:node.def /machine:x64 /out:node.lib
if ($LASTEXITCODE) { throw 'Node import library failed' }
clang -O3 -fno-stack-protector -c lookup.c -o c.obj
if ($LASTEXITCODE) { throw 'C failed' }
rustc --edition=2021 --crate-type lib --emit=obj -C opt-level=3 -C panic=abort lookup.rs -o rust.obj
if ($LASTEXITCODE) { throw 'Rust failed' }
lld-link /dll /noentry /nodefaultlib /machine:x64 /export:napi_register_module_v1 /out:c.node c.obj node.lib
if ($LASTEXITCODE) { throw 'C link failed' }
lld-link /dll /noentry /nodefaultlib /machine:x64 /export:napi_register_module_v1 /out:rust.node rust.obj node.lib
if ($LASTEXITCODE) { throw 'Rust link failed' }
