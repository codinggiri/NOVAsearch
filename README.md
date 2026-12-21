# NovaSearch AI

**NovaSearch** is a microservices-based AI search assistant and Chrome extension featuring real-time phishing URL detection, RAG-powered search summaries, and asynchronous email security alerts.

## Architecture

```text
Chrome Extension
      │
      ▼
API Gateway (Node.js / Express — :3000)
      │
      ├──► ML Service (FastAPI / XGBoost / RAG — :8000)
      │          └──► SQLite (persistent volume)
      │
      └──► Redis Queue (:6379)
                 │
                 ▼
         Async Worker (Python / SMTP HTML Alerts)