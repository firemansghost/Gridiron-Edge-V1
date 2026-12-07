"""DISABLED Windows real-runner entry. Inventory + refuse only. Never opens raw-f14."""
import json
import sys

from fitfree_ingress import WINDOWS_RAW_CANDIDATE, windows_real_runner_proposal


def main():
    proposal = windows_real_runner_proposal()
    report = {
        'status': 'REFUSED_DISABLED_WINDOWS_REAL_RUNNER',
        'argv': sys.argv[1:],
        'candidatePath': WINDOWS_RAW_CANDIDATE,
        'proposal': proposal,
        'openedRaw': False,
        'parsedRaw': False,
        'message': 'Real Windows ingress is disabled until separate coordinator ACCEPT + context manifest recovery.',
    }
    print(json.dumps(report, indent=2, sort_keys=True))
    raise SystemExit(2)


if __name__ == '__main__':
    main()
