"""Historical/synthetic matrix artifact contract: deterministic inspectable matrices/ledgers."""
from dataclasses import asdict
import hashlib
import json

from lease import require

MATRIX_WIDTHS = {'F14': 141, 'F10': 101, 'B2': 11}


def sha256_hex(body):
    return hashlib.sha256(body).hexdigest()


def serialized(value):
    return (json.dumps(value, sort_keys=True, separators=(',', ':'), allow_nan=False,
                       default=lambda x: sorted(x) if isinstance(x, frozenset) else asdict(x) if hasattr(x, '__dataclass_fields__') else str(x)) + '\n').encode()


def validate_matrix_artifact(kernel, result):
    """Validate every encoded row width, seven folds, and forbid targets/coeffs/preds/HFA numerics."""
    require(result.get('targetsRead') is False, 'TARGETS_PRESENT')
    require(result.get('estimatorFits') == 0, 'ESTIMATOR_FITS_PRESENT')
    require(result.get('modelsSelected') is False, 'MODEL_SELECTION_PRESENT')
    require(len(result['views']) == 7, 'SEVEN_FOLDS_REQUIRED')
    require(all(item.get('predictionStatus') == 'NOT_RUN' and item.get('targetStatus') == 'NOT_READ' for item in result['ledger']),
            'PREDICTION_OR_TARGET_STATUS_INVALID')
    digests = []
    for name, view in result['views']:
        for key, matrix in view['matrices'].items():
            family = key.split('_', 1)[0]
            require(family in MATRIX_WIDTHS, 'UNKNOWN_MATRIX_FAMILY')
            for role in ('training', 'evaluation'):
                items = matrix[role]
                require(bool(items), 'EMPTY_MATRIX_ROLE')
                for item in items:
                    require(len(item.values) == MATRIX_WIDTHS[family], 'MATRIX_WIDTH_MISMATCH')
                    require(item.status in ('MODEL', 'HFA_FALLBACK_UNSEEN_STATE'), 'ROUTE_STATUS_INVALID')
                    require(not hasattr(item, 'hfa_numeric'), 'HFA_NUMERIC_FABRICATION')
                    require(not hasattr(item, 'prediction'), 'PREDICTION_FIELD_FORBIDDEN')
                    require(not hasattr(item, 'coefficients'), 'COEFFICIENT_FIELD_FORBIDDEN')
                    require(not hasattr(item, 'target'), 'TARGET_FIELD_FORBIDDEN')
                digests.append({
                    'fold': name, 'matrix': key, 'role': role,
                    'rows': len(items), 'columns': MATRIX_WIDTHS[family],
                    'columnOrder': list(kernel.column_names(family)),
                    'encodedSha256': sha256_hex(serialized(items)),
                    'everyRowWidthValidated': True,
                })
    final = result['finalInputPreview']
    for key, matrix in final['matrices'].items():
        family = key.split('_', 1)[0]
        for role in ('training', 'evaluation'):
            items = matrix[role]
            for item in items:
                require(len(item.values) == MATRIX_WIDTHS[family], 'MATRIX_WIDTH_MISMATCH')
                require(not hasattr(item, 'hfa_numeric'), 'HFA_NUMERIC_FABRICATION')
            digests.append({
                'fold': 'UNSELECTED_DEVELOPMENT_TO_EXPLORATORY', 'matrix': key, 'role': role,
                'rows': len(items), 'columns': MATRIX_WIDTHS[family],
                'columnOrder': list(kernel.column_names(family)),
                'encodedSha256': sha256_hex(serialized(items)),
                'everyRowWidthValidated': True,
            })
    return {
        'status': 'FIT_FREE_MATRIX_ARTIFACT_CONTRACT',
        'folds': 7,
        'widths': MATRIX_WIDTHS,
        'targets': False,
        'coefficients': False,
        'predictions': False,
        'hfaNumericFabricated': False,
        'predictionCoverage': 'NOT_RUN',
        'matrixDigests': digests,
    }
