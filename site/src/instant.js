// Instant answers worked out on the visitor's device: no network, no key, no AI.
// Handles simple arithmetic and percentages, unit conversions, today's date and
// time, and days-until questions. Everything here is pure and synchronous.

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const MONTH_LOOKUP = new Map();
MONTHS.forEach((name, index) => {
  MONTH_LOOKUP.set(name.toLowerCase(), index);
  MONTH_LOOKUP.set(name.slice(0, 3).toLowerCase(), index);
});
MONTH_LOOKUP.set('sept', 8);
const MONTH_PATTERN = [...MONTH_LOOKUP.keys()].sort((a, b) => b.length - a.length).join('|');

const HOLIDAYS = [
  { re: /^christmas eve$/, month: 11, day: 24, label: 'Christmas Eve' },
  { re: /^(?:christmas day|christmas|xmas)$/, month: 11, day: 25, label: 'Christmas' },
  { re: /^(?:new years day|new year|new years)$/, month: 0, day: 1, label: 'New Year’s Day' },
  { re: /^new years eve$/, month: 11, day: 31, label: 'New Year’s Eve' },
  { re: /^halloween$/, month: 9, day: 31, label: 'Halloween' },
  { re: /^(?:valentines day|valentines?)$/, month: 1, day: 14, label: 'Valentine’s Day' },
  { re: /^st\.? patricks? day$/, month: 2, day: 17, label: 'St. Patrick’s Day' }
];

// [key, dimension, factor to base unit, one, many, names...]
const UNIT_TABLE = [
  ['mm', 'length', 0.001, 'mm', 'mm', ['mm', 'millimeter', 'millimeters', 'millimetre', 'millimetres']],
  ['cm', 'length', 0.01, 'cm', 'cm', ['cm', 'centimeter', 'centimeters', 'centimetre', 'centimetres']],
  ['m', 'length', 1, 'm', 'm', ['m', 'meter', 'meters', 'metre', 'metres']],
  ['km', 'length', 1000, 'km', 'km', ['km', 'kilometer', 'kilometers', 'kilometre', 'kilometres']],
  ['in', 'length', 0.0254, 'inch', 'inches', ['in', 'inch', 'inches']],
  ['ft', 'length', 0.3048, 'ft', 'ft', ['ft', 'foot', 'feet']],
  ['yd', 'length', 0.9144, 'yd', 'yd', ['yd', 'yard', 'yards']],
  ['mi', 'length', 1609.344, 'mile', 'miles', ['mi', 'mile', 'miles']],
  ['mg', 'mass', 0.000001, 'mg', 'mg', ['mg', 'milligram', 'milligrams']],
  ['g', 'mass', 0.001, 'g', 'g', ['g', 'gram', 'grams', 'gramme', 'grammes']],
  ['kg', 'mass', 1, 'kg', 'kg', ['kg', 'kilogram', 'kilograms', 'kilo', 'kilos']],
  ['oz', 'mass', 0.028349523125, 'oz', 'oz', ['oz', 'ounce', 'ounces']],
  ['lb', 'mass', 0.45359237, 'lb', 'lb', ['lb', 'lbs', 'pound', 'pounds']],
  ['st', 'mass', 6.35029318, 'stone', 'stone', ['st', 'stone', 'stones']],
  ['ml', 'volume', 0.001, 'mL', 'mL', ['ml', 'milliliter', 'milliliters', 'millilitre', 'millilitres', 'cc']],
  ['l', 'volume', 1, 'liter', 'liters', ['l', 'liter', 'liters', 'litre', 'litres']],
  ['tsp', 'volume', 0.00492892159375, 'tsp', 'tsp', ['tsp', 'teaspoon', 'teaspoons']],
  ['tbsp', 'volume', 0.01478676478125, 'tbsp', 'tbsp', ['tbsp', 'tablespoon', 'tablespoons']],
  ['floz', 'volume', 0.0295735295625, 'fl oz', 'fl oz', ['fl oz', 'floz', 'fluid ounce', 'fluid ounces']],
  ['cup', 'volume', 0.2365882365, 'cup', 'cups', ['cup', 'cups']],
  ['pint', 'volume', 0.473176473, 'pint', 'pints', ['pint', 'pints', 'pt']],
  ['quart', 'volume', 0.946352946, 'quart', 'quarts', ['quart', 'quarts', 'qt']],
  ['gal', 'volume', 3.785411784, 'gallon', 'gallons', ['gal', 'gallon', 'gallons']],
  ['s', 'time', 1, 'second', 'seconds', ['s', 'sec', 'secs', 'second', 'seconds']],
  ['min', 'time', 60, 'minute', 'minutes', ['min', 'mins', 'minute', 'minutes']],
  ['h', 'time', 3600, 'hour', 'hours', ['h', 'hr', 'hrs', 'hour', 'hours']],
  ['day', 'time', 86400, 'day', 'days', ['day', 'days']],
  ['week', 'time', 604800, 'week', 'weeks', ['week', 'weeks', 'wk', 'wks']],
  ['month', 'time', 2629746, 'month', 'months', ['month', 'months']],
  ['year', 'time', 31556952, 'year', 'years', ['year', 'years', 'yr', 'yrs']],
  ['b', 'data', 1, 'byte', 'bytes', ['byte', 'bytes']],
  ['kb', 'data', 1000, 'KB', 'KB', ['kb', 'kilobyte', 'kilobytes']],
  ['mb', 'data', 1e6, 'MB', 'MB', ['mb', 'megabyte', 'megabytes']],
  ['gb', 'data', 1e9, 'GB', 'GB', ['gb', 'gigabyte', 'gigabytes']],
  ['tb', 'data', 1e12, 'TB', 'TB', ['tb', 'terabyte', 'terabytes']],
  ['c', 'temp', 1, '°C', '°C', ['c', 'celsius', 'centigrade']],
  ['f', 'temp', 1, '°F', '°F', ['f', 'fahrenheit']],
  ['k', 'temp', 1, 'K', 'K', ['k', 'kelvin']]
];

