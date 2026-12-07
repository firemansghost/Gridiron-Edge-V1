"""Authenticated fit-free ingress. Invokes unchanged fold_kernel; no fits/targets/2025."""
from dataclasses import asdict
from datetime import datetime, timedelta, timezone
import hashlib
import json
from pathlib import Path

from authenticated_buffer import AuthenticatedBuffer, bind_memory_bytes, bind_path_once, parse_json_array, sha256_hex
from lease import FitFreeLease, LeaseSession, LeaseStop, require, validate_lease

KERNEL_SHA = 'b5ffa929d5d2b7aecd9516119ba43984044431dbf6acefe2b9b23789fb81826a'
FREEZE_SOURCE_SHA = '850a7371f1bb202d08fedaaa66569fd436c7dcee54b5726af600f6a0f559d7a0'
FREEZE_ADOPTION_SHA = '4167ce0faa5afccfad32cde63a31f3b82e23acca263f03363cd2b2d564dc7a4e'
ACCEPTED_RAW_SHA = '8abe972f6213f64474cf4a9eec7562c4a2a0167307fc5ce637f0cc4766910598'
ACCEPTED_RAW_BYTES = 19168570
REAL_COUNTS = {2022: 734, 2023: 750, 2024: 752}
MATRIX_WIDTHS = {'F14': 141, 'F10': 101, 'B2': 11}


class IngressStop(ValueError):
    pass


def fail(ok, code):
    if not ok:
        raise IngressStop(code)


def serialized(value):
    return (json.dumps(value, sort_keys=True, separators=(',', ':'), allow_nan=False,
                       default=lambda x: sorted(x) if isinstance(x, frozenset) else asdict(x) if hasattr(x, '__dataclass_fields__') else str(x)) + '\n').encode()


def exclusive_output_root(path):
    root = Path(path)
    fail(type(path) is str and bool(path), 'OUTPUT_ROOT_REQUIRED')
    for parent in (root, *root.parents):
        if parent.exists():
            fail(not parent.is_symlink() and not parent.is_junction(), 'OUTPUT_LINK_OR_JUNCTION_REFUSED')
    fail(not root.exists(), 'OUTPUT_ROOT_MUST_BE_ABSENT')
    root.mkdir(parents=True, exist_ok=False)
    fail(root.resolve() == root.absolute(), 'OUTPUT_SCOPE_REFUSED')
    return root.resolve()


def refuse_historical_on_synthetic(session, rows):
    """SYN-only gate: historical-looking identities/payload markers are refused."""
    if session.lease.mode != 'SYNTHETIC_QUALIFICATION':
        return
    fail(not session.lease.dataset_id.startswith('raw-f14@'), 'SYNTHETIC_DATASET_CLAIMS_RAW')
    markers = ('SYN-', 'SYNTEAM-', 'synthetic://', 'FICTIONAL', 'fictional')
    text = json.dumps(rows, sort_keys=True, default=str)
    # Synthetic payload must carry fictional markers; absence implies historical offer.
    if not any(m in text for m in markers):
        session.refuse_unauthorized('HISTORICAL_PAYLOAD_OFFERED_TO_SYNTHETIC')
    for row in rows:
        gid = row.get('gameId')
        # Accepted real raw uses large CFBD-style integer IDs; synthetic factory uses small ints.
        # Still refuse explicit raw identity strings if present in sources.
        for side in ('home', 'away'):
            features = row.get(side, {}).get('features', {})
            for cell in features.values():
                for src in cell.get('sources', []):
                    if type(src) is str and ('historical' in src.lower() or src.startswith('development_frames:')):
                        session.refuse_unauthorized('HISTORICAL_SOURCE_REF_IN_SYNTHETIC')


