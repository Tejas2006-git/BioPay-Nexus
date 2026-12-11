import { useState, useEffect } from 'react';
import {
  User, Fingerprint, Smartphone, Mail, Lock, CheckCircle,
  Key, Info, Trash2, ShieldCheck, Cpu
} from 'lucide-react';
import { format } from 'date-fns';
import Layout from '../components/Layout';
import { useAuth } from '../context/AuthContext';
import { api } from '../utils/api';
import { checkBiometricAvailability, registerDevicePasskey } from '../utils/biometric';

export default function ProfileSettings() {
  const { user, refreshUser } = useAuth();
  const [form, setForm] = useState({ name: user?.name || '', phone: user?.phone || '' });
  const [bioStatus, setBioStatus] = useState({ checking: true, available: false, reason: '' });
  const [passkeys, setPasskeys] = useState([]);
  const [savedMessage, setSavedMessage] = useState('');
  const [bioMessage, setBioMessage] = useState({ type: '', text: '' });

  const loadCredentials = async () => {
    try {
      const res = await api.getWebAuthnCredentials();
      setPasskeys(res.credentials || []);
    } catch {
      setPasskeys([]);
    }
  };

  useEffect(() => {
    checkBiometricAvailability().then((res) => {
      setBioStatus({ checking: false, available: res.available, reason: res.reason });
    });
    loadCredentials();
  }, []);

  const handleSaveProfile = async (e) => {
    e.preventDefault();
    try {
      await api.updateProfile({ name: form.name, phone: form.phone });
      await refreshUser();
      setSavedMessage('Profile saved to database.');
      setTimeout(() => setSavedMessage(''), 3000);
    } catch (err) {
      setSavedMessage(err.message || 'Failed to update profile.');
    }
  };

  const handleRegisterPasskey = async () => {
    setBioMessage({ type: 'loading', text: 'Waiting for your device authenticator (fingerprint, face ID, or device PIN)...' });
    try {
      await registerDevicePasskey('Device Platform Authenticator');
      await loadCredentials();
      await refreshUser();
      setBioMessage({ type: 'success', text: 'WebAuthn passkey registered and verified on server!' });
    } catch (err) {
      setBioMessage({
        type: 'error',
        text: err.message || 'Passkey registration cancelled or unsupported in this browser. You can still use the NON-BIOMETRIC password fallback.',
      });
    }
  };

  const handleRemovePasskey = async (id) => {
    try {
      await api.deleteWebAuthnCredential(id);
      await loadCredentials();
      await refreshUser();
    } catch {
      // ignore
    }
  };

  return (
    <Layout title="Profile & BioAuth Security">
      <div className="max-w-4xl mx-auto space-y-6">
        <div className="glass-card p-6 border-gradient flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-cyan-500 to-blue-600 flex items-center justify-center text-white text-xl font-bold">
              {user?.name?.charAt(0) || 'U'}
            </div>
            <div>
              <h2 className="text-xl font-bold text-white">{user?.name}</h2>
              <p className="text-white/40 text-xs">{user?.email} • Role: <span className="text-cyan-400 uppercase font-mono">{user?.role}</span></p>
              <div className="flex items-center gap-2 mt-2">
                <span className="badge-low flex items-center gap-1"><ShieldCheck className="w-3 h-3" /> Active</span>
                <span className={passkeys.length > 0 ? 'badge-success' : 'badge-pending'}>
                  {passkeys.length > 0 ? `${passkeys.length} Passkey Registered` : 'No Passkey Yet'}
                </span>
              </div>
            </div>
          </div>
          <div className="text-xs font-mono text-cyan-400 bg-white/5 px-3 py-2 rounded-xl border border-white/10">
            ID: {user?.id}
          </div>
        </div>

        <div className="grid md:grid-cols-2 gap-6">
          <div className="glass-card p-6">
            <div className="flex items-center gap-2 mb-4">
              <User className="w-5 h-5 text-cyan-400" />
              <h3 className="text-white font-semibold">Account Details</h3>
            </div>
            <form onSubmit={handleSaveProfile} className="space-y-4">
              <div>
                <label className="block text-xs text-white/60 mb-1">Full Name</label>
                <div className="relative">
                  <User className="w-4 h-4 text-white/30 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input type="text" value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} className="input-field pl-10 text-sm" required />
                </div>
              </div>
              <div>
                <label className="block text-xs text-white/60 mb-1">Email</label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-white/30 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input type="email" value={user?.email || ''} disabled className="input-field pl-10 text-sm opacity-60" />
                </div>
              </div>
              <div>
                <label className="block text-xs text-white/60 mb-1">Phone</label>
                <div className="relative">
                  <Smartphone className="w-4 h-4 text-white/30 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input type="text" value={form.phone} onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))} className="input-field pl-10 text-sm" />
                </div>
              </div>
              {savedMessage && (
                <div className="p-2.5 bg-green-500/10 border border-green-500/30 rounded-xl text-green-400 text-xs flex items-center gap-2">
                  <CheckCircle className="w-4 h-4" /> {savedMessage}
                </div>
              )}
              <button type="submit" className="btn-primary w-full text-sm py-2.5">Save Profile</button>
            </form>
          </div>

          <div className="glass-card p-6 flex flex-col justify-between space-y-4">
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Fingerprint className="w-5 h-5 text-purple-400" />
                  <h3 className="text-white font-semibold">BioAuth WebAuthn Passkeys</h3>
                </div>
                <span className="text-[11px] font-mono text-white/40">@simplewebauthn</span>
              </div>

              <div className={`p-3 rounded-xl border text-xs ${bioStatus.available ? 'bg-green-500/10 border-green-500/20 text-green-400' : 'bg-yellow-500/10 border-yellow-500/20 text-yellow-300'}`}>
                <div className="flex items-start gap-2">
                  <Cpu className="w-4 h-4 mt-0.5 flex-shrink-0" />
                  <span>{bioStatus.reason}</span>
                </div>
              </div>

              <div className="space-y-2">
                {passkeys.length === 0 ? (
                  <div className="p-4 bg-white/5 rounded-xl text-center text-xs text-white/40">
                    No WebAuthn passkeys registered yet.
                  </div>
                ) : (
                  passkeys.map((pk) => (
                    <div key={pk.id} className="p-3 bg-white/5 border border-white/10 rounded-xl flex items-center justify-between text-xs">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <Key className="w-4 h-4 text-cyan-400 flex-shrink-0" />
                        <div className="truncate">
                          <div className="text-white font-medium truncate">{pk.device_name}</div>
                          <div className="text-white/40 text-[10px]">Counter: {pk.counter} • {format(new Date(pk.created_at), 'dd MMM yyyy')}</div>
                        </div>
                      </div>
                      <button onClick={() => handleRemovePasskey(pk.id)} className="text-white/40 hover:text-red-400 p-1">
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  ))
                )}
              </div>

              {bioMessage.text && (
                <div className={`p-3 rounded-xl text-xs flex items-start gap-2 ${
                  bioMessage.type === 'success' ? 'bg-green-500/10 border border-green-500/30 text-green-400' :
                  bioMessage.type === 'error' ? 'bg-red-500/10 border border-red-500/30 text-red-400' :
                  'bg-cyan-500/10 border border-cyan-500/30 text-cyan-300'
                }`}>
                  <Info className="w-4 h-4 mt-0.5 flex-shrink-0" />
                  <span>{bioMessage.text}</span>
                </div>
              )}
            </div>

            <button onClick={handleRegisterPasskey} className="btn-secondary w-full text-sm py-2.5 flex items-center justify-center gap-2 border-purple-500/30 text-purple-300">
              <Fingerprint className="w-4 h-4" /> Register Device Passkey
            </button>
          </div>
        </div>

        <div className="glass-card p-5 border border-cyan-500/20 flex items-start gap-3">
          <Lock className="w-5 h-5 text-cyan-400 flex-shrink-0 mt-0.5" />
          <p className="text-xs text-white/70 leading-relaxed">
            <strong>Zero Biometric Storage:</strong> BioPay Nexus never stores fingerprint images, face photos, or biometric templates. Only FIDO2 public keys and signature counters are stored in SQLite.
          </p>
        </div>
      </div>
    </Layout>
  );
}
