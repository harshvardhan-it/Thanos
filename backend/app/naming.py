"""Display-name hygiene for model registry entries.

Model IDs intentionally keep their provider suffixes (for example
`vendor/model:free`) because those are routing identifiers. The human-readable
display name should not advertise the free-tier tag.
"""

import re

_FREE_SUFFIX = re.compile(
    r"\s*(?:\(\s*(?:free|open)\s*\)|\[\s*(?:free|open)\s*\]|\s+[—–-]\s*(?:free|open)\s*)\s*$",
    re.IGNORECASE,
)


def clean_display_name(name: str) -> str:
    """Remove a trailing free/open tier tag from a model display name."""
    cleaned = _FREE_SUFFIX.sub("", name.strip())
    return cleaned or "Unnamed model"