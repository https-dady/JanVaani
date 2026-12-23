import React, { useEffect, useState } from 'react';
import { api } from '../api/client';

function makeBoxPolygon(lng, lat, span = 0.025) {
  return {
    type: 'Polygon',
    coordinates: [
      [
        [lng - span, lat - span],
        [lng + span, lat - span],
        [lng + span, lat + span],
        [lng - span, lat + span],
        [lng - span, lat - span]
      ]
    ]
  };
}

export function JurisdictionsPage() {
  const [nps, setNps] = useState([]);
  const [blocks, setBlocks] = useState([]);
  const [wards, setWards] = useState([]);
  const [npForm, setNpForm] = useState({ name: '', code: '', state: '', district: '', lat: '18.53', lng: '73.85', population: '250000', areaSqKm: '30' });
  const [blkForm, setBlkForm] = useState({ nagarPalikaId: '', name: '', code: '', lat: '18.53', lng: '73.85', population: '80000', areaSqKm: '10' });
  const [wardForm, setWardForm] = useState({ nagarPalikaId: '', blockId: '', wardNumber: '3', name: '', code: '', lat: '18.53', lng: '73.85', population: '20000', areaSqKm: '3' });
  const [msg, setMsg] = useState('');

  const load = async () => {
    const [npR, bR, wR] = await Promise.all([
      api.get('/admin/jurisdictions/nagar-palikas'),
      api.get('/admin/jurisdictions/blocks'),
      api.get('/admin/jurisdictions/wards')
    ]);
    setNps(npR.data.data || []);
    setBlocks(bR.data.data || []);
    setWards(wR.data.data || []);
  };

  useEffect(() => {
    load();
  }, []);

  const createNP = async (e) => {
    e.preventDefault();
    const lat = Number(npForm.lat);
    const lng = Number(npForm.lng);
    await api.post('/admin/jurisdictions/nagar-palikas', {
      name: npForm.name,
      code: npForm.code,
      state: npForm.state,
      district: npForm.district,
      population: Number(npForm.population),
      areaSqKm: Number(npForm.areaSqKm),
      centroid: { type: 'Point', coordinates: [lng, lat] },
      boundary: makeBoxPolygon(lng, lat, 0.08)
    });
    setMsg('Nagar Palika created.');
    await load();
  };

  const createBlock = async (e) => {
    e.preventDefault();
    const lat = Number(blkForm.lat);
    const lng = Number(blkForm.lng);
    await api.post('/admin/jurisdictions/blocks', {
      nagarPalikaId: blkForm.nagarPalikaId,
      name: blkForm.name,
      code: blkForm.code,
      population: Number(blkForm.population),
      areaSqKm: Number(blkForm.areaSqKm),
      centroid: { type: 'Point', coordinates: [lng, lat] },
      boundary: makeBoxPolygon(lng, lat, 0.04)
    });
    setMsg('Block created.');
    await load();
  };

  const createWard = async (e) => {
    e.preventDefault();
    const lat = Number(wardForm.lat);
    const lng = Number(wardForm.lng);
    await api.post('/admin/jurisdictions/wards', {
      nagarPalikaId: wardForm.nagarPalikaId,
      blockId: wardForm.blockId,
      wardNumber: Number(wardForm.wardNumber),
      name: wardForm.name,
      code: wardForm.code,
      population: Number(wardForm.population),
      areaSqKm: Number(wardForm.areaSqKm),
      centroid: { type: 'Point', coordinates: [lng, lat] },
      boundary: makeBoxPolygon(lng, lat, 0.02)
    });
    setMsg('Ward created.');
    await load();
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-extrabold text-slate-900">Nagar Palika, Block & Ward Management</h1>
        <p className="text-sm text-slate-500">Geospatial polygon routing boundaries used for automatic issue assignment.</p>
      </div>

      {msg ? <div className="p-3 rounded-xl bg-[#E5F5ED] text-[#0A5E49] text-xs font-bold">{msg}</div> : null}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <form onSubmit={createNP} className="bg-white rounded-2xl border p-4 space-y-2.5">
          <div className="font-extrabold text-sm">Add Nagar Palika</div>
          <input required className="w-full border rounded-xl px-3 h-9 text-sm" placeholder="Name" value={npForm.name} onChange={(e) => setNpForm({ ...npForm, name: e.target.value })} />
          <input required className="w-full border rounded-xl px-3 h-9 text-sm" placeholder="Code (e.g. IMC-CENTRAL)" value={npForm.code} onChange={(e) => setNpForm({ ...npForm, code: e.target.value })} />
          <div className="grid grid-cols-2 gap-2">
            <input required className="border rounded-xl px-3 h-9 text-sm" placeholder="State" value={npForm.state} onChange={(e) => setNpForm({ ...npForm, state: e.target.value })} />
            <input required className="border rounded-xl px-3 h-9 text-sm" placeholder="District" value={npForm.district} onChange={(e) => setNpForm({ ...npForm, district: e.target.value })} />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <input className="border rounded-xl px-3 h-9 text-sm" placeholder="Center Lat" value={npForm.lat} onChange={(e) => setNpForm({ ...npForm, lat: e.target.value })} />
            <input className="border rounded-xl px-3 h-9 text-sm" placeholder="Center Lng" value={npForm.lng} onChange={(e) => setNpForm({ ...npForm, lng: e.target.value })} />
          </div>
          <button className="px-4 py-2 rounded-full bg-[#FD8549] text-black text-xs font-extrabold">Create Nagar Palika</button>
        </form>

        <form onSubmit={createBlock} className="bg-white rounded-2xl border p-4 space-y-2.5">
          <div className="font-extrabold text-sm">Add Block</div>
          <select required className="w-full border rounded-xl px-3 h-9 text-sm" value={blkForm.nagarPalikaId} onChange={(e) => setBlkForm({ ...blkForm, nagarPalikaId: e.target.value })}>
            <option value="">Select Nagar Palika</option>
            {nps.map((n) => <option key={n._id} value={n._id}>{n.name}</option>)}
          </select>
          <input required className="w-full border rounded-xl px-3 h-9 text-sm" placeholder="Block Name" value={blkForm.name} onChange={(e) => setBlkForm({ ...blkForm, name: e.target.value })} />
          <input required className="w-full border rounded-xl px-3 h-9 text-sm" placeholder="Code" value={blkForm.code} onChange={(e) => setBlkForm({ ...blkForm, code: e.target.value })} />
          <div className="grid grid-cols-2 gap-2">
            <input className="border rounded-xl px-3 h-9 text-sm" placeholder="Lat" value={blkForm.lat} onChange={(e) => setBlkForm({ ...blkForm, lat: e.target.value })} />
            <input className="border rounded-xl px-3 h-9 text-sm" placeholder="Lng" value={blkForm.lng} onChange={(e) => setBlkForm({ ...blkForm, lng: e.target.value })} />
          </div>
          <button className="px-4 py-2 rounded-full bg-[#141E2B] text-white text-xs font-extrabold">Create Block</button>
        </form>

        <form onSubmit={createWard} className="bg-white rounded-2xl border p-4 space-y-2.5">
          <div className="font-extrabold text-sm">Add Ward</div>
          <select required className="w-full border rounded-xl px-3 h-9 text-sm" value={wardForm.nagarPalikaId} onChange={(e) => setWardForm({ ...wardForm, nagarPalikaId: e.target.value })}>
            <option value="">Select Nagar Palika</option>
            {nps.map((n) => <option key={n._id} value={n._id}>{n.name}</option>)}
          </select>
          <select required className="w-full border rounded-xl px-3 h-9 text-sm" value={wardForm.blockId} onChange={(e) => setWardForm({ ...wardForm, blockId: e.target.value })}>
            <option value="">Select Block</option>
            {blocks.map((b) => <option key={b._id} value={b._id}>{b.name}</option>)}
          </select>
          <div className="grid grid-cols-3 gap-2">
            <input required className="border rounded-xl px-3 h-9 text-sm" placeholder="Ward #" value={wardForm.wardNumber} onChange={(e) => setWardForm({ ...wardForm, wardNumber: e.target.value })} />
            <input required className="col-span-2 border rounded-xl px-3 h-9 text-sm" placeholder="Ward Name" value={wardForm.name} onChange={(e) => setWardForm({ ...wardForm, name: e.target.value })} />
          </div>
          <input required className="w-full border rounded-xl px-3 h-9 text-sm" placeholder="Code" value={wardForm.code} onChange={(e) => setWardForm({ ...wardForm, code: e.target.value })} />
          <button className="px-4 py-2 rounded-full bg-[#0E7A5F] text-white text-xs font-extrabold">Create Ward</button>
        </form>
      </div>

      <div className="bg-white rounded-2xl border p-5 space-y-3">
        <h2 className="font-extrabold text-slate-900">Active Wards ({wards.length})</h2>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {wards.map((w) => (
            <div key={w._id} className="p-3 rounded-xl bg-[#FAF8F3] border text-xs">
              <div className="font-extrabold text-slate-900">{w.name}</div>
              <div className="text-slate-500 mt-1">{w.blockId?.name} • {w.nagarPalikaId?.name}</div>
              <div className="text-[#0E7A5F] font-bold mt-1">Pop: {w.population} • Area: {w.areaSqKm} km²</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

const ROLE_LEVELS = ['WARD_AUTHORITY', 'BLOCK_AUTHORITY', 'DEPARTMENT_HEAD', 'NAGAR_PALIKA_HEAD', 'SUPER_ADMIN'];

export function DepartmentsPage() {
  const [depts, setDepts] = useState([]);
  const [form, setForm] = useState({ name: '', code: '', slaHours: '48', xHandle: '' });
  const [editingId, setEditingId] = useState(null);
  const [editHierarchy, setEditHierarchy] = useState([]);
  const [editSlaHours, setEditSlaHours] = useState('48');
  const [msg, setMsg] = useState('');

  const load = async () => {
    const res = await api.get('/admin/departments');
    setDepts(res.data.data || []);
  };

  useEffect(() => {
    load();
  }, []);

  const handleCreate = async (e) => {
    e.preventDefault();
    setMsg('');
    await api.post('/admin/departments', {
      name: form.name,
      code: form.code,
      slaHours: Number(form.slaHours),
      officialSocialHandles: { x: form.xHandle }
    });
    setForm({ name: '', code: '', slaHours: '48', xHandle: '' });
    setMsg('Department created.');
    await load();
  };

  const openEditor = (dept) => {
    setEditingId(dept._id);
    setEditSlaHours(String(dept.slaHours || 48));
    const current = (dept.escalationHierarchy || []).length
      ? dept.escalationHierarchy.map((s) => ({
          stepOrder: Number(s.stepOrder || 1),
          roleLevel: s.roleLevel || 'BLOCK_AUTHORITY',
          label: s.label || s.roleLevel,
          escalateAfterHours: Number(s.escalateAfterHours || 24)
        }))
      : [
          { stepOrder: 1, roleLevel: 'BLOCK_AUTHORITY', label: 'Block Officer Review', escalateAfterHours: 72 },
          { stepOrder: 2, roleLevel: 'DEPARTMENT_HEAD', label: 'Department Head', escalateAfterHours: 120 },
          { stepOrder: 3, roleLevel: 'NAGAR_PALIKA_HEAD', label: 'Municipal Commissioner', escalateAfterHours: 168 },
          { stepOrder: 4, roleLevel: 'SUPER_ADMIN', label: 'Super Admin Oversight', escalateAfterHours: 216 }
        ];
    setEditHierarchy(current);
  };

  const handleSaveHierarchy = async (deptId) => {
    setMsg('');
    await api.patch(`/admin/departments/${deptId}`, {
      slaHours: Number(editSlaHours) || 48,
      escalationHierarchy: editHierarchy.map((step, idx) => ({
        stepOrder: idx + 1,
        roleLevel: step.roleLevel,
        label: step.label.trim() || step.roleLevel,
        escalateAfterHours: Math.max(1, Number(step.escalateAfterHours) || 24)
      }))
    });
    setEditingId(null);
    setMsg('Department escalation hierarchy & SLA updated.');
    await load();
  };

  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-extrabold text-slate-900">Municipal Departments & Escalation Hierarchies</h1>
      {msg ? <div className="p-3 rounded-xl bg-[#E5F5ED] text-[#0A5E49] text-xs font-bold">{msg}</div> : null}

      <form onSubmit={handleCreate} className="bg-white rounded-2xl border p-4 grid grid-cols-1 sm:grid-cols-5 gap-3">
        <input required className="border rounded-xl px-3 h-10 text-sm" placeholder="Department Name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        <input required className="border rounded-xl px-3 h-10 text-sm" placeholder="Code" value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} />
        <input required type="number" className="border rounded-xl px-3 h-10 text-sm" placeholder="SLA Hours" value={form.slaHours} onChange={(e) => setForm({ ...form, slaHours: e.target.value })} />
        <input className="border rounded-xl px-3 h-10 text-sm" placeholder="@X_Handle" value={form.xHandle} onChange={(e) => setForm({ ...form, xHandle: e.target.value })} />
        <button className="rounded-full bg-[#FD8549] text-black text-xs font-extrabold h-10">Add Department</button>
      </form>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {depts.map((d) => (
          <div key={d._id} className="bg-white rounded-2xl border p-4 space-y-3">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-xs font-extrabold text-[#0E7A5F]">{d.code} • Default SLA {d.slaHours}h</div>
                <div className="font-extrabold text-slate-900 mt-1">{d.name}</div>
                <div className="text-xs text-slate-500 mt-1">
                  Categories: {(d.handledCategories || []).join(', ') || 'General'}
                </div>
              </div>
              <button
                type="button"
                onClick={() => (editingId === d._id ? setEditingId(null) : openEditor(d))}
                className="px-3 py-1.5 rounded-full bg-slate-900 text-white text-xs font-bold shrink-0"
              >
                {editingId === d._id ? 'Close' : 'Configure Hierarchy'}
              </button>
            </div>

            {editingId === d._id ? (
              <div className="pt-3 border-t space-y-3">
                <div className="flex items-center gap-3">
                  <label className="text-xs font-bold text-slate-700">Base SLA Hours:</label>
                  <input
                    type="number"
                    min="1"
                    className="border rounded-xl px-2.5 h-8 w-24 text-xs"
                    value={editSlaHours}
                    onChange={(e) => setEditSlaHours(e.target.value)}
                  />
                </div>
                <div className="space-y-2">
                  {editHierarchy.map((step, sIdx) => (
                    <div key={sIdx} className="grid grid-cols-12 gap-2 items-center bg-slate-50 p-2 rounded-xl border">
                      <span className="col-span-1 text-xs font-extrabold text-slate-600">#{sIdx + 1}</span>
                      <select
                        className="col-span-4 border rounded-lg px-2 h-8 text-xs bg-white"
                        value={step.roleLevel}
                        onChange={(e) =>
                          setEditHierarchy((prev) =>
                            prev.map((row, idx) => (idx === sIdx ? { ...row, roleLevel: e.target.value } : row))
                          )
                        }
                      >
                        {ROLE_LEVELS.map((rl) => (
                          <option key={rl} value={rl}>{rl}</option>
                        ))}
                      </select>
                      <input
                        className="col-span-4 border rounded-lg px-2 h-8 text-xs bg-white"
                        placeholder="Escalation label"
                        value={step.label}
                        onChange={(e) =>
                          setEditHierarchy((prev) =>
                            prev.map((row, idx) => (idx === sIdx ? { ...row, label: e.target.value } : row))
                          )
                        }
                      />
                      <input
                        type="number"
                        min="1"
                        className="col-span-2 border rounded-lg px-2 h-8 text-xs bg-white"
                        title="Escalate after hours"
                        value={step.escalateAfterHours}
                        onChange={(e) =>
                          setEditHierarchy((prev) =>
                            prev.map((row, idx) => (idx === sIdx ? { ...row, escalateAfterHours: Number(e.target.value) } : row))
                          )
                        }
                      />
                      <button
                        type="button"
                        onClick={() => setEditHierarchy((prev) => prev.filter((_, idx) => idx !== sIdx))}
                        className="col-span-1 text-rose-600 text-xs font-extrabold"
                        title="Remove step"
                      >
                        ×
                      </button>
                    </div>
                  ))}
                </div>
                <div className="flex items-center justify-between pt-1">
                  <button
                    type="button"
                    onClick={() =>
                      setEditHierarchy((prev) => [
                        ...prev,
                        { stepOrder: prev.length + 1, roleLevel: 'DEPARTMENT_HEAD', label: 'Senior Review', escalateAfterHours: 96 }
                      ])
                    }
                    className="px-3 py-1.5 rounded-full border border-slate-300 text-xs font-bold"
                  >
                    + Add Tier
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSaveHierarchy(d._id)}
                    className="px-4 py-1.5 rounded-full bg-[#0E7A5F] text-white text-xs font-extrabold"
                  >
                    Save Hierarchy
                  </button>
                </div>
              </div>
            ) : (
              <div className="text-xs text-slate-600">
                Hierarchy:{' '}
                {(d.escalationHierarchy || []).length
                  ? d.escalationHierarchy.map((s) => `${s.roleLevel} (${s.escalateAfterHours}h)`).join(' → ')
                  : 'Platform Default (Day 3 → 5 → 7 → 9)'}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
