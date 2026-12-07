"""Generates clean static ZIP bundles in frontend/public/downloads/ for GitHub Pages and direct hosting."""

import sys
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT_DIR / "backend"))

from app.api.routes.downloads import build_client_zip_bytes  # noqa: E402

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
        payload, _ = build_client_zip_bytes(platform, desktop_dir=desktop_dir)  # type: ignore[arg-type]
        target = out_dir / out_name
        target.write_bytes(payload)
        print(f"Built {target.relative_to(ROOT_DIR)} ({len(payload)} bytes)")


if __name__ == "__main__":
    main()
