import assert from 'node:assert/strict';
import test from 'node:test';
import {
  classifyQuestion, runLookup, createLookupCache, LOOKUP_CACHE_KEY,
  WEATHER_TTL_MS, CURRENCY_TTL_MS, DEFAULT_TTL_MS
} from '../src/lookup.js';
import { memoryStorage, makeFetch } from './helpers.mjs';

const atNoon = () => new Date('2026-12-23T12:00:00Z');

test('router classifies currency questions', () => {
  assert.deepEqual(classifyQuestion('100 USD to EUR'), { type: 'currency', amount: 100, from: 'USD', to: 'EUR' });
  const words = classifyQuestion('convert 20 dollars to euros');
  assert.equal(words.type, 'currency');
  assert.equal(words.amount, 20);
  assert.equal(words.from, 'USD');
  assert.equal(words.to, 'EUR');
  const slash = classifyQuestion('exchange rate usd/eur');
  assert.equal(slash.type, 'currency');
  assert.equal(slash.amount, 1);
  assert.equal(slash.from, 'USD');
  assert.equal(slash.to, 'EUR');
  assert.equal(classifyQuestion('50 euros in yen').to, 'JPY');
  assert.equal(classifyQuestion('what is the capital of France').type, 'fact');
});

test('router classifies weather, npm, GitHub, books and fact questions', () => {
  assert.deepEqual(classifyQuestion('Weather in Paris tomorrow?'), { type: 'weather', place: 'Paris' });
  assert.deepEqual(classifyQuestion('is it raining in Tokyo right now?'), { type: 'weather', place: 'Tokyo' });
  assert.deepEqual(classifyQuestion('Paris weather'), { type: 'weather', place: 'Paris' });
  assert.deepEqual(classifyQuestion('what is the weather'), { type: 'weather', place: '' });

  assert.deepEqual(classifyQuestion('npm package react'), { type: 'npm', name: 'react' });
  assert.equal(classifyQuestion('npm install express').name, 'express');
  assert.equal(classifyQuestion('latest version of the npm package @scope/pkg').name, '@scope/pkg');
  assert.deepEqual(classifyQuestion('npmmm'), { type: 'general', query: 'npmmm' });

  const repo = classifyQuestion('github repo facebook/react');
  assert.deepEqual(repo, { type: 'github', mode: 'repo', owner: 'facebook', repo: 'react' });
  const search = classifyQuestion('github repos for markdown parser');
  assert.deepEqual(search, { type: 'github', mode: 'search', query: 'markdown parser' });

  assert.deepEqual(classifyQuestion('books by Ursula K. Le Guin'), { type: 'books', query: 'Ursula K. Le Guin' });
  assert.deepEqual(classifyQuestion('isbn 9780140328721'), { type: 'books', query: '9780140328721' });
  assert.equal(classifyQuestion('What is a book?').type, 'general');

  assert.deepEqual(classifyQuestion('What is the population of Iceland?'), {
    type: 'fact', property: 'P1082', altProperties: [], propKind: 'population', topic: 'Iceland'
  });
  assert.equal(classifyQuestion('Who founded Microsoft?').property, 'P112');
  assert.equal(classifyQuestion('When was Ada Lovelace born?').property, 'P569');
  assert.equal(classifyQuestion('How tall is Mount Everest?').property, 'P2048');
  assert.equal(classifyQuestion('Who wrote Dune?').property, 'P50');
  assert.equal(classifyQuestion('Who directed Inception?').property, 'P57');
  assert.equal(classifyQuestion('What country is Lisbon in?').property, 'P17');
  assert.equal(classifyQuestion('When was the Eiffel Tower built?').property, 'P571');

  assert.deepEqual(classifyQuestion('who is Ada Lovelace?'), { type: 'general', query: 'who is Ada Lovelace' });
  assert.equal(classifyQuestion('').type, 'none');
  assert.equal(classifyQuestion('???').type, 'none');
});

