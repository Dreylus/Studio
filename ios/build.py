"""Build with Clang and LLVM's Mach-O linker on Linux, macOS or Windows."""
import argparse
import os
from pathlib import Path
import shutil
import subprocess
import sys

from validate_binary import validate_binary

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--clang", default=os.environ.get("CLANG", "clang"))
parser.add_argument("--linker", default=os.environ.get("LD64_LLD"))
args = parser.parse_args()
linker = args.linker or shutil.which("ld64.lld-18") or shutil.which("ld64.lld")
if not linker:
    parser.error("Install LLVM LLD or supply --linker /path/to/ld64.lld")
root = Path(__file__).resolve().parent
stubs = root / "stubs"
# TAPI file-type detection in LLVM on Windows requires LF line endings.
for stub in stubs.glob("*.tbd"):
    stub.write_bytes(stub.read_bytes().replace(b"\r\n", b"\n"))
subprocess.run([args.clang, "-target", "arm64-apple-ios15.0", "-O2", "-Wall", "-Wextra",
                "-fblocks", "-fno-stack-protector", "-c", str(root / "src/main.c"),
                "-o", str(root / "main.o")], check=True)
subprocess.run([linker, "-arch", "arm64", "-platform_version", "ios", "15.0", "17.0",
                "-o", str(root / "CreatorHub"), str(root / "main.o"),
                *[str(stubs / name) for name in ("libSystem.tbd", "libobjc.tbd", "Foundation.tbd",
                                                "UIKit.tbd", "WebKit.tbd", "LocalAuthentication.tbd")],
                "-headerpad_max_install_names", "-dead_strip"], check=True)
validate_binary((root / "CreatorHub").read_bytes())
subprocess.run([sys.executable, str(root / "package.py")], check=True)
