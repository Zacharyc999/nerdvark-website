// Cost estimates from the dated public price table (site/model-prices.json).
// Prices are US dollars per million tokens: [input, output].

export function findPrice(prices, providerId, model) {
  const table = prices && prices.models && prices.models[providerId];
  if (!table || typeof model !== 'string' || !model) return null;
  const entry = table[model];
  if (!Array.isArray(entry) || entry.length < 2) return null;
  const input = Number(entry[0]);
  const output = Number(entry[1]);
  if (!Number.isFinite(input) || !Number.isFinite(output)) return null;
  return { inputPerMillion: input, outputPerMillion: output };
}

export function approximateTokens(text) {
  const value = String(text ?? '');
  if (!value) return 0;
  return Math.max(1, Math.ceil(value.length / 4));
}

// Computes the estimated cost of one reply. Returns known:false when the model
// is not in the price table, so the UI can say "price not listed" instead of $0.
export function computeCost({ prices, provider, model, inputTokens, outputTokens }) {
  const price = findPrice(prices, provider, model);
  if (!price) return { known: false, usd: null, price: null, inputTokens: 0, outputTokens: 0 };
  const input = Number.isFinite(inputTokens) && inputTokens > 0 ? inputTokens : 0;
  const output = Number.isFinite(outputTokens) && outputTokens > 0 ? outputTokens : 0;
  const usd = (input / 1_000_000) * price.inputPerMillion + (output / 1_000_000) * price.outputPerMillion;
  return { known: true, usd, price, inputTokens: input, outputTokens: output };
}

export function formatCost(usd) {
  if (usd === null || usd === undefined || !Number.isFinite(usd)) return 'price not listed';
  if (usd <= 0) return '$0.0000';
  if (usd < 0.0001) return '< $0.0001';
  if (usd < 0.01) return `$${usd.toFixed(4)}`;
  if (usd < 1) return `$${usd.toFixed(3)}`;
  return `$${usd.toFixed(2)}`;
}

// Checks that a price file is usable and reports how stale it is.
export function priceTableStatus(prices, now = new Date()) {
  const checked = prices && prices.checkedOn ? new Date(`${prices.checkedOn}T00:00:00Z`) : null;
  const maxAgeDays = Number(prices && prices.maxAgeDays) || 90;
  if (!checked || Number.isNaN(checked.getTime())) return { valid: false, stale: true, checkedOn: '' };
  const ageDays = Math.floor((now.getTime() - checked.getTime()) / 86_400_000);
  return { valid: true, stale: ageDays > maxAgeDays, checkedOn: prices.checkedOn, ageDays };
}
