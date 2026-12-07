"""Authenticated fit-free ingress. Invokes unchanged fold_kernel; no fits/targets/2025."""
from dataclasses import asdict
from datetime import datetime, timedelta, timezone
import json
from pathlib import Path

from authenticated_buffer import AuthenticatedBuffer, bind_memory_bytes, bind_path_once, parse_json_array, sha256_hex
from context_manifest import (
    SYNTHETIC_DATASET_ID, SYNTHETIC_FIXTURE_ID, bind_rows_to_context, build_synthetic_context_manifest,
    real_context_manifest_recovery_plan,
)
from durable_lease import acquire_exclusive_durable_lease
from lease import FitFreeLease, LeaseSession, LeaseStop, require, validate_lease
from matrix_contract import MATRIX_WIDTHS, validate_matrix_artifact
from paths import require_absolute_canonical

KERNEL_SHA = 'b5ffa929d5d2b7aecd9516119ba43984044431dbf6acefe2b9b23789fb81826a'
FREEZE_SOURCE_SHA = '850a7371f1bb202d08fedaaa66569fd436c7dcee54b5726af600f6a0f559d7a0'
FREEZE_ADOPTION_SHA = '4167ce0faa5afccfad32cde63a31f3b82e23acca263f03363cd2b2d564dc7a4e'
ACCEPTED_RAW_SHA = '8abe972f6213f64474cf4a9eec7562c4a2a0167307fc5ce637f0cc4766910598'
ACCEPTED_RAW_BYTES = 19168570
REAL_COUNTS = {2022: 734, 2023: 750, 2024: 752}
WINDOWS_RAW_CANDIDATE = r'C:\Users\Bobby\GridironEvidence\rmm1\raw-f14\raw-f14.json'


class IngressStop(ValueError):
    pass


def fail(ok, code):
    if not ok:
        raise IngressStop(code)


def serialized(value):
    return (json.dumps(value, sort_keys=True, separators=(',', ':'), allow_nan=False,
                       default=lambda x: sorted(x) if isinstance(x, frozenset) else asdict(x) if hasattr(x, '__dataclass_fields__') else str(x)) + '\n').encode()


def exclusive_output_root(path):
    root = require_absolute_canonical(path)
    fail(not root.exists(), 'OUTPUT_ROOT_MUST_BE_ABSENT')
    root.mkdir(parents=False, exist_ok=False)
    return root


def refuse_historical_on_synthetic(session, rows):
    if session.lease.mode != 'SYNTHETIC_QUALIFICATION':
        return
    fail(session.lease.dataset_id == SYNTHETIC_DATASET_ID, 'SYNTHETIC_DATASET_IDENTITY_MISMATCH')
    markers = ('SYN-', 'SYNTEAM-', 'synthetic://', 'FICTIONAL', 'fictional')
    text = json.dumps(rows, sort_keys=True, default=str)
    if not any(m in text for m in markers):
        session.refuse_unauthorized('HISTORICAL_PAYLOAD_OFFERED_TO_SYNTHETIC')
    for row in rows:
        for side in ('home', 'away'):
            features = row.get(side, {}).get('features', {})
            for cell in features.values():
                for src in cell.get('sources', []):
                    if type(src) is str and ('historical' in src.lower() or src.startswith('development_frames:')):
                        session.refuse_unauthorized('HISTORICAL_SOURCE_REF_IN_SYNTHETIC')


