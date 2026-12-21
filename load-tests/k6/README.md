# JanVaani k6 Load Testing

## Scope
`janvaani-load-test.js` exercises the high-traffic endpoints simultaneously up to 800 virtual users:
- Authentication (`POST /auth/login`)
- Progressive bounding-box map viewport loading (`GET /issues/map`)
- Community trending feed (`GET /issues/feed`)
- Hype toggle operations (`POST /issues/:id/hype`)
- Real-time notification polling (`GET /notifications`)
- Authority dashboard scoped queries (`GET /authority/issues`)

## Running Against Staging / Production Cluster
Note: `k6` is not pre-installed in this Windows workstation environment (`k6 : NOT FOUND`). Install `k6` (https://k6.io/docs/get-started/installation/) on your load-generator host and run against a seeded stack:

```bash
k6 run \
  -e BASE_URL=https://staging-api.janvaani.example/api/v1 \
  -e CITIZEN_MOBILE=+919876543210 \
  -e CITIZEN_PASS=Citizen@2026! \
  -e AUTH_MOBILE=+919000000030 \
  -e AUTH_PASS=Authority@2026! \
  load-tests/k6/janvaani-load-test.js
```
