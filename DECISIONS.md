# Knowledge Placement Decisions (`DECISIONS.md`)

When building an enterprise helpdesk agent, every fact must live in the layer best suited to its volatility, structure, and precision requirements: **Prompt**, **RAG Index**, or **Ontology / Structured Data**.

## 1. Category-to-Owning-Team Mapping
- **Decision:** Structured Data / Ontology (not RAG)
- **Reason:** Small, stable lookup table (`access -> IAM Desk`, `network -> NetOps`, `hardware -> Workplace IT`, `other -> Service Desk`). Fuzzy semantic retrieval could misroute an account lockout to Hardware; exact key lookup guarantees deterministic routing.
- **Open Question:** Should priority-to-SLA escalation matrices live in the same ontology graph (`rdflib` / SQL)?

## 2. Ticket Classification Categories & Output Format
- **Decision:** System Prompt (not RAG)
- **Reason:** Short, behavioral contract (`access`, `network`, `hardware`, `other` single-word constraint). Prompts govern runtime formatting and fallback behavior (`else 'other'`) directly in the LLM inference step without retrieval overhead.

## 3. IT Policy Procedures (VPN Reset, Password Rotation, Swollen Battery Safety)
- **Decision:** RAG Index (`docs/*.md` chunked into Chroma)
- **Reason:** Multi-paragraph prose documents (300–600 words each) that evolve as vendors, portals, and compliance windows change. Putting all six policies inside every prompt wastes context tokens and degrades attention; retrieving top-3 chunks keeps prompts focused and grounded.

## 4. Live Ticket Records (`id`, `title`, `status`, `assignee`)
- **Decision:** Structured Data via MCP Tool (`data/tickets.db` -> `get_ticket`)
- **Reason:** Transactional state changes minute-by-minute (`open` -> `in_progress` -> `closed`). Embedding mutable ticket rows in a vector index creates stale reads; exposing an authoritative SQLite lookup over MCP ensures fresh, exact-ID queries.

## 5. Ticket Severity SLAs and Lifecycle State Transitions
- **Decision:** Ontology / Structured Table (currently summarized in `incident_process.md`, target for RDF/SPARQL)
- **Reason:** Formal relationships (`P1` -> `15 min SLA` -> `@it-oncall`, `waiting_on_user` -> `auto-close 7 days`) are invariant business rules. Modeling them as structured triples prevents hallucinated SLA commitments when drafting user replies.

## 6. Retry & Error Handling Policy for External Status Checks
- **Decision:** Deterministic Tool Code (`src/mcp_server/ticket_tools.py`)
- **Reason:** Retrying 5xx/network errors with exponential backoff (`base_delay * 2^i`) while failing fast on 4xx client errors is operational control flow—never left to probabilistic prompt reasoning.
