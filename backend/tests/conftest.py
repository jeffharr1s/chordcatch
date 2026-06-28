"""Shared pytest fixtures for ChordCatch backend tests."""
import os
import pytest
import requests

EXTERNAL_BASE = os.environ.get(
    "EXPO_PUBLIC_BACKEND_URL", "https://song-notate.preview.emergentagent.com"
).rstrip("/")
INTERNAL_BASE = "http://localhost:8001"
SAMPLE_AUDIO = "/tmp/audio/sample.mp3"


@pytest.fixture(scope="session")
def base_url():
    """Default external URL used for the bulk of the tests."""
    return EXTERNAL_BASE


@pytest.fixture(scope="session")
def internal_url():
    return INTERNAL_BASE


@pytest.fixture
def api_client():
    s = requests.Session()
    return s


@pytest.fixture(scope="session")
def sample_audio_path():
    assert os.path.exists(SAMPLE_AUDIO), f"Missing sample audio: {SAMPLE_AUDIO}"
    return SAMPLE_AUDIO
