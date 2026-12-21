# JanVaani — System Architecture

## 1. Platform Overview

JanVaani is a production-oriented, location-based civic intelligence and public accountability platform connecting citizens, tiered municipal authorities, and platform administrators.

```
┌─────────────────────────────────────────────────────────────────────────┐
│                           CLIENT APPLICATIONS                           │
├───────────────────────────────────┬─────────────────────────────────────┤
│   Citizen Mobile App (RN / Expo)  │  Admin & Authority Web (React+Vite) │
│   - Live Camera + GPS Capture     │  - Super Admin Console              │
│   - Progressive Geo Map           │  - Nagar Palika Head Dashboard      │
│   - Community Feed (Hype/Comment) │  - Block & Ward Authority Views     │
│   - Verification / Rejection      │  - Critical Zones & Heatmaps        │
└─────────────────┬─────────────────┴──────────────────┬──────────────────┘
                  │ HTTPS / REST + Socket.IO (JWT)     │
                  ▼                                    ▼
┌─────────────────────────────────────────────────────────────────────────┐
│                   API GATEWAY / NODE.JS BACKEND (Express)               │
│  - Mobile OTP Auth (WhatsApp Business -> SMS fallback) + JWT Rotation   │
│  - Strict Citizen Privacy Separation (Public "JanVaani User" Masking)   │
│  - Jurisdiction RBAC (Super Admin > Nagar Palika > Block > Ward)        │
│  - GeoJSON Spatial Routing (2dsphere) & Progressive BBox Map Queries    │
│  - Automated Escalation Engine (Day 0 -> 3 -> 5 -> 7 -> 9)              │
│  - Resolution Verification & 3-Day Timeout Worker                       │
│  - Real-time Socket.IO & Push/Messaging Dispatch                        │
│  - Official Social Media Publishing Workflow (IG, FB, Threads, X)       │
└───┬──────────────────────────────┬──────────────────────────────────┬───┘
    │ Mongoose / MongoDB Driver    │ ioredis / BullMQ                 │ Authenticated HTTP
    ▼                              ▼                                  ▼
┌───────────────────┐    ┌─────────────────────┐        ┌──────────────────────────┐
│     MongoDB 7     │    │       Redis 7       │        │  Python FastAPI ML       │
│  - 21 Collections │    │  - OTP / Rate Limit │        │  - openai/clip-vit-base  │
│  - 2dsphere Index │    │  - Geo/Feed Cache   │        │  - Zero-shot Classifier  │
│  - Isolated PII   │    │  - Escalation Queue │        │  - 512-d Embeddings      │
│  - Audit Logs     │    │  - Socket.IO PubSub │        │  - Duplicate & Fix Check │
└───────────────────┘    └─────────────────────┘        └──────────────────────────┘
```

## 2. Independent Service Boundaries

| Service | Directory | Tech Stack | Port | Responsibility |
|---|---|---|---|---|
| Backend API & Workers | `backend/` | Node.js 22+, Express, Mongoose, Socket.IO, Redis | `5000` | Auth, RBAC, Geo Routing, Escalations, Analytics, Social Media, Storage |
| ML Analysis Service | `ml-service/` | Python 3.12, FastAPI, PyTorch, Transformers (CLIP) | `8000` | Image classification, embedding extraction, duplicate detection, resolution check |
| Admin Web App | `admin-web/` | React 18, Vite, Tailwind CSS, Framer Motion, React Router | `5173` | Super Admin & 3-tier Authority dashboards, Heatmaps, Audit Logs |
| Citizen Mobile App | `mobile/` | React Native (Expo Dev Build), Reanimated, React Query | `8081` | Live camera/GPS capture, Explore map, Social feed, Resolution verification |

## 3. Data & Privacy Isolation

1. **Identity Separation**: `PrivateIdentities` is stored in a dedicated collection with no population/lookup on any citizen-facing or authority-facing endpoint.
2. **Public Anonymity**: All public issue feeds, details, comments, authority dashboards, and Day-9 social media awareness posts render `reporterLabel: "JanVaani User"`.
3. **Audited Identity Access**: Only `SUPER_ADMIN` can request `GET /api/v1/admin/citizens/:citizenId/identity`, which logs an immutable entry in `AuditLogs` with actor ID, reason, IP, and timestamp.
4. **Jurisdiction Enforcement**: Authority queries derive `nagarPalikaId`, `blockId`, and `wardId` exclusively from the verified `AuthorityProfile` associated with the authenticated JWT—never from request parameters.
