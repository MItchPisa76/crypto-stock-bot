/**
 * eToro paths for the demo (virtual) and real accounts. Reads are on /api/v1, orders on /api/v2.
 * Sources and what is unverified: docs/brokers-plan.md section 10.
 */
export const ROUTES = {
  demo: {
    portfolio: '/api/v1/trading/info/demo/portfolio',
    pnl: '/api/v1/trading/info/demo/pnl',
    open: '/api/v2/trading/execution/demo/orders',
    cancel: (id) => `/api/v2/trading/execution/demo/orders/${id}`, // unverified: the real route with /demo, as the others
    close: (id) => `/api/v1/trading/execution/demo/market-close-orders/positions/${id}`,
    position: (id) => `/api/v2/trading/demo/positions/${id}`,
    eligibility: '/api/v2/trading/info/demo/eligibility',
  },
  real: {
    portfolio: '/api/v1/trading/info/portfolio',
    pnl: '/api/v1/trading/info/real/pnl',
    open: '/api/v2/trading/execution/orders',
    cancel: (id) => `/api/v2/trading/execution/orders/${id}`,
    close: (id) => `/api/v1/trading/execution/market-close-orders/positions/${id}`,
    position: (id) => `/api/v2/trading/positions/${id}`,
    eligibility: '/api/v2/trading/info/eligibility',
  },
  history: '/api/v1/trading/info/trade/history',
  rates: '/api/v1/market-data/instruments/rates',
};
