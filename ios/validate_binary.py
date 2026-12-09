"""Check the iPhone executable layout before it is packaged for sideloading.

These checks enforce the layout produced by the known-working Clang/LLD build;
they do not replace a launch test on a physical device.
"""
from pathlib import Path
import struct
import sys


def validate_binary(data):
    if len(data) < 32:
        raise ValueError("Truncated Mach-O header")
    magic, cpu, _, filetype, count, commands_size, _, _ = struct.unpack_from("<8I", data)
    if (magic, cpu, filetype) != (0xFEEDFACF, 0x100000C, 2):
        raise ValueError("Expected an arm64 iPhone executable")
    commands_end = 32 + commands_size
    if commands_end > len(data):
        raise ValueError("Truncated load commands")
    offset = 32
    platform = None
    entry = None
    text = None
    dylibs = []
    for _ in range(count):
        if offset + 8 > commands_end:
            raise ValueError("Missing load command")
        command, size = struct.unpack_from("<II", data, offset)
        if size < 8 or size % 8 or offset + size > commands_end:
            raise ValueError("Invalid load-command size")
        if command == 0x19:  # LC_SEGMENT_64
            name = data[offset + 8:offset + 24].split(b"\0")[0].decode()
            vmaddr, vmsize, fileoff, filesize = struct.unpack_from("<4Q", data, offset + 24)
            if fileoff + filesize > len(data) or filesize > vmsize:
                raise ValueError(f"Invalid {name} segment bounds")
            if name != "__LINKEDIT" and any(n % 0x4000 for n in (vmaddr, vmsize, fileoff)):
                raise ValueError(f"{name} must use the known-working 16 KiB page layout")
            if name == "__TEXT":
                text = (fileoff, filesize)
        elif command == 0x32:  # LC_BUILD_VERSION
            platform = struct.unpack_from("<I", data, offset + 8)[0]
        elif command == 0x80000028:  # LC_MAIN
            entry, stack = struct.unpack_from("<2Q", data, offset + 8)
            if stack != 0:
                raise ValueError("Use the system-default main-thread stack, as in the previous working build")
        elif command == 0xC:  # LC_LOAD_DYLIB
            name_offset = struct.unpack_from("<I", data, offset + 8)[0]
            dylibs.append(data[offset + name_offset:offset + size].split(b"\0")[0].decode())
        offset += size
    if offset != commands_end or platform != 2:
        raise ValueError("Expected complete iOS device load commands")
    if not text or entry is None or not text[0] <= entry < sum(text):
        raise ValueError("Entry point must be inside the executable text segment")
    if len(dylibs) != len(set(dylibs)):
        raise ValueError("Duplicate dynamic-library load commands")
    for framework in ("UIKit", "WebKit", "LocalAuthentication"):
        if not any(f"/{framework}.framework/" in name for name in dylibs):
            raise ValueError(f"Missing {framework} framework")


if __name__ == "__main__":
    validate_binary(Path(sys.argv[1]).read_bytes())
    print("iOS executable layout checks passed")
