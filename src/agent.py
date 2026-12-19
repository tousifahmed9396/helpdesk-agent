import os
import re
from pathlib import Path
from typing import Optional, TypedDict
from dotenv import load_dotenv
from langchain_google_genai import ChatGoogleGenerativeAI
from langgraph.graph import END, START, StateGraph

from src.mcp_server.ticket_tools import lookup_ticket
from src.rag.chunking import chunk_words

load_dotenv()

if not os.getenv('GOOGLE_API_KEY') and os.getenv('GEMINI_API_KEY'):
    os.environ['GOOGLE_API_KEY'] = os.environ['GEMINI_API_KEY']

CATEGORIES = ['access', 'network', 'hardware', 'other']
_LLM: Optional[ChatGoogleGenerativeAI] = None


def get_llm() -> ChatGoogleGenerativeAI:
    global _LLM
    if _LLM is None:
        _LLM = ChatGoogleGenerativeAI(model='gemini-3.5-flash-lite', temperature=0)
    return _LLM


def _content_to_text(content: object) -> str:
    if isinstance(content, str):
        return content
    if isinstance(content, list):
        parts = []
        for item in content:
            if isinstance(item, str):
                parts.append(item)
            elif isinstance(item, dict) and 'text' in item:
                parts.append(str(item['text']))
        return ' '.join(parts)
    return str(content)


class TriageState(TypedDict):
    ticket: str
    category: str
    ticket_record: Optional[dict]
    context_chunks: list[str]
    reply: str


def classify_ticket(text: str) -> str:
    prompt = (
        'Classify this IT support ticket into exactly one word from: '
        + ', '.join(CATEGORIES)
        + '.\n'
        'Category definitions:\n'
        '- access: logins, passwords, account lockouts, MFA/2FA tokens or security keys used to sign in, permissions, IAM roles, and 403/unauthorized errors.\n'
        '- network: Wi-Fi, VPN, DNS, IP/Ethernet connectivity, packet loss, and TLS connection errors.\n'
        '- hardware: specific physical computer or peripheral faults (screen, battery, keyboard, dock, monitor, fan/overheating, headset).\n'
        '- other: software license/seat requests, security reviews for new tools or extensions, schedule/status questions, and vague requests missing specific details.\n'
        f'Ticket: {text}\nAnswer with the single word only.'
    )
    raw = _content_to_text(get_llm().invoke(prompt).content)
    label = re.sub(r'[^a-z]', '', raw.strip().lower())
    return label if label in CATEGORIES else 'other'

def classify_node(state: TriageState) -> dict:
    return {'category': classify_ticket(state['ticket'])}


def mcp_lookup_node(state: TriageState) -> dict:
    match = re.search(r'(?:ticket\s*#?|#)(\d+)\b', state['ticket'], re.IGNORECASE)
    if not match:
        return {'ticket_record': None}
    ticket_id = int(match.group(1))
    return {'ticket_record': lookup_ticket(ticket_id)}


def retrieve_node(state: TriageState) -> dict:
    docs_paths = sorted(Path('docs').glob('*.md'))
    if not docs_paths:
        return {'context_chunks': []}

    # Prefer ChromaDB when installed locally; fall back to keyword overlap in minimal CI
    try:
        import chromadb

        client = chromadb.Client()
        col = client.get_or_create_collection('agent_policy_docs')
        if col.count() == 0:
            for path in docs_paths:
                chunks = chunk_words(path.read_text(encoding='utf-8'), size=100, overlap=20)
                if chunks:
                    col.add(
                        documents=chunks,
                        ids=[f'{path.stem}-{i}' for i in range(len(chunks))],
                        metadatas=[{'source': path.stem}] * len(chunks),
                    )
        res = col.query(query_texts=[state['ticket']], n_results=3)
        docs = res.get('documents', [[]])[0]
        metas = res.get('metadatas', [[]])[0]
        return {
            'context_chunks': [
                f"[{m.get('source', 'doc')}] {d}" for d, m in zip(docs, metas)
            ]
        }
    except ImportError:
        query_terms = set(re.findall(r'[a-z0-9]+', state['ticket'].lower()))
        scored: list[tuple[int, str]] = []
        for path in docs_paths:
            chunks = chunk_words(path.read_text(encoding='utf-8'), size=100, overlap=20)
            for chunk in chunks:
                chunk_terms = set(re.findall(r'[a-z0-9]+', chunk.lower()))
                overlap_score = len(query_terms & chunk_terms)
                if overlap_score > 0:
                    scored.append((overlap_score, f'[{path.stem}] {chunk}'))
        scored.sort(key=lambda item: item[0], reverse=True)
        return {'context_chunks': [text for _, text in scored[:3]]}


def make_handler(guidance: str):
    def handler(state: TriageState) -> dict:
        context = '\n\n'.join(state.get('context_chunks') or []) or 'No matching policy excerpts.'
        record = state.get('ticket_record')
        record_text = f'\nExisting ticket record: {record}' if record else ''
        prompt = (
            f'You are an IT helpdesk assistant. {guidance}\n'
            f'Policy context:\n{context}{record_text}\n\n'
            f'Ticket: {state["ticket"]}\nReply in 3 short steps.'
        )
        reply_text = _content_to_text(get_llm().invoke(prompt).content).strip()
        return {'reply': reply_text}

    return handler


def build_graph():
    g = StateGraph(TriageState)
    g.add_node('classify', classify_node)
    g.add_node('mcp_lookup', mcp_lookup_node)
    g.add_node('retrieve', retrieve_node)
    g.add_node('access', make_handler('Focus on account, password and permission issues.'))
    g.add_node('network', make_handler('Focus on Wi-Fi, VPN and connectivity issues.'))
    g.add_node('hardware', make_handler('Focus on laptops, peripherals and device faults.'))
    g.add_node('other', make_handler('Handle general requests and ask for missing details.'))

    g.add_edge(START, 'classify')
    g.add_edge('classify', 'mcp_lookup')
    g.add_edge('mcp_lookup', 'retrieve')
    g.add_conditional_edges(
        'retrieve',
        lambda s: s['category'],
        {c: c for c in CATEGORIES},
    )
    for c in CATEGORIES:
        g.add_edge(c, END)
    return g.compile()


if __name__ == '__main__':
    app = build_graph()
    out = app.invoke(
        {
            'ticket': 'Ticket #1: I cannot log in to my email after the password reset',
            'category': '',
            'ticket_record': None,
            'context_chunks': [],
            'reply': '',
        }
    )
    print('Category:', out['category'])
    print('Ticket record:', out['ticket_record'])
    print('Reply:\n', out['reply'])
