"""
SSRF-safe URL validation and fetching for user-supplied URLs.

Only public HTTP(S) destinations on standard web ports are allowed. DNS is
checked before every request and before every redirect hop, and redirects are
followed manually so each destination is validated.
"""
from __future__ import annotations

import ipaddress
import socket
from dataclasses import dataclass
from typing import Mapping, Optional
from urllib.parse import urljoin, urlparse

import requests
from requests.utils import get_encoding_from_headers

ALLOWED_SCHEMES = {"http", "https"}
ALLOWED_PORTS = {80, 443}
MAX_REDIRECTS = 5
MAX_RESPONSE_BYTES = 10 * 1024 * 1024


class UrlSafetyError(ValueError):
    """Raised when a user-supplied URL is unsafe or unreachable."""


def is_youtube_url(url: str) -> bool:
    """Return True only for URLs on a YouTube-owned hostname."""
    try:
        parsed = urlparse((url or "").strip())
    except ValueError:
        return False
    if parsed.scheme.lower() not in ALLOWED_SCHEMES:
        return False
    host = (parsed.hostname or "").lower().rstrip(".")
    return (
        host == "youtu.be"
        or host == "youtube.com"
        or host.endswith(".youtube.com")
        or host == "youtube-nocookie.com"
        or host.endswith(".youtube-nocookie.com")
    )


def _is_public_ip(ip: ipaddress.IPv4Address | ipaddress.IPv6Address) -> bool:
    if isinstance(ip, ipaddress.IPv6Address) and ip.ipv4_mapped is not None:
        ip = ip.ipv4_mapped
    if getattr(ip, "is_site_local", False):
        return False
    if ip.version == 4 and ip in ipaddress.ip_network("100.64.0.0/10"):
        return False
    return bool(
        ip.is_global
        and not ip.is_private
        and not ip.is_loopback
        and not ip.is_link_local
        and not ip.is_multicast
        and not ip.is_reserved
        and not ip.is_unspecified
    )


def validate_public_url(url: str) -> str:
    """Validate a URL and ensure every resolved address is public."""
    if not isinstance(url, str):
        raise UrlSafetyError("URL must be a string")
    candidate = url.strip()
    if not candidate:
        raise UrlSafetyError("URL is empty")
    if len(candidate) > 8192:
        raise UrlSafetyError("URL is too long")
    if any(ord(ch) < 32 or ord(ch) == 127 for ch in candidate):
        raise UrlSafetyError("URL contains invalid control characters")

    try:
        parsed = urlparse(candidate)
    except ValueError as exc:
        raise UrlSafetyError("Invalid URL") from exc

    scheme = parsed.scheme.lower()
    if scheme not in ALLOWED_SCHEMES:
        raise UrlSafetyError("Only http and https URLs are allowed")
    if parsed.username is not None or parsed.password is not None:
        raise UrlSafetyError("URLs with embedded credentials are not allowed")

    host = parsed.hostname
    if not host:
        raise UrlSafetyError("URL must include a hostname")
    try:
        host = host.encode("idna").decode("ascii")
    except UnicodeError as exc:
        raise UrlSafetyError("URL hostname is invalid") from exc
    host = host.lower().rstrip(".")
    if not host:
        raise UrlSafetyError("URL must include a hostname")

    try:
        port = parsed.port or (443 if scheme == "https" else 80)
    except ValueError as exc:
        raise UrlSafetyError("URL port is invalid") from exc
    if port not in ALLOWED_PORTS:
        raise UrlSafetyError("Only ports 80 and 443 are allowed for URL ingestion")

    try:
        infos = socket.getaddrinfo(host, port, type=socket.SOCK_STREAM)
    except socket.gaierror as exc:
        raise UrlSafetyError("URL hostname could not be resolved") from exc

    if not infos:
        raise UrlSafetyError("URL hostname could not be resolved")

    for info in infos:
        sockaddr = info[4]
        raw_ip = str(sockaddr[0]).split("%", 1)[0]
        try:
            ip = ipaddress.ip_address(raw_ip)
        except ValueError as exc:
            raise UrlSafetyError("URL hostname resolved to an invalid address") from exc
        if not _is_public_ip(ip):
            raise UrlSafetyError("URL resolves to a private, local, or reserved network address")

    return candidate


@dataclass(frozen=True)
class SafeFetchResponse:
    url: str
    status_code: int
    headers: Mapping[str, str]
    content: bytes

    @property
    def text(self) -> str:
        headers = dict(self.headers)
        encoding = get_encoding_from_headers(headers) or "utf-8"
        try:
            return self.content.decode(encoding, errors="replace")
        except LookupError:
            return self.content.decode("utf-8", errors="replace")


def _read_limited(resp: requests.Response, max_bytes: int) -> bytes:
    length_header = resp.headers.get("content-length")
    if length_header and length_header.isdigit() and int(length_header) > max_bytes:
        raise UrlSafetyError("Response body exceeds the maximum allowed size")

    chunks: list[bytes] = []
    total = 0
    for chunk in resp.iter_content(chunk_size=65536):
        if not chunk:
            continue
        total += len(chunk)
        if total > max_bytes:
            raise UrlSafetyError("Response body exceeds the maximum allowed size")
        chunks.append(chunk)
    return b"".join(chunks)


def fetch_public_url(
    url: str,
    *,
    headers: Optional[Mapping[str, str]] = None,
    timeout: float = 15.0,
    max_bytes: int = MAX_RESPONSE_BYTES,
    max_redirects: int = MAX_REDIRECTS,
) -> SafeFetchResponse:
    """GET a user-supplied URL with SSRF, redirect, and response-size checks."""
    current = url
    visited: set[str] = set()

    with requests.Session() as session:
        session.trust_env = False
        for _ in range(max_redirects + 1):
            current = validate_public_url(current)
            if current in visited:
                raise UrlSafetyError("Redirect loop detected")
            visited.add(current)

            resp = session.get(
                current,
                headers=headers,
                timeout=timeout,
                allow_redirects=False,
                stream=True,
            )
            try:
                if resp.status_code in (301, 302, 303, 307, 308):
                    location = resp.headers.get("location")
                    if not location:
                        raise UrlSafetyError("Redirect response is missing a Location header")
                    if len(visited) > max_redirects:
                        raise UrlSafetyError(f"Too many redirects (maximum {max_redirects})")
                    current = urljoin(current, location.strip())
                    continue

                if resp.status_code >= 400:
                    resp.raise_for_status()

                content = _read_limited(resp, max_bytes)
                return SafeFetchResponse(
                    url=current,
                    status_code=resp.status_code,
                    headers=dict(resp.headers),
                    content=content,
                )
            finally:
                resp.close()

    raise UrlSafetyError(f"Too many redirects (maximum {max_redirects})")