test('router classifies instant questions before network lookups', () => {
  assert.deepEqual(classifyQuestion('What is 15% of 80?'), { type: 'instant', kind: 'percentOf', percent: 15, value: 80 });
  assert.equal(classifyQuestion('20% off 60').kind, 'percentOff');
  assert.equal(classifyQuestion('what is 10 + 5 * 2?').kind, 'math');
  assert.deepEqual(classifyQuestion('convert 100 f to c'), { type: 'instant', kind: 'convert', amount: 100, from: 'f', to: 'c' });
  assert.equal(classifyQuestion('10 km to miles').kind, 'convert');
  assert.equal(classifyQuestion('what day is it?').kind, 'today');
  assert.equal(classifyQuestion('what time is it?').kind, 'time');
  assert.equal(classifyQuestion('how many days until Christmas?').kind, 'daysUntil');

  // Network questions still win over instant parsing.
  assert.equal(classifyQuestion('100 USD to EUR').type, 'currency');
  assert.equal(classifyQuestion('weather in Paris').type, 'weather');

  // Things that only look like math are left to the other layers.
  assert.equal(classifyQuestion('2026-12-23').type, 'general');
  assert.equal(classifyQuestion('10 kg to km').type, 'general');
  assert.equal(classifyQuestion('what is 5').type, 'general');
  assert.equal(classifyQuestion('how many days until easter').type, 'general');
});

test('instant answers work on the device with no network call and are never cached', async () => {
  const storage = memoryStorage();
  const cache = createLookupCache(storage);
  const fetchImpl = makeFetch([]);
  const now = () => new Date(2026, 11, 23, 14, 5, 0);

  const percent = await runLookup('What is 15% of 80?', { fetchImpl, cache, now });
  assert.equal(percent.found, true);
  assert.equal(percent.type, 'instant');
  assert.equal(percent.answer, '15% of 80 is 12.');
  assert.equal(percent.cached, undefined);
  assert.equal(percent.source.label, 'Nerdvark calculator');
  assert.equal(percent.source.url, '');
  assert.equal(percent.source.fetchedAt, '2026-12-23');

  assert.equal((await runLookup('20% off 60', { fetchImpl, cache, now })).answer, 'A 20% discount on 60 is 12, so the price is 48.');
  assert.equal((await runLookup('what percent of 80 is 12', { fetchImpl, cache, now })).answer, '12 is 15% of 80.');
  assert.equal((await runLookup('12 is what percent of 80', { now })).answer, '12 is 15% of 80.');

  const convert = await runLookup('10 km to miles', { fetchImpl, cache, now });
  assert.equal(convert.answer, '10 km = 6.2137 miles.');
  assert.equal(convert.source.label, 'Nerdvark converter');
  assert.equal((await runLookup('convert 100 f to c', { fetchImpl, cache, now })).answer, '100 °F = 37.7778 °C.');
  assert.equal((await runLookup('16 oz to ml', { fetchImpl, cache, now })).answer, '16 fl oz = 473.1765 mL.');
  assert.equal((await runLookup('how many minutes in 2 hours', { fetchImpl, cache, now })).answer, '2 hours = 120 minutes.');
  assert.equal((await runLookup('how many cups in a liter', { fetchImpl, cache, now })).answer, '1 liter = 4.2268 cups.');
  assert.equal((await runLookup('5 gb to mb', { fetchImpl, cache, now })).answer, '5 GB = 5,000 MB.');

  const math = await runLookup('what is (2+3)^2?', { fetchImpl, cache, now });
  assert.equal(math.answer, '(2+3)^2 = 25.');
  assert.equal(math.source.label, 'Nerdvark calculator');
  assert.equal((await runLookup('what is 5 / 0?', { fetchImpl, cache, now })).answer, 'That divides by zero, so it has no answer.');

  const today = await runLookup('what day is it?', { fetchImpl, cache, now });
  assert.equal(today.answer, 'Today is Wednesday, 23 December 2026.');
  assert.equal(today.source.label, 'This device’s clock');
  assert.equal((await runLookup('what time is it?', { fetchImpl, cache, now })).answer, 'The time on this device is 2:05 PM.');

  assert.equal((await runLookup('how many days until Christmas?', { fetchImpl, cache, now })).answer, 'There are 2 days until Christmas (25 December 2026).');
  assert.equal((await runLookup('how many days until 2027-01-01', { fetchImpl, cache, now })).answer, 'There are 9 days until 1 January 2027.');
  assert.equal((await runLookup('how many days until 2026-12-20', { fetchImpl, cache, now })).answer, 'That date was 3 days ago (20 December 2026).');
  assert.equal((await runLookup('how many days until new year', { fetchImpl, cache, now })).answer, 'There are 9 days until New Year’s Day (1 January 2027).');
  assert.match((await runLookup('how many days until February 29', { fetchImpl, cache, now })).answer, /^There are \d+ days until 29 February 2028\.$/);

  assert.equal(fetchImpl.calls.length, 0, 'instant answers never touch the network');
  assert.equal(storage.getItem(LOOKUP_CACHE_KEY), null, 'instant answers are not cached');
});

