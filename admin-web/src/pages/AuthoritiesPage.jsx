import React, { useEffect, useState } from 'react';
import { UserPlus } from 'lucide-react';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';

export function AuthoritiesPage() {
  const { user } = useAuth();
  const [accounts, setAccounts] = useState([]);
  const [meta, setMeta] = useState({ nps: [], blocks: [], wards: [], depts: [] });
  const [form, setForm] = useState({
    fullName: '',
    mobileNumber: '',
    email: '',
    password: '',
    designation: '',
    employeeCode: '',
    authorityLevel:
      user?.role === 'SUPER_ADMIN'
        ? 'NAGAR_PALIKA_HEAD'
        : user?.authorityProfile?.authorityLevel === 'NAGAR_PALIKA_HEAD'
          ? 'BLOCK_AUTHORITY'
          : 'WARD_AUTHORITY',
    nagarPalikaId: user?.authorityProfile?.nagarPalika?.id || '',
    blockId: user?.authorityProfile?.block?.id || '',
    wardId: '',
    departmentId: ''
  });
  const [statusMsg, setStatusMsg] = useState('');

  const load = async () => {
    const [accRes, npRes, bRes, wRes, dRes] = await Promise.all([
      api.get('/authority/accounts'),
      api.get('/admin/jurisdictions/nagar-palikas'),
      api.get('/admin/jurisdictions/blocks'),
      api.get('/admin/jurisdictions/wards'),
      api.get('/admin/departments')
    ]);
    setAccounts(accRes.data.data || []);
    setMeta({
      nps: npRes.data.data || [],
      blocks: bRes.data.data || [],
      wards: wRes.data.data || [],
      depts: dRes.data.data || []
    });
  };

  useEffect(() => {
    load();
  }, []);

  const allowedLevels =
    user?.role === 'SUPER_ADMIN'
      ? ['NAGAR_PALIKA_HEAD', 'BLOCK_AUTHORITY', 'WARD_AUTHORITY']
      : user?.authorityProfile?.authorityLevel === 'NAGAR_PALIKA_HEAD'
        ? ['BLOCK_AUTHORITY', 'WARD_AUTHORITY']
        : ['WARD_AUTHORITY'];

  const handleCreate = async (e) => {
    e.preventDefault();
    setStatusMsg('');
    try {
      await api.post('/authority/accounts', {
        ...form,
        blockId: form.blockId || null,
        wardId: form.wardId || null,
        departmentId: form.departmentId || null
      });
      setStatusMsg('Authority account created and linked to hierarchy.');
      setForm((f) => ({ ...f, fullName: '', mobileNumber: '', email: '', password: '', employeeCode: '' }));
      await load();
    } catch (err) {
      setStatusMsg(err.response?.data?.message || 'Failed to create authority');
    }
  };

  const toggleActive = async (acc) => {
    await api.patch(`/authority/accounts/${acc._id}`, { isActive: !acc.isActive });
    await load();
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-extrabold text-slate-900">Authority Hierarchy Management</h1>
        <p className="text-sm text-slate-500">
          Provision and manage subordinate administrative officers within your jurisdiction.
        </p>
      </div>

      <form onSubmit={handleCreate} className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
        <div className="font-extrabold text-slate-900 flex items-center gap-2">
          <UserPlus size={18} className="text-[#0E7A5F]" />
          Create Subordinate Authority Account
        </div>

        {statusMsg ? (
          <div className="p-3 rounded-xl bg-[#E5F5ED] text-[#0A5E49] text-xs font-bold">{statusMsg}</div>
        ) : null}

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <input
            required
            className="border rounded-xl px-3 h-10 text-sm"
            placeholder="Officer Full Name"
            value={form.fullName}
            onChange={(e) => setForm({ ...form, fullName: e.target.value })}
          />
          <input
            required
            className="border rounded-xl px-3 h-10 text-sm"
            placeholder="Mobile (+9198...)"
            value={form.mobileNumber}
            onChange={(e) => setForm({ ...form, mobileNumber: e.target.value })}
          />
          <input
            className="border rounded-xl px-3 h-10 text-sm"
            placeholder="Official Email (optional)"
            value={form.email}
            onChange={(e) => setForm({ ...form, email: e.target.value })}
          />
          <input
            required
            type="password"
            className="border rounded-xl px-3 h-10 text-sm"
            placeholder="Initial Password (min 8 chars)"
            value={form.password}
            onChange={(e) => setForm({ ...form, password: e.target.value })}
          />
          <input
            required
            className="border rounded-xl px-3 h-10 text-sm"
            placeholder="Designation"
            value={form.designation}
            onChange={(e) => setForm({ ...form, designation: e.target.value })}
          />
          <input
            required
            className="border rounded-xl px-3 h-10 text-sm"
            placeholder="Employee Code"
            value={form.employeeCode}
            onChange={(e) => setForm({ ...form, employeeCode: e.target.value })}
          />
          <select
            className="border rounded-xl px-3 h-10 text-sm"
            value={form.authorityLevel}
            onChange={(e) => setForm({ ...form, authorityLevel: e.target.value })}
          >
            {allowedLevels.map((lvl) => (
              <option key={lvl} value={lvl}>{lvl}</option>
            ))}
          </select>

          <select
            className="border rounded-xl px-3 h-10 text-sm"
            value={form.nagarPalikaId}
            onChange={(e) => setForm({ ...form, nagarPalikaId: e.target.value })}
          >
            <option value="">Select Nagar Palika</option>
            {meta.nps.map((n) => (
              <option key={n._id} value={n._id}>{n.name}</option>
            ))}
          </select>

          {form.authorityLevel !== 'NAGAR_PALIKA_HEAD' ? (
            <select
              className="border rounded-xl px-3 h-10 text-sm"
              value={form.blockId}
              onChange={(e) => setForm({ ...form, blockId: e.target.value })}
            >
              <option value="">Select Block</option>
              {meta.blocks.map((b) => (
                <option key={b._id} value={b._id}>{b.name}</option>
              ))}
            </select>
          ) : null}

          {form.authorityLevel === 'WARD_AUTHORITY' ? (
            <select
              className="border rounded-xl px-3 h-10 text-sm"
              value={form.wardId}
              onChange={(e) => setForm({ ...form, wardId: e.target.value })}
            >
              <option value="">Select Ward</option>
              {meta.wards.map((w) => (
                <option key={w._id} value={w._id}>{w.name}</option>
              ))}
            </select>
          ) : null}

          <select
            className="border rounded-xl px-3 h-10 text-sm"
            value={form.departmentId}
            onChange={(e) => setForm({ ...form, departmentId: e.target.value })}
          >
            <option value="">Department (Optional)</option>
            {meta.depts.map((d) => (
              <option key={d._id} value={d._id}>{d.name}</option>
            ))}
          </select>
        </div>

        <button className="px-5 py-2.5 rounded-full bg-[#FD8549] text-black text-xs font-extrabold">
          Create Authority Account
        </button>
      </form>

      <div className="bg-white rounded-2xl border border-slate-200 overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="bg-[#FAF8F3] border-b text-xs font-extrabold text-slate-600 uppercase">
            <tr>
              <th className="p-3.5">Officer</th>
              <th className="p-3.5">Level</th>
              <th className="p-3.5">Jurisdiction</th>
              <th className="p-3.5">Department</th>
              <th className="p-3.5">Status</th>
              <th className="p-3.5">Manage</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {accounts.map((a) => (
              <tr key={a._id}>
                <td className="p-3.5">
                  <div className="font-bold text-slate-900">{a.fullName}</div>
                  <div className="text-xs text-slate-500">
                    {a.designation} • {a.employeeCode}
                  </div>
                </td>
                <td className="p-3.5 text-xs font-bold">{a.authorityLevel}</td>
                <td className="p-3.5 text-xs text-slate-600">
                  {[a.wardId?.name, a.blockId?.name, a.nagarPalikaId?.name].filter(Boolean).join(' / ')}
                </td>
                <td className="p-3.5 text-xs">{a.departmentId?.name || 'All'}</td>
                <td className="p-3.5">
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-xs font-bold ${
                      a.isActive ? 'bg-emerald-100 text-emerald-800' : 'bg-red-100 text-red-700'
                    }`}
                  >
                    {a.isActive ? 'ACTIVE' : 'SUSPENDED'}
                  </span>
                </td>
                <td className="p-3.5">
                  <button
                    onClick={() => toggleActive(a)}
                    className="px-3 py-1 rounded-full border border-slate-300 text-xs font-bold hover:bg-slate-50"
                  >
                    {a.isActive ? 'Suspend' : 'Activate'}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
