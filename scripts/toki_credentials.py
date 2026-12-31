"""Local key discovery. Never read keys here or expose their paths to clients."""
import os
from pathlib import Path

KEY = Path("secrets") / "google-service-account.json"


def resolve(root, explicit=None, *, allow_siblings=True):
    """Return a file path and a display-safe label. An override is authoritative."""
    if explicit is not None:
        return Path(explicit).expanduser(), "Command-line key"
    override = os.environ.get("TOKI_SA_KEY", "").strip()
    if override:
        return Path(override).expanduser(), "Configured key"
    root = Path(root)
    default = root / KEY
    if default.is_file():
        return default, "Project key"
    if allow_siblings:
        for name in ("TokiMenuLive", "TokiMenu"):
            sibling = root.parent / name / KEY
            if sibling.is_file():
                return sibling, name + " folder"
    return default, "Project key missing"