const UNITS = new Map();
const UNIT_NAMES = [];
for (const [key, dim, factor, one, many, names] of UNIT_TABLE) {
  const def = { key, dim, factor, one, many };
  UNITS.set(key, def);
  for (const name of names) UNIT_NAMES.push([name, def]);
}
UNIT_NAMES.sort((a, b) => b[0].length - a[0].length);
const UNIT_PATTERN = UNIT_NAMES.map(([name]) => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');

const POLITE = '(?:please\\s+|can you\\s+|could you\\s+)?(?:tell me\\s+)?';

const toNumber = (text) => Number(String(text).replace(/,/g, ''));
const clean = (value) => String(value ?? '').replace(/\s+/g, ' ').trim();

function formatValue(value, maxDigits = 4) {
  if (!Number.isFinite(value)) return '';
  const rounded = Number(value.toFixed(maxDigits));
  const shown = rounded === 0 && value !== 0 ? Number(value.toPrecision(4)) : rounded;
  return shown.toLocaleString('en-US', { maximumFractionDigits: Math.max(maxDigits, 6) });
}

function unitLabel(def, amount) {
  return Number(amount) === 1 ? def.one : def.many;
}

// ---------- Date helpers ----------

function ymd(date) {
  return { y: date.getFullYear(), m: date.getMonth(), d: date.getDate() };
}

function validYmd(year, month, day) {
  if (!Number.isInteger(month) || month < 0 || month > 11) return false;
  if (!Number.isInteger(day) || day < 1 || day > 31) return false;
  if (!Number.isInteger(year) || year < 1 || year > 9999) return false;
  const check = new Date(Date.UTC(year, month, day));
  return check.getUTCFullYear() === year && check.getUTCMonth() === month && check.getUTCDate() === day;
}

function formatDate(month, day, year) {
  return `${day} ${MONTHS[month]} ${year}`;
}

function parseDateSubject(raw) {
  const text = raw.toLowerCase().replace(/['’]/g, '').replace(/^the\s+/, '').trim();
  for (const holiday of HOLIDAYS) {
    if (holiday.re.test(text)) return { month: holiday.month, day: holiday.day, year: null, label: holiday.label };
  }
  let match = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (match) {
    const target = { year: Number(match[1]), month: Number(match[2]) - 1, day: Number(match[3]), label: '' };
    return validYmd(target.year, target.month, target.day) ? target : null;
  }
  match = text.match(new RegExp(`^(${MONTH_PATTERN})\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s+(\\d{4}))?$`));
  if (match) {
    const target = { year: match[3] ? Number(match[3]) : null, month: MONTH_LOOKUP.get(match[1]), day: Number(match[2]), label: '' };
    return validYmd(target.year ?? 2000, target.month, target.day) ? target : null;
  }
  match = text.match(new RegExp(`^(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?(${MONTH_PATTERN})\\.?(?:,?\\s+(\\d{4}))?$`));
  if (match) {
    const target = { year: match[3] ? Number(match[3]) : null, month: MONTH_LOOKUP.get(match[2]), day: Number(match[1]), label: '' };
    return validYmd(target.year ?? 2000, target.month, target.day) ? target : null;
  }
  return null;
}

// ---------- Parsers ----------

export function parseInstant(question) {
  const normalized = clean(question);
  if (!normalized) return null;
  const text = normalized.replace(/[?!.]+$/g, '').trim();
  const lower = text.toLowerCase();

  // Today's date and the local time.
  if (new RegExp(`^${POLITE}(?:what(?:'s| is)\\s+(?:today(?:'s date)?|the date(?: today)?|the day today|today's date)|what day is (?:it|today)(?: today)?|what date is it(?: today)?|today's date)$`, 'i').test(lower)) {
    return { type: 'instant', kind: 'today' };
  }
  if (new RegExp(`^${POLITE}(?:what(?:'s| is)\\s+the time(?: now| right now)?|what time is it(?: now| right now)?|what(?:'s| is) the current time|current time|time now)$`, 'i').test(lower)) {
    return { type: 'instant', kind: 'time' };
  }

  // Days until a holiday or a date.
  let match = lower.match(new RegExp(`^${POLITE}(?:how many days (?:until|till|to)|how long until|days? (?:until|till))\\s+(.+)$`, 'i'));
  if (match) {
    const subject = match[1].trim();
    const target = parseDateSubject(subject);
    if (target) return { type: 'instant', kind: 'daysUntil', target };
    return null;
  }

  // Percentages.
  const percentPrefix = `^${POLITE}(?:what(?:'s| is| are)\\s+)?(\\d+(?:\\.\\d+)?)\\s*(?:%|percent|per cent)\\s+(of|off)\\s+\\$?(\\d[\\d,]*(?:\\.\\d+)?)$`;
  match = lower.match(new RegExp(percentPrefix, 'i'));
  if (match) {
    const percent = Number(match[1]);
    const value = toNumber(match[3]);
    if (Number.isFinite(percent) && Number.isFinite(value) && percent >= 0 && percent <= 100000) {
      return { type: 'instant', kind: match[2].toLowerCase() === 'off' ? 'percentOff' : 'percentOf', percent, value };
    }
  }
  match = lower.match(new RegExp(`^${POLITE}what\\s+(?:percent|percentage)\\s+of\\s+(\\d[\\d,]*(?:\\.\\d+)?)\\s+is\\s+(\\d[\\d,]*(?:\\.\\d+)?)$`, 'i'));
  if (match) {
    const whole = toNumber(match[1]);
    const part = toNumber(match[2]);
    if (Number.isFinite(whole) && whole !== 0 && Number.isFinite(part)) return { type: 'instant', kind: 'whatPercent', part, whole };
  }
  match = lower.match(new RegExp(`^${POLITE}(\\d[\\d,]*(?:\\.\\d+)?)\\s+is\\s+what\\s+(?:percent|percentage)\\s+of\\s+(\\d[\\d,]*(?:\\.\\d+)?)$`, 'i'));
  if (match) {
    const part = toNumber(match[1]);
    const whole = toNumber(match[2]);
    if (Number.isFinite(whole) && whole !== 0 && Number.isFinite(part)) return { type: 'instant', kind: 'whatPercent', part, whole };
  }

  // Unit conversions: "10 km to miles", "convert 100 f to c", "how many minutes in 2 hours".
  const unitA = `(?:°\\s*)?(${UNIT_PATTERN})`;
  match = lower.match(new RegExp(`^${POLITE}(?:(?:what(?:'s| is)|how much is)\\s+)?(?:convert\\s+|change\\s+)?(-?\\d[\\d,]*(?:\\.\\d+)?)\\s*${unitA}\\s*(?:to|into|in|as|->|→|=)\\s*${unitA}$`, 'i'));
  if (match) {
    const parsed = makeConversion(toNumber(match[1]), match[2], match[3]);
    if (parsed) return parsed;
    return null;
  }
  match = lower.match(new RegExp(`^${POLITE}how many\\s+(${UNIT_PATTERN})\\s+(?:are\\s+|is\\s+)?(?:in|per)\\s+(-?\\d[\\d,]*(?:\\.\\d+)?)\\s*${unitA}$`, 'i'));
  if (match) {
    const parsed = makeConversion(toNumber(match[2]), match[3], match[1]);
    if (parsed) return parsed;
    return null;
  }
  match = lower.match(new RegExp(`^${POLITE}how many\\s+(${UNIT_PATTERN})\\s+(?:are\\s+|is\\s+)?(?:in|per)\\s+(?:a|an|one)\\s+${unitA}$`, 'i'));
  if (match) {
    const parsed = makeConversion(1, match[2], match[1]);
    if (parsed) return parsed;
    return null;
  }

  // Simple arithmetic. Only digits, operators and brackets are allowed.
  let expr = text.replace(new RegExp(`^${POLITE}(?:what(?:'s| is)|whats|calculate|compute|solve|evaluate|work out|how much is)\\s+`, 'i'), '').trim();
  expr = expr.replace(/×/g, '*').replace(/÷/g, '/').replace(/−/g, '-').replace(/\*\*/g, '^');
  if (!expr || expr.length > 120) return null;
  if (!/^[0-9\s+\-*/^().]+$/.test(expr)) return null;
  if (!/[0-9]/.test(expr) || !/[+\-*/^]/.test(expr)) return null;
  if (/^\d{4}-\d{1,2}-\d{1,2}$/.test(expr) || /^\d{1,2}\/\d{1,2}\/\d{2,4}$/.test(expr)) return null;
  return { type: 'instant', kind: 'math', expr: expr.replace(/\s+/g, ' ').trim() };
}

function makeConversion(amount, fromName, toName) {
  if (!Number.isFinite(amount)) return null;
  let from = UNIT_NAMES.find(([name]) => name === fromName)?.[1];
  let to = UNIT_NAMES.find(([name]) => name === toName)?.[1];
  if (!from || !to) return null;
  // "Ounces" next to a volume unit means US fluid ounces.
  if (from.key === 'oz' && to.dim === 'volume') from = UNITS.get('floz');
  if (to.key === 'oz' && from.dim === 'volume') to = UNITS.get('floz');
  if (from.dim !== to.dim || from.key === to.key) return null;
  return { type: 'instant', kind: 'convert', amount, from: from.key, to: to.key };
}

// ---------- Arithmetic evaluator (no eval) ----------

function evaluateExpression(expr) {
  const tokens = expr.match(/\d+(?:\.\d+)?|\.\d+|[()+\-*/^]/g) || [];
  if (tokens.join('') !== expr.replace(/\s+/g, '')) throw new Error('syntax');
  let pos = 0;
  const peek = () => tokens[pos];
  const parsePrimary = () => {
    if (peek() === '(') {
      pos += 1;
      const value = parseSum();
      if (peek() !== ')') throw new Error('syntax');
      pos += 1;
      return value;
    }
    const token = tokens[pos];
    if (!token || !/^(?:\d|\.)/.test(token)) throw new Error('syntax');
    pos += 1;
    return Number(token);
  };
  const parsePower = () => {
    const base = parseUnary();
    if (peek() === '^') {
      pos += 1;
      return base ** parsePower();
    }
    return base;
  };
  const parseProduct = () => {
    let value = parsePower();
    while (peek() === '*' || peek() === '/') {
      const op = tokens[pos];
      pos += 1;
      const right = parsePower();
      if (op === '/' && right === 0) throw new Error('divide');
      value = op === '*' ? value * right : value / right;
    }
    return value;
  };
  const parseUnary = () => {
    if (peek() === '+') { pos += 1; return parseUnary(); }
    if (peek() === '-') { pos += 1; return -parseUnary(); }
    return parsePrimary();
  };
  function parseSum() {
    let value = parseProduct();
    while (peek() === '+' || peek() === '-') {
      const op = tokens[pos];
      pos += 1;
      const right = parseProduct();
      value = op === '+' ? value + right : value - right;
    }
    return value;
  }
  const result = parseSum();
  if (pos !== tokens.length) throw new Error('syntax');
  return result;
}

// ---------- Answers ----------

export function answerInstant(parsed, { now = new Date(), fetchedAt = '' } = {}) {
  const clock = now instanceof Date ? now : new Date(now);
  const safeClock = Number.isNaN(clock.getTime()) ? new Date() : clock;
  const date = fetchedAt || safeClock.toISOString().slice(0, 10);
  const base = { found: true, type: 'instant', instantKind: parsed.kind };
  const done = (answer, label) => ({ ...base, answer, source: { label, url: '', fetchedAt: date } });
  const calculator = 'Nerdvark calculator';
  const converter = 'Nerdvark converter';
  const localClock = 'This device’s clock';

  if (parsed.kind === 'today') {
    const today = ymd(safeClock);
    return done(`Today is ${WEEKDAYS[safeClock.getDay()]}, ${formatDate(today.m, today.d, today.y)}.`, localClock);
  }
  if (parsed.kind === 'time') {
    const hours = safeClock.getHours();
    const minutes = String(safeClock.getMinutes()).padStart(2, '0');
    const hour12 = hours % 12 || 12;
    return done(`The time on this device is ${hour12}:${minutes} ${hours < 12 ? 'AM' : 'PM'}.`, localClock);
  }
  if (parsed.kind === 'daysUntil') {
    const today = ymd(safeClock);
    const target = parsed.target;
    const todayUtc = Date.UTC(today.y, today.m, today.d);
    let year = target.year;
    if (year === null) {
      year = today.y;
      let candidate = Date.UTC(year, target.month, target.day);
      if (candidate < todayUtc) year += 1;
      // A date such as 29 February moves to the next year where it exists.
      let guard = 0;
      while (new Date(Date.UTC(year, target.month, target.day)).getUTCMonth() !== target.month && guard < 12) {
        year += 1;
        guard += 1;
      }
      if (guard >= 12) return null;
    }
    const targetUtc = Date.UTC(year, target.month, target.day);
    const diff = Math.round((targetUtc - todayUtc) / 86400000);
    const dateText = formatDate(target.month, target.day, year);
    const subject = target.label ? `${target.label} (${dateText})` : dateText;
    if (diff === 0) return done(`${subject} is today.`, localClock);
    if (diff === -1) return done(`That date was 1 day ago (${dateText}).`, localClock);
    if (diff < 0) return done(`That date was ${Math.abs(diff)} days ago (${dateText}).`, localClock);
    if (diff === 1) return done(`There is 1 day until ${subject}.`, localClock);
    return done(`There are ${diff} days until ${subject}.`, localClock);
  }
  if (parsed.kind === 'percentOf') {
    const result = (parsed.percent / 100) * parsed.value;
    return done(`${formatValue(parsed.percent)}% of ${formatValue(parsed.value)} is ${formatValue(result)}.`, calculator);
  }
  if (parsed.kind === 'percentOff') {
    const discount = (parsed.percent / 100) * parsed.value;
    const price = parsed.value - discount;
    return done(`A ${formatValue(parsed.percent)}% discount on ${formatValue(parsed.value)} is ${formatValue(discount)}, so the price is ${formatValue(price)}.`, calculator);
  }
  if (parsed.kind === 'whatPercent') {
    const result = (parsed.part / parsed.whole) * 100;
    return done(`${formatValue(parsed.part)} is ${formatValue(result)}% of ${formatValue(parsed.whole)}.`, calculator);
  }
  if (parsed.kind === 'convert') {
    const from = UNITS.get(parsed.from);
    const to = UNITS.get(parsed.to);
    if (!from || !to) return null;
    let result;
    if (from.dim === 'temp') {
      const celsius = from.key === 'c' ? parsed.amount : from.key === 'f' ? (parsed.amount - 32) * 5 / 9 : parsed.amount - 273.15;
      result = to.key === 'c' ? celsius : to.key === 'f' ? celsius * 9 / 5 + 32 : celsius + 273.15;
    } else {
      result = parsed.amount * from.factor / to.factor;
    }
    if (!Number.isFinite(result)) return done('That value is too large to work out here.', converter);
    const fromText = `${formatValue(parsed.amount)} ${unitLabel(from, parsed.amount)}`;
    const rounded = Number(result.toFixed(4));
    return done(`${fromText} = ${formatValue(result)} ${unitLabel(to, rounded)}.`, converter);
  }
  if (parsed.kind === 'math') {
    let result;
    try {
      result = evaluateExpression(parsed.expr);
    } catch (error) {
      if (error && error.message === 'divide') return done('That divides by zero, so it has no answer.', calculator);
      return null;
    }
    if (!Number.isFinite(result)) return done('That number is too large to work out here.', calculator);
    return done(`${parsed.expr} = ${formatValue(result, 6)}.`, calculator);
  }
  return null;
}

export function runInstant(question, options = {}) {
  const parsed = parseInstant(question);
  if (!parsed) return null;
  return answerInstant(parsed, options);
}
