"""Choose isolated test storage before pytest imports app/engine/store modules."""
import os
import tempfile
from pathlib import Path

_TEST_STORAGE = None
if os.environ.get('RESUME_MODE', 'local') != 'production':
    _TEST_STORAGE = tempfile.TemporaryDirectory(prefix='resume-pytest-')
    os.environ['RESUME_DATA_DIR'] = str(Path(_TEST_STORAGE.name))
    os.environ['RESUME_RUN_WORKER'] = '0'


import pytest  # noqa: E402


@pytest.fixture(autouse=True)
def _fresh_tier_cache():
    # credits.tier caches confirmed tiers per token; tests reuse tokens with different answers.
    import credits
    credits._tiers.clear()
    yield
