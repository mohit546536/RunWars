import AsyncStorage from '@react-native-async-storage/async-storage';

const MAX_URL_LENGTH = 2048;

/**
 * Validates that a URL is a clean, absolute HTTPS link.
 * Explicitly rejects javascript:, file:, intent:, data:, http:, and credential-bearing URLs.
 */
export function validateHttpsUrl(rawUrl: unknown): string | null {
  if (typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > MAX_URL_LENGTH) return null;
  if (/[\s\u0000-\u001F\u007F]/.test(trimmed)) return null;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'https:') return null;
  if (!parsed.hostname || !parsed.hostname.includes('.')) return null;
  if (parsed.username || parsed.password) return null;

  return parsed.toString();
}

/**
 * Single source of truth for the external India Fitness Events JSON catalog.
 * Hosted separately in the public RunWars-India-Events GitHub Pages repository.
 */
export const INDIA_EVENTS_CATALOG_URL =
  'https://mohit546536.github.io/RunWars-India-Events/events.json';

export const INDIA_EVENTS_FETCH_TIMEOUT_MS = 10_000;
export const INDIA_EVENTS_CACHE_TTL_MS = 30 * 60 * 1000; // 30 minutes
export const INDIA_EVENTS_CACHE_KEY = '@runwars_india_events_catalog_v1';
const SAVED_EVENTS_PREFIX = '@runwars_india_events_saved_v1:';
const SELECTED_CITY_PREFIX = '@runwars_india_events_city_v1:';

export type IndiaEventRegistrationStatus =
  | 'open'
  | 'upcoming'
  | 'closed'
  | 'sold_out'
  | 'cancelled'
  | 'unknown';

export interface IndiaFitnessEvent {
  id: string;
  name: string;
  category: string;
  description: string;
  date: string;
  endDate?: string;
  city: string;
  state: string;
  venue: string;
  distance: string;
  registrationFee: string;
  registrationStatus: IndiaEventRegistrationStatus;
  organizer: string;
  sourceName: string;
  sourceUrl: string;
  registrationUrl: string;
  imageUrl: string;
  lastVerifiedAt: string;
  featured?: boolean;
  trending?: boolean;
  isVirtual?: boolean;
}

export interface IndiaEventsCatalogPayload {
  version: string;
  updatedAt: string | null;
  events: IndiaFitnessEvent[];
}

export interface CachedIndiaEventsRecord {
  fetchedAt: number;
  catalogUrl: string;
  payload: IndiaEventsCatalogPayload;
}

export interface IndiaEventsStorageAdapter {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
}

const VALID_REGISTRATION_STATUSES = new Set<IndiaEventRegistrationStatus>([
  'open',
  'upcoming',
  'closed',
  'sold_out',
  'cancelled',
  'unknown',
]);

export function getSavedIndiaEventsStorageKey(userId: string): string {
  const safeUser = (userId || 'anonymous').trim().replace(/[^a-zA-Z0-9_-]/g, '_');
  return `${SAVED_EVENTS_PREFIX}${safeUser}`;
}

export function getSelectedCityStorageKey(userId: string): string {
  const safeUser = (userId || 'anonymous').trim().replace(/[^a-zA-Z0-9_-]/g, '_');
  return `${SELECTED_CITY_PREFIX}${safeUser}`;
}

function asCleanString(val: unknown, fallback = ''): string {
  return typeof val === 'string' ? val.trim() : fallback;
}

function normalizeText(val: string): string {
  return val
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function isValidDateString(raw: unknown): raw is string {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed) return false;
  // Accept YYYY-MM-DD strictly
  const dayMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (dayMatch) {
    const year = Number(dayMatch[1]);
    const month = Number(dayMatch[2]);
    const day = Number(dayMatch[3]);
    const probe = new Date(Date.UTC(year, month - 1, day));
    return (
      probe.getUTCFullYear() === year &&
      probe.getUTCMonth() === month - 1 &&
      probe.getUTCDate() === day
    );
  }
  const parsed = Date.parse(trimmed);
  return !Number.isNaN(parsed);
}

