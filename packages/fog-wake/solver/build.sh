#!/bin/sh
# Tests the solver, then builds public/fog.wasm. Needs Blood 0.0.23 and LLVM's wasm-ld, or Nix to fetch both.
set -eu
cd "$(dirname "$0")"
if [ -z "${WASM_CC:-}" ] && command -v nix >/dev/null; then
  exec nix develop "path:$PWD" -c sh build.sh
fi
blood load .
blood test
BLOOD_CC="${WASM_CC:-clang}" blood build fog --emit cdylib --target wasm32-unknown-unknown --opt 3 -o ../public/fog.wasm
chmod 644 ../public/fog.wasm
