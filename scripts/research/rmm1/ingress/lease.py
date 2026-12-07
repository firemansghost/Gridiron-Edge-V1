"""Single-use fit-free ingress lease. No auto-retry; fail/block consumes or stops."""
from dataclasses import dataclass
from datetime import datetime, timezone
import re

LEASE_ID_RE = re.compile(r'^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$')
MODES = ('SYNTHETIC_QUALIFICATION', 'REAL_RAW_F14_PROPOSED')
STATES = ('OPEN', 'CONSUMED', 'STOPPED')


class LeaseStop(ValueError):
    pass


def require(ok, code):
    if not ok:
        raise LeaseStop(code)


def utc_now():
    return datetime.now(timezone.utc)


def parse_utc(value):
    require(type(value) is str and value.endswith('Z'), 'LEASE_EXPIRY_UTC_REQUIRED')
    try:
        stamp = datetime.fromisoformat(value[:-1] + '+00:00')
    except ValueError as exc:
        raise LeaseStop('LEASE_EXPIRY_INVALID') from exc
    require(stamp.tzinfo is not None and stamp.utcoffset() is not None, 'LEASE_EXPIRY_UTC_REQUIRED')
    return stamp


def _check_lease_fields(lease):
    require(type(lease.lease_id) is str and LEASE_ID_RE.fullmatch(lease.lease_id), 'LEASE_ID_INVALID')
    require(lease.mode in MODES, 'LEASE_MODE_INVALID')
    parse_utc(lease.expires_at_utc)
    require(type(lease.dataset_id) is str and bool(lease.dataset_id.strip()) and lease.dataset_id == lease.dataset_id.strip(), 'DATASET_ID_INVALID')
    require(type(lease.expected_bytes) is int and lease.expected_bytes > 0, 'LEASE_BYTES_INVALID')
    require(type(lease.expected_sha256) is str and len(lease.expected_sha256) == 64 and set(lease.expected_sha256) <= set('0123456789abcdef'), 'LEASE_SHA_INVALID')
    require(type(lease.output_root) is str and bool(lease.output_root), 'OUTPUT_ROOT_REQUIRED')
    require(type(lease.kernel_sha256) is str and len(lease.kernel_sha256) == 64, 'KERNEL_PIN_INVALID')
    require(type(lease.freeze_source_sha256) is str and len(lease.freeze_source_sha256) == 64, 'FREEZE_SOURCE_PIN_INVALID')
    require(type(lease.freeze_adoption_sha256) is str and len(lease.freeze_adoption_sha256) == 64, 'FREEZE_ADOPTION_PIN_INVALID')
    require(lease.accepted_raw_sha256 == '8abe972f6213f64474cf4a9eec7562c4a2a0167307fc5ce637f0cc4766910598', 'ACCEPTED_RAW_PIN_INVALID')
    require(lease.accepted_raw_bytes == 19168570, 'ACCEPTED_RAW_BYTES_INVALID')
    require(lease.max_authorized_raw_reads == 1, 'MAX_RAW_READS_MUST_BE_ONE')
    require(lease.model_fit_allowed is False, 'MODEL_FIT_FORBIDDEN')
    require(lease.historical_target_read_allowed is False, 'TARGET_READ_FORBIDDEN')
    require(lease.sealed_2025_read is False, 'SEALED_2025_FORBIDDEN')
    require(lease.network_allowed is False, 'NETWORK_FORBIDDEN')
    require(lease.archive_reopen_allowed is False, 'ARCHIVE_REOPEN_FORBIDDEN')
    require(type(lease.expected_ids) is tuple and all(type(x) is int and x > 0 for x in lease.expected_ids), 'EXPECTED_IDS_INVALID')
    require(len(set(lease.expected_ids)) == len(lease.expected_ids), 'EXPECTED_IDS_DUPLICATE')
    require(type(lease.expected_counts) is dict and set(lease.expected_counts) == {2022, 2023, 2024}, 'EXPECTED_COUNTS_INVALID')
    require(all(type(v) is int and v > 0 for v in lease.expected_counts.values()), 'EXPECTED_COUNTS_INVALID')
    require(sum(lease.expected_counts.values()) == len(lease.expected_ids), 'EXPECTED_COUNT_SUM_MISMATCH')
    if lease.mode == 'SYNTHETIC_QUALIFICATION':
        require(lease.real_execution_authorized is False, 'SYNTHETIC_CANNOT_AUTHORIZE_REAL')
        require(lease.raw_absolute_path is None or type(lease.raw_absolute_path) is str, 'SYNTHETIC_PATH_SHAPE_INVALID')
        require(not lease.dataset_id.startswith('raw-f14@'), 'SYNTHETIC_MUST_NOT_CLAIM_RAW_IDENTITY')
    else:
        require(lease.mode == 'REAL_RAW_F14_PROPOSED', 'LEASE_MODE_INVALID')
        require(type(lease.raw_absolute_path) is str and bool(lease.raw_absolute_path), 'REAL_PATH_REQUIRED')
        require(lease.expected_sha256 == lease.accepted_raw_sha256, 'REAL_SHA_MUST_MATCH_ACCEPTED')
        require(lease.expected_bytes == lease.accepted_raw_bytes, 'REAL_BYTES_MUST_MATCH_ACCEPTED')
        require(lease.expected_counts == {2022: 734, 2023: 750, 2024: 752}, 'REAL_POPULATION_COUNTS_REQUIRED')
        require(len(lease.expected_ids) == 2236, 'REAL_POPULATION_SIZE_REQUIRED')
        require(lease.dataset_id.startswith('raw-f14@8abe972f'), 'REAL_DATASET_IDENTITY_REQUIRED')
        # This package never flips the flag; a separate coordinator ACCEPT must issue a new lease.
        require(lease.real_execution_authorized is False, 'REAL_EXECUTION_NOT_AUTHORIZED_IN_THIS_PACKAGE')