/**
 * Computes the end-of-day timestamp in Asia/Kolkata (UTC+05:30) for YYYY-MM-DD strings,
 * or the exact instant for full ISO timestamps.
 */
export function getEventExpiryTimestampIst(dateStr: string): number {
  const trimmed = dateStr.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return Date.parse(`${trimmed}T23:59:59.999+05:30`);
  }
  return Date.parse(trimmed);
}

/**
 * Extracts a YYYY-MM-DD key normalized to Asia/Kolkata timezone for date filtering and deduplication.
 */
export function getIstDateKey(dateStr: string): string {
  const trimmed = dateStr.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return trimmed;
  }
  const ms = Date.parse(trimmed);
  if (Number.isNaN(ms)) return '';
  // Shift instant to IST (+05:30) before reading UTC date components
  const istDate = new Date(ms + (5 * 60 + 30) * 60 * 1000);
  const y = istDate.getUTCFullYear();
  const m = String(istDate.getUTCMonth() + 1).padStart(2, '0');
  const d = String(istDate.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function isIndiaEventCancelled(event: Pick<IndiaFitnessEvent, 'registrationStatus'>): boolean {
  return event.registrationStatus === 'cancelled';
}

export function isIndiaEventExpired(
  event: Pick<IndiaFitnessEvent, 'date' | 'endDate'>,
  nowMs = Date.now()
): boolean {
  const targetDate = event.endDate && isValidDateString(event.endDate) ? event.endDate : event.date;
  const expiryMs = getEventExpiryTimestampIst(targetDate);
  if (Number.isNaN(expiryMs)) return true;
  return expiryMs < nowMs;
}

export function formatIndiaEventDateRange(date: string, endDate?: string): string {
  const formatOne = (raw: string): string => {
    const trimmed = raw.trim();
    const ms = /^\d{4}-\d{2}-\d{2}$/.test(trimmed)
      ? Date.parse(`${trimmed}T12:00:00+05:30`)
      : Date.parse(trimmed);
    if (Number.isNaN(ms)) return trimmed;
    return new Date(ms).toLocaleDateString('en-IN', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      timeZone: 'Asia/Kolkata',
    });
  };

  if (!endDate || getIstDateKey(date) === getIstDateKey(endDate)) {
    return formatOne(date);
  }
  return `${formatOne(date)} – ${formatOne(endDate)}`;
}

export function formatVerifiedDate(iso: string): string {
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return 'Unknown';
  return new Date(ms).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'Asia/Kolkata',
  });
}

function normalizeRegistrationStatus(raw: unknown): IndiaEventRegistrationStatus {
  const val = asCleanString(raw).toLowerCase().replace(/[\s-]+/g, '_');
  if (VALID_REGISTRATION_STATUSES.has(val as IndiaEventRegistrationStatus)) {
    return val as IndiaEventRegistrationStatus;
  }
  if (val === 'canceled') return 'cancelled';
  if (val === 'soldout') return 'sold_out';
  if (val === 'live' || val === 'active') return 'open';
  return 'unknown';
}

function normalizeFee(raw: unknown): string {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return raw === 0 ? 'Free' : `₹${raw.toLocaleString('en-IN')}`;
  }
  const str = asCleanString(raw);
  return str || 'Check organizer site';
}

function normalizeDistance(raw: unknown): string {
  if (Array.isArray(raw)) {
    const parts = raw.map((x) => asCleanString(x)).filter(Boolean);
    return parts.join(', ') || 'Multiple categories';
  }
  const str = asCleanString(raw);
  return str || 'See details';
}

/**
 * Validates and normalizes a single external event object.
 * Drops malformed entries or records missing secure HTTPS source/registration URLs.
 */
