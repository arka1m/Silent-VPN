"""Generates clean static ZIP bundles in frontend/public/downloads/ using pure Python stdlib."""

import importlib.util
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
PACKAGER_PATH = ROOT_DIR / "backend" / "app" / "services" / "client_packager.py"

_spec = importlib.util.spec_from_file_location("client_packager", PACKAGER_PATH)
assert _spec is not None and _spec.loader is not None
_packager = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(_packager)

TARGETS = [
    ("windows", "silent-vpn-windows.zip"),
    ("macos", "silent-vpn-mac.zip"),
    ("linux", "silent-vpn-linux.zip"),
    ("android", "silent-vpn-android.zip"),
    ("all", "silent-vpn-all.zip"),
]


def main() -> None:
    out_dir = ROOT_DIR / "frontend" / "public" / "downloads"
    out_dir.mkdir(parents=True, exist_ok=True)
    desktop_dir = ROOT_DIR / "desktop"

    for platform, out_name in TARGETS:
        payload, _ = _packager.build_client_zip_bytes(platform, desktop_dir=desktop_dir)
        target = out_dir / out_name
        target.write_bytes(payload)
        print(f"Built {target.relative_to(ROOT_DIR)} ({len(payload)} bytes)")


if __name__ == "__main__":
    main()
