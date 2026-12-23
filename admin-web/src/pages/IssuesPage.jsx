import React, { useEffect, useRef, useState } from 'react';
import { Camera, Search, X } from 'lucide-react';
import { api } from '../api/client';
import { SeverityBadge, StatusBadge } from '../components/Badge';

const CATEGORIES = [
  'ROAD_POTHOLE',
  'DRAINAGE_COVER',
  'DRAINAGE_OVERFLOW',
  'GARBAGE',
  'ELECTRICITY',
  'STREETLIGHT',
  'WATERLOGGING',
  'INFRASTRUCTURE',
  'PUBLIC_TRANSPORT',
  'OTHER'
];

const STATUSES = [
  'REPORTED',
  'SEEN_BY_AUTHORITY',
  'IN_PROGRESS',
  'RESOLUTION_SUBMITTED',
  'PENDING_CITIZEN_VERIFICATION',
  'SOLVED',
  'REJECTED_REOPENED',
  'ESCALATED',
  'VERIFICATION_EXPIRED'
];

export function IssuesPage({ defaultFilter = {} }) {
  const [issues, setIssues] = useState([]);
  const [loading, setLoading] = useState(true);
  const [filters, setFilters] = useState({
    search: '',
    status: defaultFilter.status || '',
    category: '',
    severity: '',
    escalationLevel: defaultFilter.escalationLevel || '',
    nagarPalikaId: '',
    blockId: '',
    wardId: '',
    departmentId: '',
    routingStatus: ''
  });
  const [meta, setMeta] = useState({ nps: [], blocks: [], wards: [], depts: [] });
  const [selected, setSelected] = useState(null);
  const [statusNote, setStatusNote] = useState('');
  const [nextStatus, setNextStatus] = useState('IN_PROGRESS');
  const [resDesc, setResDesc] = useState('');
  const [resPhotoBlob, setResPhotoBlob] = useState(null);
  const [resLat, setResLat] = useState('');
  const [resLng, setResLng] = useState('');
  const [webcamActive, setWebcamActive] = useState(false);
  const [msg, setMsg] = useState('');
  const videoRef = useRef(null);
  const streamRef = useRef(null);

  const loadMeta = async () => {
    const [npRes, blkRes, wRes, dRes] = await Promise.all([
      api.get('/admin/jurisdictions/nagar-palikas'),
      api.get('/admin/jurisdictions/blocks'),
      api.get('/admin/jurisdictions/wards'),
      api.get('/admin/departments')
    ]);
    setMeta({
      nps: npRes.data.data || [],
      blocks: blkRes.data.data || [],
      wards: wRes.data.data || [],
      depts: dRes.data.data || []
    });
  };

  const loadIssues = async () => {
    setLoading(true);
    try {
      const params = Object.fromEntries(Object.entries(filters).filter(([, v]) => v !== ''));
      const res = await api.get('/authority/issues', { params });
      setIssues(res.data.data.items || []);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadMeta();
  }, []);

  useEffect(() => {
    loadIssues();
  }, [filters]);

  const openIssueDrawer = async (issue) => {
    const res = await api.get(`/issues/${issue.id}`);
    setSelected(res.data.data);
    setResLat(String(issue.coordinates?.lat || ''));
    setResLng(String(issue.coordinates?.lng || ''));
    setMsg('');
  };

  const handleStatusUpdate = async (e) => {
    e.preventDefault();
    if (!selected) return;
    setMsg('');
    try {
      await api.patch(`/issues/${selected.issue.id}/status`, {
        status: nextStatus,
        publicNote: statusNote || `Updated status to ${nextStatus.replace(/_/g, ' ')}`
      });
      setStatusNote('');
      await openIssueDrawer(selected.issue);
      await loadIssues();
      setMsg('Issue status updated and participants notified.');
    } catch (err) {
      setMsg(err.response?.data?.message || 'Status update failed');
    }
  };

  const startWebcam = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
      streamRef.current = stream;
      setWebcamActive(true);
      setTimeout(() => {
        if (videoRef.current) videoRef.current.srcObject = stream;
      }, 100);
    } catch {
      setMsg('Webcam unavailable on this device/browser. Connect a camera or use mobile app.');
    }
  };

  const captureFromWebcam = () => {
    if (!videoRef.current) return;
    const canvas = document.createElement('canvas');
    canvas.width = videoRef.current.videoWidth || 640;
    canvas.height = videoRef.current.videoHeight || 480;
    canvas.getContext('2d').drawImage(videoRef.current, 0, 0);
    canvas.toBlob((blob) => {
      setResPhotoBlob(blob);
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
      }
      setWebcamActive(false);
    }, 'image/jpeg');
  };

  const handleResolutionSubmit = async (e) => {
    e.preventDefault();
    if (!selected || !resPhotoBlob) {
      setMsg('Live camera capture is mandatory for resolution evidence.');
      return;
    }
    const fd = new FormData();
    fd.append('photo', resPhotoBlob, `resolution-${Date.now()}.jpg`);
    fd.append('description', resDesc);
    fd.append('lat', resLat);
    fd.append('lng', resLng);
    fd.append('capturedAt', new Date().toISOString());
    fd.append('deviceIntegrity', JSON.stringify({ platform: 'web', captureSource: 'LIVE_WEBCAM' }));

    try {
      await api.post(`/issues/${selected.issue.id}/resolution`, fd);
      setResDesc('');
      setResPhotoBlob(null);
      await openIssueDrawer(selected.issue);
      await loadIssues();
      setMsg('Resolution submitted. 3-day citizen verification window started.');
    } catch (err) {
      setMsg(err.response?.data?.message || 'Resolution submission failed');
    }
  };

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-extrabold text-slate-900">Issue Management</h1>
        <p className="text-sm text-slate-500">
          All reporter personal details remain hidden (shown strictly as JanVaani User).
        </p>
      </div>

      {/* Filters */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="flex items-center gap-2 border border-slate-200 rounded-xl px-3 h-10">
          <Search size={15} className="text-slate-400" />
          <input
            className="w-full text-sm outline-none"
            placeholder="Search ID, title, area..."
            value={filters.search}
            onChange={(e) => setFilters((f) => ({ ...f, search: e.target.value }))}
          />
        </div>

        <select
          className="border border-slate-200 rounded-xl px-3 h-10 text-sm"
          value={filters.status}
          onChange={(e) => setFilters((f) => ({ ...f, status: e.target.value }))}
        >
          <option value="">All Statuses</option>
          {STATUSES.map((s) => (
            <option key={s} value={s}>{s}</option>
          ))}
        </select>

        <select
          className="border border-slate-200 rounded-xl px-3 h-10 text-sm"
          value={filters.category}
          onChange={(e) => setFilters((f) => ({ ...f, category: e.target.value }))}
        >
          <option value="">All Categories</option>
          {CATEGORIES.map((c) => (
            <option key={c} value={c}>{c}</option>
          ))}
        </select>

        <select
          className="border border-slate-200 rounded-xl px-3 h-10 text-sm"
          value={filters.severity}
          onChange={(e) => setFilters((f) => ({ ...f, severity: e.target.value }))}
        >
          <option value="">All Severities</option>
          {['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'].map((s) => (
            <option key={s} value={s}>{s}</option>
          ))}
        </select>

        <select
          className="border border-slate-200 rounded-xl px-3 h-10 text-sm"
          value={filters.nagarPalikaId}
          onChange={(e) => setFilters((f) => ({ ...f, nagarPalikaId: e.target.value }))}
        >
          <option value="">All Nagar Palikas</option>
          {meta.nps.map((n) => (
            <option key={n._id} value={n._id}>{n.name}</option>
          ))}
        </select>

        <select
          className="border border-slate-200 rounded-xl px-3 h-10 text-sm"
          value={filters.blockId}
          onChange={(e) => setFilters((f) => ({ ...f, blockId: e.target.value }))}
        >
          <option value="">All Blocks</option>
          {meta.blocks.map((b) => (
            <option key={b._id} value={b._id}>{b.name}</option>
          ))}
        </select>

        <select
          className="border border-slate-200 rounded-xl px-3 h-10 text-sm"
          value={filters.wardId}
          onChange={(e) => setFilters((f) => ({ ...f, wardId: e.target.value }))}
        >
          <option value="">All Wards</option>
          {meta.wards.map((w) => (
            <option key={w._id} value={w._id}>{w.name}</option>
          ))}
        </select>

        <select
          className="border border-slate-200 rounded-xl px-3 h-10 text-sm"
          value={filters.departmentId}
          onChange={(e) => setFilters((f) => ({ ...f, departmentId: e.target.value }))}
        >
          <option value="">All Departments</option>
          {meta.depts.map((d) => (
            <option key={d._id} value={d._id}>{d.name}</option>
          ))}
        </select>

        <select
          className="border border-slate-200 rounded-xl px-3 h-10 text-sm"
          value={filters.routingStatus}
          onChange={(e) => setFilters((f) => ({ ...f, routingStatus: e.target.value }))}
        >
          <option value="">All Routing States</option>
          <option value="ASSIGNED">Assigned</option>
          <option value="FALLBACK_SUPERVISOR">Fallback Supervisor</option>
          <option value="NEEDS_ADMIN_REVIEW">Needs Admin Review</option>
        </select>
      </div>

      {/* Table */}
      <div className="bg-white rounded-2xl border border-slate-200 overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="bg-[#FAF8F3] border-b border-slate-200 text-xs font-extrabold text-slate-600 uppercase">
            <tr>
              <th className="p-3.5">Code</th>
              <th className="p-3.5">Issue & Area</th>
              <th className="p-3.5">Category</th>
              <th className="p-3.5">Severity</th>
              <th className="p-3.5">Status</th>
              <th className="p-3.5">Esc.</th>
              <th className="p-3.5">Reporter</th>
              <th className="p-3.5">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {loading ? (
              <tr><td colSpan={8} className="p-6 text-center text-slate-400">Loading issues...</td></tr>
            ) : issues.length === 0 ? (
              <tr><td colSpan={8} className="p-6 text-center text-slate-400">No matching issues in scope.</td></tr>
            ) : (
              issues.map((iss) => {
                const isOverdue = Boolean(iss.slaBreachedAt) || (iss.slaDueAt && !['SOLVED', 'RESOLUTION_SUBMITTED', 'PENDING_CITIZEN_VERIFICATION'].includes(iss.status) && new Date(iss.slaDueAt) < new Date());
                return (
                <tr key={iss.id} className="hover:bg-slate-50">
                  <td className="p-3.5 font-extrabold text-[#0E7A5F]">
                    <div>{iss.issueCode}</div>
                    {iss.evidenceSource ? (
                      <div className="text-[10px] font-bold text-slate-400 mt-0.5">{iss.evidenceSource}</div>
                    ) : null}
                  </td>
                  <td className="p-3.5">
                    <div className="font-bold text-slate-900">{iss.title}</div>
                    <div className="text-xs text-slate-500">{iss.ward?.name || iss.addressText}</div>
                    {iss.routingStatus && iss.routingStatus !== 'ASSIGNED' ? (
                      <span className="inline-block mt-1 px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-extrabold">
                        {iss.routingStatus}
                      </span>
                    ) : null}
                  </td>
                  <td className="p-3.5 text-xs font-semibold">{iss.categoryLabel}</td>
                  <td className="p-3.5"><SeverityBadge severity={iss.severity} /></td>
                  <td className="p-3.5"><StatusBadge status={iss.status} /></td>
                  <td className="p-3.5 font-bold text-xs">
                    <div>L{iss.escalationLevel}</div>
                    {isOverdue ? (
                      <div className="text-[10px] font-extrabold text-rose-600 mt-0.5">OVERDUE</div>
                    ) : iss.slaDueAt ? (
                      <div className="text-[10px] font-normal text-slate-400 mt-0.5">Due {new Date(iss.slaDueAt).toLocaleDateString()}</div>
                    ) : null}
                  </td>
                  <td className="p-3.5 text-xs font-semibold text-slate-600">{iss.reporter?.displayName}</td>
                  <td className="p-3.5">
                    <button
                      onClick={() => openIssueDrawer(iss)}
                      className="px-3 py-1.5 rounded-full bg-[#141E2B] text-white text-xs font-bold hover:bg-black"
                    >
                      Manage
                    </button>
                  </td>
                </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Issue Management Drawer */}
      {selected ? (
        <div className="fixed inset-0 z-50 bg-black/40 flex justify-end">
          <div className="w-full max-w-xl bg-white h-full overflow-y-auto p-6 space-y-5">
            <div className="flex items-center justify-between border-b pb-3">
              <div>
                <div className="text-xs font-extrabold text-[#0E7A5F]">#{selected.issue.issueCode}</div>
                <h2 className="text-lg font-extrabold text-slate-900">{selected.issue.title}</h2>
              </div>
              <button onClick={() => setSelected(null)} className="p-2 rounded-lg hover:bg-slate-100">
                <X size={20} />
              </button>
            </div>

            {msg ? (
              <div className="p-3 rounded-xl bg-[#E5F5ED] text-[#0A5E49] text-xs font-bold">{msg}</div>
            ) : null}

            <div className="text-sm text-slate-700">{selected.issue.description}</div>
            <div className="flex flex-wrap gap-2">
              <StatusBadge status={selected.issue.status} />
              <SeverityBadge severity={selected.issue.severity} />
              <span className="px-2.5 py-0.5 rounded-full bg-slate-100 text-xs font-bold">
                Reporter: {selected.issue.reporter?.displayName}
              </span>
              {selected.issue.evidenceSource ? (
                <span className="px-2.5 py-0.5 rounded-full bg-sky-50 text-sky-800 text-xs font-bold">
                  Source: {selected.issue.evidenceSource}
                </span>
              ) : null}
              {selected.issue.routingStatus ? (
                <span className="px-2.5 py-0.5 rounded-full bg-amber-50 text-amber-800 text-xs font-bold">
                  Routing: {selected.issue.routingStatus}
                </span>
              ) : null}
            </div>
            {(selected.issue.responseDueAt || selected.issue.slaDueAt) ? (
              <div className="grid grid-cols-2 gap-2 text-xs bg-slate-50 border rounded-xl p-3">
                <div>
                  <span className="font-bold text-slate-600">Response Due: </span>
                  <span>{selected.issue.responseDueAt ? new Date(selected.issue.responseDueAt).toLocaleString() : 'N/A'}</span>
                </div>
                <div>
                  <span className="font-bold text-slate-600">Resolution Due: </span>
                  <span className={selected.issue.slaBreachedAt ? 'text-rose-600 font-extrabold' : ''}>
                    {selected.issue.slaDueAt ? new Date(selected.issue.slaDueAt).toLocaleString() : 'N/A'}
                  </span>
                </div>
              </div>
            ) : null}

            {selected.issue.primaryPhotoUrl ? (
              <img
                src={selected.issue.primaryPhotoUrl}
                alt="Issue evidence"
                className="w-full h-48 object-cover rounded-xl border"
              />
            ) : null}

            {/* Update Status */}
            <form onSubmit={handleStatusUpdate} className="p-4 rounded-2xl bg-[#FAF8F3] border space-y-3">
              <div className="font-extrabold text-sm">Update Authority Status</div>
              <select
                className="w-full border rounded-xl px-3 h-10 text-sm bg-white"
                value={nextStatus}
                onChange={(e) => setNextStatus(e.target.value)}
              >
                <option value="SEEN_BY_AUTHORITY">SEEN BY AUTHORITY</option>
                <option value="IN_PROGRESS">IN PROGRESS</option>
              </select>
              <input
                className="w-full border rounded-xl px-3 h-10 text-sm bg-white"
                placeholder="Public progress note for citizen..."
                required
                value={statusNote}
                onChange={(e) => setStatusNote(e.target.value)}
              />
              <button className="px-4 py-2 rounded-full bg-[#141E2B] text-white text-xs font-bold">
                Save Status Update
              </button>
            </form>

            {/* Submit Resolution Evidence via Live Webcam */}
            <form onSubmit={handleResolutionSubmit} className="p-4 rounded-2xl bg-[#E5F5ED] border border-[#BFEAD5] space-y-3">
              <div className="font-extrabold text-sm text-[#0A5E49]">
                Submit Resolution Evidence (Live Camera Required)
              </div>

              {webcamActive ? (
                <div className="space-y-2">
                  <video ref={videoRef} autoPlay playsInline className="w-full rounded-xl bg-black h-48 object-cover" />
                  <button
                    type="button"
                    onClick={captureFromWebcam}
                    className="px-4 py-2 rounded-full bg-[#FD8549] text-black text-xs font-extrabold"
                  >
                    Capture Live Frame
                  </button>
                </div>
              ) : (
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={startWebcam}
                    className="flex items-center gap-2 px-4 py-2 rounded-full bg-white border border-slate-300 text-xs font-bold"
                  >
                    <Camera size={15} />
                    {resPhotoBlob ? 'Retake Live Photo' : 'Open Live Camera'}
                  </button>
                  {resPhotoBlob ? (
                    <span className="text-xs font-bold text-[#0E7A5F]">Live frame captured</span>
                  ) : null}
                </div>
              )}

              <div className="grid grid-cols-2 gap-2">
                <input
                  className="border rounded-xl px-3 h-9 text-xs bg-white"
                  placeholder="Capture Lat"
                  value={resLat}
                  onChange={(e) => setResLat(e.target.value)}
                />
                <input
                  className="border rounded-xl px-3 h-9 text-xs bg-white"
                  placeholder="Capture Lng"
                  value={resLng}
                  onChange={(e) => setResLng(e.target.value)}
                />
              </div>
              <button
                type="button"
                onClick={() => {
                  navigator.geolocation?.getCurrentPosition(
                    (pos) => {
                      setResLat(String(pos.coords.latitude));
                      setResLng(String(pos.coords.longitude));
                    },
                    () => setMsg('Browser geolocation unavailable or denied.')
                  );
                }}
                className="text-xs font-bold text-[#0E7A5F] underline"
              >
                Use Live Browser GPS Coordinates
              </button>

              <textarea
                className="w-full border rounded-xl p-3 text-sm bg-white"
                rows={3}
                placeholder="Describe repair actions taken (min 10 chars)..."
                required
                value={resDesc}
                onChange={(e) => setResDesc(e.target.value)}
              />

              <button
                type="submit"
                className="px-5 py-2.5 rounded-full bg-[#FD8549] text-black text-xs font-extrabold"
              >
                Submit Resolution for Citizen Verification
              </button>
            </form>
          </div>
        </div>
      ) : null}
    </div>
  );
}
