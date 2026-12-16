from pathlib import Path
import chromadb
from chromadb.utils import embedding_functions
from src.rag.chunking import chunk_words

EMBEDDERS = {
    'minilm': embedding_functions.DefaultEmbeddingFunction(),
    'bge_small': embedding_functions.SentenceTransformerEmbeddingFunction(
        model_name='BAAI/bge-small-en-v1.5'
    ),
}

QUESTIONS = [
    ('How do I reset my VPN password?', 'vpn_policy'),
    ('Why does my VPN disconnect every 10 minutes?', 'vpn_policy'),
    ('How often must corporate passwords be changed?', 'password_policy'),
    ('My account is locked after failed login attempts, what do I do?', 'password_policy'),
    ('I cannot log in to email after resetting my SSO password', 'password_policy'),
    ('What should I do if my laptop battery is swollen?', 'laptop_policy'),
    ('When am I eligible for a standard laptop hardware refresh?', 'laptop_policy'),
    ('How do I fix a Certificate Not Trusted error on Corp-Secure Wi-Fi?', 'wifi_guide'),
    ('Where do visitors get a guest Wi-Fi sponsor code?', 'wifi_guide'),
    ('Which developer IDEs are pre-approved without a ticket?', 'software_requests'),
    ('How long does a new vendor security review take for software?', 'software_requests'),
    ('What happens to unused paid software seats after 60 days?', 'software_requests'),
    ('What is the initial response SLA for a P1 critical outage?', 'incident_process'),
    ('When does a waiting_on_user ticket auto-close?', 'incident_process'),
    ('How do I escalate a P2 ticket that missed its 2-hour SLA?', 'incident_process'),
]

client = chromadb.Client()


def build(tag: str, size: int, overlap: int):
    col = client.create_collection(
        f'docs_{tag}_{size}',
        embedding_function=EMBEDDERS[tag],
    )
    for path in sorted(Path('docs').glob('*.md')):
        chunks = chunk_words(path.read_text(), size, overlap)
        col.add(
            documents=chunks,
            ids=[f'{path.stem}-{i}' for i in range(len(chunks))],
            metadatas=[{'source': path.stem}] * len(chunks),
        )
    return col


def hit_at_3(col) -> float:
    hits = 0
    for question, expected in QUESTIONS:
        res = col.query(query_texts=[question], n_results=3)
        sources = [m['source'] for m in res['metadatas'][0]]
        hits += expected in sources
    return hits / len(QUESTIONS)


if __name__ == '__main__':
    for tag in EMBEDDERS:
        for size in (100, 300):
            col = build(tag, size, overlap=size // 5)
            print(f'{tag:10s} chunk={size:4d} hit@3={hit_at_3(col):.2f}')
