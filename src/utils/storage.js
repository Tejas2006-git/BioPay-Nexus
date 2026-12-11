// Non-sensitive UI preferences and transient checkout draft only.
// User accounts, balances, credentials, and transaction records are persisted in the backend SQLite database.

export const getPendingPayment = () => {
  try {
    return JSON.parse(sessionStorage.getItem('biopay_pending_payment') || 'null');
  } catch {
    return null;
  }
};

export const setPendingPayment = (data) => {
  sessionStorage.setItem('biopay_pending_payment', JSON.stringify(data));
};

export const clearPendingPayment = () => {
  sessionStorage.removeItem('biopay_pending_payment');
};

export const getUiPreferences = () => {
  try {
    return JSON.parse(localStorage.getItem('biopay_ui_prefs') || '{"showSampleData":true}');
  } catch {
    return { showSampleData: true };
  }
};

export const setUiPreferences = (prefs) => {
  localStorage.setItem('biopay_ui_prefs', JSON.stringify(prefs));
};