def project_and_run(kernel, session, buffer):
    """Immutable projection via unchanged kernel ingest + prepare_experiment."""
    fail(isinstance(buffer, AuthenticatedBuffer), 'AUTHENTICATED_BUFFER_REQUIRED')
    fail(sha256_hex(buffer.body) == buffer.sha256, 'BUFFER_TAMPERED')
    rows = parse_json_array(buffer)
    refuse_historical_on_synthetic(session, rows)
    lease = session.lease
    fail(buffer.sha256 == lease.expected_sha256 and buffer.nbytes == lease.expected_bytes, 'BUFFER_LEASE_MISMATCH')
    frames = kernel.ingest(rows, lease.dataset_id, lease.expected_ids, lease.expected_counts)
    # Immutable: kernel returns frozen dataclasses / tuples; retain as-is.
    result = kernel.prepare_experiment(frames)
    fail(result['targetsRead'] is False and result['estimatorFits'] == 0, 'FIT_OR_TARGET_LEAK')
    fail(all(item['predictionStatus'] == 'NOT_RUN' and item['targetStatus'] == 'NOT_READ' for item in result['ledger']), 'PREDICTION_OR_TARGET_STATUS_INVALID')
    return frames, result, rows


def matrix_digests(kernel, result):
    digests = []
    for name, view in result['views']:
        for key, matrix in view['matrices'].items():
            family = key.split('_', 1)[0]
            fail(family in MATRIX_WIDTHS, 'UNKNOWN_MATRIX_FAMILY')
            for role in ('training', 'evaluation'):
                items = matrix[role]
                fail(bool(items) and len(items[0].values) == MATRIX_WIDTHS[family], 'MATRIX_WIDTH_MISMATCH')
                digests.append({
                    'fold': name, 'matrix': key, 'role': role,
                    'rows': len(items), 'columns': len(items[0].values),
                    'columnOrder': list(kernel.column_names(family)),
                    'encodedSha256': sha256_hex(serialized(items)),
                })
    final = result['finalInputPreview']
    for key, matrix in final['matrices'].items():
        family = key.split('_', 1)[0]
        for role in ('training', 'evaluation'):
            items = matrix[role]
            digests.append({
                'fold': 'UNSELECTED_DEVELOPMENT_TO_EXPLORATORY', 'matrix': key, 'role': role,
                'rows': len(items), 'columns': len(items[0].values),
                'columnOrder': list(kernel.column_names(family)),
                'encodedSha256': sha256_hex(serialized(items)),
            })
    return digests


def route_ledger(result):
    routes = []
    for name, view in result['views']:
        for key, matrix in view['matrices'].items():
            for role in ('training', 'evaluation'):
                for item in matrix[role]:
                    routes.append({
                        'fold': name, 'matrix': key, 'role': role, 'gameId': item.game_id,
                        'status': item.status, 'unseenStates': list(item.unseen_states),
                        'novelJointProfile': item.novel_joint_profile,
                        'predictionStatus': 'NOT_RUN',
                    })
    return routes


def build_ledgers(session, buffer, kernel, frames, result, blocked, reads):
    lease = session.lease
    population = [{
        'gameId': f.game.game_id, 'season': f.game.season, 'week': f.game.week,
        'role': next(x['role'] for x in result['ledger'] if x['gameId'] == f.game.game_id),
        'homeFeatureStates': [c.state for c in f.home.features],
        'awayFeatureStates': [c.state for c in f.away.features],
        'predictionStatus': 'NOT_RUN', 'targetStatus': 'NOT_READ',
    } for f in frames]
    return {
        'sourceReadLedger': {
            'leaseId': lease.lease_id,
            'mode': lease.mode,
            'sourceKind': buffer.source_kind,
            'absolutePath': buffer.absolute_path,
            'bytes': buffer.nbytes,
            'sha256': buffer.sha256,
            'authorizedAttempts': session.authorized_attempts,
            'rawReadsCompleted': session.raw_reads_completed,
            'leaseState': session.state,
            'openedAtUtc': datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ'),
            'verifyAndConsumeSameBuffer': True,
            'autoRetries': 0,
        },
        'populationLedger': population,
        'supportRouteLedger': route_ledger(result),
        'matrixDigests': matrix_digests(kernel, result),
        'refusalBlockedLedger': list(blocked),
        'budgetLedger': {
            'researchFitsUsed': 0, 'researchFitBudget': 66,
            'syntheticFitsUsed': 0, 'syntheticFitBudget': 4,
            'estimatorFitCount': 0, 'predictionCoverage': 'NOT_RUN',
            'hfaFallbackNumericFabricated': False,
        },
        'guardReadLedger': list(reads),
        'scientificInvariants': {
            'matrixWidths': MATRIX_WIDTHS,
            'acceptedRawSha256': ACCEPTED_RAW_SHA,
            'acceptedRawBytes': ACCEPTED_RAW_BYTES,
            'realPopulationIfExecuted': {'games': 2236, 'counts': REAL_COUNTS, 'sideRows': 4472},
            'kernelSha256': KERNEL_SHA,
            'season2025': 'SEALED_NOT_QUALIFIED',
            'note': 'Synthetic runs use fictional population sizes; real 2236-game invariants bind only under a separately ACCEPTed real lease.',
        },
    }