export function validateIndiaEvent(raw: unknown): IndiaFitnessEvent | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;

  const id = asCleanString(obj.id);
  const name = asCleanString(obj.name);
  const category = asCleanString(obj.category, 'Fitness Event');
  const description = asCleanString(obj.description);
  const date = asCleanString(obj.date);
  const rawEndDate = asCleanString(obj.endDate);
  const city = asCleanString(obj.city);
  const state = asCleanString(obj.state);
  const venue = asCleanString(obj.venue);
  const organizer = asCleanString(obj.organizer);
  const sourceName = asCleanString(obj.sourceName);
  const lastVerifiedAt = asCleanString(obj.lastVerifiedAt);

  if (!id || !name || !isValidDateString(date) || !sourceName || !isValidDateString(lastVerifiedAt)) {
    return null;
  }

  const safeSourceUrl = validateHttpsUrl(obj.sourceUrl);
  const safeRegistrationUrl = validateHttpsUrl(obj.registrationUrl);
  if (!safeSourceUrl || !safeRegistrationUrl) {
    return null;
  }

  // Optional endDate must be valid and not before start date
  let endDate: string | undefined;
  if (rawEndDate) {
    if (!isValidDateString(rawEndDate)) {
      endDate = undefined;
    } else if (getEventExpiryTimestampIst(rawEndDate) >= getEventExpiryTimestampIst(date)) {
      endDate = rawEndDate;
    }
  }

  // Optional imageUrl: strip if non-HTTPS rather than dropping valid event listing
  const safeImageUrl = obj.imageUrl ? validateHttpsUrl(obj.imageUrl) || '' : '';

  const isVirtual =
    typeof obj.isVirtual === 'boolean'
      ? obj.isVirtual
      : /\bvirtual\b/i.test(category) || /\bvirtual\b/i.test(city) || /\bvirtual\b/i.test(venue);

  return {
    id,
    name,
    category,
    description: description || `${name} organized by ${organizer || sourceName}.`,
    date,
    ...(endDate ? { endDate } : {}),
    city: city || (isVirtual ? 'Online' : 'India'),
    state,
    venue: venue || (isVirtual ? 'Virtual / Anywhere' : ''),
    distance: normalizeDistance(obj.distance),
    registrationFee: normalizeFee(obj.registrationFee),
    registrationStatus: normalizeRegistrationStatus(obj.registrationStatus),
    organizer: organizer || sourceName,
    sourceName,
    sourceUrl: safeSourceUrl,
    registrationUrl: safeRegistrationUrl,
    imageUrl: safeImageUrl,
    lastVerifiedAt,
    featured: typeof obj.featured === 'boolean' ? obj.featured : undefined,
    trending: typeof obj.trending === 'boolean' ? obj.trending : undefined,
    isVirtual,
  };
}

/**
 * Deduplicates events by normalized name + IST date + city, keeping the most recently verified record.
 */
export function deduplicateIndiaEvents(events: IndiaFitnessEvent[]): IndiaFitnessEvent[] {
  const byKey = new Map<string, IndiaFitnessEvent>();
  for (const ev of events) {
    const dedupKey = `${normalizeText(ev.name)}|${getIstDateKey(ev.date)}|${normalizeText(ev.city)}`;
    const existing = byKey.get(dedupKey);
    if (!existing) {
      byKey.set(dedupKey, ev);
      continue;
    }
    const existingVerified = Date.parse(existing.lastVerifiedAt) || 0;
    const candidateVerified = Date.parse(ev.lastVerifiedAt) || 0;
    if (candidateVerified >= existingVerified) {
      byKey.set(dedupKey, ev);
    }
  }
  return Array.from(byKey.values());
}

/**
 * Parses and validates the full remote catalog JSON.
 * Never invents fallback/sample events when invalid or empty.
 */
