import React, { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Clock, Flame, Layers, RefreshCw, ShieldAlert } from 'lucide-react';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { GeoHeatmapCanvas } from '../components/GeoHeatmapCanvas';

export function OverviewPage() {
  const { user } = useAuth();
  const [overview, setOverview] = useState(null);
  const [zones, setZones] = useState(null);
  const [issues, setIssues] = useState([]);
  const [loading, setLoading] = useState(true);
  const [sweeping, setSweeping] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const [ovRes, czRes, issRes] = await Promise.all([
        api.get('/analytics/overview'),
        api.get('/analytics/critical-zones'),
        api.get('/authority/issues', { params: { limit: 40 } })
      ]);
      setOverview(ovRes.data.data);
      setZones(czRes.data.data);
      setIssues(issRes.data.data.items || []);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const triggerSweep = async () => {
    setSweeping(true);
    try {
      await api.post('/admin/sla-sweep');
      await load();
    } finally {
      setSweeping(false);
    }
  };

  if (loading || !overview) {
    return <div className="p-8 text-sm font-semibold text-slate-500">Loading analytics overview...</div>;
  }

  const s = overview.summary;
  const kpis = [
    { label: 'Total Issues', val: s.totalIssues, icon: Layers, bg: 'bg-slate-900 text-white' },
    { label: 'Pending Action', val: s.pendingCount, icon: Clock, bg: 'bg-white text-slate-900' },
    { label: 'In Progress', val: s.inProgressCount, icon: RefreshCw, bg: 'bg-white text-slate-900' },
    { label: 'Solved', val: s.solvedCount, icon: CheckCircle2, bg: 'bg-[#E5F5ED] text-[#0E7A5F]' },
    { label: 'Escalated', val: s.escalatedCount, icon: AlertTriangle, bg: 'bg-red-50 text-red-700' },
    { label: 'Disputed', val: s.disputedCount, icon: ShieldAlert, bg: 'bg-amber-50 text-amber-800' }
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-900">Administrative Overview</h1>
          <p className="text-sm text-slate-500">
            Real-time jurisdiction metrics • Resolution rate: {s.resolutionRatePercent}% • Avg time:{' '}
            {s.avgResolutionHours}h
          </p>
        </div>

        <div className="flex items-center gap-2">
          {user?.role === 'SUPER_ADMIN' ? (
            <button
              onClick={triggerSweep}
              disabled={sweeping}
              className="px-4 py-2 rounded-full bg-[#141E2B] text-white text-xs font-bold hover:bg-black disabled:opacity-60"
            >
              {sweeping ? 'Running SLA Sweep...' : 'Run Escalation & Expiry Sweep'}
            </button>
          ) : null}
          <button
            onClick={load}
            className="px-4 py-2 rounded-full bg-white border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50"
          >
            Refresh
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-4">
        {kpis.map((k) => {
          const Icon = k.icon;
          return (
            <div key={k.label} className={`rounded-2xl p-4 border border-slate-200 ${k.bg}`}>
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold opacity-75">{k.label}</span>
                <Icon size={16} />
              </div>
              <div className="text-3xl font-extrabold mt-2">{k.val}</div>
            </div>
          );
        })}
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        <div className="xl:col-span-2">
          <GeoHeatmapCanvas issues={issues} heatmapPoints={zones?.heatmapPoints || []} />
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-extrabold text-slate-900 flex items-center gap-2">
              <Flame size={18} className="text-[#FD8549]" />
              Critical Ward Index
            </h2>
            <span className="text-[11px] font-bold text-[#0E7A5F]">Population & Area Adjusted</span>
          </div>

          <div className="space-y-3">
            {(zones?.criticalZones || []).slice(0, 5).map((z) => (
              <div key={z.wardId} className="p-3 rounded-xl bg-[#FAF8F3] border border-slate-200">
                <div className="flex items-center justify-between">
                  <div className="font-bold text-sm text-slate-900">{z.wardName}</div>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold ${
                      z.riskTier === 'CRITICAL'
                        ? 'bg-red-100 text-red-700'
                        : z.riskTier === 'HIGH'
                          ? 'bg-orange-100 text-orange-700'
                          : 'bg-emerald-100 text-emerald-700'
                    }`}
                  >
                    {z.riskTier} ({z.criticalityScore})
                  </span>
                </div>
                <div className="text-xs text-slate-500 mt-1">
                  {z.totalIssues} total • {z.unresolvedIssues} unresolved • {z.densityPerSqKm}/km² •{' '}
                  {z.per10kCapita}/10k pop
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Category Breakdown */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5">
        <h2 className="font-extrabold text-slate-900 mb-3">Department & Category Breakdown</h2>
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
          {Object.entries(overview.categoryBreakdown || {}).map(([cat, count]) => (
            <div key={cat} className="p-3 rounded-xl bg-[#F1F3F5]">
              <div className="text-xs font-bold text-slate-500">{cat.replace(/_/g, ' ')}</div>
              <div className="text-xl font-extrabold text-slate-900 mt-1">{count}</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
