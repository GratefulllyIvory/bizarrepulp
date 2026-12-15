"""Extract a zip for a malware scan. Refuse path tricks, encryption, and oversized expansion."""

import os
import stat
import sys
import zipfile

MAX_FILES = 4000
MAX_BYTES = 800_000_000


def fail(message: str) -> None:
    print(message, file=sys.stderr)
    sys.exit(2)


def safe_name(name: str) -> bool:
    parts = name.replace("\\", "/").split("/")
    if name.startswith("/") or name.startswith("\\"):
        return False
    return all(part not in ("", "..") for part in parts)


def main() -> None:
    if len(sys.argv) != 3:
        fail("The scan extractor was called wrong.")
    source, dest = sys.argv[1], sys.argv[2]
    try:
        archive = zipfile.ZipFile(source)
    except zipfile.BadZipFile:
        fail("This upload is not a zip.")
    with archive:
        infos = archive.infolist()
        files = [info for info in infos if not info.is_dir()]
        if len(files) == 0:
            fail("The zip has no files to scan.")
        if len(files) > MAX_FILES:
            fail("The zip has too many files to scan.")
        declared = sum(info.file_size for info in files)
        if declared > MAX_BYTES:
            fail("The zip expands past the scan limit.")
        for info in files:
            if not safe_name(info.filename):
                fail("The zip contains an unsafe path.")
            if info.flag_bits & 0x1:
                fail("The zip is encrypted, so the files inside it cannot be scanned.")
            if stat.S_ISLNK(info.external_attr >> 16):
                fail("The zip contains a link.")
        os.makedirs(dest, exist_ok=True)
        root = os.path.realpath(dest)
        written = 0
        for info in files:
            try:
                archive.extract(info, dest)
            except RuntimeError:
                fail("The zip is encrypted, so the files inside it cannot be scanned.")
            extracted = os.path.join(dest, info.filename)
            if os.path.islink(extracted):
                fail("The zip contains a link.")
            target = os.path.realpath(extracted)
            if target != root and not target.startswith(root + os.sep):
                fail("The zip contains an unsafe path.")
            if os.path.isfile(target):
                written += os.path.getsize(target)
            if written > MAX_BYTES:
                fail("The zip expands past the scan limit.")
    print(f"files {len(files)}")


if __name__ == "__main__":
    main()
