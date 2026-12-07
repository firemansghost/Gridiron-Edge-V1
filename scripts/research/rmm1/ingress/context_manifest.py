"""Canonical context authentication. IDs/order come from a manifest — never from raw predictor parse."""
from dataclasses import dataclass
import hashlib
import json
from pathlib import Path

from lease import LeaseStop, require

CONTEXT_KEYS = ('season', 'gameId', 'week', 'startDate', 'homeTeam', 'awayTeam', 'neutralSite')
SYNTHETIC_FIXTURE_ID = 'SYNFIX-FITFREE-INTEGRATION-V1'
SYNTHETIC_DATASET_ID = 'fictional-fitfree-ingress-v1'
REAL_CONTEXT_MANIFEST_STATUS = 'BYTES_MISSING_RECOVERY_REQUIRED'


@dataclass(frozen=True)
class ContextManifest:
    fixture_id: str
    dataset_id: str
    expected_ids: tuple
    expected_counts: dict
    contexts: tuple
    sha256: str
    source_kind: str


def sha256_hex(body):
    return hashlib.sha256(body).hexdigest()


def _context_row(row):
    require(type(row) is dict, 'CONTEXT_ROW_INVALID')
    missing = [k for k in CONTEXT_KEYS if k not in row]
    require(not missing, 'CONTEXT_FIELDS_MISSING')
    return {k: row[k] for k in CONTEXT_KEYS}


def build_synthetic_context_manifest(rows, fixture_id=SYNTHETIC_FIXTURE_ID, dataset_id=SYNTHETIC_DATASET_ID):
    """Build authenticated synthetic context from artificial fixture context fields only."""
    require(type(rows) is list and bool(rows), 'CONTEXT_ROWS_REQUIRED')
    require(fixture_id == SYNTHETIC_FIXTURE_ID, 'SYNTHETIC_FIXTURE_IDENTITY_MISMATCH')
    require(dataset_id == SYNTHETIC_DATASET_ID, 'SYNTHETIC_DATASET_IDENTITY_MISMATCH')
    contexts = tuple(_context_row(r) for r in rows)
    ordered = tuple(sorted(contexts, key=lambda c: (c['season'], c['week'], c['startDate'], c['gameId'])))
    ids = tuple(c['gameId'] for c in ordered)
    require(len(set(ids)) == len(ids), 'CONTEXT_DUPLICATE_IDS')
    counts = {y: sum(c['season'] == y for c in ordered) for y in (2022, 2023, 2024)}
    require(all(counts[y] > 0 for y in counts), 'CONTEXT_SEASON_EMPTY')
    body = (json.dumps({
        'fixtureId': fixture_id,
        'datasetId': dataset_id,
        'expectedIds': list(ids),
        'expectedCounts': {str(k): v for k, v in counts.items()},
        'contexts': list(ordered),
    }, sort_keys=True, separators=(',', ':'), allow_nan=False) + '\n').encode()
    return ContextManifest(fixture_id, dataset_id, ids, counts, ordered, sha256_hex(body), 'SYNTHETIC_CONTEXT')


def real_context_manifest_recovery_plan():
    """Document recovery when accepted historical context diagnostic bytes are absent.

    Does not parse raw-f14 predictors. Does not invent game IDs.
    """
    return {
        'status': REAL_CONTEXT_MANIFEST_STATUS,
        'requiredPopulation': {'games': 2236, 'counts': {2022: 734, 2023: 750, 2024: 752}, 'sideRows': 4472},
        'acceptedRawSha256': '8abe972f6213f64474cf4a9eec7562c4a2a0167307fc5ce637f0cc4766910598',
        'acceptedRawBytes': 19168570,
        'recoverySteps': [
            'Locate the separately accepted context diagnostic that matched all 2236 raw contexts at raw integrity acceptance.',
            'Verify absolute path + SHA256 of that context manifest independently (context fields only).',
            'Pin expected_ids/order/counts from that manifest into the real lease before any raw open.',
            'Never derive canonical IDs by parsing raw-f14 predictor feature cells.',
        ],
        'forbidden': [
            'Inferring IDs from raw-f14.json feature payloads',
            'Rebuilding universe from archive ZIP reopen under this stage',
            'Proceeding with empty/partial ID lists',
        ],
        'repoPresence': 'NOT_PRESENT_IN_CHECKOUT',
    }


def load_real_context_manifest(path):
    """Load an external accepted context manifest. Fail closed if missing/invalid."""
    require(type(path) is str and bool(path), 'CONTEXT_MANIFEST_PATH_REQUIRED')
    p = Path(path)
    if not p.is_absolute() or not p.exists() or not p.is_file():
        plan = real_context_manifest_recovery_plan()
        raise LeaseStop('CONTEXT_MANIFEST_MISSING:' + plan['status'])
    body = p.read_bytes()
    try:
        data = json.loads(body.decode('utf-8'))
    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise LeaseStop('CONTEXT_MANIFEST_PARSE_FAILED') from exc
    require(type(data) is dict, 'CONTEXT_MANIFEST_SCHEMA_INVALID')
    require(data.get('datasetId', '').startswith('raw-f14@8abe972f'), 'REAL_CONTEXT_DATASET_INVALID')
    ids = tuple(data['expectedIds'])
    counts = {int(k): int(v) for k, v in data['expectedCounts'].items()}
    require(ids == tuple(c['gameId'] for c in data['contexts']), 'CONTEXT_ID_ORDER_MISMATCH')
    require(len(ids) == 2236 and counts == {2022: 734, 2023: 750, 2024: 752}, 'REAL_CONTEXT_POPULATION_MISMATCH')
    return ContextManifest(data.get('fixtureId', 'ACCEPTED_CONTEXT_DIAGNOSTIC'), data['datasetId'], ids, counts,
                           tuple(data['contexts']), sha256_hex(body), 'REAL_CONTEXT_MANIFEST')


def bind_rows_to_context(rows, manifest):
    """Ensure raw row context identities match the authenticated manifest exactly."""
    require(isinstance(manifest, ContextManifest), 'CONTEXT_MANIFEST_REQUIRED')
    require(type(rows) is list and len(rows) == len(manifest.expected_ids), 'ROW_COUNT_MISMATCH_CONTEXT')
    projected = tuple(_context_row(r) for r in rows)
    ordered = tuple(sorted(projected, key=lambda c: (c['season'], c['week'], c['startDate'], c['gameId'])))
    require(ordered == manifest.contexts, 'CONTEXT_MANIFEST_MISMATCH')
    require(tuple(c['gameId'] for c in ordered) == manifest.expected_ids, 'CONTEXT_ID_ORDER_MISMATCH')
    return manifest
