import { useState, useEffect } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import {
  Home, QrCode, FileText, History, User, LogOut, Shield,
  Menu, X, Bell, ChevronRight, Zap, Building2, Lock,
  Sun, Moon, ShieldAlert, SearchCheck, FolderLock, Repeat
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { api } from '../utils/api';
import BioPayVoice from './BioPayVoice';

export default function Layout({ children, title }) {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [alerts, setAlerts] = useState([]);
  const navigate = useNavigate();
  const location = useLocation();
  const { user, logout } = useAuth();
  const { theme, toggleTheme } = useTheme();

  useEffect(() => {
    if (!user) return;
    api.getSecurityAlerts({ status: 'open' })
      .then((res) => setAlerts(res.alerts || []))
      .catch(() => setAlerts([]));
  }, [user, location.pathname]);

  const mainNav = [
    { icon: Home, label: 'Home', path: '/dashboard' },
    { icon: QrCode, label: 'Scan & Verify', path: '/qr-scanner' },
    { icon: FileText, label: 'Upload Invoice', path: '/invoice-scanner' },
    { icon: SearchCheck, label: 'Scam Detective', path: '/scam-detective' },
    { icon: History, label: 'Transactions', path: '/transaction-history' },
    { icon: Repeat, label: 'Subscription Watchdog', path: '/subscriptions' },
    { icon: FolderLock, label: 'Evidence Vault', path: '/evidence-vault' },
    { icon: ShieldAlert, label: 'Security Center', path: '/security-center' },
    { icon: User, label: 'Profile & Settings', path: '/profile' },
  ];

  const workspaceNav = [
    ...(user && ['institution', 'admin'].includes(user.role)
      ? [{ icon: Building2, label: 'Issuer Workspace', path: '/institution' }]
      : []),
    ...(user && user.role === 'admin'
      ? [{ icon: Lock, label: 'Admin Workspace', path: '/admin' }]
      : []),
  ];

  const mobileTabs = [
    { icon: Home, label: 'Home', path: '/dashboard' },
    { icon: History, label: 'Transactions', path: '/transaction-history' },
    { icon: QrCode, label: 'Scan & Verify', path: '/qr-scanner', center: true },
    { icon: Shield, label: 'Security', path: '/security-center' },
    { icon: User, label: 'Profile', path: '/profile' },
  ];

  const handleLogout = async () => {
    await logout();
    navigate('/');
  };

  const SidebarContent = () => (
    <div className="flex flex-col h-full">
      <div className="p-5 border-b border-slate-200 dark:border-white/10 flex items-center justify-between">
        <div className="flex items-center gap-3 cursor-pointer" onClick={() => { navigate('/dashboard'); setSidebarOpen(false); }}>
          <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-teal-600 to-purple-600 flex items-center justify-center shadow-sm">
            <Zap className="w-4 h-4 text-white" />
          </div>
          <div>
            <div className="font-bold text-slate-900 dark:text-white text-sm leading-tight">BioPay Nexus</div>
            <div className="text-teal-700 dark:text-cyan-400 text-[11px] font-medium">Verify First. Pay Safely.</div>
          </div>
        </div>
        <button onClick={() => setSidebarOpen(false)} className="lg:hidden p-1.5 rounded-lg text-slate-500 dark:text-white/50">
          <X className="w-5 h-5" />
        </button>
      </div>

      <nav className="flex-1 p-3.5 space-y-1 overflow-y-auto">
        {mainNav.map(({ icon: Icon, label, path }) => {
          const active = location.pathname === path;
          return (
            <button
              key={path}
              onClick={() => { navigate(path); setSidebarOpen(false); }}
              className={active ? 'nav-link-active w-full text-left text-sm' : 'nav-link w-full text-left text-sm'}
            >
              <Icon className="w-4 h-4 flex-shrink-0" />
              <span>{label}</span>
              {active && <ChevronRight className="w-4 h-4 ml-auto" />}
            </button>
          );
        })}

        {workspaceNav.length > 0 && (
          <div className="pt-4 mt-4 border-t border-slate-200 dark:border-white/10 space-y-1">
            <div className="px-3.5 pb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400 dark:text-white/35">
              Authorized Workspaces
            </div>
            {workspaceNav.map(({ icon: Icon, label, path }) => {
              const active = location.pathname === path;
              return (
                <button
                  key={path}
                  onClick={() => { navigate(path); setSidebarOpen(false); }}
                  className={active ? 'nav-link-active w-full text-left text-sm' : 'nav-link w-full text-left text-sm'}
                >
                  <Icon className="w-4 h-4 flex-shrink-0" />
                  <span>{label}</span>
                  {active && <ChevronRight className="w-4 h-4 ml-auto" />}
                </button>
              );
            })}
          </div>
        )}
      </nav>

      <div className="p-3.5 border-t border-slate-200 dark:border-white/10 space-y-2">
        <div
          className="flex items-center gap-3 px-2.5 py-2 rounded-xl hover:bg-slate-100 dark:hover:bg-white/5 cursor-pointer"
          onClick={() => { navigate('/profile'); setSidebarOpen(false); }}
        >
          <div className="w-8 h-8 rounded-full bg-gradient-to-br from-teal-600 to-purple-600 flex items-center justify-center text-xs font-bold text-white flex-shrink-0">
            {user?.name?.charAt(0) || 'U'}
          </div>
          <div className="flex-1 min-w-0">
            <div className="text-sm font-semibold text-slate-900 dark:text-white truncate">{user?.name || 'User'}</div>
            <div className="text-[11px] text-slate-500 dark:text-white/45 truncate">{user?.email}</div>
          </div>
        </div>
        <button
          onClick={handleLogout}
          className="nav-link w-full text-sm text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-500/10"
        >
          <LogOut className="w-4 h-4" />
          <span>Sign Out</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-navy-950 flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex flex-col w-64 bg-white dark:bg-navy-900 border-r border-slate-200 dark:border-white/10 fixed inset-y-0 left-0 z-30">
        <SidebarContent />
      </aside>

      {/* Mobile Drawer */}
      {sidebarOpen && (
        <div className="lg:hidden fixed inset-0 z-50 flex">
          <div className="fixed inset-0 bg-black/50 backdrop-blur-sm" onClick={() => setSidebarOpen(false)} />
          <aside className="relative w-72 bg-white dark:bg-navy-900 border-r border-slate-200 dark:border-white/10 flex flex-col z-50">
            <SidebarContent />
          </aside>
        </div>
      )}

      {/* Main Content */}
      <main className="flex-1 lg:ml-64 flex flex-col min-h-screen min-w-0">
        <header className="sticky top-0 z-20 bg-white/95 dark:bg-navy-950/95 backdrop-blur-md border-b border-slate-200 dark:border-white/10 px-4 lg:px-8 py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setSidebarOpen(true)}
              className="lg:hidden p-2 rounded-xl text-slate-600 dark:text-white/70 hover:bg-slate-100 dark:hover:bg-white/10"
              aria-label="Open menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <h1 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white truncate">{title}</h1>
          </div>

          <div className="flex items-center gap-2 flex-shrink-0">
            <div className="hidden sm:flex items-center gap-1.5 bg-amber-50 dark:bg-amber-500/15 border border-amber-200 dark:border-amber-500/30 px-2.5 py-1 rounded-full">
              <span className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-pulse" />
              <span className="text-[11px] text-amber-800 dark:text-amber-300 font-semibold">DEMO • SANDBOX</span>
            </div>

            <button
              onClick={toggleTheme}
              className="p-2 rounded-xl text-slate-600 dark:text-white/70 hover:bg-slate-100 dark:hover:bg-white/10 transition-colors"
              aria-label="Toggle light/dark mode"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            <div className="relative">
              <button
                onClick={() => setNotifOpen((o) => !o)}
                className="relative p-2 rounded-xl text-slate-600 dark:text-white/70 hover:bg-slate-100 dark:hover:bg-white/10 transition-colors"
                aria-label="Notifications"
              >
                <Bell className="w-4 h-4" />
                {alerts.length > 0 && <span className="absolute top-1 right-1 w-2 h-2 bg-red-500 rounded-full" />}
              </button>

              {notifOpen && (
                <div className="absolute right-0 mt-2 w-80 glass-card p-4 shadow-xl z-40 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-900 dark:text-white">Risk &amp; Security Alerts ({alerts.length})</span>
                    <button onClick={() => { setNotifOpen(false); navigate('/security-center'); }} className="text-xs text-teal-700 dark:text-cyan-400 hover:underline">
                      View All
                    </button>
                  </div>
                  {alerts.length === 0 ? (
                    <div className="text-xs text-slate-500 dark:text-white/50 py-3 text-center">No open alerts.</div>
                  ) : (
                    <div className="space-y-2 max-h-60 overflow-y-auto">
                      {alerts.slice(0, 4).map((a) => (
                        <div
                          key={a.id}
                          onClick={() => { setNotifOpen(false); navigate('/security-center'); }}
                          className="p-2.5 rounded-xl bg-slate-50 dark:bg-white/5 border border-slate-200 dark:border-white/10 cursor-pointer hover:border-teal-500/40"
                        >
                          <div className="text-xs font-semibold text-slate-900 dark:text-white">{a.title}</div>
                          <div className="text-[11px] text-slate-500 dark:text-white/50 line-clamp-2 mt-0.5">{a.reason}</div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </header>

        <div className="flex-1 p-4 lg:p-8 pb-24 lg:pb-8 animate-fade-in max-w-6xl w-full mx-auto">
          {children}
        </div>
      </main>

      {/* Mobile Bottom Navigation */}
      <nav className="lg:hidden fixed bottom-0 inset-x-0 z-40 bg-white/95 dark:bg-navy-900/95 backdrop-blur-md border-t border-slate-200 dark:border-white/10 px-2 py-1.5 flex items-center justify-around">
        {mobileTabs.map(({ icon: Icon, label, path, center }) => {
          const active = location.pathname === path;
          if (center) {
            return (
              <button key={path} onClick={() => navigate(path)} className="flex flex-col items-center -mt-5">
                <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-teal-600 to-purple-600 text-white flex items-center justify-center shadow-lg active:scale-95 transition-transform">
                  <Icon className="w-5 h-5" />
                </div>
                <span className={`text-[10px] mt-1 font-semibold ${active ? 'text-teal-700 dark:text-cyan-400' : 'text-slate-600 dark:text-white/70'}`}>
                  {label}
                </span>
              </button>
            );
          }
          return (
            <button
              key={path}
              onClick={() => navigate(path)}
              className={`flex flex-col items-center py-1 px-2 rounded-xl transition-colors ${
                active ? 'text-teal-700 dark:text-cyan-400' : 'text-slate-500 dark:text-white/50'
              }`}
            >
              <Icon className="w-5 h-5" />
              <span className="text-[10px] mt-0.5 font-medium">{label}</span>
            </button>
          );
        })}
      </nav>

      {/* BioPay Voice Assistant */}
      <BioPayVoice />
    </div>
  );
}
