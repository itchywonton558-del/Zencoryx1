#!/usr/bin/env python3
"""Safely check tracked files for parseable PEM private keys.

Never prints key material. Requires git and openssl. This detects only PEM
blocks in the current index; it does not establish that credentials are safe
outside the repository or in deployment settings.
"""
from pathlib import Path
import re
import subprocess
import sys

PATTERN = re.compile(
    rb"-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----.*?"
    rb"-----END (?:RSA |EC |OPENSSH )?PRIVATE KEY-----",
    re.DOTALL,
)


def main() -> int:
    try:
        names = subprocess.check_output(["git", "ls-files", "-z"]).decode().split("\0")
    except (OSError, subprocess.CalledProcessError):
        print("FAIL: run from a Git checkout with git available")
        return 2

    checked = 0
    valid = []
    unreadable = []
    for name in filter(None, names):
        try:
            content = Path(name).read_bytes()
        except OSError:
            unreadable.append(name)
            continue
        for block in PATTERN.findall(content):
            checked += 1
            result = subprocess.run(
                ["openssl", "pkey", "-noout", "-inform", "PEM"],
                input=block,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                check=False,
            )
            if result.returncode == 0:
                valid.append(name)

    print(f"Tracked files inspected: {len(names) - 1}")
    print(f"PEM-looking blocks parsed: {checked}")
    print(f"Parseable private-key blocks: {len(valid)}")
    if unreadable:
        print(f"Unreadable tracked paths: {len(unreadable)}")
        for name in unreadable:
            print(f"UNREADABLE: {name}")
    if valid:
        for name in sorted(set(valid)):
            print(f"REVIEW REQUIRED: parseable private-key material in {name}")
        return 1
    print("PASS: no parseable PEM private key detected in tracked files")
    print("LIMIT: deployment settings, untracked files, alternate encodings, and prior Git history are not covered")
    return 0


if __name__ == "__main__":
    sys.exit(main())
