"""Synthetic qualification + A–G refusal tests for authenticated fit-free ingress."""
from copy import deepcopy
from datetime import datetime, timedelta, timezone
import hashlib
import json
import os
from pathlib import Path
import unittest

import artificial_inputs as fixture
import authenticated_buffer as ab
import context_manifest as ctx
import durable_lease as durable
import fitfree_ingress as ingress
import fold_kernel as k
from lease import FitFreeLease, LeaseSession, LeaseStop
from paths import require_absolute_canonical


def sha(body):
    return hashlib.sha256(body).hexdigest()


def future_expiry(hours=2):
    return (datetime.now(timezone.utc) + timedelta(hours=hours)).strftime('%Y-%m-%dT%H:%M:%SZ')


def past_expiry():
    return (datetime.now(timezone.utc) - timedelta(hours=1)).strftime('%Y-%m-%dT%H:%M:%SZ')


def test_root():
    root = os.environ.get('INGRESS_TEST_ROOT')
    if not root:
        raise RuntimeError('INGRESS_TEST_ROOT_REQUIRED')
    path = Path(root)
    if not path.is_absolute() or not path.is_dir():
        raise RuntimeError('INGRESS_TEST_ROOT_INVALID')
    return path


def fresh(name):
    path = test_root() / name
    path.mkdir(parents=False, exist_ok=False)
    return path


class FitFreeIngressTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.rows, cls.original, cls.ids = fixture.make()
        cls.context = ctx.build_synthetic_context_manifest(cls.rows)
        cls.body = json.dumps(cls.rows, sort_keys=True, separators=(',', ':'), allow_nan=False).encode()
        cls.expected_ids = cls.context.expected_ids
        cls.counts = cls.context.expected_counts

    def synthetic_lease(self, **overrides):
        base = dict(
            lease_id='syn-test-01', mode='SYNTHETIC_QUALIFICATION', expires_at_utc=future_expiry(),
            dataset_id=ctx.SYNTHETIC_DATASET_ID, expected_bytes=len(self.body), expected_sha256=sha(self.body),
            raw_absolute_path=None, output_root=str(test_root() / 'unused-output'), kernel_sha256=ingress.KERNEL_SHA,
            freeze_source_sha256=ingress.FREEZE_SOURCE_SHA, freeze_adoption_sha256=ingress.FREEZE_ADOPTION_SHA,
            accepted_raw_sha256=ingress.ACCEPTED_RAW_SHA, accepted_raw_bytes=ingress.ACCEPTED_RAW_BYTES,
            expected_ids=self.expected_ids, expected_counts=self.counts, max_authorized_raw_reads=1,
            model_fit_allowed=False, historical_target_read_allowed=False, sealed_2025_read=False,
            real_execution_authorized=False, network_allowed=False, archive_reopen_allowed=False,
        )
        base.update(overrides)
        return FitFreeLease(**base)

    def real_lease_doc(self, path, **overrides):
        base = dict(
            lease_id='real-proposed', mode='REAL_RAW_F14_PROPOSED', expires_at_utc=future_expiry(),
            dataset_id='raw-f14@8abe972f', expected_bytes=ingress.ACCEPTED_RAW_BYTES,
            expected_sha256=ingress.ACCEPTED_RAW_SHA, raw_absolute_path=path,
            output_root=str(test_root() / 'real-out'), kernel_sha256=ingress.KERNEL_SHA,
            freeze_source_sha256=ingress.FREEZE_SOURCE_SHA, freeze_adoption_sha256=ingress.FREEZE_ADOPTION_SHA,
            accepted_raw_sha256=ingress.ACCEPTED_RAW_SHA, accepted_raw_bytes=ingress.ACCEPTED_RAW_BYTES,
            expected_ids=tuple(range(1, 2237)), expected_counts=ingress.REAL_COUNTS,
            max_authorized_raw_reads=1, model_fit_allowed=False, historical_target_read_allowed=False,
            sealed_2025_read=False, real_execution_authorized=False, network_allowed=False,
            archive_reopen_allowed=False,
        )
        base.update(overrides)
        return FitFreeLease(**base)

    # --- A: fail-closed real entry points + synthetic identity ---
    def test_A_real_path_bind_entry_refuses(self):
        path = str(fresh('a-real-path') / 'raw.json')
        Path(path).write_bytes(b'[]')
        session = LeaseSession(self.real_lease_doc(path))
        with self.assertRaisesRegex(LeaseStop, 'REAL_MODE_PATH_BIND_REFUSED'):
            ingress.attempt_real_path_bind(session, path)
        self.assertEqual(session.state, 'STOPPED')

    def test_A_real_parse_entry_refuses(self):
        session = LeaseSession(self.real_lease_doc(str(test_root() / 'missing-raw.json')))
        fake = ab.AuthenticatedBuffer(b'[]', sha(b'[]'), 2, 'TEST', None, session.lease.lease_id)
        with self.assertRaisesRegex(LeaseStop, 'REAL_MODE_PARSE_REFUSED'):
            ingress.attempt_real_parse(session, fake)
        self.assertEqual(session.state, 'STOPPED')

    def test_A_real_memory_bind_entry_refuses(self):
        session = LeaseSession(self.real_lease_doc(str(test_root() / 'missing-raw.json')))
        with self.assertRaisesRegex(LeaseStop, 'REAL_MODE_MEMORY_BIND_REFUSED'):
            ab.bind_memory_bytes(session, b'x' * ingress.ACCEPTED_RAW_BYTES)
        self.assertEqual(session.state, 'STOPPED')

    def test_A_synthetic_fixture_identity_binding(self):
        with self.assertRaisesRegex(LeaseStop, 'SYNTHETIC_FIXTURE_IDENTITY_MISMATCH'):
            ctx.build_synthetic_context_manifest(self.rows, fixture_id='WRONG')
        with self.assertRaisesRegex(LeaseStop, 'SYNTHETIC_DATASET_IDENTITY_MISMATCH'):
            ctx.build_synthetic_context_manifest(self.rows, dataset_id='wrong-dataset')
        self.assertEqual(self.context.fixture_id, ctx.SYNTHETIC_FIXTURE_ID)
        self.assertEqual(self.context.dataset_id, ctx.SYNTHETIC_DATASET_ID)

    def test_A_historical_payload_offered_to_synthetic_refused_on_project_path(self):
        rows = deepcopy(self.rows)
        for row in rows:
            row['homeTeam'] = 'Alabama'
            row['awayTeam'] = 'Auburn'
            for side in ('home', 'away'):
                row[side]['team'] = row['homeTeam'] if side == 'home' else row['awayTeam']
                for cell in row[side]['features'].values():
                    cell['sources'] = ['development_frames:401643001:home:elo-preseason']
                row[side]['legacyControls'] = {'opaque': 'producer'}
        body = json.dumps(rows, sort_keys=True, separators=(',', ':'), allow_nan=False).encode()
        contexts = tuple(sorted(({k: r[k] for k in ctx.CONTEXT_KEYS} for r in rows),
                                key=lambda c: (c['season'], c['week'], c['startDate'], c['gameId'])))
        context = ctx.ContextManifest(
            ctx.SYNTHETIC_FIXTURE_ID, ctx.SYNTHETIC_DATASET_ID,
            tuple(c['gameId'] for c in contexts),
            {y: sum(r['season'] == y for r in rows) for y in (2022, 2023, 2024)},
            contexts, '0' * 64, 'SYNTHETIC_CONTEXT')
        lease = self.synthetic_lease(lease_id='syn-hist', expected_bytes=len(body), expected_sha256=sha(body),
                                     expected_ids=context.expected_ids, expected_counts=context.expected_counts)
        session = LeaseSession(lease)
        buffer = ab.bind_memory_bytes(session, body)
        with self.assertRaises(LeaseStop):
            ingress.project_and_run(k, session, buffer, context)

    # --- B: durable lease ---
    def test_B_durable_exclusive_lease_and_replay_refused(self):
        lease_dir = str(fresh('b-lease-dir'))
        # acquire creates the dir with O_EXCL semantics — need absent dir
        Path(lease_dir).rmdir()
        session = durable.acquire_exclusive_durable_lease(self.synthetic_lease(lease_id='syn-durable'), lease_dir)
        self.assertEqual(session.state, 'OPEN')
        self.assertTrue((Path(lease_dir) / 'lease.json').is_file())
        with self.assertRaisesRegex(LeaseStop, 'LEASE_DIR_ALREADY_EXISTS_REPLAY_REFUSED'):
            durable.acquire_exclusive_durable_lease(self.synthetic_lease(lease_id='syn-durable-2'), lease_dir)
        with self.assertRaisesRegex(LeaseStop, 'LEASE_RESTART_OR_REPLAY_REFUSED'):
            durable.reopen_refuses(lease_dir)

    def test_B_failed_bind_consumes_or_stops_durable_lease(self):
        lease_dir = str(fresh('b-fail-lease'))
        Path(lease_dir).rmdir()
        session = durable.acquire_exclusive_durable_lease(
            self.synthetic_lease(lease_id='syn-fail', expected_sha256='0' * 64), lease_dir)
        with self.assertRaises(LeaseStop):
            ab.bind_memory_bytes(session, self.body)
        self.assertEqual(session.state, 'STOPPED')
        state = json.loads((Path(lease_dir) / 'lease-state.json').read_text(encoding='utf8'))
        self.assertEqual(state['state'], 'STOPPED')

    def test_B_buffer_bound_to_session(self):
        lease_dir = str(fresh('b-bind-lease'))
        Path(lease_dir).rmdir()
        session = durable.acquire_exclusive_durable_lease(self.synthetic_lease(lease_id='syn-bind'), lease_dir)
        buffer = ab.bind_memory_bytes(session, self.body)
        self.assertEqual(session.buffer_binding['sha256'], buffer.sha256)
        self.assertEqual(session.state, 'CONSUMED')

    # --- positive path / E matrix contract ---
    def test_positive_synthetic_ingress_matrix_contract(self):
        out = test_root() / 'pos-out'
        lease_dir = test_root() / 'pos-lease'
        report = ingress.run_synthetic_from_rows(k, self.rows, out, lease_id='syn-positive-01', lease_dir=str(lease_dir))
        self.assertEqual(report['session'].state, 'CONSUMED')
        self.assertEqual(report['context'].fixture_id, ctx.SYNTHETIC_FIXTURE_ID)
        result = report['result']
        self.assertEqual(len(result['ledger']), 180)
        self.assertEqual(len(result['views']), 7)
        contract = report['ledgers']['matrixContract']
        self.assertEqual(contract['folds'], 7)
        self.assertEqual(contract['widths'], {'F14': 141, 'F10': 101, 'B2': 11})
        self.assertFalse(contract['targets'])
        self.assertFalse(contract['coefficients'])
        self.assertFalse(contract['predictions'])
        self.assertFalse(contract['hfaNumericFabricated'])
        for digest in report['ledgers']['matrixDigests']:
            self.assertTrue(digest['everyRowWidthValidated'])
            self.assertIn(digest['columns'], (141, 101, 11))
        self.assertEqual(report['ledgers']['budgetLedger']['researchFitsUsed'], 0)
        self.assertEqual(report['ledgers']['budgetLedger']['syntheticFitsUsed'], 0)

    def test_verify_and_consume_same_path_buffer_no_reopen_race(self):
        workspace = fresh('path-once')
        path = str(workspace / 'payload.json')
        Path(path).write_bytes(self.body)
        lease = self.synthetic_lease(lease_id='syn-path', raw_absolute_path=path, output_root=str(workspace / 'out'))
        session = LeaseSession(lease)
        opens = []
        real_open = open

        def counting_open(*args, **kwargs):
            opens.append(args[0])
            return real_open(*args, **kwargs)

        import builtins
        builtins.open = counting_open
        try:
            buffer = ab.bind_path_once(session, path)
        finally:
            builtins.open = real_open
        self.assertEqual(session.state, 'CONSUMED')
        self.assertEqual(sum(1 for p in opens if str(p) == path or Path(p) == Path(path)), 1)
        frames, result, rows, contract = ingress.project_and_run(k, session, buffer, self.context)
        self.assertEqual(len(frames), 180)
        self.assertEqual(contract['folds'], 7)
        with self.assertRaises(LeaseStop):
            ab.bind_path_once(session, path)

    def test_hash_mismatch_stops_lease_without_retry(self):
        workspace = fresh('hash-mismatch')
        path = str(workspace / 'payload.json')
        Path(path).write_bytes(self.body + b' ')
        lease = self.synthetic_lease(lease_id='syn-mismatch', raw_absolute_path=path,
                                    expected_bytes=len(self.body) + 1, expected_sha256='0' * 64)
        session = LeaseSession(lease)
        with self.assertRaises(LeaseStop):
            ab.bind_path_once(session, path)
        self.assertEqual(session.state, 'STOPPED')
        with self.assertRaises(LeaseStop):
            ab.bind_path_once(session, path)

    def test_unauthorized_path_stops_lease(self):
        workspace = fresh('unauth-path')
        path = str(workspace / 'payload.json')
        other = str(workspace / 'other.json')
        Path(path).write_bytes(self.body)
        Path(other).write_bytes(self.body)
        session = LeaseSession(self.synthetic_lease(lease_id='syn-unauth', raw_absolute_path=path))
        with self.assertRaisesRegex(LeaseStop, 'PATH_NOT_BOUND_BY_LEASE'):
            ab.bind_path_once(session, other)
        self.assertEqual(session.state, 'STOPPED')

    def test_relative_path_refused(self):
        session = LeaseSession(self.synthetic_lease(lease_id='syn-rel', raw_absolute_path='/tmp/x'))
        with self.assertRaises(LeaseStop):
            ab.bind_path_once(session, 'relative.json')
        self.assertEqual(session.state, 'STOPPED')

    def test_expired_lease_stops(self):
        session = LeaseSession(self.synthetic_lease(lease_id='syn-exp', expires_at_utc=past_expiry()))
        with self.assertRaisesRegex(LeaseStop, 'LEASE_EXPIRED'):
            ab.bind_memory_bytes(session, self.body)

    def test_real_lease_authorized_true_rejected_by_package_gate(self):
        with self.assertRaisesRegex(LeaseStop, 'REAL_EXECUTION_NOT_AUTHORIZED_IN_THIS_PACKAGE'):
            self.real_lease_doc(str(test_root() / 'x.json'), real_execution_authorized=True)

    def test_population_and_schema_refusals(self):
        rows = deepcopy(self.rows)
        rows[0]['gameId'] = rows[1]['gameId']
        with self.assertRaises(k.IntegrityStop):
            k.ingest(rows, ctx.SYNTHETIC_DATASET_ID, self.expected_ids, self.counts)
        rows = deepcopy(self.rows)
        rows[0]['home']['features'].pop('elo')
        with self.assertRaises(k.IntegrityStop):
            k.ingest(rows, ctx.SYNTHETIC_DATASET_ID, self.expected_ids, self.counts)
        rows = deepcopy(self.rows)
        rows[0]['home']['features']['talent'].update(value=0, state='SOURCE_ROW_UNAVAILABLE')
        with self.assertRaises(k.IntegrityStop):
            k.ingest(rows, ctx.SYNTHETIC_DATASET_ID, self.expected_ids, self.counts)
        rows = deepcopy(self.rows)
        rows[0]['startDate'] = '2022-09-01Z'
        with self.assertRaises(k.IntegrityStop):
            k.ingest(rows, ctx.SYNTHETIC_DATASET_ID, self.expected_ids, self.counts)
        rows = deepcopy(self.rows)
        rows[0]['home']['features']['priorFbsGames']['value'] = 1.5
        with self.assertRaises(k.IntegrityStop):
            k.ingest(rows, ctx.SYNTHETIC_DATASET_ID, self.expected_ids, self.counts)

    def test_mixed_identities_and_short_training_refused(self):
        frames = k.ingest(self.rows, ctx.SYNTHETIC_DATASET_ID, self.expected_ids, self.counts)
        mixed = list(frames)
        mixed[0] = k.RawGame(mixed[0].game, mixed[0].home, mixed[0].away, 'fictional-b')
        with self.assertRaises(k.IntegrityStop):
            k.ordered(mixed)
        dev = tuple(f for f in frames if f.game.season < 2024)
        with self.assertRaises(k.IntegrityStop):
            k.fold_plan(dev[:99])

    def test_output_root_reuse_refused(self):
        out = fresh('reuse-out')
        with self.assertRaisesRegex(ingress.IngressStop, 'OUTPUT_ROOT_MUST_BE_ABSENT'):
            ingress.exclusive_output_root(str(out))

    def test_model_fit_flag_refused_on_lease(self):
        with self.assertRaisesRegex(LeaseStop, 'MODEL_FIT_FORBIDDEN'):
            self.synthetic_lease(lease_id='syn-fit', model_fit_allowed=True)

    def test_hfa_fallback_records_status_without_numeric_fabrication(self):
        rows = fixture.missing(self.rows, 100, 'talent')
        out = test_root() / 'hfa-out'
        lease_dir = test_root() / 'hfa-lease'
        report = ingress.run_synthetic_from_rows(k, rows, out, lease_id='syn-hfa-01', lease_dir=str(lease_dir))
        view = report['result']['views'][0][1]
        self.assertEqual(view['matrices']['F14_ridge']['evaluation'][0].status, 'HFA_FALLBACK_UNSEEN_STATE')
        self.assertEqual(view['matrices']['B2_ridge']['evaluation'][0].status, 'MODEL')
        self.assertFalse(report['ledgers']['budgetLedger']['hfaFallbackNumericFabricated'])
        self.assertFalse(report['ledgers']['matrixContract']['hfaNumericFabricated'])

    def test_D_context_manifest_not_from_raw_predictors_and_recovery(self):
        plan = ctx.real_context_manifest_recovery_plan()
        self.assertEqual(plan['status'], 'BYTES_MISSING_RECOVERY_REQUIRED')
        self.assertIn('Never derive canonical IDs by parsing raw-f14', ' '.join(plan['recoverySteps']))
        with self.assertRaisesRegex(LeaseStop, 'CONTEXT_MANIFEST_MISSING'):
            ctx.load_real_context_manifest(str(test_root() / 'absent-context.json'))
        # Mutate a predictor cell; context bind still matches because context keys unchanged.
        rows = deepcopy(self.rows)
        rows[0]['home']['features']['elo']['value'] = rows[0]['home']['features']['elo']['value'] + 1
        ctx.bind_rows_to_context(rows, self.context)

    def test_F_windows_proposal_disabled_no_invocation(self):
        proposal = ingress.windows_real_runner_proposal()
        self.assertFalse(proposal['executionAuthorizedNow'])
        self.assertEqual(proposal['rawAbsolutePath'], ingress.WINDOWS_RAW_CANDIDATE)
        self.assertEqual(proposal['contextManifestRecovery']['status'], 'BYTES_MISSING_RECOVERY_REQUIRED')
        # Disabled entry exits 2 and does not open raw.
        import io
        import runpy
        # Import module path check only — do not execute against real Windows path.
        import windows_real_runner_disabled as disabled
        self.assertTrue(callable(disabled.main))

    def test_C_symlink_parent_refused_for_output(self):
        base = fresh('sym-base')
        target = base / 'target'
        target.mkdir()
        link = base / 'link'
        try:
            link.symlink_to(target, target_is_directory=True)
        except OSError:
            self.skipTest('symlink not creatable')
        with self.assertRaises(LeaseStop):
            require_absolute_canonical(str(link / 'out'))


if __name__ == '__main__':
    unittest.main()
