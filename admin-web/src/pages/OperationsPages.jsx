import React, { useEffect, useState } from 'react';
import { api } from '../api/client';
import { StatusBadge } from '../components/Badge';
import { GeoHeatmapCanvas } from '../components/GeoHeatmapCanvas';
import { useAuth } from '../context/AuthContext';

export function CriticalZonesPage() {
  const [data, setData] = useState(null);
  useEffect(() => {
    api.get('/analytics/critical-zones').then((r) => setData(r.data.data));
  }, []);
  if (!data) return <div className="p-6 text-sm text-slate-500">Analyzing spatial hotspots...</div>;

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-extrabold text-slate-900">Critical Zone Detection</h1>
        <p className="text-sm text-slate-500">{data.methodology}</p>
      </div>
      <GeoHeatmapCanvas heatmapPoints={data.heatmapPoints} />
      <div className="bg-white rounded-2xl border overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="bg-[#FAF8F3] border-b text-xs font-extrabold text-slate-600 uppercase">
            <tr>
              <th className="p-3.5">Ward</th>
              <th className="p-3.5">Population</th>
              <th className="p-3.5">Area (km²)</th>
              <th className="p-3.5">Issues / Unresolved</th>
              <th className="p-3.5">Density (/km²)</th>
              <th className="p-3.5">Per 10k Pop</th>
              <th className="p-3.5">Criticality</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {data.criticalZones.map((z) => (
              <tr key={z.wardId}>
                <td className="p-3.5 font-bold">{z.wardName}</td>
                <td className="p-3.5">{z.population.toLocaleString()}</td>
                <td className="p-3.5">{z.areaSqKm}</td>
                <td className="p-3.5">{z.totalIssues} / {z.unresolvedIssues}</td>
                <td className="p-3.5">{z.densityPerSqKm}</td>
                <td className="p-3.5">{z.per10kCapita}</td>
                <td className="p-3.5 font-extrabold">{z.riskTier} ({z.criticalityScore})</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function EscalatedIssuesPage() {
  const [items, setItems] = useState([]);
  useEffect(() => {
    api.get('/authority/issues', { params: { escalationLevel: 1 } }).then((r) => setItems(r.data.data.items || []));
  }, []);

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-extrabold text-slate-900">Escalated Issues (Day 3 / 5 / 7 / 9)</h1>
      <div className="bg-white rounded-2xl border divide-y">
        {items.length === 0 ? (
          <div className="p-6 text-sm text-slate-500">No escalated issues in your jurisdiction.</div>
        ) : (
          items.map((iss) => (
            <div key={iss.id} className="p-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-xs font-extrabold text-red-600">
                  #{iss.issueCode} • Escalation Level {iss.escalationLevel} {iss.isHighlyEscalated ? '(DAY 9 HIGH ALERT)' : ''}
                </div>
                <div className="font-bold text-slate-900">{iss.title}</div>
                <div className="text-xs text-slate-500">{iss.latestPublicUpdate}</div>
              </div>
              <StatusBadge status={iss.status} />
            </div>
          ))
        )}
      </div>
    </div>
  );
}

export function DisputesPage() {
  const { user } = useAuth();
  const isSuperAdmin = user?.role === 'SUPER_ADMIN';
  const [items, setItems] = useState([]);
  const [notes, setNotes] = useState({});
  const [feedback, setFeedback] = useState('');

  const load = () => {
    if (isSuperAdmin) {
      return api.get('/admin/disputes').then((r) => setItems(r.data.data || [])).catch(() => {});
    }
    return api
      .get('/authority/issues', { params: { isDisputed: true } })
      .then((r) => setItems((r.data.data.items || []).map((issue) => ({ issue, latestVerification: null }))))
      .catch(() => {});
  };
  useEffect(() => { load(); }, [isSuperAdmin]);

  const resolve = async (issueId, action) => {
    setFeedback('');
    const note = notes[issueId] || 'Administrative review completed.';
    await api.post(`/admin/disputes/${issueId}/resolve`, { action, notes: note });
    setFeedback(`Dispute ${action === 'CONFIRM_SOLVED' ? 'closed' : 'returned to authority'}.`);
    await load();
  };

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-extrabold text-slate-900">Resolution Disputes & Expired Verifications</h1>
      {feedback ? <div className="p-3 rounded-xl bg-[#E5F5ED] text-[#0A5E49] text-xs font-bold">{feedback}</div> : null}
      <div className="space-y-3">
        {items.length === 0 ? (
          <div className="bg-white rounded-2xl border p-6 text-sm text-slate-500">No active resolution disputes.</div>
        ) : (
          items.map(({ issue, latestVerification }) => (
            <div key={issue.id} className="bg-white rounded-2xl border p-4 space-y-2.5">
              <div className="flex items-center justify-between">
                <div className="font-extrabold text-slate-900">#{issue.issueCode} — {issue.title}</div>
                <StatusBadge status={issue.status} />
              </div>
              <div className="text-xs text-slate-600">
                Reopened {issue.reopenedCount}x • Ward: {issue.ward?.name}
              </div>
              {latestVerification?.rejectionReason ? (
                <div className="p-3 rounded-xl bg-red-50 text-red-800 text-xs font-semibold">
                  Citizen Rejection Evidence: "{latestVerification.rejectionReason}"
                </div>
              ) : null}
              {isSuperAdmin ? (
                <div className="flex flex-wrap gap-2 pt-1">
                  <input
                    className="border rounded-xl px-3 h-9 text-xs flex-1 min-w-[200px]"
                    placeholder="Admin review notes (min 5 chars)..."
                    value={notes[issue.id] || ''}
                    onChange={(e) => setNotes({ ...notes, [issue.id]: e.target.value })}
                  />
                  <button
                    onClick={() => resolve(issue.id, 'REOPEN_FOR_ACTION')}
                    className="px-3.5 py-1.5 rounded-full bg-[#141E2B] text-white text-xs font-bold"
                  >
                    Return to Authority
                  </button>
                  <button
                    onClick={() => resolve(issue.id, 'CONFIRM_SOLVED')}
                    className="px-3.5 py-1.5 rounded-full bg-[#0E7A5F] text-white text-xs font-bold"
                  >
                    Confirm Solved
                  </button>
                </div>
              ) : null}
            </div>
          ))
        )}
      </div>
    </div>
  );
}

export function MapAnalyticsPage() {
  const [issues, setIssues] = useState([]);
  const [zones, setZones] = useState(null);
  useEffect(() => {
    Promise.all([
      api.get('/authority/issues', { params: { limit: 100 } }),
      api.get('/analytics/critical-zones')
    ]).then(([iR, zR]) => {
      setIssues(iR.data.data.items || []);
      setZones(zR.data.data);
    });
  }, []);
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-extrabold text-slate-900">Map Analytics & Repeated Locations</h1>
      <GeoHeatmapCanvas issues={issues} heatmapPoints={zones?.heatmapPoints || []} />
    </div>
  );
}

export function SocialMediaPage() {
  const [posts, setPosts] = useState([]);
  const [manualUrl, setManualUrl] = useState({});
  const load = () => api.get('/admin/social-posts').then((r) => setPosts(r.data.data || []));
  useEffect(() => { load(); }, []);

  const publishPost = async (id) => {
    await api.post(`/admin/social-posts/${id}/publish`);
    await load();
  };

  const markManual = async (id) => {
    if (!manualUrl[id]) return;
    await api.post(`/admin/social-posts/${id}/mark-manual`, { externalPostUrl: manualUrl[id] });
    await load();
  };

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-extrabold text-slate-900">Official Social Media Publishing (Day-9 Escalations)</h1>
        <p className="text-sm text-slate-500">
          Posts exclude all citizen PII. When external API tokens are absent, an explicit manual publishing workflow is enforced—never falsely marked published.
        </p>
      </div>
      <div className="space-y-3">
        {posts.length === 0 ? (
          <div className="bg-white rounded-2xl border p-6 text-sm text-slate-500">No Day-9 social awareness posts generated yet.</div>
        ) : (
          posts.map((p) => (
            <div key={p._id} className="bg-white rounded-2xl border p-4 space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-extrabold text-sm text-[#0E7A5F]">{p.platform} • #{p.issueCode}</span>
                <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-slate-100">{p.status}</span>
              </div>
              <pre className="text-xs whitespace-pre-wrap bg-[#FAF8F3] p-3 rounded-xl border">{p.caption}</pre>
              {p.errorMessage ? <div className="text-xs text-amber-700 font-semibold">{p.errorMessage}</div> : null}
              {p.status !== 'PUBLISHED' ? (
                <div className="flex flex-wrap gap-2 pt-2">
                  <button onClick={() => publishPost(p._id)} className="px-4 py-1.5 rounded-full bg-[#141E2B] text-white text-xs font-bold">
                    Approve & Attempt API Publish
                  </button>
                  <input
                    className="border rounded-full px-3 h-8 text-xs flex-1 min-w-[220px]"
                    placeholder="Or paste manual post URL after posting..."
                    value={manualUrl[p._id] || ''}
                    onChange={(e) => setManualUrl({ ...manualUrl, [p._id]: e.target.value })}
                  />
                  <button onClick={() => markManual(p._id)} className="px-4 py-1.5 rounded-full bg-[#FD8549] text-black text-xs font-extrabold">
                    Verify Manual URL
                  </button>
                </div>
              ) : (
                <a href={p.externalPostUrl} target="_blank" rel="noreferrer" className="text-xs font-bold text-[#0E7A5F] underline">
                  Published: {p.externalPostUrl}
                </a>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
}

export function PerformanceReportsPage() {
  const [rows, setRows] = useState([]);
  useEffect(() => {
    api.get('/analytics/authority-performance').then((r) => setRows(r.data.data || []));
  }, []);

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-extrabold text-slate-900">Resolution Performance Analytics</h1>
        <p className="text-sm text-slate-500">
          Normalized scoring across workload, citizen confirmation rate, SLA adherence, and reopen rate.
        </p>
      </div>
      <div className="bg-white rounded-2xl border overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="bg-[#FAF8F3] border-b text-xs font-extrabold text-slate-600 uppercase">
            <tr>
              <th className="p-3.5">Authority</th>
              <th className="p-3.5">Level</th>
              <th className="p-3.5">Assigned / Resolved</th>
              <th className="p-3.5">Overdue / Reopened</th>
              <th className="p-3.5">Avg Time</th>
              <th className="p-3.5">Citizen Confirmed %</th>
              <th className="p-3.5">Score</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {rows.map((r) => (
              <tr key={r.authorityProfileId}>
                <td className="p-3.5">
                  <div className="font-bold">{r.fullName}</div>
                  <div className="text-xs text-slate-500">{r.designation}</div>
                </td>
                <td className="p-3.5 text-xs font-bold">{r.authorityLevel}</td>
                <td className="p-3.5">{r.totalAssigned} / {r.issuesResolved} ({r.resolutionRatePercent}%)</td>
                <td className="p-3.5">{r.overdueIssues} / {r.reopenedIssues}</td>
                <td className="p-3.5">{r.avgResolutionHours}h</td>
                <td className="p-3.5 font-bold text-[#0E7A5F]">{r.citizenConfirmationRatePercent}%</td>
                <td className="p-3.5 font-extrabold">{r.normalizedPerformanceScore}/100</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function MLMonitoringPage() {
  const [data, setData] = useState(null);
  useEffect(() => {
    api.get('/admin/ml-health').then((r) => setData(r.data.data));
  }, []);
  if (!data) return <div className="p-6 text-sm text-slate-500">Checking ML service...</div>;

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-extrabold text-slate-900">AI / ML Service Monitoring</h1>
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <div className="bg-white rounded-2xl border p-4">
          <div className="text-xs font-bold text-slate-500">Service Reachable</div>
          <div className={`text-2xl font-extrabold mt-1 ${data.health.reachable ? 'text-[#0E7A5F]' : 'text-red-600'}`}>
            {data.health.reachable ? 'ONLINE' : 'OFFLINE'}
          </div>
        </div>
        <div className="bg-white rounded-2xl border p-4">
          <div className="text-xs font-bold text-slate-500">Analyzed Issues</div>
          <div className="text-2xl font-extrabold mt-1">{data.metrics.analyzedIssues}</div>
        </div>
        <div className="bg-white rounded-2xl border p-4">
          <div className="text-xs font-bold text-slate-500">Flagged Needs Review</div>
          <div className="text-2xl font-extrabold mt-1">{data.metrics.flaggedNeedsReview}</div>
        </div>
        <div className="bg-white rounded-2xl border p-4">
          <div className="text-xs font-bold text-slate-500">Model</div>
          <div className="text-sm font-extrabold mt-2">{data.health.model_name || 'openai/clip-vit-base-patch32'}</div>
        </div>
      </div>
    </div>
  );
}

export function AuditLogsPage() {
  const [logs, setLogs] = useState([]);
  const [flags, setFlags] = useState([]);
  useEffect(() => {
    Promise.all([api.get('/admin/audit-logs'), api.get('/admin/integrity-flags')]).then(([aR, fR]) => {
      setLogs(aR.data.data.items || []);
      setFlags(fR.data.data || []);
    });
  }, []);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-extrabold text-slate-900">Audit Logs & Device Integrity Flags</h1>
      </div>
      <div className="bg-white rounded-2xl border p-4">
        <h2 className="font-extrabold text-sm mb-3">Flagged / Rejected Evidence ({flags.length})</h2>
        <div className="space-y-2 text-xs">
          {flags.map((f) => (
            <div key={f._id} className="p-2.5 rounded-xl bg-red-50 border border-red-100 flex justify-between">
              <span><strong>{f.policyAction}</strong> • {f.platform} • Risk {f.riskScore} • {(f.riskReasons || []).join(', ')}</span>
              <span>{new Date(f.createdAt).toLocaleString()}</span>
            </div>
          ))}
        </div>
      </div>

      <div className="bg-white rounded-2xl border overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="bg-[#FAF8F3] border-b font-extrabold uppercase text-slate-600">
            <tr>
              <th className="p-3">Time</th>
              <th className="p-3">Action</th>
              <th className="p-3">Actor Role</th>
              <th className="p-3">Resource</th>
              <th className="p-3">Reason</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {logs.map((l) => (
              <tr key={l._id}>
                <td className="p-3">{new Date(l.createdAt).toLocaleString()}</td>
                <td className="p-3 font-bold text-[#0E7A5F]">{l.action}</td>
                <td className="p-3">{l.actorRole}</td>
                <td className="p-3">{l.resourceType} ({l.resourceId})</td>
                <td className="p-3">{l.reason || '-'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function NotificationsPage() {
  const [data, setData] = useState({ items: [], unreadCount: 0 });
  const load = () => api.get('/notifications').then((r) => setData(r.data.data));
  useEffect(() => { load(); }, []);

  return (
    <div className="space-y-4">
      <div className="flex justify-between items-center">
        <h1 className="text-2xl font-extrabold text-slate-900">Notifications ({data.unreadCount} unread)</h1>
        <button
          onClick={() => api.post('/notifications/read-all').then(load)}
          className="px-4 py-2 rounded-full bg-white border text-xs font-bold"
        >
          Mark all read
        </button>
      </div>
      <div className="space-y-2">
        {data.items.map((n) => (
          <div key={n.id} className={`p-4 rounded-2xl border ${n.isRead ? 'bg-white' : 'bg-[#E5F5ED] border-[#BFEAD5]'}`}>
            <div className="font-bold text-sm">{n.title}</div>
            <div className="text-xs text-slate-600 mt-1">{n.body}</div>
            <div className="text-[11px] text-slate-400 mt-1">{new Date(n.createdAt).toLocaleString()}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function SettingsPage() {
  const [settings, setSettings] = useState(null);
  const [saved, setSaved] = useState('');
  useEffect(() => {
    api.get('/admin/settings').then((r) => setSettings(r.data.data));
  }, []);
  if (!settings) return <div className="p-6 text-sm text-slate-500">Loading settings...</div>;

  const save = async (e) => {
    e.preventDefault();
    await api.patch('/admin/settings', {
      integrityPolicy: settings.integrityPolicy,
      maxResolutionDistanceMeters: Number(settings.maxResolutionDistanceMeters),
      verificationWindowHours: Number(settings.verificationWindowHours),
      socialAutoPublishDay9: settings.socialAutoPublishDay9,
      escalationHours: {
        day3: Number(settings.escalationHours?.day3 || 72),
        day5: Number(settings.escalationHours?.day5 || 120),
        day7: Number(settings.escalationHours?.day7 || 168),
        day9: Number(settings.escalationHours?.day9 || 216),
        reopenFastTrack: Number(settings.escalationHours?.reopenFastTrack || 48)
      },
      severitySlas: {
        CRITICAL: {
          responseHours: Number(settings.severitySlas?.CRITICAL?.responseHours || 2),
          resolutionHours: Number(settings.severitySlas?.CRITICAL?.resolutionHours || 24)
        },
        HIGH: {
          responseHours: Number(settings.severitySlas?.HIGH?.responseHours || 6),
          resolutionHours: Number(settings.severitySlas?.HIGH?.resolutionHours || 48)
        },
        MEDIUM: {
          responseHours: Number(settings.severitySlas?.MEDIUM?.responseHours || 24),
          resolutionHours: Number(settings.severitySlas?.MEDIUM?.resolutionHours || 72)
        },
        LOW: {
          responseHours: Number(settings.severitySlas?.LOW?.responseHours || 72),
          resolutionHours: Number(settings.severitySlas?.LOW?.resolutionHours || 120)
        }
      },
      slaReminderRatio: Number(settings.slaReminderRatio || 0.75),
      strikePolicy: {
        maxStrikes: Number(settings.strikePolicy?.maxStrikes || 3),
        secondStrikeCooldownHours: Number(settings.strikePolicy?.secondStrikeCooldownHours ?? 24)
      },
      enabledCategories: settings.enabledCategories
    });
    setSaved('Platform settings updated.');
  };

  return (
    <form onSubmit={save} className="max-w-2xl bg-white rounded-2xl border p-6 space-y-5">
      <h1 className="text-2xl font-extrabold text-slate-900">Platform Settings & Categories</h1>
      {saved ? <div className="p-3 rounded-xl bg-[#E5F5ED] text-[#0A5E49] text-xs font-bold">{saved}</div> : null}

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div>
          <label className="block text-xs font-bold mb-1">Device Integrity Policy</label>
          <select
            className="w-full border rounded-xl px-3 h-10 text-sm"
            value={settings.integrityPolicy}
            onChange={(e) => setSettings({ ...settings, integrityPolicy: e.target.value })}
          >
            <option value="FLAG_FOR_REVIEW">FLAG_FOR_REVIEW</option>
            <option value="REJECT">REJECT</option>
            <option value="ALLOW_WITH_WARNING">ALLOW_WITH_WARNING</option>
          </select>
        </div>

        <div>
          <label className="block text-xs font-bold mb-1">Max Resolution GPS Tolerance (m)</label>
          <input
            type="number"
            className="w-full border rounded-xl px-3 h-10 text-sm"
            value={settings.maxResolutionDistanceMeters}
            onChange={(e) => setSettings({ ...settings, maxResolutionDistanceMeters: e.target.value })}
          />
        </div>

        <div>
          <label className="block text-xs font-bold mb-1">Verification Window (hrs)</label>
          <input
            type="number"
            className="w-full border rounded-xl px-3 h-10 text-sm"
            value={settings.verificationWindowHours}
            onChange={(e) => setSettings({ ...settings, verificationWindowHours: e.target.value })}
          />
        </div>
      </div>

      <div>
        <div className="text-xs font-extrabold uppercase text-slate-500 mb-2">Escalation SLA Hours</div>
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
          {[
            ['day3', 'Day 3'],
            ['day5', 'Day 5'],
            ['day7', 'Day 7'],
            ['day9', 'Day 9'],
            ['reopenFastTrack', 'Reopen']
          ].map(([k, lbl]) => (
            <div key={k}>
              <label className="block text-[11px] font-bold mb-1">{lbl}</label>
              <input
                type="number"
                className="w-full border rounded-xl px-2.5 h-9 text-xs"
                value={settings.escalationHours?.[k] ?? 72}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    escalationHours: { ...settings.escalationHours, [k]: Number(e.target.value) }
                  })
                }
              />
            </div>
          ))}
        </div>
      </div>

      <div>
        <div className="text-xs font-extrabold uppercase text-slate-500 mb-2">Severity SLA Windows (Response / Resolution Hrs)</div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'].map((sev) => (
            <div key={sev} className="p-3 rounded-xl border bg-slate-50 flex items-center justify-between gap-2">
              <span className="text-xs font-extrabold text-slate-800">{sev}</span>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min="1"
                  className="w-16 border rounded-lg px-2 h-8 text-xs bg-white"
                  title="Response hours"
                  value={settings.severitySlas?.[sev]?.responseHours ?? (sev === 'CRITICAL' ? 2 : sev === 'HIGH' ? 6 : sev === 'MEDIUM' ? 24 : 72)}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      severitySlas: {
                        ...settings.severitySlas,
                        [sev]: { ...(settings.severitySlas?.[sev] || {}), responseHours: Number(e.target.value) }
                      }
                    })
                  }
                />
                <span className="text-[11px] text-slate-400">/</span>
                <input
                  type="number"
                  min="1"
                  className="w-16 border rounded-lg px-2 h-8 text-xs bg-white"
                  title="Resolution hours"
                  value={settings.severitySlas?.[sev]?.resolutionHours ?? (sev === 'CRITICAL' ? 24 : sev === 'HIGH' ? 48 : sev === 'MEDIUM' ? 72 : 120)}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      severitySlas: {
                        ...settings.severitySlas,
                        [sev]: { ...(settings.severitySlas?.[sev] || {}), resolutionHours: Number(e.target.value) }
                      }
                    })
                  }
                />
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div>
          <label className="block text-xs font-bold mb-1">SLA Reminder Trigger Ratio</label>
          <input
            type="number"
            step="0.05"
            min="0.1"
            max="0.99"
            className="w-full border rounded-xl px-3 h-10 text-sm"
            value={settings.slaReminderRatio ?? 0.75}
            onChange={(e) => setSettings({ ...settings, slaReminderRatio: Number(e.target.value) })}
          />
        </div>
        <div>
          <label className="block text-xs font-bold mb-1">Max Strikes Before Suspension</label>
          <input
            type="number"
            min="1"
            max="10"
            className="w-full border rounded-xl px-3 h-10 text-sm"
            value={settings.strikePolicy?.maxStrikes ?? 3}
            onChange={(e) =>
              setSettings({
                ...settings,
                strikePolicy: { ...(settings.strikePolicy || {}), maxStrikes: Number(e.target.value) }
              })
            }
          />
        </div>
        <div>
          <label className="block text-xs font-bold mb-1">Strike 2 Cooldown (hrs)</label>
          <input
            type="number"
            min="0"
            className="w-full border rounded-xl px-3 h-10 text-sm"
            value={settings.strikePolicy?.secondStrikeCooldownHours ?? 24}
            onChange={(e) =>
              setSettings({
                ...settings,
                strikePolicy: { ...(settings.strikePolicy || {}), secondStrikeCooldownHours: Number(e.target.value) }
              })
            }
          />
        </div>
      </div>

      <div>
        <div className="text-xs font-extrabold uppercase text-slate-500 mb-2">Configured Issue Categories</div>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
          {(settings.enabledCategories || []).map((cat, idx) => (
            <label key={cat.code} className="flex items-center gap-2 p-2 rounded-xl border text-xs font-semibold">
              <input
                type="checkbox"
                checked={cat.isActive !== false}
                onChange={(e) => {
                  const next = [...settings.enabledCategories];
                  next[idx] = { ...cat, isActive: e.target.checked };
                  setSettings({ ...settings, enabledCategories: next });
                }}
              />
              <span className="truncate">{cat.label}</span>
            </label>
          ))}
        </div>
      </div>

      <label className="flex items-center gap-2 text-sm font-semibold">
        <input
          type="checkbox"
          checked={Boolean(settings.socialAutoPublishDay9)}
          onChange={(e) => setSettings({ ...settings, socialAutoPublishDay9: e.target.checked })}
        />
        Attempt automatic Day-9 social media API publish (when official credentials configured)
      </label>

      <button className="px-6 py-2.5 rounded-full bg-[#FD8549] text-black text-xs font-extrabold">
        Save Platform Settings
      </button>
    </form>
  );
}