def run_synthetic_from_rows(kernel, rows, output_root, lease_id='synthetic-fitfree-01', expires_hours=1):
    """Positive synthetic path: authenticate in-memory fictional rows, invoke kernel, write ledgers."""
    body = json.dumps(rows, sort_keys=True, separators=(',', ':'), allow_nan=False).encode()
    # Kernel ingest requires expected_ids in canonical sorted order.
    expected_ids = tuple(r['gameId'] for r in sorted(rows, key=lambda r: (r['season'], r['week'], r['startDate'], r['gameId'])))
    counts = {y: sum(r['season'] == y for r in rows) for y in (2022, 2023, 2024)}
    expires = (datetime.now(timezone.utc) + timedelta(hours=expires_hours)).strftime('%Y-%m-%dT%H:%M:%SZ')
    lease = FitFreeLease(
        lease_id=lease_id, mode='SYNTHETIC_QUALIFICATION', expires_at_utc=expires,
        dataset_id='fictional-fitfree-ingress-v1', expected_bytes=len(body), expected_sha256=sha256_hex(body),
        raw_absolute_path=None, output_root=str(output_root), kernel_sha256=KERNEL_SHA,
        freeze_source_sha256=FREEZE_SOURCE_SHA, freeze_adoption_sha256=FREEZE_ADOPTION_SHA,
        accepted_raw_sha256=ACCEPTED_RAW_SHA, accepted_raw_bytes=ACCEPTED_RAW_BYTES,
        expected_ids=expected_ids, expected_counts=counts, max_authorized_raw_reads=1,
        model_fit_allowed=False, historical_target_read_allowed=False, sealed_2025_read=False,
        real_execution_authorized=False, network_allowed=False, archive_reopen_allowed=False,
    )
    session = LeaseSession(validate_lease(lease))
    root = exclusive_output_root(str(output_root))
    blocked, reads = [], []
    buffer = bind_memory_bytes(session, body, source_kind='SYNTHETIC_MEMORY')
    frames, result, _ = project_and_run(kernel, session, buffer)
    ledgers = build_ledgers(session, buffer, kernel, frames, result, blocked, reads)
    preview = {
        'status': 'SYNTHETIC_FIT_FREE_INGRESS_PREVIEW_ONLY',
        'leaseId': lease.lease_id,
        'leaseState': session.state,
        'games': len(frames),
        'foldPlan': asdict(result['foldPlan']),
        'pooledOofSupport': result['pooledOofSupport'],
        'exploratorySupport': result['exploratorySupport'],
        'predictionCoverage': 'NOT_RUN',
        'estimatorFits': 0,
        'targetsRead': False,
        'historicalPayloadReads': 0,
        'realRawProcessed': False,
    }
    artifacts = {
        'synthetic-ingress-preview.json': preview,
        'ledgers.json': ledgers,
        'lease.json': asdict(lease) | {'state': session.state, 'events': session.events},
    }
    written = {}
    for name, payload in artifacts.items():
        data = serialized(payload)
        (root / name).write_bytes(data)
        written[name] = {'bytes': len(data), 'sha256': sha256_hex(data)}
    return {'session': session, 'result': result, 'ledgers': ledgers, 'artifacts': written, 'outputRoot': str(root)}


def run_path_binding_once(kernel, session, path, rows_expected_from_buffer=True):
    """Path-once binding helper for lease mechanics tests (fictional temp files only)."""
    buffer = bind_path_once(session, path)
    if rows_expected_from_buffer:
        return project_and_run(kernel, session, buffer)
    return buffer


def refuse_real_execution(session):
    """Hard stop: this package never processes accepted raw-f14 bytes."""
    session.refuse_unauthorized('REAL_RAW_EXECUTION_REQUIRES_SEPARATE_COORDINATOR_ACCEPT')
