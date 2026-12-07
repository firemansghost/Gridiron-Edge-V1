"""Synthetic qualification + refusal tests for authenticated fit-free ingress."""
from copy import deepcopy
from datetime import datetime, timedelta, timezone
import hashlib
import json
import os
from pathlib import Path
import tempfile
import unittest

import artificial_inputs as fixture
import authenticated_buffer as ab
import fitfree_ingress as ingress
import fold_kernel as k
from lease import FitFreeLease, LeaseSession, LeaseStop


def sha(body):
    return hashlib.sha256(body).hexdigest()


def future_expiry(hours=2):
    return (datetime.now(timezone.utc) + timedelta(hours=hours)).strftime('%Y-%m-%dT%H:%M:%SZ')


def past_expiry():
    return (datetime.now(timezone.utc) - timedelta(hours=1)).strftime('%Y-%m-%dT%H:%M:%SZ')


class FitFreeIngressTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.rows, cls.original, cls.ids = fixture.make()
        cls.body = json.dumps(cls.rows, sort_keys=True, separators=(',', ':'), allow_nan=False).encode()
        cls.expected_ids = tuple(r['gameId'] for r in sorted(cls.rows, key=lambda r: (r['season'], r['week'], r['startDate'], r['gameId'])))
        cls.counts = {y: sum(r['season'] == y for r in cls.rows) for y in (2022, 2023, 2024)}

    def synthetic_lease(self, **overrides):
        base = dict(
            lease_id='syn-test-01', mode='SYNTHETIC_QUALIFICATION', expires_at_utc=future_expiry(),
            dataset_id='fictional-fitfree-ingress-v1', expected_bytes=len(self.body), expected_sha256=sha(self.body),
            raw_absolute_path=None, output_root='/tmp/unused-output', kernel_sha256=ingress.KERNEL_SHA,
            freeze_source_sha256=ingress.FREEZE_SOURCE_SHA, freeze_adoption_sha256=ingress.FREEZE_ADOPTION_SHA,
            accepted_raw_sha256=ingress.ACCEPTED_RAW_SHA, accepted_raw_bytes=ingress.ACCEPTED_RAW_BYTES,
            expected_ids=self.expected_ids, expected_counts=self.counts, max_authorized_raw_reads=1,
            model_fit_allowed=False, historical_target_read_allowed=False, sealed_2025_read=False,
            real_execution_authorized=False, network_allowed=False, archive_reopen_allowed=False,
        )
        base.update(overrides)
        return FitFreeLease(**base)

    def test_positive_synthetic_ingress_invokes_unchanged_kernel(self):
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp) / 'fresh-out'
            report = ingress.run_synthetic_from_rows(k, self.rows, out, lease_id='syn-positive-01')
            self.assertEqual(report['session'].state, 'CONSUMED')
            self.assertEqual(report['session'].raw_reads_completed, 1)
            self.assertEqual(report['session'].authorized_attempts, 1)
            result = report['result']
            self.assertEqual(len(result['ledger']), 180)
            self.assertEqual(len(result['foldPlan'].warmup_ids), 100)
            self.assertEqual(len(result['views']), 7)
            self.assertEqual(result['estimatorFits'], 0)
            self.assertFalse(result['targetsRead'])
            self.assertTrue(all(x['predictionStatus'] == 'NOT_RUN' for x in result['ledger']))
            widths = {d['columns'] for d in report['ledgers']['matrixDigests']}
            self.assertEqual(widths, {141, 101, 11})
            self.assertEqual(report['ledgers']['budgetLedger']['researchFitsUsed'], 0)
            self.assertEqual(report['ledgers']['budgetLedger']['syntheticFitsUsed'], 0)
            self.assertFalse(report['ledgers']['budgetLedger']['hfaFallbackNumericFabricated'])
            self.assertTrue((out / 'ledgers.json').is_file())
            self.assertTrue((out / 'lease.json').is_file())

    def test_verify_and_consume_same_path_buffer_no_reopen_race(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = str(Path(tmp) / 'payload.json')
            Path(path).write_bytes(self.body)
            lease = self.synthetic_lease(raw_absolute_path=path, output_root=str(Path(tmp) / 'out'))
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
            self.assertEqual(buffer.sha256, sha(self.body))
            # Exactly one open of the payload path (verify+consume same buffer).
            self.assertEqual(sum(1 for p in opens if str(p) == path), 1)
            frames, result, rows = ingress.project_and_run(k, session, buffer)
            self.assertEqual(len(frames), 180)
            self.assertEqual(result['estimatorFits'], 0)
            # Second attempt on same lease is refused; no auto retry.
            with self.assertRaises(LeaseStop):
                ab.bind_path_once(session, path)

    def test_hash_mismatch_stops_lease_without_retry(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = str(Path(tmp) / 'payload.json')
            Path(path).write_bytes(self.body + b' ')
            lease = self.synthetic_lease(raw_absolute_path=path, expected_bytes=len(self.body) + 1,
                                        expected_sha256='0' * 64)
            session = LeaseSession(lease)
            with self.assertRaises(LeaseStop):
                ab.bind_path_once(session, path)
            self.assertEqual(session.state, 'STOPPED')
            with self.assertRaises(LeaseStop):
                ab.bind_path_once(session, path)

    def test_unauthorized_path_stops_lease(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = str(Path(tmp) / 'payload.json')
            Path(path).write_bytes(self.body)
            other = str(Path(tmp) / 'other.json')
            Path(other).write_bytes(self.body)
            session = LeaseSession(self.synthetic_lease(raw_absolute_path=path))
            with self.assertRaisesRegex(LeaseStop, 'PATH_NOT_BOUND_BY_LEASE'):
                ab.bind_path_once(session, other)
            self.assertEqual(session.state, 'STOPPED')

    def test_memory_bind_consumes_single_slot(self):
        session = LeaseSession(self.synthetic_lease())
        buffer = ab.bind_memory_bytes(session, self.body)
        self.assertEqual(session.state, 'CONSUMED')
        self.assertEqual(buffer.nbytes, len(self.body))
        with self.assertRaisesRegex(LeaseStop, 'LEASE_ALREADY_CONSUMED'):
            ab.bind_memory_bytes(session, self.body)

    def test_expired_lease_stops(self):
        session = LeaseSession(self.synthetic_lease(expires_at_utc=past_expiry()))
        with self.assertRaisesRegex(LeaseStop, 'LEASE_EXPIRED'):
            ab.bind_memory_bytes(session, self.body)
        self.assertEqual(session.state, 'STOPPED')

    def test_real_lease_rejected_by_package_gate(self):
        with self.assertRaisesRegex(LeaseStop, 'REAL_EXECUTION_NOT_AUTHORIZED_IN_THIS_PACKAGE'):
            FitFreeLease(
                lease_id='real-blocked', mode='REAL_RAW_F14_PROPOSED', expires_at_utc=future_expiry(),
                dataset_id='raw-f14@8abe972f', expected_bytes=ingress.ACCEPTED_RAW_BYTES,
                expected_sha256=ingress.ACCEPTED_RAW_SHA, raw_absolute_path='/tmp/raw-f14.json',
                output_root='/tmp/out', kernel_sha256=ingress.KERNEL_SHA,
                freeze_source_sha256=ingress.FREEZE_SOURCE_SHA, freeze_adoption_sha256=ingress.FREEZE_ADOPTION_SHA,
                accepted_raw_sha256=ingress.ACCEPTED_RAW_SHA, accepted_raw_bytes=ingress.ACCEPTED_RAW_BYTES,
                expected_ids=tuple(range(1, 2237)), expected_counts=ingress.REAL_COUNTS,
                max_authorized_raw_reads=1, model_fit_allowed=False, historical_target_read_allowed=False,
                sealed_2025_read=False, real_execution_authorized=True, network_allowed=False,
                archive_reopen_allowed=False,
            )

    def test_refuse_real_execution_helper_stops(self):
        # Even a proposed-mode document with authorization false cannot execute real.
        lease = FitFreeLease(
            lease_id='real-proposed', mode='REAL_RAW_F14_PROPOSED', expires_at_utc=future_expiry(),
            dataset_id='raw-f14@8abe972f', expected_bytes=ingress.ACCEPTED_RAW_BYTES,
            expected_sha256=ingress.ACCEPTED_RAW_SHA, raw_absolute_path='/tmp/raw-f14.json',
            output_root='/tmp/out', kernel_sha256=ingress.KERNEL_SHA,
            freeze_source_sha256=ingress.FREEZE_SOURCE_SHA, freeze_adoption_sha256=ingress.FREEZE_ADOPTION_SHA,
            accepted_raw_sha256=ingress.ACCEPTED_RAW_SHA, accepted_raw_bytes=ingress.ACCEPTED_RAW_BYTES,
            expected_ids=tuple(range(1, 2237)), expected_counts=ingress.REAL_COUNTS,
            max_authorized_raw_reads=1, model_fit_allowed=False, historical_target_read_allowed=False,
            sealed_2025_read=False, real_execution_authorized=False, network_allowed=False,
            archive_reopen_allowed=False,
        )
        session = LeaseSession(lease)
        with self.assertRaisesRegex(LeaseStop, 'REAL_RAW_EXECUTION_REQUIRES_SEPARATE_COORDINATOR_ACCEPT'):
            ingress.refuse_real_execution(session)
        self.assertEqual(session.state, 'STOPPED')

    def test_historical_payload_offered_to_synthetic_refused(self):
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
        ids = tuple(r['gameId'] for r in sorted(rows, key=lambda r: (r['season'], r['week'], r['startDate'], r['gameId'])))
        counts = {y: sum(r['season'] == y for r in rows) for y in (2022, 2023, 2024)}
        session = LeaseSession(self.synthetic_lease(expected_bytes=len(body), expected_sha256=sha(body),
                                                    expected_ids=ids, expected_counts=counts))
        buffer = ab.bind_memory_bytes(session, body)
        with self.assertRaises(LeaseStop):
            ingress.project_and_run(k, session, buffer)

    def test_population_and_schema_refusals(self):
        session = LeaseSession(self.synthetic_lease())
        buffer = ab.bind_memory_bytes(session, self.body)
        # Wrong expected counts
        bad = LeaseSession(self.synthetic_lease(lease_id='syn-bad-counts', expected_counts={2022: 1, 2023: 1, 2024: 1},
                                               expected_ids=(1, 2, 3), expected_bytes=len(self.body),
                                               expected_sha256=sha(self.body)))
        # Rebuild buffer under new lease
        buf2 = ab.bind_memory_bytes(bad, self.body)
        with self.assertRaises(k.IntegrityStop):
            k.ingest(self.rows, 'fictional-fitfree-ingress-v1', (1, 2, 3), {2022: 1, 2023: 1, 2024: 1})
        # Duplicate IDs
        rows = deepcopy(self.rows)
        rows[0]['gameId'] = rows[1]['gameId']
        with self.assertRaises(k.IntegrityStop):
            k.ingest(rows, 'fictional', self.expected_ids, self.counts)
        # Omitted feature
        rows = deepcopy(self.rows)
        rows[0]['home']['features'].pop('elo')
        with self.assertRaises(k.IntegrityStop):
            k.ingest(rows, 'fictional', self.expected_ids, self.counts)
        # Unknown state
        rows = deepcopy(self.rows)
        rows[0]['home']['features']['talent']['state'] = 'MADE_UP'
        rows[0]['home']['features']['talent']['value'] = None
        with self.assertRaises(k.IntegrityStop):
            k.ingest(rows, 'fictional', self.expected_ids, self.counts)
        # Zero-filled natural null contradiction
        rows = deepcopy(self.rows)
        rows[0]['home']['features']['talent'].update(value=0, state='SOURCE_ROW_UNAVAILABLE')
        with self.assertRaises(k.IntegrityStop):
            k.ingest(rows, 'fictional', self.expected_ids, self.counts)
        # Date-only kickoff
        rows = deepcopy(self.rows)
        rows[0]['startDate'] = '2022-09-01Z'
        with self.assertRaises(k.IntegrityStop):
            k.ingest(rows, 'fictional', self.expected_ids, self.counts)
        # Non-integer prior count
        rows = deepcopy(self.rows)
        rows[0]['home']['features']['priorFbsGames']['value'] = 1.5
        with self.assertRaises(k.IntegrityStop):
            k.ingest(rows, 'fictional', self.expected_ids, self.counts)
        self.assertEqual(session.state, 'CONSUMED')
        self.assertIsNotNone(buffer)

    def test_mixed_identities_and_short_training_refused(self):
        frames = k.ingest(self.rows, 'fictional-a', self.expected_ids, self.counts)
        mixed = list(frames)
        mixed[0] = k.RawGame(mixed[0].game, mixed[0].home, mixed[0].away, 'fictional-b')
        with self.assertRaises(k.IntegrityStop):
            k.ordered(mixed)
        dev = tuple(f for f in frames if f.game.season < 2024)
        with self.assertRaises(k.IntegrityStop):
            k.fold_plan(dev[:99])

    def test_output_root_reuse_refused(self):
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp) / 'reuse'
            out.mkdir()
            with self.assertRaisesRegex(ingress.IngressStop, 'OUTPUT_ROOT_MUST_BE_ABSENT'):
                ingress.exclusive_output_root(str(out))

    def test_model_fit_flag_refused_on_lease(self):
        with self.assertRaisesRegex(LeaseStop, 'MODEL_FIT_FORBIDDEN'):
            self.synthetic_lease(model_fit_allowed=True)

    def test_hfa_fallback_records_status_without_numeric_fabrication(self):
        rows = fixture.missing(self.rows, 100, 'talent')
        with tempfile.TemporaryDirectory() as tmp:
            report = ingress.run_synthetic_from_rows(k, rows, Path(tmp) / 'out-hfa', lease_id='syn-hfa-01')
            view = report['result']['views'][0][1]
            self.assertEqual(view['matrices']['F14_ridge']['evaluation'][0].status, 'HFA_FALLBACK_UNSEEN_STATE')
            self.assertEqual(view['matrices']['B2_ridge']['evaluation'][0].status, 'MODEL')
            self.assertFalse(report['ledgers']['budgetLedger']['hfaFallbackNumericFabricated'])


if __name__ == '__main__':
    unittest.main()
