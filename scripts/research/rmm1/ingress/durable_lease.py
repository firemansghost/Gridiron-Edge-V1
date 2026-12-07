"""Durable atomic exclusive one-shot lease across processes/restarts."""
from dataclasses import asdict
import json
import os
from pathlib import Path

from lease import FitFreeLease, LeaseSession, LeaseStop, require, validate_lease
from paths import is_reparse_or_link, require_absolute_canonical


def _atomic_write(path, payload):
    path = Path(path)
    tmp = path.with_suffix(path.suffix + '.tmp')
    data = (json.dumps(payload, sort_keys=True, separators=(',', ':'), allow_nan=False) + '\n').encode()
    fd = os.open(str(tmp), os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_TRUNC, 0o644)
    try:
        os.write(fd, data)
        os.fsync(fd)
    finally:
        os.close(fd)
    os.replace(str(tmp), str(path))


def _read_json(path):
    body = Path(path).read_bytes()
    return json.loads(body.decode('utf-8'))


class DurableLeaseSession(LeaseSession):
    """LeaseSession persisted under an exclusive lease directory."""

    def __init__(self, lease, lease_dir, clock=None):
        from lease import utc_now
        super().__init__(lease, clock=clock or utc_now)
        self.lease_dir = Path(require_absolute_canonical(str(lease_dir)))
        self.state_path = self.lease_dir / 'lease-state.json'
        self.buffer_binding = None
        self._persist('OPEN')

    def _persist(self, state, **extra):
        payload = {
            'leaseId': self.lease.lease_id,
            'state': state,
            'authorizedAttempts': self.authorized_attempts,
            'rawReadsCompleted': self.raw_reads_completed,
            'stopReason': self.stop_reason,
            'bufferBinding': self.buffer_binding,
            'events': self.events,
            **extra,
        }
        _atomic_write(self.state_path, payload)

    def stop(self, code):
        if self.state != 'STOPPED':
            self.state = 'STOPPED'
            self.stop_reason = code
        self._note('STOPPED', reason=code)
        self._persist('STOPPED')
        raise LeaseStop(code)

    def consume(self, code='CONSUMED'):
        if self.state == 'STOPPED':
            raise LeaseStop(self.stop_reason or 'LEASE_ALREADY_STOPPED')
        self.state = 'CONSUMED'
        self._note(code)
        self._persist('CONSUMED')
        return self

    def bind_buffer_to_session(self, buffer):
        require(self.state in ('OPEN', 'CONSUMED'), 'LEASE_STATE_INVALID_FOR_BUFFER_BIND')
        binding = {
            'sha256': buffer.sha256,
            'nbytes': buffer.nbytes,
            'sourceKind': buffer.source_kind,
            'absolutePath': buffer.absolute_path,
            'leaseId': buffer.lease_id,
        }
        if self.buffer_binding is not None and self.buffer_binding != binding:
            self.refuse_unauthorized('BUFFER_SESSION_BINDING_MISMATCH')
        self.buffer_binding = binding
        self._persist(self.state, bufferBound=True)
        return binding


def acquire_exclusive_durable_lease(lease, lease_dir):
    """Create an exclusive lease directory + document. Restart/replay of same dir refuses."""
    lease = validate_lease(lease)
    root = Path(str(lease_dir))
    require(type(lease_dir) is str and root.is_absolute(), 'LEASE_DIR_MUST_BE_ABSOLUTE')
    for parent in (root, *root.parents):
        if parent.exists() and is_reparse_or_link(parent):
            raise LeaseStop('LINK_JUNCTION_OR_REPARSE_REFUSED')
    try:
        os.mkdir(str(root), 0o755)
    except FileExistsError as exc:
        raise LeaseStop('LEASE_DIR_ALREADY_EXISTS_REPLAY_REFUSED') from exc
    doc_path = root / 'lease.json'
    fd = os.open(str(doc_path), os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_TRUNC, 0o644)
    try:
        body = (json.dumps(asdict(lease), sort_keys=True, separators=(',', ':'), default=lambda x: list(x) if isinstance(x, tuple) else x) + '\n').encode()
        os.write(fd, body)
        os.fsync(fd)
    finally:
        os.close(fd)
    return DurableLeaseSession(lease, str(root.resolve()))


def reopen_refuses(lease_dir):
    """Any attempt to reopen an existing durable lease directory is a hard refuse."""
    root = Path(str(lease_dir))
    require(root.is_absolute(), 'LEASE_DIR_MUST_BE_ABSOLUTE')
    if root.exists():
        raise LeaseStop('LEASE_RESTART_OR_REPLAY_REFUSED')
    raise LeaseStop('LEASE_DIR_MISSING')
