# Helpdesk Agent Workbench

A standalone Python implementation of the **Helpdesk Agent Project** alongside an interactive full-stack TypeScript/React workbench. Both versions implement a LangGraph triage workflow, an MCP tool server with SQLite lookup and exponential-backoff HTTP retries, a chunked RAG policy pipeline with Hit@3 experiments, and a 25-case golden evaluation suite with GitHub Actions CI.

---

## Quick Start (Standalone Python Project)

Run from the root of the extracted repository:

```bash
python3 -m venv .venv
source .venv/bin/activate          # Windows: .venv\Scripts\activate
pip install -r requirements.txt
cp .env.example .env               # Add your GOOGLE_API_KEY
python data/seed_db.py
```

---

## File-by-File Local Run Explanation

| File | Role | How to Run / Usage |
| :--- | :--- | :--- |
| `requirements.txt` | Full Python dependency list (`langgraph`, `langchain-google-genai`, `langchain-mcp-adapters`, `mcp`, `chromadb`, `sentence-transformers`, `pytest`, `python-dotenv`, `httpx`). | `pip install -r requirements.txt` |
| `requirements-ci.txt` | Lightweight CI dependencies excluding `chromadb` / `sentence-transformers` for fast GitHub Actions test runs. | `pip install -r requirements-ci.txt` |
| `pytest.ini` | Sets `pythonpath = .` so `from src...` imports work cleanly when invoking `pytest` from the project root. | Used automatically by `pytest -q` |
| `data/seed_db.py` | Creates `data/tickets.db` with the `tickets` SQLite table and seeds 5 sample helpdesk tickets. | `python data/seed_db.py` |
| `src/agent.py` | Defines `TriageState`, `classify_ticket`, `mcp_lookup_node`, `retrieve_node` (ChromaDB when installed, keyword fallback in CI), and the compiled LangGraph `StateGraph` using `ChatGoogleGenerativeAI`. | `python -m src.agent` |
| `src/mcp_server/ticket_tools.py` | Tool business logic: `lookup_ticket(ticket_id)` against SQLite and `service_status(url, token)` with exponential backoff on `5xx`/network errors and fast-fail on `4xx`. | Imported by `server.py` and `tests/test_chunking.py` |
| `src/mcp_server/server.py` | Official `mcp` Python SDK (`FastMCP('helpdesk-tools')`) server exposing `get_ticket` and `check_service` over stdio. | `python src/mcp_server/server.py` (or spawned by `try_client.py`) |
| `src/mcp_server/try_client.py` | Spawns `src/mcp_server/server.py` over stdio via `MultiServerMCPClient`, lists tools, and invokes `get_ticket(1)` and `check_service()`. | `python -m src.mcp_server.try_client` |
| `docs/*.md` | Six IT policy Markdown files (`vpn_policy.md`, `password_policy.md`, `laptop_policy.md`, `wifi_guide.md`, `software_requests.md`, `incident_process.md`). | Indexed by RAG experiments & agent retrieval |
| `src/rag/chunking.py` | Sliding-window word chunker `chunk_words(text, size, overlap)`. | Imported by `experiments.py`, `agent.py`, and `tests/test_chunking.py` |
| `src/rag/experiments.py` | Ingests `docs/*.md` into in-memory `chromadb`, compares `minilm` vs. `bge_small` embeddings across chunk sizes `100` and `300`, and prints `hit@3` over 15 policy questions. | `python -m src.rag.experiments` *(first run downloads HuggingFace embedding weights)* |
| `tests/golden/classify.json` | 25 labeled golden classification cases across `access`, `network`, `hardware`, and `other`. | Loaded by `tests/test_agent_eval.py` |
| `tests/test_chunking.py` | Deterministic `pytest` unit tests for `chunk_words` overlap and `service_status` monkeypatched `500 -> 200` retry vs. `404` no-retry. | `pytest tests/test_chunking.py -q` |
| `tests/test_agent_eval.py` | Calls `classify_ticket` on all 25 golden cases (`time.sleep(1)` between calls) and asserts `accuracy >= 0.90`. | `pytest -q` |
| `.github/workflows/eval.yml` | GitHub Actions workflow running `pytest -q` on push/PR using `secrets.GOOGLE_API_KEY`. | Add `GOOGLE_API_KEY` in GitHub Repo Settings -> Secrets |
| `DECISIONS.md` | Engineering decision log explaining why each fact belongs in System Prompt, RAG Index, Ontology/Structured Data, or Deterministic Code. | Reference documentation |

---

## How the Python Project Differs from the Web App

If you run both the interactive web console (`server.ts`) and the standalone Python codebase (`src/`), note these intentional stack differences:

1. **LLM SDK & Models**:
   - **Python (`src/agent.py`)**: Uses `langchain-google-genai` (`ChatGoogleGenerativeAI`) with `gemini-3.5-flash-lite` and reads `GOOGLE_API_KEY`.
   - **Web App (`server.ts`)**: Uses the `@google/genai` TypeScript SDK (`ai.interactions.create`) with `gemini-3.5-flash-lite` for fast classification/probes and `gemini-4-hydrogen` (with automatic fallback) for handler replies, reading `GEMINI_API_KEY`.
2. **LangGraph Execution & Node Order**:
   - **Python (`src/agent.py`)**: Runs LangGraph Python with edge order `START -> classify -> mcp_lookup -> retrieve -> [handler] -> END`.
   - **Web App (`server.ts`)**: Runs `@langchain/langgraph` (LangGraph.js) with edge order `START -> mcp_lookup -> retrieve -> classify -> [handler] -> END`, streaming node-by-node state snapshots to the UI.
3. **MCP Client Integration**:
   - **Python (`src/mcp_server/`)**: `server.py` runs `FastMCP` over stdio and `try_client.py` connects via `langchain-mcp-adapters`; `src/agent.py` calls `lookup_ticket` synchronously for simplicity in `pytest`.
   - **Web App (`mcp-server.ts` + `server.ts`)**: Spawns a real `@modelcontextprotocol/sdk` stdio server (`mcp-server.ts`) and routes the LangGraph `mcp_lookup` node, UI tool testers, and health check through `Client.callTool()`, logging every invocation and attempt count.
4. **RAG Vector Store & Embeddings**:
   - **Python (`src/rag/experiments.py`)**: Uses `chromadb` with local sentence-transformer models (`DefaultEmbeddingFunction` MiniLM vs. `BAAI/bge-small-en-v1.5`).
   - **Web App (`server.ts`)**: Compares in-memory lexical BM25 against `@google/genai` `gemini-embedding-2` (`RETRIEVAL_QUERY` / `RETRIEVAL_DOCUMENT` cosine similarity) across editable benchmark questions, with JSON export.
5. **Evaluation & Rate-Limit Handling**:
   - **Python (`tests/test_agent_eval.py`)**: Calls `classify_ticket()` directly across the 25 golden cases with `time.sleep(1)` pacing.
   - **Web App (`EvalSuiteView.tsx`)**: Streams all 25 cases through the full LangGraph `StateGraph` via SSE with exponential-backoff retries on `429`/transient errors and persistent per-failure `agent / tool / data` diagnosis notes.
