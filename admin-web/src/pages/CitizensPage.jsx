import React, { useEffect, useState } from 'react';
import { Eye, Lock } from 'lucide-react';
import { api } from '../api/client';

export function CitizensPage() {
  const [citizens, setCitizens] = useState([]);
  const [revealTarget, setRevealTarget] = useState(null);
  const [reason, setReason] = useState('');
  const [revealedIdentity, setRevealedIdentity] = useState(null);
  const [err, setErr] = useState('');

  const load = async () => {
    const res = await api.get('/admin/citizens');
    setCitizens(res.data.data.items || []);
  };

  useEffect(() => {
    load();
  }, []);

  const handleReveal = async (e) => {
    e.preventDefault();
    setErr('');
    try {
      const res = await api.get(`/admin/citizens/${revealTarget.userId}/identity`, {
        params: { reason }
      });
      setRevealedIdentity(res.data.data);
    } catch (error) {
      setErr(error.response?.data?.message || 'Unable to reveal identity');
    }
  };

  const toggleStatus = async (c) => {
    const next = c.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE';
    await api.patch(`/admin/citizens/${c.userId}/status`, {
      status: next,
      reason: `Admin toggled status to ${next}`
    });
    await load();
  };

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-extrabold text-slate-900">Citizen Accounts & Privacy Controls</h1>
        <p className="text-sm text-slate-500">
          Super Admin view. Revealing real citizen identities requires a documented reason and creates an immutable Audit Log entry.
        </p>
      </div>

      <div className="bg-white rounded-2xl border border-slate-200 overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="bg-[#FAF8F3] border-b text-xs font-extrabold text-slate-600 uppercase">
            <tr>
              <th className="p-3.5">Citizen ID</th>
              <th className="p-3.5">Public Handle</th>
              <th className="p-3.5">Ward</th>
              <th className="p-3.5">Reports</th>
              <th className="p-3.5">Status</th>
              <th className="p-3.5">Identity & Account</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {citizens.map((c) => (
              <tr key={c.userId}>
                <td className="p-3.5 font-mono text-xs text-slate-500">{c.userId}</td>
                <td className="p-3.5 font-bold text-[#0E7A5F]">{c.publicHandle}</td>
                <td className="p-3.5 text-xs">{c.ward}</td>
                <td className="p-3.5 text-xs font-semibold">
                  {c.stats?.totalReports || 0} total / {c.stats?.solvedReports || 0} solved
                </td>
                <td className="p-3.5">
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-xs font-bold ${
                      c.status === 'ACTIVE' ? 'bg-emerald-100 text-emerald-800' : 'bg-red-100 text-red-700'
                    }`}
                  >
                    {c.status}
                  </span>
                </td>
                <td className="p-3.5 flex gap-2">
                  <button
                    onClick={() => {
                      setRevealTarget(c);
                      setRevealedIdentity(null);
                      setReason('');
                    }}
                    className="flex items-center gap-1 px-3 py-1 rounded-full bg-[#141E2B] text-white text-xs font-bold"
                  >
                    <Eye size={13} /> Audited Identity
                  </button>
                  <button
                    onClick={() => toggleStatus(c)}
                    className="px-3 py-1 rounded-full border border-slate-300 text-xs font-bold"
                  >
                    {c.status === 'ACTIVE' ? 'Suspend' : 'Activate'}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {revealTarget ? (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-center gap-2 text-[#0E7A5F] font-extrabold">
              <Lock size={18} /> Restricted Identity Access
            </div>
            <p className="text-xs text-slate-600">
              Accessing private PII for citizen <span className="font-mono">{revealTarget.userId}</span>. This event is permanently audited.
            </p>

            {err ? <div className="text-xs text-red-600 font-bold">{err}</div> : null}

            {!revealedIdentity ? (
              <form onSubmit={handleReveal} className="space-y-3">
                <input
                  required
                  minLength={5}
                  className="w-full border rounded-xl px-3 h-10 text-sm"
                  placeholder="Enter official justification reason (min 5 chars)..."
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                />
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setRevealTarget(null)}
                    className="px-4 py-2 rounded-full border text-xs font-bold"
                  >
                    Cancel
                  </button>
                  <button className="px-4 py-2 rounded-full bg-[#FD8549] text-black text-xs font-extrabold">
                    Reveal & Log Access
                  </button>
                </div>
              </form>
            ) : (
              <div className="space-y-2 bg-[#FAF8F3] p-4 rounded-xl border text-sm">
                <div><strong>Full Name:</strong> {revealedIdentity.fullName}</div>
                <div><strong>Mobile:</strong> {revealedIdentity.mobileNumber}</div>
                <div><strong>Verified via:</strong> {revealedIdentity.verifiedChannel}</div>
                <div><strong>Audit Count:</strong> {revealedIdentity.identityAccessCount}</div>
                <button
                  onClick={() => setRevealTarget(null)}
                  className="mt-3 w-full py-2 rounded-full bg-[#141E2B] text-white text-xs font-bold"
                >
                  Close
                </button>
              </div>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
