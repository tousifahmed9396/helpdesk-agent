import json
import pathlib
import time
from src.agent import classify_ticket

GOLDEN = json.loads(pathlib.Path('tests/golden/classify.json').read_text())


def test_classification_accuracy():
    failures = []
    for case in GOLDEN:
        got = classify_ticket(case['ticket'])
        if got != case['expected']:
            failures.append((case['id'], case['expected'], got))
        time.sleep(1)  # stay under free-tier rate limits
    accuracy = 1 - len(failures) / len(GOLDEN)
    assert accuracy >= 0.9, f'accuracy {accuracy:.2f}, failures: {failures}'