test('general questions search Wikipedia (origin=*) and return a REST summary with a source line', async () => {
  const fetchImpl = makeFetch([
    { match: 'list=search', json: { query: { search: [{ title: 'Ada Lovelace' }] } } },
    {
      match: '/page/summary/Ada_Lovelace',
      json: {
        title: 'Ada Lovelace',
        extract: 'Ada Lovelace was an English mathematician and writer.',
        content_urls: { desktop: { page: 'https://en.wikipedia.org/wiki/Ada_Lovelace' } }
      }
    }
  ]);
  const result = await runLookup('who is Ada Lovelace?', { fetchImpl, now: atNoon });
  assert.equal(result.found, true);
  assert.equal(result.type, 'wikipedia');
  assert.match(result.answer, /English mathematician/);
  assert.equal(result.source.label, 'Wikipedia');
  assert.equal(result.source.url, 'https://en.wikipedia.org/wiki/Ada_Lovelace');
  assert.equal(result.source.fetchedAt, '2026-12-23');
  assert.equal(fetchImpl.calls.length, 2);
  assert.match(fetchImpl.calls[0].url, /en\.wikipedia\.org\/w\/api\.php/);
  assert.match(fetchImpl.calls[0].url, /origin=\*/);
  assert.match(fetchImpl.calls[0].url, /srsearch=Ada%20Lovelace/);
  assert.match(fetchImpl.calls[1].url, /api\/rest_v1\/page\/summary\/Ada_Lovelace/);
});

test('Wikipedia falls back to the action API extract when the REST summary is missing or a disambiguation', async () => {
  const fetchImpl = makeFetch([
    { match: 'list=search', json: { query: { search: [{ title: 'Photosynthesis' }] } } },
    { match: '/page/summary/Photosynthesis', json: { type: 'disambiguation', extract: 'may refer to' } },
    {
      match: 'prop=extracts',
      json: { query: { pages: { 42: { title: 'Photosynthesis', extract: 'Photosynthesis is how plants turn light into food.' } } } }
    }
  ]);
  const result = await runLookup('what is photosynthesis', { fetchImpl, now: atNoon });
  assert.equal(result.found, true);
  assert.equal(result.type, 'wikipedia');
  assert.match(result.answer, /plants turn light/);
  assert.equal(result.source.url, 'https://en.wikipedia.org/wiki/Photosynthesis');
  assert.ok(fetchImpl.calls.some((call) => call.url.includes('prop=extracts')));
});

test('DuckDuckGo Instant Answer is the fallback when Wikipedia has no match', async () => {
  const fetchImpl = makeFetch([
    { match: 'list=search', json: { query: { search: [] } } },
    {
      match: 'api.duckduckgo.com',
      status: 202,
      json: {
        Heading: 'Zephyr Quux',
        AbstractText: 'Zephyr Quux is a fictional test subject.',
        AbstractURL: 'https://example.org/zephyr'
      }
    }
  ]);
  const result = await runLookup('who is Zephyr Quux?', { fetchImpl, now: atNoon });
  assert.equal(result.found, true);
  assert.equal(result.type, 'duckduckgo');
  assert.match(result.answer, /fictional test subject/);
  assert.equal(result.source.label, 'DuckDuckGo');
  assert.equal(result.source.url, 'https://example.org/zephyr');
  assert.ok(fetchImpl.calls.some((call) => call.url.includes('api.duckduckgo.com')));
  assert.ok(fetchImpl.calls.some((call) => call.url.includes('format=json')));
});

