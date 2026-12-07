"""Closed synthetic fit-free ingress qualification. No real raw / targets / fits / 2025."""
import hashlib
import io
import json
import os
from pathlib import Path
import re
import sys
import sysconfig
import types
import unittest

HERE = Path(__file__).absolute().parent
FOLDS = HERE.parent / 'folds'
REPO = HERE.parents[3]
EVIDENCE = REPO / 'research/historical/rmm1/ingress'
FOLDS_EVIDENCE = REPO / 'research/historical/rmm1/folds'
FREEZE = REPO / 'research/historical/rmm1/freeze'
MANIFEST = EVIDENCE / 'PUBLICATION_MANIFEST.json'
RUNNER = HERE / 'run_synthetic_ingress.py'
KERNEL_SHA = 'b5ffa929d5d2b7aecd9516119ba43984044431dbf6acefe2b9b23789fb81826a'
REGISTRY_SHA = '09159fd46bb49fb6f063cf0ecaa123cac893d730da00ac0e93ed3aeae4a6ba60'
FREEZE_SOURCE_SHA = '850a7371f1bb202d08fedaaa66569fd436c7dcee54b5726af600f6a0f559d7a0'
FREEZE_ADOPTION_SHA = '4167ce0faa5afccfad32cde63a31f3b82e23acca263f03363cd2b2d564dc7a4e'
BASE_PINS = {
    'rmm1_builder': '80e415d38b2e5caf519e3a74a2c6327437d0e975a40fe3ce5c1aa24d09d85a68',
    'synthetic_fixtures': '751a05b9010c474e1026d4e2a3c36514135244db71782ba6295991573708deba',
    'fold_kernel': KERNEL_SHA,
    'artificial_inputs': '4189965f0c67824d1c6fdeffcd6d9589e88f4547ce8aae4222ed30cd56832713',
}
INGRESS_NAMES = (
    'lease', 'paths', 'durable_lease', 'authenticated_buffer', 'context_manifest',
    'matrix_contract', 'fitfree_ingress', 'windows_real_runner_disabled', 'test_fitfree_ingress',
)
SUPPORT_NAMES = ('rmm1_builder', 'synthetic_fixtures', 'fold_kernel', 'artificial_inputs')


def need(ok, code):
    if not ok:
        raise RuntimeError(code)


def sha(body):
    return hashlib.sha256(body).hexdigest()


