import crypto from 'node:crypto';
import { config } from '../config/env.js';

/**
 * Payment Gateway Interface
 * Default implementation: SimulatedPaymentGateway (DEMO MODE)
 * Extension point: RazorpayTestGateway / Production UPIGateway
 */
class SimulatedPaymentGateway {
  constructor() {
    this.mode = 'SIMULATED';
  }

  async processPayment({ amount, recipient, upiId, simulateFailure = false }) {
    // Explicit simulation delay
    await new Promise((resolve) => setTimeout(resolve, 250));

    if (simulateFailure) {
      return {
        status: 'failed',
        paymentMode: 'SIMULATED',
        gatewayReference: null, // Only real gateways provide a gateway reference
        message: 'Simulated payment declined (demo failure simulation).',
      };
    }

    return {
      status: 'successful',
      paymentMode: 'SIMULATED',
      gatewayReference: null, // Explicitly null in simulated mode per spec
      simulationReceiptCode: 'SIM-' + crypto.randomBytes(4).toString('hex').toUpperCase(),
      message: `Simulated payment of ₹${Number(amount).toLocaleString('en-IN')} to ${recipient} (${upiId || 'N/A'}) recorded in DEMO MODE. No real bank or UPI transfer occurred.`,
    };
  }
}

export function getPaymentGateway() {
  // Future extension point:
  // if (config.paymentMode === 'razorpay_test' && process.env.RAZORPAY_KEY_ID) { ... }
  return new SimulatedPaymentGateway();
}

export function getPaymentModeInfo() {
  return {
    mode: config.paymentMode === 'razorpay_test' ? 'RAZORPAY_TEST_UNCONFIGURED' : 'SIMULATED',
    isDemoMode: true,
    label: 'SIMULATED PAYMENT MODE (DEMO)',
    disclaimer: 'Demo transactions only. No real bank or UPI money transfer occurs.',
  };
}
