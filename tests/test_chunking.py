import httpx
from src.mcp_server.ticket_tools import service_status
from src.rag.chunking import chunk_words


def test_short_text_gives_one_chunk():
    assert len(chunk_words('one two three', size=10, overlap=2)) == 1


def test_chunks_overlap():
    text = ' '.join(str(i) for i in range(100))
    chunks = chunk_words(text, size=40, overlap=10)
    assert chunks[0].split()[-10:] == chunks[1].split()[:10]


class FakeResponse:
    def __init__(self, status_code: int, payload=None):
        self.status_code = status_code
        self._payload = payload or {'authenticated': True}

    def json(self):
        return self._payload


def test_service_status_retries_500_then_succeeds(monkeypatch):
    calls = []
    responses = [FakeResponse(500), FakeResponse(200, {'authenticated': True})]

    def fake_get(url, headers=None, timeout=5):
        calls.append(url)
        return responses.pop(0)

    monkeypatch.setattr(httpx, 'get', fake_get)
    monkeypatch.setattr('time.sleep', lambda *_: None)

    result = service_status('https://example.test/bearer', 'demo-token')
    assert result == {'ok': True, 'data': {'authenticated': True}}
    assert len(calls) == 2


def test_service_status_does_not_retry_404(monkeypatch):
    calls = []

    def fake_get(url, headers=None, timeout=5):
        calls.append(url)
        return FakeResponse(404)

    monkeypatch.setattr(httpx, 'get', fake_get)
    monkeypatch.setattr('time.sleep', lambda *_: None)

    result = service_status('https://example.test/bearer', 'demo-token')
    assert result == {'error': 'client error 404'}
    assert len(calls) == 1
