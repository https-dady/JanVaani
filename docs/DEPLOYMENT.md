# JanVaani Deployment Guide

## 1. Prerequisites
- Docker & Docker Compose v2 (for containerized MongoDB, Redis, Backend, ML Service, Admin Web)
- Or for bare-metal local execution: Node.js 22+, Python 3.12+, MongoDB 7+, Redis 7+
- Expo CLI / EAS Build for Android & iOS native development builds (`expo-camera` & `react-native-maps` require native development builds or Expo Go where supported).

## 2. Environment Configuration
```bash
cp .env.example .env
# Populate strong JWT_ACCESS_SECRET, JWT_REFRESH_SECRET, ML_SERVICE_TOKEN,
# SEED_SUPER_ADMIN_PASSWORD, WhatsApp/SMS credentials, and Social API credentials.
```

## 3. Docker Compose Full Stack Deployment
```bash
docker compose up -d --build
```
Services started:
- `mongodb`: `27017`
- `redis`: `6379`
- `ml-service`: `8000` (downloads `openai/clip-vit-base-patch32` from Hugging Face on first run)
- `backend`: `5000` (auto-bootstraps initial Super Admin on startup)
- `admin-web`: `5173` (Nginx serving production Vite bundle)

Seed sample municipal jurisdictions, departments, authorities, and sample issues:
```bash
docker compose exec backend npm run seed
```

## 4. Running Services Locally (Without Docker)
1. **Backend**:
   ```bash
   cd backend
   npm install
   npm run seed
   npm run dev
   ```
2. **ML Service**:
   ```bash
   cd ml-service
   python -m venv .venv
   # Activate venv, then:
   pip install -r requirements.txt
   uvicorn app.main:app --host 0.0.0.0 --port 8000
   ```
3. **Admin Web**:
   ```bash
   cd admin-web
   npm install
   npm run dev
   ```
4. **Citizen Mobile App**:
   ```bash
   cd mobile
   npm install
   npx expo start
   ```

## 5. Production Hardening Checklist
- Terminate TLS 1.3 via Nginx / ALB / Cloudflare in front of `backend` and `admin-web`.
- Provision MongoDB Replica Set (3 nodes) to enable multi-document ACID transactions and high availability.
- Configure managed Redis Cluster (`REDIS_URL`) for shared rate limiting, OTP storage, and Socket.IO Redis adapter scaling across multiple Node workers.
- Configure `STORAGE_DRIVER=s3` + CloudFront/CDN URL for evidence images.
- Execute `load-tests/k6/janvaani-load-test.js` against your staging cluster to validate p95/p99 latency for 500–1,000 concurrent users.