test('Wikidata answers fact questions: population with date qualifier and founder labels', async () => {
  const populationFetch = makeFetch([
    { match: 'wbsearchentities', json: { search: [{ id: 'Q189', label: 'Iceland' }] } },
    {
      match: (url) => url.includes('wbgetentities') && url.includes('props=claims'),
      json: {
        entities: {
          Q189: {
            labels: { en: { value: 'Iceland' } },
            claims: {
              P1082: [{
                rank: 'preferred',
                mainsnak: { snaktype: 'value', datavalue: { value: { amount: '+393396', unit: 'http://www.wikidata.org/entity/Q1' } } },
                qualifiers: { P585: [{ snaktype: 'value', datavalue: { value: { time: '+2024-00-00T00:00:00Z', precision: 9 } } }] }
              }]
            }
          }
        }
      }
    }
  ]);
  const population = await runLookup('What is the population of Iceland?', { fetchImpl: populationFetch, now: atNoon });
  assert.equal(population.found, true);
  assert.equal(population.type, 'wikidata');
  assert.equal(population.answer, 'Iceland has a population of about 393,396 (2024).');
  assert.equal(population.source.label, 'Wikidata');
  assert.equal(population.source.url, 'https://www.wikidata.org/wiki/Q189');
  assert.equal(population.source.fetchedAt, '2026-12-23');
  assert.ok(populationFetch.calls[0].url.includes('origin=*'));

  const founderFetch = makeFetch([
    { match: 'wbsearchentities', json: { search: [{ id: 'Q2283', label: 'Microsoft' }] } },
    {
      match: (url) => url.includes('wbgetentities') && url.includes('props=claims'),
      json: {
        entities: {
          Q2283: {
            labels: { en: { value: 'Microsoft' } },
            claims: {
              P112: [
                { mainsnak: { snaktype: 'value', datavalue: { value: { id: 'Q900' } } } },
                { mainsnak: { snaktype: 'value', datavalue: { value: { id: 'Q901' } } } }
              ]
            }
          }
        }
      }
    },
    {
      match: (url) => url.includes('wbgetentities') && url.includes('props=labels'),
      json: { entities: { Q900: { labels: { en: { value: 'Bill Gates' } } }, Q901: { labels: { en: { value: 'Paul Allen' } } } } }
    }
  ]);
  const founders = await runLookup('Who founded Microsoft?', { fetchImpl: founderFetch, now: atNoon });
  assert.equal(founders.found, true);
  assert.equal(founders.answer, 'Microsoft was founded by Bill Gates and Paul Allen.');
  assert.equal(founders.source.url, 'https://www.wikidata.org/wiki/Q2283');
});

test('Wikidata fact misses fall back to Wikipedia, then DuckDuckGo', async () => {
  const fetchImpl = makeFetch([
    { match: 'wbsearchentities', json: { search: [{ id: 'Q1', label: 'Everest' }] } },
    { match: 'props=claims', json: { entities: { Q1: { labels: { en: { value: 'Mount Everest' } }, claims: {} } } } },
    { match: 'list=search', json: { query: { search: [{ title: 'Mount Everest' }] } } },
    {
      match: '/page/summary/Mount_Everest',
      json: { title: 'Mount Everest', extract: 'Mount Everest is Earth’s highest mountain above sea level.', content_urls: { desktop: { page: 'https://en.wikipedia.org/wiki/Mount_Everest' } } }
    }
  ]);
  const result = await runLookup('How tall is Mount Everest?', { fetchImpl, now: atNoon });
  assert.equal(result.found, true);
  assert.equal(result.type, 'wikipedia');
  assert.equal(result.source.url, 'https://en.wikipedia.org/wiki/Mount_Everest');
});

