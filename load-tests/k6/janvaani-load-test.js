import http from 'k6/http';
import { check, sleep } from 'k6';

/**
 * JanVaani Load Testing Suite (Target: 500 - 1,000 concurrent virtual users on staging/production cluster)
 * Covers: Auth login, Feed retrieval, Progressive Map bbox query, Hype toggle, Notifications, Authority Dashboard.
 *
 * Run:
 *   k6 run -e BASE_URL=http://localhost:5000/api/v1 -e CITIZEN_MOBILE=+919876543210 -e CITIZEN_PASS=Citizen@2026! load-tests/k6/janvaani-load-test.js
 */
export const options = {
  stages: [
    { duration: '1m', target: 150 },
    { duration: '2m', target: 500 },
    { duration: '2m', target: 800 },
    { duration: '1m', target: 0 }
  ],
  thresholds: {
    http_req_failed: ['rate<0.02'],
    http_req_duration: ['p(95)<600', 'p(99)<1200']
  }
};

const BASE_URL = __ENV.BASE_URL || 'http://localhost:5000/api/v1';
const CITIZEN_MOBILE = __ENV.CITIZEN_MOBILE || '+919876543210';
const CITIZEN_PASS = __ENV.CITIZEN_PASS || 'Citizen@2026!';
const AUTH_MOBILE = __ENV.AUTH_MOBILE || '+919000000030';
const AUTH_PASS = __ENV.AUTH_PASS || 'Authority@2026!';

export function setup() {
  const cLogin = http.post(
    `${BASE_URL}/auth/login`,
    JSON.stringify({ mobileNumber: CITIZEN_MOBILE, password: CITIZEN_PASS }),
    { headers: { 'Content-Type': 'application/json' } }
  );
  const aLogin = http.post(
    `${BASE_URL}/auth/login`,
    JSON.stringify({ mobileNumber: AUTH_MOBILE, password: AUTH_PASS }),
    { headers: { 'Content-Type': 'application/json' } }
  );
  return {
    citizenToken: cLogin.json('data.accessToken'),
    authorityToken: aLogin.json('data.accessToken')
  };
}

export default function (data) {
  const citizenHeaders = {
    Authorization: `Bearer ${data.citizenToken}`,
    'Content-Type': 'application/json'
  };

  // 1. Progressive Map Bounding Box Query
  const mapRes = http.get(
    `${BASE_URL}/issues/map?minLng=73.82&minLat=18.51&maxLng=73.89&maxLat=18.55&zoom=14`,
    { headers: citizenHeaders }
  );
  check(mapRes, { 'map status 200': (r) => r.status === 200 });

  // 2. Community Trending Feed
  const feedRes = http.get(`${BASE_URL}/issues/feed?sort=trending&limit=20`, { headers: citizenHeaders });
  check(feedRes, { 'feed status 200': (r) => r.status === 200 });

  const items = feedRes.json('data.items') || [];
  if (items.length > 0) {
    const targetId = items[0].id;
    // 3. Hype Operation
    const hypeRes = http.post(`${BASE_URL}/issues/${targetId}/hype`, null, { headers: citizenHeaders });
    check(hypeRes, { 'hype 200': (r) => r.status === 200 });
  }

  // 4. Citizen Notifications
  const notifRes = http.get(`${BASE_URL}/notifications?limit=20`, { headers: citizenHeaders });
  check(notifRes, { 'notifications 200': (r) => r.status === 200 });

  // 5. Authority Dashboard Scoped Query (10% of iterations)
  if (__ITER % 10 === 0 && data.authorityToken) {
    const authRes = http.get(`${BASE_URL}/authority/issues?limit=25`, {
      headers: { Authorization: `Bearer ${data.authorityToken}` }
    });
    check(authRes, { 'authority issues 200': (r) => r.status === 200 });
  }

  sleep(1);
}
