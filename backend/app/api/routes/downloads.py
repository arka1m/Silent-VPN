import hashlib
import io
from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session
from app.core.database import get_db
from app.core.rate_limit import rate_limiter
from app.models.entities import DownloadEvent
from app.schemas.api import DownloadTrackRequest
from app.services.client_packager import CLEAN_FILENAME_MAP, PlatformName, build_client_zip_bytes

router = APIRouter(prefix="/downloads", tags=["downloads"])


def _record_download_event(db: Session, *, platform: str, source: str, request: Request) -> None:
    client_ip = request.client.host if request.client else ""
    ip_hash = hashlib.sha256(client_ip.encode("utf-8")).hexdigest()[:32] if client_ip else ""
    ua = (request.headers.get("user-agent") or "")[:250]
    db.add(
        DownloadEvent(
            platform=platform,
            source=source,
            client_ip_hash=ip_hash,
            user_agent=ua,
        )
    )
    db.commit()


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


@router.post("/track")
def track_client_download(
    payload: DownloadTrackRequest,
    request: Request,
    db: Session = Depends(get_db),
) -> dict[str, str]:
    """Records a client download click from the website or GitHub Pages frontend."""
    client_ip = request.client.host if request.client else "unknown"
    rate_limiter.check(f"dl-track:{client_ip}", limit=60, window_seconds=60)
    _record_download_event(db, platform=payload.platform, source="web", request=request)
    return {"status": "recorded"}


@router.get("/client")
def download_desktop_client(
    request: Request,
    platform: PlatformName = Query(default="all"),
    db: Session = Depends(get_db),
) -> StreamingResponse:
    """Packages SILENT VPN client bundles dynamically and logs the download count for Admins."""
    payload, filename = _package_or_500(platform)
    _record_download_event(db, platform=platform, source="api", request=request)
    return _stream_zip(payload, filename)


@router.get("/silent-vpn-{os_slug}.zip")
def download_desktop_client_clean_url(
    os_slug: str,
    request: Request,
    db: Session = Depends(get_db),
) -> StreamingResponse:
    """Clean human-readable download route (e.g. /downloads/silent-vpn-windows.zip)."""
    platform = CLEAN_FILENAME_MAP.get(os_slug.lower())
    if platform is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Unsupported SILENT VPN download package.",
        )
    payload, filename = _package_or_500(platform)
    _record_download_event(db, platform=platform, source="api", request=request)
    return _stream_zip(payload, filename)