test('Open-Meteo weather: geocodes the place, reads current + 3-day forecast and shows a source line', async () => {
  const fetchImpl = makeFetch([
    {
      match: 'geocoding-api.open-meteo.com',
      json: { results: [{ name: 'Paris', country: 'France', latitude: 48.85, longitude: 2.35 }] }
    },
    {
      match: 'api.open-meteo.com/v1/forecast',
      json: {
        current_units: { temperature_2m: '°C', wind_speed_10m: 'km/h' },
        current: { temperature_2m: 9.4, apparent_temperature: 7.1, relative_humidity_2m: 78, precipitation: 0, weather_code: 2, wind_speed_10m: 11.2 },
        daily: {
          time: ['2026-12-23', '2026-12-24', '2026-12-25'],
          weather_code: [2, 61, 3],
          temperature_2m_max: [11, 10, 9],
          temperature_2m_min: [5, 4, 3],
          precipitation_probability_max: [10, 70, 20]
        }
      }
    }
  ]);
  const result = await runLookup('Weather in Paris tomorrow?', { fetchImpl, now: atNoon });
  assert.equal(result.found, true);
  assert.equal(result.type, 'weather');
  assert.match(result.answer, /^Paris, France: now 9\.4°C, feels like 7\.1°C, partly cloudy, wind 11\.2 km\/h, humidity 78%\./);
  assert.match(result.answer, /Today: 5°C to 11°C, 10% chance of rain, partly cloudy\./);
  assert.match(result.answer, /Tomorrow \(2026-12-24\): 4°C to 10°C, 70% chance of rain, slight rain\./);
  assert.equal(result.source.label, 'Open-Meteo');
  assert.equal(result.source.url, 'https://open-meteo.com/');
  assert.equal(result.source.fetchedAt, '2026-12-23');
  assert.match(fetchImpl.calls[0].url, /geocoding-api\.open-meteo\.com\/v1\/search\?name=Paris/);
  assert.match(fetchImpl.calls[1].url, /latitude=48\.85&longitude=2\.35/);
  assert.match(fetchImpl.calls[1].url, /current=temperature_2m/);

  const noPlace = await runLookup('what is the weather', { fetchImpl, now: atNoon });
  assert.equal(noPlace.found, false);
  assert.match(noPlace.note, /Add a city or place/);

  const unknownFetch = makeFetch([{ match: 'geocoding-api.open-meteo.com', json: { results: [] } }]);
  const unknown = await runLookup('weather in Atlantis', { fetchImpl: unknownFetch, now: atNoon });
  assert.equal(unknown.found, false);
  assert.match(unknown.note, /could not find a place called “Atlantis”/);

  const failing = makeFetch([{ match: 'geocoding-api.open-meteo.com', throws: new TypeError('offline') }]);
  const down = await runLookup('weather in Paris', { fetchImpl: failing, now: atNoon });
  assert.equal(down.found, false);
  assert.match(down.note, /weather source did not answer/);
});

test('Frankfurter currency: converts an amount and shows the rate and rate date', async () => {
  const fetchImpl = makeFetch([
    {
      match: 'api.frankfurter.dev/v1/latest?base=USD&symbols=EUR',
      json: { amount: 1, base: 'USD', date: '2026-12-22', rates: { EUR: 0.9123 } }
    }
  ]);
  const result = await runLookup('100 USD to EUR', { fetchImpl, now: atNoon });
  assert.equal(result.found, true);
  assert.equal(result.type, 'currency');
  assert.equal(result.answer, '100 USD = 91.23 EUR (rate 0.9123, rate date 2026-12-22).');
  assert.equal(result.source.label, 'Frankfurter');
  assert.equal(result.source.url, 'https://frankfurter.dev/');
  assert.equal(result.source.fetchedAt, '2026-12-23');

  const same = await runLookup('100 USD to USD', { fetchImpl, now: atNoon });
  assert.equal(same.found, false);
  assert.match(same.note, /Both currencies are USD/);

  const unsupported = makeFetch([{ match: 'api.frankfurter.dev', status: 404, json: { message: 'not found' } }]);
  const missing = await runLookup('10 USD to XYZ', { fetchImpl: unsupported, now: atNoon });
  assert.equal(missing.found, false);
});

