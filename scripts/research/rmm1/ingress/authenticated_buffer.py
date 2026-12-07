"""Authenticated byte buffer: one open, verify+consume the same bytes (no reopen race)."""
from dataclasses import dataclass
import hashlib
import json
from pathlib import Path

from lease import LeaseSession, LeaseStop, require


@dataclass(frozen=True)
class AuthenticatedBuffer:
    """Immutable verified payload. Downstream parse must use `.body` only."""
    body: bytes
    sha256: str
    nbytes: int
    source_kind: str
    absolute_path: str | None
    lease_id: str


def sha256_hex(body):
    return hashlib.sha256(body).hexdigest()


def _reject(session, code):
    try:
        session.refuse_unauthorized(code)
    except LeaseStop:
        raise


def bind_memory_bytes(session, body, source_kind='SYNTHETIC_MEMORY'):
    """Authenticate an already-held byte string and consume the single raw-read slot."""
    require(isinstance(session, LeaseSession), 'LEASE_SESSION_REQUIRED')
    require(type(body) is bytes and bool(body), 'EMPTY_BUFFER_REFUSED')
    try:
        session.authorize_raw_read_attempt()
        digest = sha256_hex(body)
        if len(body) != session.lease.expected_bytes:
            _reject(session, 'BUFFER_SIZE_MISMATCH')
        if digest != session.lease.expected_sha256:
            _reject(session, 'BUFFER_HASH_MISMATCH')
        buffer = AuthenticatedBuffer(body, digest, len(body), source_kind, None, session.lease.lease_id)
        session.mark_raw_read_completed()
        return buffer
    except LeaseStop:
        raise
    except Exception as exc:
        _reject(session, 'BUFFER_BIND_FAILED:' + type(exc).__name__)


def bind_path_once(session, path):
    """Single authorized filesystem raw-read: hash and retain the same open buffer.

    No hash-then-reopen: bytes are read once into memory, verified, and returned.
    Any mismatch/unauthorized condition stops the lease; no auto retry.
    """
    require(isinstance(session, LeaseSession), 'LEASE_SESSION_REQUIRED')
    if type(path) is not str or not path:
        _reject(session, 'PATH_REQUIRED')
    lease_path = session.lease.raw_absolute_path
    if lease_path is None or path != lease_path:
        _reject(session, 'PATH_NOT_BOUND_BY_LEASE')
    target = Path(path)
    try:
        session.authorize_raw_read_attempt()
        for parent in (target, *target.parents):
            if parent.exists() and (parent.is_symlink() or parent.is_junction()):
                _reject(session, 'LINK_OR_JUNCTION_REFUSED')
        if not target.exists() or not target.is_file() or target.is_symlink():
            _reject(session, 'RAW_PATH_NOT_REGULAR_FILE')
        # One descriptor: read all bytes once; verify that buffer; never reopen.
        with open(target, 'rb') as handle:
            body = handle.read(session.lease.expected_bytes + 1)
        if len(body) != session.lease.expected_bytes:
            _reject(session, 'BUFFER_SIZE_MISMATCH')
        digest = sha256_hex(body)
        if digest != session.lease.expected_sha256:
            _reject(session, 'BUFFER_HASH_MISMATCH')
        buffer = AuthenticatedBuffer(body, digest, len(body), 'PATH_ONCE', str(target.resolve()), session.lease.lease_id)
        session.mark_raw_read_completed()
        return buffer
    except LeaseStop:
        raise
    except OSError:
        _reject(session, 'RAW_PATH_OS_ERROR')
    except Exception as exc:
        _reject(session, 'BUFFER_BIND_FAILED:' + type(exc).__name__)


def parse_json_array(buffer):
    """Parse JSON from the authenticated buffer only (no second filesystem open)."""
    require(isinstance(buffer, AuthenticatedBuffer), 'AUTHENTICATED_BUFFER_REQUIRED')
    require(sha256_hex(buffer.body) == buffer.sha256 and len(buffer.body) == buffer.nbytes, 'BUFFER_TAMPERED')
    try:
        payload = json.loads(buffer.body.decode('utf-8'))
    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise LeaseStop('JSON_PARSE_FAILED') from exc
    require(type(payload) is list, 'RAW_JSON_ARRAY_REQUIRED')
    return payload