def project_and_run(kernel, session, buffer, context_manifest):
    """Immutable projection via unchanged kernel ingest + prepare_experiment."""
    fail(isinstance(buffer, AuthenticatedBuffer), 'AUTHENTICATED_BUFFER_REQUIRED')
    fail(sha256_hex(buffer.body) == buffer.sha256, 'BUFFER_TAMPERED')
    rows = parse_json_array(session, buffer)
    refuse_historical_on_synthetic(session, rows)
    bind_rows_to_context(rows, context_manifest)
    lease = session.lease
    fail(buffer.sha256 == lease.expected_sha256 and buffer.nbytes == lease.expected_bytes, 'BUFFER_LEASE_MISMATCH')
    fail(lease.expected_ids == context_manifest.expected_ids, 'LEASE_CONTEXT_ID_MISMATCH')
    fail(lease.expected_counts == context_manifest.expected_counts, 'LEASE_CONTEXT_COUNT_MISMATCH')
    fail(lease.dataset_id == context_manifest.dataset_id, 'LEASE_CONTEXT_DATASET_MISMATCH')
    frames = kernel.ingest(rows, lease.dataset_id, lease.expected_ids, lease.expected_counts)
    result = kernel.prepare_experiment(frames)
    contract = validate_matrix_artifact(kernel, result)
    return frames, result, rows, contract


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


def build_ledgers(session, buffer, kernel, frames, result, contract, context_manifest, blocked, reads):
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
            'bufferSessionBinding': getattr(session, 'buffer_binding', None),
            'openedAtUtc': datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ'),
            'verifyAndConsumeSameBuffer': True,
            'autoRetries': 0,
            'durableLease': True,
        },
        'contextManifestLedger': {
            'fixtureId': context_manifest.fixture_id,
            'datasetId': context_manifest.dataset_id,
            'sha256': context_manifest.sha256,
            'sourceKind': context_manifest.source_kind,
            'games': len(context_manifest.expected_ids),
            'counts': context_manifest.expected_counts,
            'derivedFromRawPredictors': False,
        },
        'populationLedger': population,
        'supportRouteLedger': route_ledger(result),
        'matrixDigests': contract['matrixDigests'],
        'matrixContract': {k: v for k, v in contract.items() if k != 'matrixDigests'},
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
            'note': 'Synthetic runs use fictional population sizes; real 2236-game invariants bind only under a separately ACCEPTed real lease + context manifest.',
        },
    }