export function parseIndiaEventsCatalog(raw: unknown): IndiaEventsCatalogPayload | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  if (!Array.isArray(obj.events)) return null;

  const validated: IndiaFitnessEvent[] = [];
  for (const entry of obj.events) {
    const parsed = validateIndiaEvent(entry);
    if (parsed) {
      validated.push(parsed);
    }
  }

  const deduped = deduplicateIndiaEvents(validated).sort((a, b) => {
    const aMs = getEventExpiryTimestampIst(a.date);
    const bMs = getEventExpiryTimestampIst(b.date);
    return (Number.isNaN(aMs) ? Infinity : aMs) - (Number.isNaN(bMs) ? Infinity : bMs);
  });

  const updatedAt = isValidDateString(obj.updatedAt) ? obj.updatedAt.trim() : null;

  return {
    version: asCleanString(obj.version, '1'),
    updatedAt,
    events: deduped,
  };
}

export async function readCachedIndiaEvents(
  storage: IndiaEventsStorageAdapter = AsyncStorage
): Promise<CachedIndiaEventsRecord | null> {
  try {
    const raw = await storage.getItem(INDIA_EVENTS_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      typeof parsed.fetchedAt !== 'number' ||
      !Number.isFinite(parsed.fetchedAt) ||
      typeof parsed.catalogUrl !== 'string'
    ) {
      await storage.removeItem(INDIA_EVENTS_CACHE_KEY);
      return null;
    }
    const payload = parseIndiaEventsCatalog(parsed.payload);
    if (!payload) {
      await storage.removeItem(INDIA_EVENTS_CACHE_KEY);
      return null;
    }
    return {
      fetchedAt: parsed.fetchedAt,
      catalogUrl: parsed.catalogUrl,
      payload,
    };
  } catch {
    try {
      await storage.removeItem(INDIA_EVENTS_CACHE_KEY);
    } catch {
      // Ignore secondary cleanup error
    }
    return null;
  }
}

export function isIndiaEventsCacheStale(
  cached: CachedIndiaEventsRecord | null,
  nowMs = Date.now()
): boolean {
  if (!cached) return true;
  if (cached.catalogUrl !== INDIA_EVENTS_CATALOG_URL) return true;
  return nowMs - cached.fetchedAt > INDIA_EVENTS_CACHE_TTL_MS;
}

export interface FetchIndiaEventsOptions {
  fetchImpl?: typeof fetch;
  storage?: IndiaEventsStorageAdapter;
  timeoutMs?: number;
  nowMs?: number;
  catalogUrl?: string;
}

