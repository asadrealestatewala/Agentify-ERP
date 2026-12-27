// Payment methods for receipts, rent, deals and portal payments. The values are stored on records as typed here, so
// every value ever offered stays valid on the server (old receipts keep their method); what a workspace is OFFERED
// follows its region: Pakistan keeps its wallets, Canada gets Interac e-Transfer, and other countries see no wallets.

/** Every method the server accepts. Never remove a value: stored receipts use them. */
export const ALL_PAYMENT_METHODS = ['Cash', 'Bank Transfer', 'Online Transfer', 'JazzCash', 'Easypaisa', 'Interac e-Transfer', 'Cheque', 'Other'];

/** Methods that need a transaction ID and the bank / channel the money came from. */
export const ONLINE_METHODS = ['Bank Transfer', 'Online Transfer', 'JazzCash', 'Easypaisa', 'Interac e-Transfer'];

/** Pakistani mobile wallets: offered only to Pakistan workspaces. */
export const PK_WALLETS = ['JazzCash', 'Easypaisa'];

const PK_LIST = ['Cash', 'Bank Transfer', 'Online Transfer', 'JazzCash', 'Easypaisa', 'Cheque', 'Other'];

const regionOf = (cfg) => cfg?.region || 'PK';

/** The methods a workspace is offered, in display order. A pack may list its own (`payment_methods`). */
export function paymentMethodsFor(cfg) {
  if (regionOf(cfg) === 'PK') return [...PK_LIST];
  const own = Array.isArray(cfg?.payment_methods) ? cfg.payment_methods.filter((m) => ALL_PAYMENT_METHODS.includes(m)) : [];
  return own.length ? own : PK_LIST.filter((m) => !PK_WALLETS.includes(m));
}

/** Label for the catch-all online method: a Pakistani customer thinks "other wallet / app", others "other online payment". */
export const otherOnlineLabel = (cfg) => (regionOf(cfg) === 'PK' ? 'Other wallet / app' : 'Other online payment');

/** Short "Pay by ..." hint for a customer, built from the offered methods. */
export function payByHint(cfg) {
  if (regionOf(cfg) === 'PK') return 'Pay by bank, Easypaisa, JazzCash or any wallet, then send us the proof';
  const m = paymentMethodsFor(cfg);
  const parts = [m.includes('Interac e-Transfer') && 'Interac e-Transfer', m.includes('Bank Transfer') && 'bank transfer', m.includes('Cheque') && 'cheque'].filter(Boolean);
  return `Pay by ${parts.length > 1 ? `${parts.slice(0, -1).join(', ')} or ${parts.at(-1)}` : (parts[0] || 'bank transfer')}, then send us the proof`;
}

/** Example channels shown in "where did you verify it" hints. */
export const verifyChannelsHint = (cfg) => (regionOf(cfg) === 'PK' ? 'bank portal, Easypaisa, JazzCash, …' : 'online banking, Interac notification, bank statement, …');
