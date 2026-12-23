import React, { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, MapPin, ShieldAlert, ShieldCheck, XCircle } from 'lucide-react';
import { api } from '../api/client';
import { SeverityBadge, StatusBadge } from '../components/Badge';

export function ModerationPage() {
  const [activeTab, setActiveTab] = useState('cases'); // cases | appeals | strikes | routing
  const [cases, setCases] = useState([]);
  const [appeals, setAppeals] = useState([]);
  const [strikes, setStrikes] = useState([]);
  const [unassigned, setUnassigned] = useState([]);
  const [wards, setWards] = useState([]);
  const [depts, setDepts] = useState([]);
  const [notes, setNotes] = useState({});
  const [assignForm, setAssignForm] = useState({});
  const [statusFilter, setStatusFilter] = useState('PENDING_REVIEW');
  const [feedback, setFeedback] = useState('');
  const [err, setErr] = useState('');
  const [loading, setLoading] = useState(true);

  const loadAll = async () => {
    setLoading(true);
    setErr('');
    try {
      const [cRes, aRes, sRes, uRes, wRes, dRes] = await Promise.all([
        api.get('/moderation/cases', { params: statusFilter ? { status: statusFilter } : {} }),
        api.get('/moderation/appeals'),
        api.get('/moderation/strikes'),
        api.get('/moderation/unassigned-issues'),
        api.get('/admin/jurisdictions/wards'),
        api.get('/admin/departments')
      ]);
      setCases(cRes.data.data || []);
      setAppeals(aRes.data.data || []);
      setStrikes(sRes.data.data || []);
      setUnassigned(uRes.data.data || []);
      setWards(wRes.data.data || []);
      setDepts(dRes.data.data || []);
    } catch (e) {
      setErr(e.response?.data?.message || 'Failed to load moderation data');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, [statusFilter]);

  const handleReviewCase = async (caseId, decision) => {
    setFeedback('');
    setErr('');
    const note = (notes[caseId] || '').trim() || (decision === 'DISMISS' ? 'Evidence verified as genuine civic report.' : 'Confirmed fake/irrelevant submission.');
    try {
      const res = await api.post(`/moderation/cases/${caseId}/review`, { decision, notes: note });
      const userStatus = res.data?.data?.userStatus;
      setFeedback(
        decision === 'DISMISS'
          ? 'Flag dismissed and complaint cleared.'
          : `Violation confirmed. Strike recorded (Account status: ${userStatus}).`
      );
      await loadAll();
    } catch (e) {
      setErr(e.response?.data?.message || 'Action failed');
    }
  };

  const handleReviewAppeal = async (appealId, decision) => {
    setFeedback('');
    setErr('');
    const decisionNote = (notes[`appeal-${appealId}`] || '').trim() || (decision === 'APPROVE' ? 'Appeal approved after re-verification.' : 'Violation upheld upon appeal review.');
    try {
      await api.post(`/moderation/appeals/${appealId}/review`, { decision, decisionNote });
      setFeedback(`Appeal ${decision === 'APPROVE' ? 'approved' : 'rejected'}.`);
      await loadAll();
    } catch (e) {
      setErr(e.response?.data?.message || 'Appeal review failed');
    }
  };

  const handleRemoveStrike = async (strikeId) => {
    setFeedback('');
    setErr('');
    const reason = (notes[`strike-${strikeId}`] || '').trim() || 'Moderator removed incorrect strike.';
    try {
      await api.post(`/moderation/strikes/${strikeId}/remove`, { reason });
      setFeedback('Strike removed and user status updated.');
      await loadAll();
    } catch (e) {
      setErr(e.response?.data?.message || 'Unable to remove strike');
    }
  };

  const handleReinstateUser = async (userId) => {
    setFeedback('');
    setErr('');
    try {
      await api.post(`/moderation/users/${userId}/reinstate`, {
        reason: 'Super Admin reinstated account via Moderation Console.',
        clearAllStrikes: false
      });
      setFeedback('Citizen account reinstated.');
      await loadAll();
    } catch (e) {
      setErr(e.response?.data?.message || 'Unable to reinstate user');
    }
  };

  const handleAssignIssue = async (issueId) => {
    setFeedback('');
    setErr('');
    const sel = assignForm[issueId] || {};
    if (!sel.wardId || !sel.departmentId) {
      setErr('Select both a Ward and a Department to assign this issue.');
      return;
    }
    try {
      await api.post(`/moderation/issues/${issueId}/assign-jurisdiction`, {
        wardId: sel.wardId,
        departmentId: sel.departmentId,
        notes: sel.notes || 'Assigned manually via Super Admin Review Queue.'
      });
      setFeedback('Issue routed and assigned authority notified.');
      await loadAll();
    } catch (e) {
      setErr(e.response?.data?.message || 'Jurisdiction assignment failed');
    }
  };

  const pendingCasesCount = cases.filter((c) => c.status === 'PENDING_REVIEW').length;
  const pendingAppealsCount = appeals.filter((a) => a.status === 'PENDING').length;

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-extrabold text-slate-900">Trust, Moderation & Routing Review</h1>
        <p className="text-sm text-slate-500">
          Super Admin moderation console. AI never issues strikes automatically—confirmed violations follow the 3-strike suspension & appeal workflow without leaking PII to municipal authorities.
        </p>
      </div>

      {feedback ? <div className="p-3 rounded-xl bg-[#E5F5ED] text-[#0A5E49] text-xs font-bold">{feedback}</div> : null}
      {err ? <div className="p-3 rounded-xl bg-red-50 text-red-700 text-xs font-bold">{err}</div> : null}

      <div className="flex flex-wrap gap-2">
        {[
          { key: 'cases', label: `Flagged Complaints (${pendingCasesCount})` },
          { key: 'appeals', label: `Appeals (${pendingAppealsCount} pending)` },
          { key: 'strikes', label: `Strike History & Suspensions (${strikes.length})` },
          { key: 'routing', label: `Jurisdiction Review Queue (${unassigned.length})` }
        ].map((tab) => (
          <button
            key={tab.key}
            onClick={() => setActiveTab(tab.key)}
            className={`px-4 py-2 rounded-full text-xs font-extrabold border ${
              activeTab === tab.key
                ? 'bg-[#141E2B] text-white border-[#141E2B]'
                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="bg-white rounded-2xl border p-6 text-sm text-slate-500">Loading moderation records...</div>
      ) : activeTab === 'cases' ? (
        <div className="space-y-4">
          <div className="flex items-center gap-2">
            {['PENDING_REVIEW', 'DISMISSED', 'CONFIRMED_VIOLATION', ''].map((st) => (
              <button
                key={st || 'ALL'}
                onClick={() => setStatusFilter(st)}
                className={`px-3 py-1.5 rounded-full text-xs font-bold ${
                  statusFilter === st ? 'bg-[#FD8549] text-black' : 'bg-white border text-slate-600'
                }`}
              >
                {st ? st.replace(/_/g, ' ') : 'ALL'}
              </button>
            ))}
          </div>

          {cases.length === 0 ? (
            <div className="bg-white rounded-2xl border p-6 text-sm text-slate-500">No moderation cases matching filter.</div>
          ) : (
            cases.map((mc) => (
              <div key={mc.id} className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <ShieldAlert size={18} className="text-[#FD8549]" />
                    <span className="font-extrabold text-slate-900">
                      #{mc.issue?.issueCode || 'ISSUE'} — {mc.issue?.title || 'Flagged Complaint'}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <SeverityBadge severity={mc.severity} />
                    <span className="px-2.5 py-0.5 rounded-full bg-slate-100 text-xs font-bold">{mc.status}</span>
                    <span className="px-2.5 py-0.5 rounded-full bg-amber-50 text-amber-800 text-xs font-bold">
                      {mc.evidenceSource}
                    </span>
                    {mc.isHeldFromPublic ? (
                      <span className="px-2.5 py-0.5 rounded-full bg-red-100 text-red-700 text-xs font-bold">
                        HELD FROM FEED
                      </span>
                    ) : null}
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div>
                    {mc.imageUrls?.[0] ? (
                      <img src={mc.imageUrls[0]} alt="Flagged evidence" className="w-full h-44 object-cover rounded-xl border" />
                    ) : (
                      <div className="w-full h-44 rounded-xl bg-slate-100 flex items-center justify-center text-xs text-slate-400">
                        No image preview
                      </div>
                    )}
                  </div>

                  <div className="md:col-span-2 space-y-2 text-xs text-slate-700">
                    <div>
                      <strong>Trigger:</strong> {mc.triggerSource} • <strong>Selected Category:</strong> {mc.selectedCategory || mc.issue?.category} •{' '}
                      <strong>AI Predicted:</strong> {mc.predictedCategory || 'N/A'} (
                      {mc.aiConfidence !== null && mc.aiConfidence !== undefined ? `${Math.round(mc.aiConfidence * 100)}%` : 'N/A'})
                    </div>
                    <div>
                      <strong>Flag Reasons:</strong> {(mc.reasons || []).join(', ') || 'Unspecified'}
                    </div>
                    <div>
                      <strong>Reporter Strikes:</strong>{' '}
                      <span className="font-bold text-slate-900">
                        {mc.reporterSummary?.activeStrikeCount ?? 0} / 3 ({mc.reporterSummary?.status || 'ACTIVE'})
                      </span>
                    </div>
                    {mc.duplicateMatches?.length > 0 ? (
                      <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200">
                        <strong>Duplicate / Reuse Matches:</strong>{' '}
                        {mc.duplicateMatches
                          .map((d) => `#${d.issueCode} (${d.matchKind}, ${d.sameAccount ? 'Same user' : 'Different user'})`)
                          .join('; ')}
                      </div>
                    ) : null}
                    {mc.locationInconsistencies?.length > 0 ? (
                      <div className="p-2.5 rounded-xl bg-red-50 border border-red-200 text-red-800">
                        <strong>Location Inconsistencies:</strong> {mc.locationInconsistencies.join('; ')}
                      </div>
                    ) : null}

                    {mc.status === 'PENDING_REVIEW' ? (
                      <div className="flex flex-wrap gap-2 pt-2">
                        <input
                          className="border rounded-xl px-3 h-9 text-xs flex-1 min-w-[220px]"
                          placeholder="Moderator decision note (min 5 chars)..."
                          value={notes[mc.id] || ''}
                          onChange={(e) => setNotes({ ...notes, [mc.id]: e.target.value })}
                        />
                        <button
                          onClick={() => handleReviewCase(mc.id, 'DISMISS')}
                          className="flex items-center gap-1 px-4 py-1.5 rounded-full bg-[#0E7A5F] text-white text-xs font-bold"
                        >
                          <CheckCircle2 size={14} /> Dismiss Flag (Genuine)
                        </button>
                        <button
                          onClick={() => handleReviewCase(mc.id, 'CONFIRM_VIOLATION')}
                          className="flex items-center gap-1 px-4 py-1.5 rounded-full bg-red-600 text-white text-xs font-bold"
                        >
                          <XCircle size={14} /> Confirm Violation (+1 Strike)
                        </button>
                      </div>
                    ) : (
                      <div className="p-2.5 rounded-xl bg-slate-50 border text-slate-600">
                        <strong>Decision Notes:</strong> {mc.decisionNotes || '-'}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      ) : activeTab === 'appeals' ? (
        <div className="space-y-3">
          {appeals.length === 0 ? (
            <div className="bg-white rounded-2xl border p-6 text-sm text-slate-500">No appeal requests submitted.</div>
          ) : (
            appeals.map((a) => (
              <div key={a._id} className="bg-white rounded-2xl border p-4 space-y-2.5">
                <div className="flex justify-between items-center">
                  <span className="font-extrabold text-sm text-[#0E7A5F]">{a.type.replace(/_/g, ' ')}</span>
                  <span className="px-2.5 py-0.5 rounded-full bg-slate-100 text-xs font-bold">{a.status}</span>
                </div>
                <div className="text-sm text-slate-800">{a.reason}</div>
                {a.evidenceNote ? <div className="text-xs text-slate-500">Evidence Note: {a.evidenceNote}</div> : null}
                <div className="text-xs text-slate-600">
                  Citizen Status: <strong>{a.userId?.status}</strong> • Active Strikes:{' '}
                  <strong>{a.userId?.activeStrikeCount ?? 0}/3</strong>
                </div>
                {a.status === 'PENDING' ? (
                  <div className="flex flex-wrap gap-2 pt-1">
                    <input
                      className="border rounded-xl px-3 h-9 text-xs flex-1 min-w-[200px]"
                      placeholder="Appeal decision reason..."
                      value={notes[`appeal-${a._id}`] || ''}
                      onChange={(e) => setNotes({ ...notes, [`appeal-${a._id}`]: e.target.value })}
                    />
                    <button
                      onClick={() => handleReviewAppeal(a._id, 'APPROVE')}
                      className="px-4 py-1.5 rounded-full bg-[#0E7A5F] text-white text-xs font-bold"
                    >
                      Approve & Reinstate/Clear
                    </button>
                    <button
                      onClick={() => handleReviewAppeal(a._id, 'REJECT')}
                      className="px-4 py-1.5 rounded-full bg-[#141E2B] text-white text-xs font-bold"
                    >
                      Reject Appeal
                    </button>
                  </div>
                ) : (
                  <div className="text-xs text-slate-500">Decision Note: {a.decisionNote}</div>
                )}
              </div>
            ))
          )}
        </div>
      ) : activeTab === 'strikes' ? (
        <div className="bg-white rounded-2xl border overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#FAF8F3] border-b font-extrabold text-slate-600 uppercase">
              <tr>
                <th className="p-3.5">Citizen ID</th>
                <th className="p-3.5">Strike #</th>
                <th className="p-3.5">Issue</th>
                <th className="p-3.5">Reason</th>
                <th className="p-3.5">Account / Strike Status</th>
                <th className="p-3.5">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {strikes.map((s) => (
                <tr key={s._id}>
                  <td className="p-3.5 font-mono text-slate-500">{String(s.userId?._id || s.userId)}</td>
                  <td className="p-3.5 font-extrabold">#{s.strikeNumber}</td>
                  <td className="p-3.5 font-bold">{s.issueId?.issueCode || '-'}</td>
                  <td className="p-3.5">{s.reason}</td>
                  <td className="p-3.5">
                    <span className="font-bold">{s.status}</span> • Account: {s.userId?.status || 'ACTIVE'}
                  </td>
                  <td className="p-3.5 space-y-1.5">
                    {s.status === 'ACTIVE' ? (
                      <div className="flex flex-wrap gap-1.5">
                        <input
                          className="border rounded-lg px-2 h-7 text-xs w-40"
                          placeholder="Removal reason..."
                          value={notes[`strike-${s._id}`] || ''}
                          onChange={(e) => setNotes({ ...notes, [`strike-${s._id}`]: e.target.value })}
                        />
                        <button
                          onClick={() => handleRemoveStrike(s._id)}
                          className="px-3 py-1 rounded-full bg-[#FD8549] text-black font-extrabold"
                        >
                          Remove Strike
                        </button>
                      </div>
                    ) : null}
                    {s.userId?.status === 'SUSPENDED' ? (
                      <button
                        onClick={() => handleReinstateUser(s.userId._id)}
                        className="px-3 py-1 rounded-full bg-[#0E7A5F] text-white font-bold"
                      >
                        Reinstate Account
                      </button>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="space-y-3">
          {unassigned.length === 0 ? (
            <div className="bg-white rounded-2xl border p-6 text-sm text-slate-500">
              All submitted reports have deterministic ward and department assignments.
            </div>
          ) : (
            unassigned.map((iss) => {
              const form = assignForm[iss.id] || {};
              return (
                <div key={iss.id} className="bg-white rounded-2xl border p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <MapPin size={16} className="text-[#FD8549]" />
                      <span className="font-extrabold text-slate-900">#{iss.issueCode} — {iss.title}</span>
                    </div>
                    <span className="px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-800 text-xs font-bold">
                      {iss.routingStatus} ({iss.routingMethod})
                    </span>
                  </div>
                  <div className="text-xs text-slate-600">{iss.routingNotes}</div>
                  <div className="grid grid-cols-1 md:grid-cols-4 gap-2">
                    <select
                      className="border rounded-xl px-3 h-9 text-xs"
                      value={form.wardId || ''}
                      onChange={(e) => setAssignForm({ ...assignForm, [iss.id]: { ...form, wardId: e.target.value } })}
                    >
                      <option value="">Select Target Ward</option>
                      {wards.map((w) => (
                        <option key={w._id} value={w._id}>{w.name}</option>
                      ))}
                    </select>
                    <select
                      className="border rounded-xl px-3 h-9 text-xs"
                      value={form.departmentId || ''}
                      onChange={(e) => setAssignForm({ ...assignForm, [iss.id]: { ...form, departmentId: e.target.value } })}
                    >
                      <option value="">Select Target Department</option>
                      {depts.map((d) => (
                        <option key={d._id} value={d._id}>{d.name}</option>
                      ))}
                    </select>
                    <input
                      className="border rounded-xl px-3 h-9 text-xs"
                      placeholder="Assignment note..."
                      value={form.notes || ''}
                      onChange={(e) => setAssignForm({ ...assignForm, [iss.id]: { ...form, notes: e.target.value } })}
                    />
                    <button
                      onClick={() => handleAssignIssue(iss.id)}
                      className="px-4 py-1.5 rounded-full bg-[#141E2B] text-white text-xs font-bold"
                    >
                      Assign & Notify Authority
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}
