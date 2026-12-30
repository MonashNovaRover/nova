{ lib, stdenv, kernel, pkgs, ... }:

stdenv.mkDerivation {
  pname = "uvcvideo-${kernel.modDirVersion}";
  inherit (kernel) src version postPatch;

  kernel_dev = kernel.dev;
  kernelVersion = kernel.modDirVersion;

  modulePath = "drivers/media/usb/uvc";

  patches = [ ./uvc-mjpeg-bpp.patch ];

  nativeBuildInputs = [
    pkgs.perl
    pkgs.bc
    pkgs.flex
    pkgs.bison
    pkgs.gnumake
    pkgs.pahole
    pkgs.zstd
  ];

  buildPhase = ''
    runHook preBuild

    BUILT_KERNEL="$kernel_dev/lib/modules/$kernelVersion/build"

    cp "$BUILT_KERNEL/Module.symvers" .
    cp "$BUILT_KERNEL/.config" .

    export ARCH=x86
    unset LLVM
    export CC="${stdenv.cc}/bin/gcc"
    export HOSTCC="${stdenv.cc}/bin/gcc"
    export HOSTCXX="${stdenv.cc}/bin/g++"

    make -j"$NIX_BUILD_CORES" \
      KBUILD_OUTPUT="$BUILT_KERNEL" \
      M="$modulePath" \
      modules

    runHook postBuild
  '';

  installPhase = ''
    runHook preInstall

    make \
      KBUILD_OUTPUT="$kernel_dev/lib/modules/$kernelVersion/build" \
      INSTALL_MOD_PATH="$out" \
      M="$modulePath" \
      modules_install

    runHook postInstall
  '';

  meta = {
    description = "Patched UVC video kernel module";
    license = lib.licenses.gpl2Only;
  };
}