export async function fetchIndiaEventsCatalog(
  options: FetchIndiaEventsOptions = {}
): Promise<CachedIndiaEventsRecord> {
  const catalogUrl = options.catalogUrl ?? INDIA_EVENTS_CATALOG_URL;
  const safeUrl = validateHttpsUrl(catalogUrl);
  if (!safeUrl) {
    throw new Error('Catalog URL must be a valid HTTPS address.');
  }

  const fetchImpl = options.fetchImpl ?? fetch;
  const storage = options.storage ?? AsyncStorage;
  const timeoutMs = options.timeoutMs ?? INDIA_EVENTS_FETCH_TIMEOUT_MS;
  const nowMs = options.nowMs ?? Date.now();

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  let response: Response;
  try {
    response = await fetchImpl(safeUrl, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
  } catch (err: any) {
    if (err?.name === 'AbortError') {
      throw new Error('Request timed out while loading India events. Please retry.');
    }
    throw new Error('Unable to reach the India events catalog. Check your internet connection.');
  } finally {
    clearTimeout(timer);
  }

  if (!response.ok) {
    if (response.status === 404) {
      throw new Error('India events catalog is not published yet (HTTP 404).');
    }
    throw new Error(`Unable to load India events (HTTP ${response.status}).`);
  }

  let rawJson: unknown;
  try {
    rawJson = await response.json();
  } catch {
    throw new Error('Received malformed JSON from the India events catalog.');
  }

  const payload = parseIndiaEventsCatalog(rawJson);
  if (!payload) {
    throw new Error('India events catalog format is invalid.');
  }

  const record: CachedIndiaEventsRecord = {
    fetchedAt: nowMs,
    catalogUrl: safeUrl,
    payload,
  };

  try {
    await storage.setItem(INDIA_EVENTS_CACHE_KEY, JSON.stringify(record));
  } catch {
    // Non-fatal: still return freshly fetched validated data
  }

  return record;
}

// ---------- Per-User Saved Events & Selected City ----------

export async function listSavedIndiaEventIds(
  userId: string,
  storage: IndiaEventsStorageAdapter = AsyncStorage
): Promise<string[]> {
  try {
    const raw = await storage.getItem(getSavedIndiaEventsStorageKey(userId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return Array.from(new Set(parsed.filter((id): id is string => typeof id === 'string' && id.trim().length > 0)));
  } catch {
    return [];
  }
}

export async function toggleSavedIndiaEvent(
  userId: string,
  eventId: string,
  storage: IndiaEventsStorageAdapter = AsyncStorage
): Promise<string[]> {
  const cleanId = eventId.trim();
  if (!cleanId) return listSavedIndiaEventIds(userId, storage);
  const current = await listSavedIndiaEventIds(userId, storage);
  const exists = current.includes(cleanId);
  const next = exists ? current.filter((id) => id !== cleanId) : [cleanId, ...current];
  await storage.setItem(getSavedIndiaEventsStorageKey(userId), JSON.stringify(next));
  return next;
}

export async function getSelectedIndiaCity(
  userId: string,
  storage: IndiaEventsStorageAdapter = AsyncStorage
): Promise<string> {
  try {
    const raw = await storage.getItem(getSelectedCityStorageKey(userId));
    return typeof raw === 'string' ? raw.trim() : '';
  } catch {
    return '';
  }
}

export async function setSelectedIndiaCity(
  userId: string,
  city: string,
  storage: IndiaEventsStorageAdapter = AsyncStorage
): Promise<void> {
  const trimmed = city.trim();
  const key = getSelectedCityStorageKey(userId);
  if (!trimmed) {
    await storage.removeItem(key);
    return;
  }
  await storage.setItem(key, trimmed);
}

// ---------- Filtering & Discovery Section Grouping ----------

export type IndiaDateFilter = 'all' | 'next_7_days' | 'this_month' | 'next_3_months';

export interface IndiaEventsFilterState {
  searchQuery: string;
  category: string; // 'all' or category name
  city: string; // 'all' or city name
  dateFilter: IndiaDateFilter;
}

export interface IndiaEventsSections {
  featured: IndiaFitnessEvent[];
  nearYou: IndiaFitnessEvent[];
  trending: IndiaFitnessEvent[];
  marathons: IndiaFitnessEvent[];
  cyclingTriathlon: IndiaFitnessEvent[];
  competitions: IndiaFitnessEvent[];
  virtual: IndiaFitnessEvent[];
  saved: IndiaFitnessEvent[];
  allFiltered: IndiaFitnessEvent[];
  activeEventsCount: number;
  availableCities: string[];
  availableCategories: string[];
}

export function isMarathonCategory(ev: IndiaFitnessEvent): boolean {
  const txt = `${ev.category} ${ev.name}`.toLowerCase();
  return !ev.isVirtual && /(marathon|half marathon|ultra|10k|5k|run\b)/.test(txt);
}

export function isCyclingOrTriathlon(ev: IndiaFitnessEvent): boolean {
  const txt = `${ev.category} ${ev.name}`.toLowerCase();
  return /(cycl|bike|triathlon|duathlon|ironman|ride\b|endurance ride)/.test(txt);
}

export function isFitnessCompetition(ev: IndiaFitnessEvent): boolean {
  const txt = `${ev.category} ${ev.name}`.toLowerCase();
  return /(competition|crossfit|hyrox|obstacle|ocr|functional|athletic|championship|trek|adventure|trail)/.test(
    txt
  );
}

export function matchesDateFilter(
  ev: IndiaFitnessEvent,
  filter: IndiaDateFilter,
  nowMs = Date.now()
): boolean {
  if (filter === 'all') return true;
  const startMs = getEventExpiryTimestampIst(ev.date);
  if (Number.isNaN(startMs)) return false;

  const dayMs = 24 * 60 * 60 * 1000;
  if (filter === 'next_7_days') {
    return startMs >= nowMs - dayMs && startMs <= nowMs + 7 * dayMs;
  }
  if (filter === 'this_month') {
    const nowIst = new Date(nowMs + (5 * 60 + 30) * 60 * 1000);
    const evIst = new Date(startMs + (5 * 60 + 30) * 60 * 1000);
    return (
      evIst.getUTCFullYear() === nowIst.getUTCFullYear() &&
      evIst.getUTCMonth() === nowIst.getUTCMonth()
    );
  }
  if (filter === 'next_3_months') {
    return startMs >= nowMs - dayMs && startMs <= nowMs + 92 * dayMs;
  }
  return true;
}

export function filterAndGroupIndiaEvents(
  rawEvents: IndiaFitnessEvent[],
  filters: IndiaEventsFilterState,
  savedIds: string[],
  userCity: string,
  nowMs = Date.now()
): IndiaEventsSections {
  // Exclude expired non-cancelled events; retain non-expired cancelled events clearly marked
  const nonExpired = rawEvents.filter((ev) => !isIndiaEventExpired(ev, nowMs));
  const savedSet = new Set(savedIds);

  const citySet = new Set<string>();
  const categorySet = new Set<string>();
  for (const ev of nonExpired) {
    if (ev.city && !ev.isVirtual) citySet.add(ev.city);
    if (ev.category) categorySet.add(ev.category);
  }

  const query = filters.searchQuery.trim().toLowerCase();

  const allFiltered = nonExpired.filter((ev) => {
    if (filters.category !== 'all' && ev.category.toLowerCase() !== filters.category.toLowerCase()) {
      return false;
    }
    if (filters.city !== 'all' && ev.city.toLowerCase() !== filters.city.toLowerCase()) {
      return false;
    }
    if (!matchesDateFilter(ev, filters.dateFilter, nowMs)) {
      return false;
    }
    if (query) {
      const hay = `${ev.name} ${ev.city} ${ev.state} ${ev.category} ${ev.organizer} ${ev.distance} ${ev.venue}`.toLowerCase();
      if (!hay.includes(query)) return false;
    }
    return true;
  });

  const normalizedUserCity = userCity.trim().toLowerCase();

  return {
    featured: allFiltered.filter((ev) => ev.featured === true && !isIndiaEventCancelled(ev)),
    nearYou: normalizedUserCity
      ? allFiltered.filter(
          (ev) => !ev.isVirtual && ev.city.toLowerCase() === normalizedUserCity
        )
      : [],
    trending: allFiltered.filter((ev) => ev.trending === true && !isIndiaEventCancelled(ev)),
    marathons: allFiltered.filter(isMarathonCategory),
    cyclingTriathlon: allFiltered.filter(isCyclingOrTriathlon),
    competitions: allFiltered.filter(isFitnessCompetition),
    virtual: allFiltered.filter((ev) => Boolean(ev.isVirtual)),
    saved: nonExpired.filter((ev) => savedSet.has(ev.id)),
    allFiltered,
    activeEventsCount: nonExpired.length,
    availableCities: Array.from(citySet).sort((a, b) => a.localeCompare(b)),
    availableCategories: Array.from(categorySet).sort((a, b) => a.localeCompare(b)),
  };
}
