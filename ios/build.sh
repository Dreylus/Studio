#!/bin/bash
# Builds the iOS app on Linux (needs clang + lld 18). Output: build/CreatorHub.ipa (unsigned; sign with Sideloadly).
set -eo pipefail
cd "$(dirname "$0")"
python3 build.py "$@"
