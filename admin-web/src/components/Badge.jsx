import React from 'react';

const STATUS_STYLE = {
  REPORTED: 'bg-amber-100 text-amber-800',
  SEEN_BY_AUTHORITY: 'bg-blue-100 text-blue-800',
  IN_PROGRESS: 'bg-emerald-100 text-emerald-800',
  RESOLUTION_SUBMITTED: 'bg-sky-100 text-sky-800',
  PENDING_CITIZEN_VERIFICATION: 'bg-yellow-100 text-yellow-800',
  SOLVED: 'bg-emerald-100 text-emerald-900',
  REJECTED_REOPENED: 'bg-red-100 text-red-800',
  ESCALATED: 'bg-red-100 text-red-800',
  VERIFICATION_EXPIRED: 'bg-orange-100 text-orange-800'
};

const SEVERITY_STYLE = {
  CRITICAL: 'bg-red-100 text-red-700',
  HIGH: 'bg-orange-100 text-orange-700',
  MEDIUM: 'bg-amber-100 text-amber-700',
  LOW: 'bg-emerald-100 text-emerald-700'
};

export function StatusBadge({ status }) {
  return (
    <span
      className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold ${
        STATUS_STYLE[status] || 'bg-slate-100 text-slate-700'
      }`}
    >
      {String(status || '').replace(/_/g, ' ')}
    </span>
  );
}

export function SeverityBadge({ severity }) {
  return (
    <span
      className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold ${
        SEVERITY_STYLE[severity] || 'bg-slate-100 text-slate-700'
      }`}
    >
      {severity}
    </span>
  );
}
