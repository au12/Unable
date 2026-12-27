#!/bin/sh
# Builds public/codec.wasm from src/world/codec/codec.c. Needs clang and wasm-ld.
cd "$(dirname "$0")/.." || exit 1
clang --target=wasm32 -O3 -msimd128 -nostdlib -ffreestanding -fno-builtin -Wl,--no-entry -Wl,--strip-all -Wl,-z,stack-size=65536 -o public/codec.wasm src/world/codec/codec.c && ls -l public/codec.wasm
