import time
from collections import defaultdict, deque
from threading import Lock
from fastapi import HTTPException, Request, status
from app.core.config import get_settings

try:
    import redis  # type: ignore
except ImportError:  # pragma: no cover
    redis = None


class SlidingWindowLimiter:
    """Rate limiter supporting Redis in production and thread-safe in-memory fallback in dev."""

    def __init__(self) -> None:
        self._lock = Lock()
        self._buckets: dict[str, deque[float]] = defaultdict(deque)
        self._cooldowns: dict[str, float] = {}
        self._redis_client = None
        settings = get_settings()
        if settings.redis_url and redis is not None:
            try:
                client = redis.from_url(settings.redis_url, socket_connect_timeout=1)
                client.ping()
                self._redis_client = client
            except Exception:
                self._redis_client = None

    def get_cooldown_remaining(self, key: str) -> int:
        now = time.time()
        if self._redis_client is not None:
            try:
                ttl = int(self._redis_client.ttl(f"cd:{key}"))
                return max(0, ttl)
            except Exception:
                pass
        with self._lock:
            until = self._cooldowns.get(key, 0.0)
            if until <= now:
                self._cooldowns.pop(key, None)
                return 0
            return max(1, int(until - now + 0.999))

    def start_cooldown(self, key: str, cooldown_seconds: int) -> None:
        now = time.time()
        if self._redis_client is not None:
            try:
                self._redis_client.setex(f"cd:{key}", cooldown_seconds, "1")
                return
            except Exception:
                pass
        with self._lock:
            self._cooldowns[key] = now + cooldown_seconds

    def check(self, key: str, limit: int, window_seconds: int) -> None:
        now = time.time()
        if self._redis_client is not None:
            try:
                pipe = self._redis_client.pipeline()
                redis_key = f"rl:{key}"
                pipe.zremrangebyscore(redis_key, 0, now - window_seconds)
                pipe.zadd(redis_key, {f"{now}:{time.monotonic_ns()}": now})
                pipe.zcard(redis_key)
                pipe.expire(redis_key, window_seconds)
                _, _, count, _ = pipe.execute()
                if int(count) > limit:
                    raise HTTPException(
                        status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                        detail="Too many requests. Please slow down and try again shortly.",
                    )
                return
            except HTTPException:
                raise
            except Exception:
                # Fall back to local limiter if Redis transiently drops
                pass

        with self._lock:
            bucket = self._buckets[key]
            cutoff = now - window_seconds
            while bucket and bucket[0] < cutoff:
                bucket.popleft()
            if len(bucket) >= limit:
                raise HTTPException(
                    status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                    detail="Too many requests. Please slow down and try again shortly.",
                )
            bucket.append(now)

    def reset(self) -> None:
        with self._lock:
            self._buckets.clear()
            self._cooldowns.clear()


rate_limiter = SlidingWindowLimiter()


def get_client_ip(request: Request) -> str:
    forwarded = request.headers.get("x-forwarded-for", "").strip()
    if forwarded:
        first_hop = forwarded.split(",", 1)[0].strip()
        if first_hop:
            return first_hop
    return request.client.host if request.client else "unknown"


def enforce_rate_limit(scope: str, limit: int = 15, window_seconds: int = 60):
    def _dependency(request: Request) -> None:
        client_ip = get_client_ip(request)
        rate_limiter.check(f"{scope}:{client_ip}", limit=limit, window_seconds=window_seconds)

    return _dependency