def run_synthetic_from_rows(kernel, rows, output_root, lease_id='synthetic-fitfree-01', expires_hours=1, lease_dir=None):
    """Positive synthetic path: context manifest first, durable lease, same-buffer bind, kernel, ledgers."""
    output_root = str(require_absolute_canonical(str(output_root)))
    context = build_synthetic_context_manifest(rows, SYNTHETIC_FIXTURE_ID, SYNTHETIC_DATASET_ID)
    body = json.dumps(rows, sort_keys=True, separators=(',', ':'), allow_nan=False).encode()
    expires = (datetime.now(timezone.utc) + timedelta(hours=expires_hours)).strftime('%Y-%m-%dT%H:%M:%SZ')
    lease = FitFreeLease(
        lease_id=lease_id, mode='SYNTHETIC_QUALIFICATION', expires_at_utc=expires,
        dataset_id=SYNTHETIC_DATASET_ID, expected_bytes=len(body), expected_sha256=sha256_hex(body),
        raw_absolute_path=None, output_root=output_root, kernel_sha256=KERNEL_SHA,
        freeze_source_sha256=FREEZE_SOURCE_SHA, freeze_adoption_sha256=FREEZE_ADOPTION_SHA,
        accepted_raw_sha256=ACCEPTED_RAW_SHA, accepted_raw_bytes=ACCEPTED_RAW_BYTES,
        expected_ids=context.expected_ids, expected_counts=context.expected_counts, max_authorized_raw_reads=1,
        model_fit_allowed=False, historical_target_read_allowed=False, sealed_2025_read=False,
        real_execution_authorized=False, network_allowed=False, archive_reopen_allowed=False,
    )
    if lease_dir is None:
        lease_dir = str(Path(output_root).parent / (lease_id + '-lease'))
    lease_dir = str(require_absolute_canonical(lease_dir))
    session = acquire_exclusive_durable_lease(validate_lease(lease), lease_dir)
    root = exclusive_output_root(output_root)
    blocked, reads = [], []
    buffer = bind_memory_bytes(session, body, source_kind='SYNTHETIC_MEMORY')
    frames, result, _, contract = project_and_run(kernel, session, buffer, context)
    ledgers = build_ledgers(session, buffer, kernel, frames, result, contract, context, blocked, reads)
    preview = {
        'status': 'SYNTHETIC_FIT_FREE_INGRESS_PREVIEW_ONLY',
        'leaseId': lease.lease_id,
        'leaseState': session.state,
        'fixtureId': SYNTHETIC_FIXTURE_ID,
        'datasetId': SYNTHETIC_DATASET_ID,
        'contextManifestSha256': context.sha256,
        'games': len(frames),
        'foldPlan': asdict(result['foldPlan']),
        'pooledOofSupport': result['pooledOofSupport'],
        'exploratorySupport': result['exploratorySupport'],
        'predictionCoverage': 'NOT_RUN',
        'estimatorFits': 0,
        'targetsRead': False,
        'historicalPayloadReads': 0,
        'realRawProcessed': False,
        'matrixContract': ledgers['matrixContract'],
    }
    artifacts = {
        'synthetic-ingress-preview.json': preview,
        'ledgers.json': ledgers,
        'context-manifest.json': {
            'fixtureId': context.fixture_id, 'datasetId': context.dataset_id, 'sha256': context.sha256,
            'expectedIds': list(context.expected_ids), 'expectedCounts': context.expected_counts,
            'derivedFromRawPredictors': False,
        },
        'lease.json': asdict(lease) | {'state': session.state, 'events': session.events, 'bufferBinding': session.buffer_binding},
    }
    written = {}
    for name, payload in artifacts.items():
        data = serialized(payload)
        (root / name).write_bytes(data)
        written[name] = {'bytes': len(data), 'sha256': sha256_hex(data)}
    return {'session': session, 'result': result, 'ledgers': ledgers, 'artifacts': written, 'outputRoot': str(root), 'context': context}


def attempt_real_path_bind(session, path):
    """Real call-path entry used by tests: must fail closed without coordinator ACCEPT."""
    return bind_path_once(session, path)


def attempt_real_parse(session, buffer):
    """Real call-path parse entry: must fail closed for REAL mode in this package."""
    return parse_json_array(session, buffer)


def windows_real_runner_proposal():
    """Concrete disabled Windows real-runner proposal. NO invocation."""
    recovery = real_context_manifest_recovery_plan()
    return {
        'status': 'DISABLED_WINDOWS_REAL_RUNNER_PROPOSAL_ONLY',
        'executionAuthorizedNow': False,
        'disabledEntry': 'scripts/research/rmm1/ingress/windows_real_runner_disabled.py',
        'rawAbsolutePath': WINDOWS_RAW_CANDIDATE,
        'expectedBytes': ACCEPTED_RAW_BYTES,
        'expectedSha256': ACCEPTED_RAW_SHA,
        'python': {
            'implementation': 'CPython',
            'version': '3.13.7',
            'flags': ['-I', '-S', '-B'],
            'optimize': 0,
        },
        'outputRootRequirements': [
            'Absolute path under operator evidence root',
            'Must not exist before run',
            'No symlink/junction/reparse on path or parents',
            'Exclusive create',
        ],
        'prerequisites': [
            'Byte-verify raw-f14 at Windows path (size+SHA)',
            'Recover/pin accepted context manifest (IDs/order/counts) — ' + recovery['status'],
            'Separate coordinator execution ACCEPT',
            'Fresh durable exclusive lease directory',
            'Unchanged fold kernel pin b5ffa929…',
        ],
        'contextManifestRecovery': recovery,
        'forbiddenNow': ['Any real open/parse of raw-f14', 'Target reads', 'Estimator fits', '2025 reads'],
    }
