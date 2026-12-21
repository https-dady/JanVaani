# JanVaani — Civic Intelligence & Public Accountability Platform

JanVaani is a full-stack civic issue reporting, municipal accountability, geospatial discovery, and community engagement platform spanning a React Native citizen mobile application (Android & iOS), a React administrative/authority web console, a Node.js/Express/MongoDB/Redis/Socket.IO backend, and a Python/FastAPI/CLIP ML service.

## Architecture & Modules

| Module | Path | Purpose |
|---|---|---|
| **Backend API & Workers** | [`backend/`](backend/) | Mobile OTP Auth, JWT rotation, strict PII separation, 3-tier Authority RBAC, `2dsphere` GeoJSON routing, Day 3/5/7/9 escalation engine, 3-day citizen verification, Socket.IO, analytics, and official social media workflows |
| **Python CLIP ML Service** | [`ml-service/`](ml-service/) | Reuses and extends `civic_analyzer.py` (`openai/clip-vit-base-patch32`) with FastAPI endpoints, persistent DB/backend candidate embedding lookup, duplicate detection, and resolution comparison |
| **Citizen Mobile App** | [`mobile/`](mobile/) | React Native (Expo) Android/iOS codebase with live camera + GPS capture, progressive bounding-box map, social feed (Hype, threaded comments, share), 20+ screens matching the JanVaani design system |
| **Admin & Authority Web** | [`admin-web/`](admin-web/) | Responsive React + Vite + Tailwind + Framer Motion console for Super Admin, Nagar Palika Head, Block Authority, and Ward Authority |
| **Load Tests** | [`load-tests/k6/`](load-tests/k6/) | k6 staging load test scripts targeting 500–800 concurrent virtual users |
| **Documentation** | [`docs/`](docs/) | Architecture, 21 MongoDB schemas, API spec, RBAC, escalation policy, security, deployment, and completion report |

## Core Lifecycle
1. **Citizen Reports Issue** via live camera + verified GPS + device integrity check.
2. **AI Review & Duplicate Check** via Python CLIP service + persistent geospatial candidates.
3. **Auto-Routing** via GeoJSON `$geoIntersects` polygon boundaries (`Ward -> Block -> Nagar Palika -> Department`).
4. **Community Engagement** via 1-per-citizen Hype, threaded comments/replies, and sharing while keeping reporter identity strictly as **`JanVaani User`**.
5. **Authority Resolution** via live camera capture within site GPS tolerance + ML before/after check.
6. **Citizen Verification (3-Day Window)** to **Accept** (`SOLVED`), **Reject with fresh evidence** (`REJECTED_REOPENED` + multi-tier alert), or expire into administrative review (`VERIFICATION_EXPIRED` — never auto-closed).
7. **Automated Server-Side Escalation** at **Day 3** (Block), **Day 5** (Nagar Palika Head), **Day 7** (Super Admin Alert), and **Day 9** (Super Admin + official X/Instagram/Facebook/Threads awareness workflow).

## Quick Start
See [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) and `.env.example` for full local and Docker Compose startup instructions.
