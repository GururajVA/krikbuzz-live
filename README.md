# Krikbuzz Live

Krikbuzz Live is a mobile-first cricket match centre in development. It is designed for always-live simulated matches, ball-by-ball scorecards, WebSocket updates with missed-event recovery, over predictions, and live leaderboards. Its scope also includes AI-moderated chat, grounded match Q&A, AI commentary and innings summaries, push notifications, offline scorecards, and voice interaction.

The planned stack uses Next.js and TypeScript for the web app, Express and native WebSockets for the API, and PostgreSQL for durable match state. Redis fans out committed updates, and BullMQ handles background work such as AI calls to Gemini or Groq. Docker Compose and GitHub Actions support reproducible verification.

## Project status

The technical design and workspace layout are ready. Application setup and runtime verification are pending, along with the public GitHub repository URL, live deployment URL, and operational evidence. See [Project progress](docs/PROGRESS.md).

## Submission

- Use a public GitHub repository created after December 21, 2026 at 12:00 a.m. Verify the host-recorded creation time and use the organizer's time zone if the comparison depends on it. Preserve the genuine commit history.
- Provide a publicly accessible live URL. Host the application independently of the developer's computer, with automatic simulation and recovery, durable storage, and unattended operation through at least January 31, 2027.
- Submit a description with exactly three lines and no more than 600 characters total. Draft it from the implementation and verified results before submission, following this template.

```text
<What Krikbuzz Live does for users>
<How the submitted application was built>
<What would be improved next>
```

The candidate should be able to explain each claim in the description and trace the implementation during the AI technical interview. Follow the competition's AI-assisted development and ownership rules. Report contributions and test results accurately.

## Project documentation

- Product scope, delivery constraints, and submission requirements. [Requirements](docs/REQUIREMENTS.md)
- Service responsibilities, transactions, live recovery, and deployment design. [Architecture](ARCHITECTURE.md)
- Database model, scoring rules and delivery verification. [Data model](docs/DATA_MODEL.md) · [Cricket rules](docs/CRICKET_RULES.md) · [Real-time design](docs/REALTIME.md)
- Implementation walkthrough and technical interview preparation. [Developer guide](docs/DEVELOPER_GUIDE.md)
- Phase deliverables and evidence. [Implementation plan](docs/IMPLEMENTATION_PLAN.md) · [Test matrix](docs/TEST_MATRIX.md)
- Shared coding-agent instructions. [AGENTS.md](AGENTS.md) · [GEMINI.md](GEMINI.md)
