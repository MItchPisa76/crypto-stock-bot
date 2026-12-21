// The ECB rate reader moved to the core (src/brokers/ecb.js) so other plugins can use it too; this file keeps the
// plugin's old import path.
export { ECB_HOST, ecbUrl, parseEcbCsv, fetchEcbRates } from '../../brokers/ecb.js';
