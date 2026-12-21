import React, { useState } from 'react';
import { motion } from 'framer-motion';
import { Lock, Phone, ShieldCheck } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

export function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      await login(identifier, password);
      navigate('/', { replace: true });
    } catch (err) {
      setError(err.response?.data?.message || err.message || 'Authentication failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#141E2B] flex items-center justify-center p-4">
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        className="w-full max-w-md bg-[#FAF8F3] rounded-3xl p-8 shadow-2xl"
      >
        <div className="flex items-center gap-3 mb-6">
          <div className="w-11 h-11 rounded-2xl bg-[#0E7A5F] flex items-center justify-center text-white font-extrabold text-lg">
            JV
          </div>
          <div>
            <div className="text-xs font-extrabold text-[#0E7A5F] tracking-widest uppercase">
              JanVaani Administration
            </div>
            <h1 className="text-2xl font-extrabold text-slate-900">Authority & Super Admin</h1>
          </div>
        </div>

        <p className="text-sm text-slate-600 mb-6">
          Sign in with your provisioned official mobile number or administrator email to access your scoped civic dashboard.
        </p>

        {error ? (
          <div className="mb-4 p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-semibold">
            {error}
          </div>
        ) : null}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1.5">
              Mobile Number or Admin Email
            </label>
            <div className="flex items-center gap-2 bg-white border border-slate-200 rounded-xl px-3.5 h-12">
              <Phone size={16} className="text-slate-400" />
              <input
                type="text"
                required
                placeholder="+919000000001 or superadmin@janvaani.gov.in"
                className="w-full text-sm outline-none bg-transparent"
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1.5">Password</label>
            <div className="flex items-center gap-2 bg-white border border-slate-200 rounded-xl px-3.5 h-12">
              <Lock size={16} className="text-slate-400" />
              <input
                type="password"
                required
                placeholder="Enter password"
                className="w-full text-sm outline-none bg-transparent"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full h-12 rounded-full bg-[#FD8549] hover:bg-[#f47536] text-black font-extrabold text-sm transition-colors disabled:opacity-60"
          >
            {loading ? 'Signing in...' : 'Sign in to Console'}
          </button>
        </form>

        <div className="mt-6 p-3 rounded-xl bg-[#E5F5ED] flex items-start gap-2.5 text-xs text-[#0A5E49] font-semibold">
          <ShieldCheck size={16} className="shrink-0 mt-0.5" />
          <span>
            Strict jurisdiction isolation enforced by backend RBAC. Super Admin provisioning is CLI-restricted with no public signup.
          </span>
        </div>
      </motion.div>
    </div>
  );
}