def main():
    need(sys.implementation.name == 'cpython' and sys.version_info[:3] == (3, 13, 7), 'CPYTHON_3137_REQUIRED')
    need(sys.flags.isolated and sys.flags.no_site and sys.dont_write_bytecode and sys.flags.optimize == 0,
         'ISOLATED_NO_SITE_NO_BYTECODE_NO_OPTIMIZE_REQUIRED')
    need(len(sys.argv) == 2 and re.fullmatch(r'[a-z0-9-]{1,48}', sys.argv[1]), 'EXACT_FRESH_LABEL_REQUIRED')
    out = (REPO / 'reports/research-rmm1-ingress' / sys.argv[1]).resolve()
    workflow = REPO / '.github/workflows/check-rmm1-fitfree-ingress.yml'
    ingress_sources = {n: HERE / (n + '.py') for n in INGRESS_NAMES}
    support_sources = {
        'rmm1_builder': HERE.parent / 'rmm1_builder.py',
        'synthetic_fixtures': HERE.parent / 'synthetic_fixtures.py',
        'fold_kernel': FOLDS / 'fold_kernel.py',
        'artificial_inputs': FOLDS / 'artificial_inputs.py',
    }
    metadata = [
        MANIFEST, EVIDENCE / 'README.md', EVIDENCE / 'IMPLEMENTATION_BOUNDARY.md',
        EVIDENCE / 'PROPOSED_REAL_IO_AND_LEASE.json', EVIDENCE / 'SYNTHETIC_SCOPE.json',
        EVIDENCE / 'WINDOWS_REAL_RUNNER_PROPOSAL.json', EVIDENCE / 'MATRIX_ARTIFACT_CONTRACT.json',
        workflow, RUNNER,
    ]
    frozen = [FREEZE / name for name in (
        'FROZEN_CONTRACT.json', 'SOURCE_SPECIFICATION.md', 'ADOPTION_RECORD.md',
        'FREEZE_MANIFEST.json', 'INDEPENDENT_FREEZE_ACCEPTANCE.md')]
    fold_pins = [FOLDS_EVIDENCE / 'PUBLICATION_MANIFEST.json', FOLDS_EVIDENCE / 'INDEPENDENT_IMPLEMENTATION_ACCEPTANCE.json']
    paths = [*ingress_sources.values(), *support_sources.values(), *metadata, *frozen, *fold_pins]
    for p in (out, *paths):
        for parent in (p, *Path(p).parents):
            need(not Path(parent).is_symlink() and not Path(parent).is_junction(), 'LINK_OR_JUNCTION_REFUSED')
    need(out.is_relative_to(REPO.resolve()) and out == out.absolute(), 'OUTPUT_SCOPE_REFUSED')
    out.mkdir(parents=True, exist_ok=False)
    test_root = out / 'test-root'
    test_root.mkdir()
    os.environ['INGRESS_TEST_ROOT'] = str(test_root.resolve())
    allowed = {p.resolve() for p in paths}
    stdlib = Path(sysconfig.get_path('stdlib')).resolve()
    reads, blocked = [], []

    def guard(event, args):
        if event.startswith(('socket.', 'subprocess.', 'os.system', 'os.exec', 'os.spawn', 'os.posix_spawn', 'os.fork', 'pty.spawn', 'ctypes.')):
            blocked.append(event)
            raise RuntimeError('NETWORK_OR_PROCESS_REFUSED')
        if event == 'import' and args[0].split('.')[0] in (
                'numpy', 'scipy', 'sklearn', 'joblib', 'cloudpickle', 'narwhals', 'threadpoolctl', 'requests', 'urllib', 'http', 'ctypes'):
            # paths.py may import ctypes only on Windows inside a function; still deny top-level.
            if args[0].split('.')[0] == 'ctypes' and sys.platform.startswith('win'):
                reads.append('ctypes-windows-reparse-check')
                return
            blocked.append(event + ':' + args[0])
            raise RuntimeError('SCIENTIFIC_OR_NETWORK_IMPORT_REFUSED')
        if event == 'open':
            path = args[0]
            if isinstance(path, int):
                blocked.append('fd-open')
                raise RuntimeError('FD_OPEN_REFUSED')
            raw = os.fsdecode(path) if isinstance(path, (bytes, bytearray)) else path
            # Require absolute paths only (POSIX absolute or Windows drive/UNC). No basename/FD exceptions.
            is_abs = isinstance(raw, str) and (raw.startswith('/') or raw.startswith('\\\\') or (len(raw) >= 3 and raw[1] == ':' and raw[2] in '\\/'))
            if not is_abs:
                blocked.append('relative:' + str(raw))
                raise RuntimeError('RELATIVE_OPEN_REFUSED')
            p = Path(raw).resolve()
            mode, flags = args[1:3]
            writing = isinstance(mode, str) and any(c in mode for c in 'wax+') or isinstance(flags, int) and bool(flags & (os.O_WRONLY | os.O_RDWR | os.O_CREAT | os.O_TRUNC | os.O_APPEND))
            reading = not writing or isinstance(mode, str) and ('r' in mode or '+' in mode) or isinstance(flags, int) and flags & os.O_RDWR
            if writing and not p.is_relative_to(out):
                blocked.append(str(p))
                raise RuntimeError('UNDECLARED_WRITE')
            if reading:
                standard = p.is_relative_to(stdlib) and not p.is_relative_to(stdlib / 'site-packages')
                temp_ok = p.is_relative_to(out)
                entropy = p in {Path('/dev/urandom'), Path('/dev/random')}
                if p not in allowed and not standard and not temp_ok and not entropy:
                    blocked.append(str(p))
                    raise RuntimeError('UNDECLARED_READ')
                reads.append(str(p))

    sys.addaudithook(guard)
    manifest_body = MANIFEST.read_bytes()
    pins = json.loads(manifest_body)
    need(pins['historicalExecutionAllowed'] is False and pins['realRawProcessingAllowed'] is False, 'SYNTHETIC_SCOPE_REQUIRED')
    need(pins['targetsAllowed'] is False and pins['estimatorFitsAllowed'] is False, 'FIT_TARGET_SCOPE_REQUIRED')
    need(set(pins['ingressSources']) == set(INGRESS_NAMES), 'EXACT_INGRESS_SOURCE_SET_REQUIRED')
    need(set(pins['supportSources']) == set(SUPPORT_NAMES), 'EXACT_SUPPORT_SOURCE_SET_REQUIRED')
    need({(REPO / x['path']).absolute() for x in pins['members']} == set(paths) - {MANIFEST}, 'EXACT_PACKAGE_REQUIRED')
    member_pins = {}
    for item in pins['members']:
        p = REPO / item['path']
        body = p.read_bytes()
        need(sha(body) == item['sha256'] and len(body) == item['bytes'], 'PACKAGE_PIN_CHANGED')
        member_pins[p] = sha(body)
    scope = json.loads((EVIDENCE / 'SYNTHETIC_SCOPE.json').read_bytes())
    need(scope['realRawProcessingAllowed'] is False and scope['separateCoordinatorAcceptRequiredForReal'] is True, 'SCOPE_DOCUMENT_CHANGED')
    proposed = json.loads((EVIDENCE / 'PROPOSED_REAL_IO_AND_LEASE.json').read_bytes())
    need(proposed['executionAuthorizedNow'] is False, 'PROPOSED_CONTRACT_MUST_STAY_UNAUTHORIZED')
    need(proposed['lease']['maxAuthorizedRawReads'] == 1, 'PROPOSED_LEASE_READ_BOUND_CHANGED')
    need(proposed['lease']['verifyAndConsumeSameBuffer'] is True, 'PROPOSED_LEASE_BUFFER_RULE_CHANGED')
    win = json.loads((EVIDENCE / 'WINDOWS_REAL_RUNNER_PROPOSAL.json').read_bytes())
    need(win['executionAuthorizedNow'] is False, 'WINDOWS_PROPOSAL_MUST_STAY_DISABLED')
    matrix = json.loads((EVIDENCE / 'MATRIX_ARTIFACT_CONTRACT.json').read_bytes())
    need(matrix['widths'] == {'F14': 141, 'F10': 101, 'B2': 11} and matrix['folds'] == 7, 'MATRIX_CONTRACT_PIN_CHANGED')
    registry_body = (FREEZE / 'FROZEN_CONTRACT.json').read_bytes()
    need(sha(registry_body) == REGISTRY_SHA, 'FROZEN_REGISTRY_CHANGED')
    registry = json.loads(registry_body)
    for item in registry['operativeMembers'] + [registry['preparationManifest'], registry['independentAcceptance']]:
        p = (FREEZE / item['path']).absolute()
        need(p in frozen, 'FREEZE_PATH_REFUSED')
        need(sha(p.read_bytes()) == item['sha256'], 'FROZEN_MEMBER_CHANGED')
    need(sha((FREEZE / 'SOURCE_SPECIFICATION.md').read_bytes()) == FREEZE_SOURCE_SHA, 'FREEZE_SOURCE_CHANGED')
    need(sha((FREEZE / 'ADOPTION_RECORD.md').read_bytes()) == FREEZE_ADOPTION_SHA, 'FREEZE_ADOPTION_CHANGED')
    executed, modules = {}, {}
    load_order = list(SUPPORT_NAMES) + list(INGRESS_NAMES)
    source_map = {**support_sources, **ingress_sources}
    for name in load_order:
        p = source_map[name]
        body = p.read_bytes()
        digest = sha(body)
        if name in BASE_PINS:
            need(digest == BASE_PINS[name], 'SUPPORT_SOURCE_PIN_CHANGED')
        if name == 'fold_kernel':
            need(digest == KERNEL_SHA, 'KERNEL_BYTES_CHANGED')
        pin = pins['ingressSources' if name in INGRESS_NAMES else 'supportSources'][name]
        need(pin['path'] == p.relative_to(REPO).as_posix() and digest == pin['sha256'] and len(body) == pin['bytes'], 'SOURCE_PIN_CHANGED')
        m = types.ModuleType(name)
        m.__file__ = str(p)
        sys.modules[name] = m
        exec(compile(body, str(p), 'exec'), m.__dict__)
        executed[name] = digest
        modules[name] = m
    stream = io.StringIO()
    suite = unittest.defaultTestLoader.loadTestsFromModule(modules['test_fitfree_ingress'])
    result = unittest.TextTestRunner(stream=stream, verbosity=2).run(suite)
    artifacts = {}
    if result.wasSuccessful() and not blocked:
        preview_root = out / 'synthetic-run'
        lease_dir = out / 'synthetic-lease'
        report_run = modules['fitfree_ingress'].run_synthetic_from_rows(
            modules['fold_kernel'], modules['artificial_inputs'].make()[0], preview_root,
            lease_id='runner-synthetic-01', lease_dir=str(lease_dir))
        summary = {
            'status': 'SYNTHETIC_FIT_FREE_INGRESS_BOUNDARY_QUALIFICATION',
            'leaseState': report_run['session'].state,
            'games': len(report_run['result']['ledger']),
            'folds': len(report_run['result']['views']),
            'estimatorFits': 0,
            'targetsRead': False,
            'predictionCoverage': 'NOT_RUN',
            'realRawProcessed': False,
            'matrixWidths': sorted({d['columns'] for d in report_run['ledgers']['matrixDigests']}),
            'matrixContract': report_run['ledgers']['matrixContract'],
            'contextManifestSha256': report_run['context'].sha256,
            'artifacts': report_run['artifacts'],
            'authorizationLayers': {
                'syntheticQualification': True,
                'publicationMerge': False,
                'realExecution': False,
            },
        }
        data = (json.dumps(summary, sort_keys=True, indent=2) + '\n').encode()
        (out / 'synthetic-summary.json').write_bytes(data)
        artifacts['synthetic-summary.json'] = {'bytes': len(data), 'sha256': sha(data)}
    for p, digest in member_pins.items():
        need(sha(p.read_bytes()) == digest, 'POSTRUN_PACKAGE_CHANGED')
    for name, p in source_map.items():
        need(sha(p.read_bytes()) == executed[name], 'POSTRUN_SOURCE_CHANGED')
    need(MANIFEST.read_bytes() == manifest_body, 'POSTRUN_MANIFEST_CHANGED')
    success = result.wasSuccessful() and not blocked
    report = {
        'status': 'PASS' if success else 'FAIL',
        'tests': result.testsRun,
        'failures': len(result.failures),
        'errors': len(result.errors),
        'skipped': len(result.skipped),
        'publicationManifestSha256': sha(manifest_body),
        'registrySha256': REGISTRY_SHA,
        'kernelSha256': KERNEL_SHA,
        'baseMain': 'bb41510',
        'sources': executed,
        'artifacts': artifacts,
        'reads': reads,
        'blocked': blocked,
        'historicalPayloadReads': 0,
        'realRawProcessed': False,
        'targetReads': 0,
        'estimatorFits': 0,
        'syntheticFitsUsed': 0,
        'researchFitsUsed': 0,
        'sealed2025Read': False,
        'authorizationLayers': {
            'syntheticBoundaryQualification': bool(success),
            'publicationMergeAuthorized': False,
            'realExecutionAuthorized': False,
        },
    }
    (out / 'tests.txt').write_text(stream.getvalue(), encoding='utf8')
    (out / 'report.json').write_text(json.dumps(report, indent=2) + '\n', encoding='utf8')
    print(json.dumps({k: v for k, v in report.items() if k not in ('sources', 'reads')}))
    if not success:
        raise SystemExit(1)


if __name__ == '__main__':
    main()
