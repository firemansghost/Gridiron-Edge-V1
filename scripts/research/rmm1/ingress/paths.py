"""Absolute canonical path checks; refuse symlink/junction/reparse redirects."""
import os
from pathlib import Path

from lease import LeaseStop, require


def is_reparse_or_link(path):
    p = Path(path)
    if p.is_symlink():
        return True
    try:
        if p.is_junction():
            return True
    except (AttributeError, NotImplementedError, OSError):
        pass
    # Windows reparse points can appear as FILE_ATTRIBUTE_REPARSE_POINT without is_junction().
    if os.name == 'nt':
        try:
            import ctypes
            GetFileAttributesW = ctypes.windll.kernel32.GetFileAttributesW
            GetFileAttributesW.argtypes = [ctypes.c_wchar_p]
            GetFileAttributesW.restype = ctypes.c_uint32
            attrs = GetFileAttributesW(str(p))
            FILE_ATTRIBUTE_REPARSE_POINT = 0x400
            INVALID = 0xFFFFFFFF
            if attrs != INVALID and attrs & FILE_ATTRIBUTE_REPARSE_POINT:
                return True
        except Exception:
            pass
    return False


def require_absolute_canonical(path, code='PATH_NOT_ABSOLUTE_CANONICAL'):
    require(type(path) is str and bool(path), 'PATH_REQUIRED')
    raw = Path(path)
    require(raw.is_absolute(), code)
    for parent in (raw, *raw.parents):
        if parent.exists() and is_reparse_or_link(parent):
            raise LeaseStop('LINK_JUNCTION_OR_REPARSE_REFUSED')
    resolved = raw.resolve(strict=False)
    require(str(resolved) == str(Path(os.path.normpath(str(raw)))), code)
    require(resolved.is_absolute(), code)
    return resolved


def refuse_non_regular_file(path):
    target = require_absolute_canonical(path)
    if not target.exists() or not target.is_file() or is_reparse_or_link(target):
        raise LeaseStop('RAW_PATH_NOT_REGULAR_FILE')
    return target