test('Open Library, npm registry and GitHub REST answer books, packages and repositories', async () => {
  const booksFetch = makeFetch([
    {
      match: 'openlibrary.org/search.json',
      json: { docs: [{ title: 'A Wizard of Earthsea', author_name: ['Ursula K. Le Guin'], first_publish_year: 1968, key: '/works/OL123W' }] }
    }
  ]);
  const book = await runLookup('books by Ursula K. Le Guin', { fetchImpl: booksFetch, now: atNoon });
  assert.equal(book.found, true);
  assert.equal(book.type, 'openlibrary');
  assert.equal(book.answer, '“A Wizard of Earthsea” by Ursula K. Le Guin (first published 1968).');
  assert.equal(book.source.label, 'Open Library');
  assert.equal(book.source.url, 'https://openlibrary.org/works/OL123W');
  assert.match(booksFetch.calls[0].url, /openlibrary\.org\/search\.json\?q=Ursula%20K\.%20Le%20Guin/);

  const npmFetch = makeFetch([
    {
      match: 'registry.npmjs.org/react/latest',
      json: { version: '19.2.0', description: 'React is a JavaScript library for building user interfaces.', license: 'MIT' }
    }
  ]);
  const npm = await runLookup('npm package react', { fetchImpl: npmFetch, now: atNoon });
  assert.equal(npm.found, true);
  assert.equal(npm.type, 'npm');
  assert.equal(npm.answer, 'npm package react: latest version 19.2.0. React is a JavaScript library for building user interfaces. License: MIT.');
  assert.equal(npm.source.label, 'npm registry');
  assert.equal(npm.source.url, 'https://www.npmjs.com/package/react');

  const missingNpm = makeFetch([{ match: 'registry.npmjs.org', status: 404, json: { error: 'Not found' } }]);
  const noPackage = await runLookup('npm package nope-not-real', { fetchImpl: missingNpm, now: atNoon });
  assert.equal(noPackage.found, false);
  assert.match(noPackage.note, /No npm package named/);

  const scopedFetch = makeFetch([{ match: 'registry.npmjs.org/@scope%2Fpkg/latest', json: { version: '1.0.0' } }]);
  const scoped = await runLookup('npm package @scope/pkg', { fetchImpl: scopedFetch, now: atNoon });
  assert.equal(scoped.found, true);
  assert.equal(scoped.answer, 'npm package @scope/pkg: latest version 1.0.0.');

  const repoNames = [];
  const repoFetch = makeFetch([
    {
      match: 'api.github.com/repos/facebook/react',
      json: {
        full_name: 'facebook/react', description: 'The library for web and native user interfaces.',
        stargazers_count: 238000, forks_count: 49000, language: 'JavaScript',
        pushed_at: '2026-12-20T10:00:00Z', archived: false, html_url: 'https://github.com/facebook/react'
      }
    }
  ]);
  const repo = await runLookup('github repo facebook/react', { fetchImpl: repoFetch, now: atNoon });
  repoNames.push(repo.type);
  assert.equal(repo.found, true);
  assert.equal(repo.type, 'github');
  assert.equal(repo.answer, 'facebook/react: The library for web and native user interfaces. — 238,000 stars, 49,000 forks · JavaScript · last push 2026-12-20.');
  assert.equal(repo.source.label, 'GitHub');
  assert.equal(repo.source.url, 'https://github.com/facebook/react');
  assert.equal(repoFetch.calls[0].options.headers.Accept, 'application/json');

  const searchFetch = makeFetch([
    {
      match: 'api.github.com/search/repositories',
      json: { items: [{ full_name: 'markdown-it/markdown-it', description: 'Markdown parser, done right.', stargazers_count: 18000 }] }
    }
  ]);
  const found = await runLookup('github repos for markdown parser', { fetchImpl: searchFetch, now: atNoon });
  assert.equal(found.found, true);
  assert.equal(found.answer, 'Top GitHub repositories for “markdown parser”:\n- markdown-it/markdown-it: Markdown parser, done right. (18,000 stars)');
  assert.equal(found.source.url, 'https://github.com/search?q=markdown%20parser&type=repositories');

  const rateLimited = makeFetch([{ match: 'api.github.com', status: 403, json: { message: 'rate limit' } }]);
  const limited = await runLookup('github repo a/b', { fetchImpl: rateLimited, now: atNoon });
  assert.equal(limited.found, false);
  assert.match(limited.note, /free request limit/);
});

