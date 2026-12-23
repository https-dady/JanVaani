import React, { useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  Bell,
  Building2,
  Cpu,
  FileWarning,
  Flame,
  Layers,
  LayoutDashboard,
  LogOut,
  MapPin,
  Menu,
  Settings,
  Share2,
  ShieldAlert,
  Users,
  UserCheck,
  X
} from 'lucide-react';
import { NavLink, Outlet } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

export function Layout() {
  const { user, logout, socket } = useAuth();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [liveToast, setLiveToast] = useState(null);

  useEffect(() => {
    if (!socket) return undefined;
    const onNotif = (payload) => {
      setLiveToast(payload?.title || 'New platform notification');
      setTimeout(() => setLiveToast(null), 5000);
    };
    const onEsc = (payload) => {
      setLiveToast(`Escalation Alert: ${payload?.issueCode} (Level ${payload?.escalationLevel})`);
      setTimeout(() => setLiveToast(null), 5000);
    };
    socket.on('notification:new', onNotif);
    socket.on('issue:escalated', onEsc);
    return () => {
      socket.off('notification:new', onNotif);
      socket.off('issue:escalated', onEsc);
    };
  }, [socket]);

  const isSuperAdmin = user?.role === 'SUPER_ADMIN';
  const authLevel = user?.authorityProfile?.authorityLevel;

  const navItems = useMemo(() => {
    const items = [
      { to: '/', label: 'Overview', icon: LayoutDashboard },
      { to: '/issues', label: isSuperAdmin ? 'All Issues' : 'Jurisdiction Issues', icon: Layers },
      { to: '/escalated', label: 'Escalated Issues', icon: AlertTriangle },
      { to: '/critical', label: 'Critical Zones', icon: Flame },
      { to: '/disputes', label: 'Resolution Disputes', icon: FileWarning },
      { to: '/map-analytics', label: 'Map & Heatmaps', icon: MapPin },
      { to: '/reports', label: 'Performance Reports', icon: BarChart3 },
      { to: '/notifications', label: 'Notifications', icon: Bell }
    ];

    if (isSuperAdmin || authLevel === 'NAGAR_PALIKA_HEAD' || authLevel === 'BLOCK_AUTHORITY') {
      items.splice(2, 0, { to: '/authorities', label: 'Authorities', icon: UserCheck });
    }

    if (isSuperAdmin) {
      items.push(
        { to: '/citizens', label: 'Citizens (Protected)', icon: Users },
        { to: '/moderation', label: 'Moderation & Appeals', icon: ShieldAlert },
        { to: '/jurisdictions', label: 'NP / Blocks / Wards', icon: Building2 },
        { to: '/departments', label: 'Departments', icon: Activity },
        { to: '/social-media', label: 'Social Media Ops', icon: Share2 },
        { to: '/ml-monitoring', label: 'AI / ML Monitoring', icon: Cpu },
        { to: '/audit-logs', label: 'Audit & Integrity Logs', icon: ShieldAlert },
        { to: '/settings', label: 'Settings', icon: Settings }
      );
    }

    return items;
  }, [isSuperAdmin, authLevel]);

  const roleBadge = isSuperAdmin
    ? 'SUPER ADMIN'
    : authLevel?.replace(/_/g, ' ') || 'AUTHORITY';

  const jurisdictionCaption = isSuperAdmin
    ? 'Platform-Wide Jurisdiction'
    : [
        user?.authorityProfile?.ward?.name,
        user?.authorityProfile?.block?.name,
        user?.authorityProfile?.nagarPalika?.name
      ]
        .filter(Boolean)
        .join(' • ');

  return (
    <div className="min-h-screen flex bg-[#F1F3F5]">
      {/* Mobile overlay */}
      {sidebarOpen ? (
        <div
          className="fixed inset-0 bg-black/40 z-30 lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      ) : null}

      <aside
        className={`fixed lg:static inset-y-0 left-0 z-40 w-64 bg-[#141E2B] text-white flex flex-col transition-transform duration-200 ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
        }`}
      >
        <div className="p-5 flex items-center justify-between border-b border-white/10">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-[#0E7A5F] flex items-center justify-center font-extrabold text-white">
              JV
            </div>
            <div>
              <div className="font-extrabold text-lg tracking-tight">JanVaani</div>
              <div className="text-[10px] font-bold text-[#FFC123] tracking-wider uppercase">
                {roleBadge}
              </div>
            </div>
          </div>
          <button className="lg:hidden text-slate-300" onClick={() => setSidebarOpen(false)}>
            <X size={20} />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto p-3 space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.to === '/'}
                onClick={() => setSidebarOpen(false)}
                className={({ isActive }) =>
                  `flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-semibold transition-colors ${
                    isActive
                      ? 'bg-[#FD8549] text-black font-bold'
                      : 'text-slate-300 hover:bg-white/10 hover:text-white'
                  }`
                }
              >
                <Icon size={17} />
                <span>{item.label}</span>
              </NavLink>
            );
          })}
        </nav>

        <div className="p-4 border-t border-white/10">
          <div className="text-xs font-bold text-white truncate">
            {user?.authorityProfile?.fullName || user?.fullName}
          </div>
          <div className="text-[11px] text-slate-400 truncate mt-0.5">{jurisdictionCaption}</div>
          <button
            onClick={logout}
            className="mt-3 w-full flex items-center justify-center gap-2 py-2 px-3 rounded-xl bg-white/10 hover:bg-red-500/20 text-xs font-bold text-red-300 transition-colors"
          >
            <LogOut size={14} />
            Sign Out
          </button>
        </div>
      </aside>

      <div className="flex-1 flex flex-col min-w-0 overflow-x-hidden">
        <header className="h-16 bg-white border-b border-slate-200 px-4 sm:px-6 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0 flex-1">
            <button
              className="lg:hidden p-2 rounded-lg border border-slate-200 shrink-0"
              onClick={() => setSidebarOpen(true)}
            >
              <Menu size={18} />
            </button>
            <div className="min-w-0 flex-1">
              <div className="text-xs font-bold text-[#0E7A5F] uppercase tracking-wider truncate">
                Civic Accountability Console
              </div>
              <div className="text-sm font-bold text-slate-900 truncate">{jurisdictionCaption}</div>
            </div>
          </div>

          <div className="flex items-center gap-3">
            {liveToast ? (
              <span className="px-3 py-1 rounded-full text-xs font-bold bg-[#FD8549] text-black animate-pulse">
                {liveToast}
              </span>
            ) : null}
            <span className="hidden sm:inline-flex items-center px-3 py-1 rounded-full text-xs font-bold bg-[#E5F5ED] text-[#0E7A5F]">
              Citizen PII Protected
            </span>
          </div>
        </header>

        <main className="flex-1 p-6 overflow-y-auto">
          <motion.div
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.2 }}
          >
            <Outlet />
          </motion.div>
        </main>
      </div>
    </div>
  );
}
