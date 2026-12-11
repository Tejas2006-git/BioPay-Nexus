import dotenv from 'dotenv';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Generate an ephemeral runtime secret if JWT_SECRET is not provided in .env
// Never hardcode a static production secret in source code.
const runtimeJwtSecret = process.env.JWT_SECRET || crypto.randomBytes(32).toString('hex');

export const config = {
  port: Number(process.env.PORT || 5000),
  nodeEnv: process.env.NODE_ENV || 'development',
  frontendOrigins: (process.env.FRONTEND_URL || 'http://127.0.0.1:5173,http://localhost:5173')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean),
  jwtSecret: runtimeJwtSecret,
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '24h',
  rpName: process.env.RP_NAME || 'BioPay Nexus',
  rpId: process.env.RP_ID || '127.0.0.1',
  rpOrigins: (process.env.RP_ORIGIN || 'http://127.0.0.1:5173,http://localhost:5173')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean),
  paymentMode: process.env.PAYMENT_MODE || 'simulated',
  dbPath: process.env.DB_PATH ? path.resolve(process.env.DB_PATH) : path.resolve(__dirname, '../data/biopay.db'),
};