test('runLookup says plainly when no free source fits', async () => {
  const fetchImpl = makeFetch([
    { match: 'list=search', json: { query: { search: [] } } },
    { match: 'api.duckduckgo.com', json: {} }
  ]);
  const result = await runLookup('tell me a secret nobody wrote down', { fetchImpl, now: atNoon });
  assert.equal(result.found, false);
  assert.equal(result.type, 'general');
  assert.equal(result.note, '');

  const empty = await runLookup('   ', { fetchImpl, now: atNoon });
  assert.equal(empty.found, false);
  assert.equal(empty.type, 'none');

  assert.equal(fetchImpl.calls.filter((call) => call.url.includes('api.duckduckgo.com')).length, 1);
});

test('lookup cache stores repeats in browser storage and respects TTLs', async () => {
  const storage = memoryStorage();
  let clock = Date.parse('2026-12-23T12:00:00Z');
  const cache = createLookupCache(storage, { now: () => clock });
  const fetchImpl = makeFetch([
    {
      match: 'api.frankfurter.dev/v1/latest?base=USD&symbols=EUR',
      handler: () => {
        fetchImpl.hits = (fetchImpl.hits || 0) + 1;
        return {
          ok: true, status: 200,
          json: async () => ({ amount: 1, base: 'USD', date: '2026-12-22', rates: { EUR: 0.9123 } })
        };
      }
    }
  ]);

  const first = await runLookup('100 USD to EUR', { fetchImpl, cache, now: () => new Date(clock) });
  assert.equal(first.found, true);
  assert.equal(first.cached, undefined);
  assert.equal(fetchImpl.hits, 1);
  assert.ok(storage.getItem(LOOKUP_CACHE_KEY), 'cache is written to browser storage');
  const saved = JSON.parse(storage.getItem(LOOKUP_CACHE_KEY));
  assert.ok(Object.keys(saved).some((key) => key.startsWith('v1:currency:')));

  clock += 60 * 60 * 1000;
  const second = await runLookup('100 USD to EUR', { fetchImpl, cache, now: () => new Date(clock) });
  assert.equal(second.cached, true);
  assert.equal(second.answer, first.answer);
  assert.equal(second.source.fetchedAt, '2026-12-23');
  assert.equal(fetchImpl.hits, 1, 'repeat is answered from the cache');
  assert.ok(WEATHER_TTL_MS < CURRENCY_TTL_MS && CURRENCY_TTL_MS < DEFAULT_TTL_MS, 'weather cache is shortest, currency is shorter than the daily cache');

  clock += CURRENCY_TTL_MS + 10 * 60 * 60 * 1000;
  const third = await runLookup('100 USD to EUR', { fetchImpl, cache, now: () => new Date(clock) });
  assert.equal(fetchImpl.hits, 2, 'expired currency cache refetches');
  assert.equal(third.source.fetchedAt, '2026-12-24');

  cache.clear();
  assert.equal(storage.getItem(LOOKUP_CACHE_KEY), null);

  // A broken storage object never breaks lookups.
  const broken = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); }, removeItem() { throw new Error('blocked'); } };
  const brokenCache = createLookupCache(broken);
  const stillWorks = await runLookup('100 USD to EUR', { fetchImpl, cache: brokenCache, now: () => new Date(clock) });
  assert.equal(stillWorks.found, true);
});
