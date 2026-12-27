{
  description = "Blood 0.0.23, set up to build the fog solver for WebAssembly";

  inputs.nixpkgs.url = "github:NixOS/nixpkgs/cdaea047fcab9e534ffff5011e32872ec500665d";

  outputs = { self, nixpkgs }:
    let
      system = "x86_64-linux";
      pkgs = nixpkgs.legacyPackages.${system};
      llvm = pkgs.llvmPackages_21;
      version = "0.0.23";
      source = pkgs.fetchurl {
        url = "https://github.com/anomalyco/blood/archive/f3fc22cb0beab5bef698feaf274a7d472deb61af.tar.gz";
        hash = "sha256-xgNUliwE9w6KRCwHl37fJE1Tg+LWJkad8CP55PxVtPk=";
      };
      binaries = pkgs.stdenv.mkDerivation {
        pname = "blood-binaries";
        inherit version;
        src = pkgs.fetchurl {
          url = "https://github.com/anomalyco/blood/releases/download/v${version}/blood-${version}-linux-x86_64.tar.gz";
          hash = "sha256-Irx7SJZgffwNadq5HbVEFrlDZ7gWRud9EgVPaChm7Jo=";
        };
        sourceRoot = ".";
        nativeBuildInputs = [ pkgs.autoPatchelfHook ];
        buildInputs = [ pkgs.stdenv.cc.cc.lib ];
        dontStrip = true;
        installPhase = "install -Dt $out/bin blood blood-dev";
      };
      # Blood's standard library only opens with the exact compiler that sealed it, and patchelf changes the
      # compiler, so the patched one seals its own copy.
      blood = pkgs.stdenv.mkDerivation {
        pname = "blood";
        inherit version;
        src = source;
        dontConfigure = true;
        dontFixup = true;
        buildPhase = ''
          export HOME=$(mktemp -d) BLOOD_CACHE_DIR=$(mktemp -d) BLOOD_CC=${llvm.clang}/bin/clang
          mkdir -p $out
          cp -r ${binaries}/. $out/
          chmod -R u+w $out
          $out/bin/blood build --std-store $out/bin/std-store
        '';
        installPhase = "test -s $out/bin/std-store/sysroot.k2";
      };
    in
    {
      devShells.${system}.default = pkgs.mkShellNoCC {
        packages = [ blood llvm.lld ];
        shellHook = ''
          export BLOOD_STD_STORE=${blood}/bin/std-store
          export BLOOD_CC=${llvm.clang}/bin/clang
          # Nix's clang wrapper adds hardening flags that WebAssembly refuses.
          export WASM_CC=${llvm.clang-unwrapped}/bin/clang
          export BLOOD_WASM_LD=${llvm.lld}/bin/wasm-ld
        '';
      };
    };
}
