import io
from fastapi import APIRouter, HTTPException, Query, status
from fastapi.responses import StreamingResponse
from app.services.client_packager import CLEAN_FILENAME_MAP, PlatformName, build_client_zip_bytes

router = APIRouter(prefix="/downloads", tags=["downloads"])


def _stream_zip(payload: bytes, filename: str) -> StreamingResponse:
    return StreamingResponse(
        io.BytesIO(payload),
        media_type="application/zip",
        headers={
            "Content-Disposition": f'attachment; filename="{filename}"',
            "Cache-Control": "no-store",
        },
    )


def _package_or_500(platform: PlatformName) -> tuple[bytes, str]:
    try:
        return build_client_zip_bytes(platform)
    except FileNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=str(exc),
        ) from exc


@router.get("/client")
def download_desktop_client(
    platform: PlatformName = Query(default="all"),
) -> StreamingResponse:
    """Packages SILENT VPN client bundles dynamically for Windows, macOS, Linux, Android, or All."""
    payload, filename = _package_or_500(platform)
    return _stream_zip(payload, filename)


@router.get("/silent-vpn-{os_slug}.zip")
def download_desktop_client_clean_url(os_slug: str) -> StreamingResponse:
    """Clean human-readable download route (e.g. /downloads/silent-vpn-windows.zip, /downloads/silent-vpn-mac.zip)."""
    platform = CLEAN_FILENAME_MAP.get(os_slug.lower())
    if platform is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Unsupported SILENT VPN download package.",
        )
    payload, filename = _package_or_500(platform)
    return _stream_zip(payload, filename)