@dataclass(frozen=True)
class FitFreeLease:
    """Exact one-shot binding. Real mode remains unauthorized in this package."""
    lease_id: str
    mode: str
    expires_at_utc: str
    dataset_id: str
    expected_bytes: int
    expected_sha256: str
    raw_absolute_path: str | None
    output_root: str
    kernel_sha256: str
    freeze_source_sha256: str
    freeze_adoption_sha256: str
    accepted_raw_sha256: str
    accepted_raw_bytes: int
    expected_ids: tuple
    expected_counts: dict
    max_authorized_raw_reads: int
    model_fit_allowed: bool
    historical_target_read_allowed: bool
    sealed_2025_read: bool
    real_execution_authorized: bool
    network_allowed: bool
    archive_reopen_allowed: bool

    def __post_init__(self):
        _check_lease_fields(self)


def validate_lease(lease):
    require(isinstance(lease, FitFreeLease), 'LEASE_TYPE_INVALID')
    _check_lease_fields(lease)
    return lease


class LeaseSession:
    """Mutable single-use session around an immutable lease document."""

    def __init__(self, lease, clock=utc_now):
        self.lease = validate_lease(lease)
        self._clock = clock
        self.state = 'OPEN'
        self.authorized_attempts = 0
        self.raw_reads_completed = 0
        self.stop_reason = None
        self.events = []

    def _note(self, code, **extra):
        self.events.append({'code': code, 'state': self.state, **extra})

    def stop(self, code):
        if self.state != 'STOPPED':
            self.state = 'STOPPED'
            self.stop_reason = code
        self._note('STOPPED', reason=code)
        raise LeaseStop(code)

    def consume(self, code='CONSUMED'):
        if self.state == 'STOPPED':
            raise LeaseStop(self.stop_reason or 'LEASE_ALREADY_STOPPED')
        self.state = 'CONSUMED'
        self._note(code)
        return self

    def ensure_open(self):
        if self.state == 'STOPPED':
            raise LeaseStop(self.stop_reason or 'LEASE_ALREADY_STOPPED')
        if self.state == 'CONSUMED':
            raise LeaseStop('LEASE_ALREADY_CONSUMED')
        require(self.state == 'OPEN', 'LEASE_STATE_INVALID')
        if self._clock() >= parse_utc(self.lease.expires_at_utc):
            self.stop('LEASE_EXPIRED')

    def authorize_raw_read_attempt(self):
        """Bound to exactly one attempt. Unauthorized or excess attempt stops the lease."""
        self.ensure_open()
        if self.authorized_attempts >= self.lease.max_authorized_raw_reads:
            self.stop('RAW_READ_ATTEMPT_EXCEEDED')
        self.authorized_attempts += 1
        self._note('RAW_READ_ATTEMPT_AUTHORIZED', attempt=self.authorized_attempts)
        return self.authorized_attempts

    def mark_raw_read_completed(self):
        require(self.state == 'OPEN', 'LEASE_NOT_OPEN_FOR_COMPLETION')
        require(self.authorized_attempts == 1, 'RAW_READ_COMPLETION_WITHOUT_AUTHORIZATION')
        self.raw_reads_completed += 1
        self.consume('RAW_READ_CONSUMED')

    def refuse_unauthorized(self, code):
        """Any unauthorized/fail/block path permanently stops the lease (no retry)."""
        self.stop(code)
