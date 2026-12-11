import { BrowserRouter as Router, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ThemeProvider } from './context/ThemeContext';
import LandingPage from './pages/LandingPage';
import LoginPage from './pages/LoginPage';
import RegisterPage from './pages/RegisterPage';
import Dashboard from './pages/Dashboard';
import QRScanner from './pages/QRScanner';
import InvoiceScanner from './pages/InvoiceScanner';
import PaymentConfirmation from './pages/PaymentConfirmation';
import BiometricVerification from './pages/BiometricVerification';
import TransactionHistory from './pages/TransactionHistory';
import DigitalReceipt from './pages/DigitalReceipt';
import ProfileSettings from './pages/ProfileSettings';
import InstitutionPortal from './pages/InstitutionPortal';
import SecurityCenter from './pages/SecurityCenter';
import AdminDashboard from './pages/AdminDashboard';
import DemoWorkflow from './pages/DemoWorkflow';
import ScamDetective from './pages/ScamDetective';
import EvidenceVault from './pages/EvidenceVault';
import SubscriptionWatchdog from './pages/SubscriptionWatchdog';

function ProtectedRoute({ children, roles }) {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <div className="min-h-screen bg-navy-950 flex items-center justify-center">
        <div className="flex flex-col items-center gap-3">
          <div className="w-8 h-8 border-2 border-cyan-500/30 border-t-cyan-400 rounded-full animate-spin" />
          <span className="text-white/50 text-sm">Verifying session...</span>
        </div>
      </div>
    );
  }

  if (!user) return <Navigate to="/login" replace />;
  if (roles && !roles.includes(user.role)) {
    return <Navigate to="/dashboard" replace />;
  }
  return children;
}

function App() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <Router>
        <Routes>
          <Route path="/" element={<LandingPage />} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/register" element={<RegisterPage />} />
          <Route path="/dashboard" element={<ProtectedRoute><Dashboard /></ProtectedRoute>} />
          <Route path="/qr-scanner" element={<ProtectedRoute><QRScanner /></ProtectedRoute>} />
          <Route path="/invoice-scanner" element={<ProtectedRoute><InvoiceScanner /></ProtectedRoute>} />
          <Route path="/payment-confirmation" element={<ProtectedRoute><PaymentConfirmation /></ProtectedRoute>} />
          <Route path="/biometric-verification" element={<ProtectedRoute><BiometricVerification /></ProtectedRoute>} />
          <Route path="/transaction-history" element={<ProtectedRoute><TransactionHistory /></ProtectedRoute>} />
          <Route path="/receipt/:id" element={<ProtectedRoute><DigitalReceipt /></ProtectedRoute>} />
          <Route path="/security-center" element={<ProtectedRoute><SecurityCenter /></ProtectedRoute>} />
          <Route path="/scam-detective" element={<ProtectedRoute><ScamDetective /></ProtectedRoute>} />
          <Route path="/evidence-vault" element={<ProtectedRoute><EvidenceVault /></ProtectedRoute>} />
          <Route path="/subscriptions" element={<ProtectedRoute><SubscriptionWatchdog /></ProtectedRoute>} />
          <Route path="/institution" element={<ProtectedRoute roles={['institution', 'admin']}><InstitutionPortal /></ProtectedRoute>} />
          <Route path="/admin" element={<ProtectedRoute roles={['admin']}><AdminDashboard /></ProtectedRoute>} />
          <Route path="/demo" element={<ProtectedRoute><DemoWorkflow /></ProtectedRoute>} />
          <Route path="/profile" element={<ProtectedRoute><ProfileSettings /></ProtectedRoute>} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Router>
    </AuthProvider>
    </ThemeProvider>
  );
}

export default App;
