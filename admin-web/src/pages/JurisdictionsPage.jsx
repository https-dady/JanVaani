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

export function DepartmentsPage() {
  const [depts, setDepts] = useState([]);
  const [form, setForm] = useState({ name: '', code: '', slaHours: '48', xHandle: '' });

  const load = async () => {
    const res = await api.get('/admin/departments');
    setDepts(res.data.data || []);
  };

  useEffect(() => {
    load();
  }, []);

  const handleCreate = async (e) => {
    e.preventDefault();
    await api.post('/admin/departments', {
      name: form.name,
      code: form.code,
      slaHours: Number(form.slaHours),
      officialSocialHandles: { x: form.xHandle }
    });
    setForm({ name: '', code: '', slaHours: '48', xHandle: '' });
    await load();
  };

  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-extrabold text-slate-900">Municipal Departments</h1>
      <form onSubmit={handleCreate} className="bg-white rounded-2xl border p-4 grid grid-cols-1 sm:grid-cols-5 gap-3">
        <input required className="border rounded-xl px-3 h-10 text-sm" placeholder="Department Name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        <input required className="border rounded-xl px-3 h-10 text-sm" placeholder="Code" value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} />
        <input required type="number" className="border rounded-xl px-3 h-10 text-sm" placeholder="SLA Hours" value={form.slaHours} onChange={(e) => setForm({ ...form, slaHours: e.target.value })} />
        <input className="border rounded-xl px-3 h-10 text-sm" placeholder="@X_Handle" value={form.xHandle} onChange={(e) => setForm({ ...form, xHandle: e.target.value })} />
        <button className="rounded-full bg-[#FD8549] text-black text-xs font-extrabold h-10">Add Department</button>
      </form>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {depts.map((d) => (
          <div key={d._id} className="bg-white rounded-2xl border p-4">
            <div className="text-xs font-extrabold text-[#0E7A5F]">{d.code} • SLA {d.slaHours}h</div>
            <div className="font-extrabold text-slate-900 mt-1">{d.name}</div>
            <div className="text-xs text-slate-500 mt-2">
              Categories: {(d.handledCategories || []).join(', ') || 'General'}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
