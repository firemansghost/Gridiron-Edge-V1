"""Authenticated byte buffer: one open, verify+consume the same bytes (no reopen race)."""
from dataclasses import dataclass
import hashlib
import json

from lease import LeaseSession, LeaseStop, require
from paths import refuse_non_regular_file, require_absolute_canonical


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
    session.refuse_unauthorized(code)


def _refuse_real_mode_entry(session, entry):
    """Fail-closed at bind/open/parse entry points for unauthorized real mode."""
    if session.lease.mode == 'REAL_RAW_F14_PROPOSED':
        _reject(session, 'REAL_MODE_' + entry + '_REFUSED_UNTIL_COORDINATOR_ACCEPT')
    if session.lease.real_execution_authorized is True:
        _reject(session, 'REAL_EXECUTION_FLAG_REFUSED_IN_PACKAGE')


def bind_memory_bytes(session, body, source_kind='SYNTHETIC_MEMORY'):
    """Authenticate an already-held byte string and consume the single raw-read slot."""
    require(isinstance(session, LeaseSession), 'LEASE_SESSION_REQUIRED')
    _refuse_real_mode_entry(session, 'MEMORY_BIND')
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
        if hasattr(session, 'bind_buffer_to_session'):
            session.bind_buffer_to_session(buffer)
        return buffer
    except LeaseStop:
        raise
    except Exception as exc:
        _reject(session, 'BUFFER_BIND_FAILED:' + type(exc).__name__)


def bind_path_once(session, path):
    """Single authorized filesystem raw-read: hash and retain the same open buffer.

    No hash-then-reopen: bytes are read once into memory, verified, and returned.
    Real mode is refused at this entry until separate coordinator ACCEPT.
    """
    require(isinstance(session, LeaseSession), 'LEASE_SESSION_REQUIRED')
    _refuse_real_mode_entry(session, 'PATH_BIND')
    if type(path) is not str or not path:
        _reject(session, 'PATH_REQUIRED')
    try:
        canonical = require_absolute_canonical(path)
    except LeaseStop:
        _reject(session, 'PATH_NOT_ABSOLUTE_CANONICAL')
    lease_path = session.lease.raw_absolute_path
    if lease_path is None:
        _reject(session, 'PATH_NOT_BOUND_BY_LEASE')
    try:
        lease_canonical = require_absolute_canonical(lease_path)
    except LeaseStop:
        _reject(session, 'LEASE_PATH_NOT_ABSOLUTE_CANONICAL')
    if str(canonical) != str(lease_canonical):
        _reject(session, 'PATH_NOT_BOUND_BY_LEASE')
    try:
        session.authorize_raw_read_attempt()
        target = refuse_non_regular_file(str(canonical))
        with open(target, 'rb') as handle:
            body = handle.read(session.lease.expected_bytes + 1)
        if len(body) != session.lease.expected_bytes:
            _reject(session, 'BUFFER_SIZE_MISMATCH')
        digest = sha256_hex(body)
        if digest != session.lease.expected_sha256:
            _reject(session, 'BUFFER_HASH_MISMATCH')
        buffer = AuthenticatedBuffer(body, digest, len(body), 'PATH_ONCE', str(target), session.lease.lease_id)
        session.mark_raw_read_completed()
        if hasattr(session, 'bind_buffer_to_session'):
            session.bind_buffer_to_session(buffer)
        return buffer
    except LeaseStop:
        raise
    except OSError:
        _reject(session, 'RAW_PATH_OS_ERROR')
    except Exception as exc:
        _reject(session, 'BUFFER_BIND_FAILED:' + type(exc).__name__)


def parse_json_array(session, buffer):
    """Parse JSON from the authenticated buffer only (no second filesystem open)."""
    require(isinstance(session, LeaseSession), 'LEASE_SESSION_REQUIRED')
    _refuse_real_mode_entry(session, 'PARSE')
    require(isinstance(buffer, AuthenticatedBuffer), 'AUTHENTICATED_BUFFER_REQUIRED')
    require(sha256_hex(buffer.body) == buffer.sha256 and len(buffer.body) == buffer.nbytes, 'BUFFER_TAMPERED')
    if hasattr(session, 'buffer_binding') and session.buffer_binding is not None:
        require(session.buffer_binding['sha256'] == buffer.sha256, 'BUFFER_SESSION_BINDING_MISMATCH')
    try:
        payload = json.loads(buffer.body.decode('utf-8'))
    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
        _reject(session, 'JSON_PARSE_FAILED')
        raise LeaseStop('JSON_PARSE_FAILED') from exc
    require(type(payload) is list, 'RAW_JSON_ARRAY_REQUIRED')
    return payload
