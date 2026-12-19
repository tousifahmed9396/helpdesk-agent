import json
import os
import pathlib
import time
from src.agent import classify_ticket

GOLDEN = json.loads(pathlib.Path('tests/golden/classify.json').read_text())


def _write_report(payload: dict) -> None:
    report_path = os.getenv('EVAL_REPORT_PATH')
    if report_path:
        pathlib.Path(report_path).write_text(
            json.dumps(payload, indent=2),
            encoding='utf-8',
        )


def test_classification_accuracy():
    failures = []
    completed = 0
    error_message = None
    try:
        for case in GOLDEN:
            got = classify_ticket(case['ticket'])
            completed += 1
            if got != case['expected']:
                failures.append(
                    {
                        'id': case['id'],
                        'expected': case['expected'],
                        'got': got,
                        'ticket': case['ticket'],
                    }
                )
            time.sleep(1)  # stay under free-tier rate limits
    except Exception as exc:
        error_message = f'{type(exc).__name__}: {exc}'
        raise
    finally:
        total = len(GOLDEN)
        passed = completed - len(failures)
        accuracy = (passed / total) if total else 0.0
        _write_report(
            {
                'total': total,
                'completed': completed,
                'passed': passed,
                'failed': len(failures),
                'accuracy': round(accuracy, 4),
                'threshold': 0.9,
                'threshold_met': error_message is None and completed == total and accuracy >= 0.9,
                'failures': failures,
                'error': error_message,
            }
        )

    accuracy = 1 - len(failures) / len(GOLDEN)
    assert accuracy >= 0.9, (
        f"accuracy {accuracy:.2f}, failures: {[(f['id'], f['expected'], f['got']) for f in failures]}"
    )
