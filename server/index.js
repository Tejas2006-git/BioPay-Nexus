import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import rateLimit from 'express-rate-limit';
import { config } from './config/env.js';
import { initDatabase } from './config/database.js';
import { seedDemoDataIfEmpty } from './seed/seedData.js';
import { csrfOriginCheck } from './middleware/auth.js';

import authRoutes from './routes/authRoutes.js';
import feeproofRoutes from './routes/feeproofRoutes.js';
import webauthnRoutes from './routes/webauthnRoutes.js';
import paymentRoutes from './routes/paymentRoutes.js';
import securityRoutes from './routes/securityRoutes.js';
import adminRoutes from './routes/adminRoutes.js';
import trustRoutes from './routes/trustRoutes.js';

const app = express();
app.set('trust proxy', 1);

function isAllowedOrigin(origin) {
  if (!origin) return true;
  if (config.frontendOrigins.includes(origin)) return true;
  try {
    const parsed = new URL(origin);
    if (parsed.protocol === 'https:' && parsed.hostname.endsWith('.vercel.app')) return true;
    if (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1') return true;
  } catch {
    return false;
  }
  return false;
}

// Security Headers
app.use(helmet({
  contentSecurityPolicy: false,
}));

// Restricted CORS
app.use(cors({
  origin: (origin, callback) => {
    if (isAllowedOrigin(origin)) {
      return callback(null, true);
    }
    return callback(new Error('CORS policy: origin not allowed'));
  },
  credentials: true,
}));

app.use(express.json({ limit: '5mb' }));
app.use(cookieParser());
app.use(csrfOriginCheck);

// Rate limiting
const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 500,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many requests, please try again later.' },
});

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many authentication attempts, please wait before retrying.' },
});

app.use('/api/', apiLimiter);
app.use('/api/auth/login', authLimiter);
app.use('/api/auth/register', authLimiter);

// Health check
app.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    service: 'BioPay Nexus Backend',
    paymentMode: 'SIMULATED',
    timestamp: new Date().toISOString(),
  });
});

// Mount API routes
app.use('/api/auth', authRoutes);
app.use('/api/feeproof', feeproofRoutes);
app.use('/api/webauthn', webauthnRoutes);
app.use('/api/payments', paymentRoutes);
app.use('/api/security', securityRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/trust', trustRoutes);

// 404 handler for API
app.use('/api', (req, res) => {
  res.status(404).json({ error: `API endpoint not found: ${req.method} ${req.originalUrl}` });
});

// Global error handler
app.use((err, req, res, next) => {
  console.error('Unhandled backend error:', err.message);
  res.status(err.status || 500).json({
    error: config.nodeEnv === 'production' ? 'Internal server error.' : err.message,
  });
});

async function startServer() {
  initDatabase();
  await seedDemoDataIfEmpty();

  app.listen(config.port, '0.0.0.0', () => {
    console.log(`BioPay Nexus Backend listening on port ${config.port}`);
    console.log(`Payment Mode: SIMULATED (DEMO MODE)`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start BioPay Nexus server:', err);
  process.exit(1);
});
