export const STATE_VERSION = 1;
export const MAX_SNAPSHOT_BYTES = 4 * 1024 * 1024;
export const MASTERY_INTERVALS = Object.freeze([1, 3, 7, 14, 30, 60, 90]);

const STATUSES = new Set(['unmarked', 'hard', 'learning', 'mastered']);
const PRIORITY_STATUSES = new Set(['hard', 'learning']);
const POSITION_KEYS = ['scrollFraction', 'spellingCursor', 'step', 'paused'];
const SETTINGS_KEYS = ['goal', 'font'];
const MAX_DEVICE_SECONDS = 25 * 60 * 60;
const STORAGE_PREFIX = `vocab-story:state:v${STATE_VERSION}:`;
const DEVICE_KEY = 'vocab-story:device:v1';
// Keep the local device and comparison baseline out of exported snapshots.
const contexts = new WeakMap();
let sessionDevice;

const dictionary = () => Object.create(null);
const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const compare = (left, right) => left < right ? -1 : left > right ? 1 : 0;
const text = (value, limit) => typeof value === 'string' ? value.trim().slice(0, limit) : '';
const bounded = (value, min, max, fallback = min) => Number.isFinite(value)
  ? Math.min(max, Math.max(min, value))
  : fallback;
const integer = (value, min, max, fallback = min) => Math.trunc(bounded(value, min, max, fallback));
const storyKey = value => typeof value === 'string' && value.length <= 128 ? value.trim() : '';
const deviceKey = value => typeof value === 'string' && /^[\w-]{1,80}$/.test(value) ? value : '';
const entries = value => isRecord(value) ? Object.entries(value) : [];

function mapEntries(value, normalize) {
  const result = dictionary();
  for (const [key, item] of entries(value).sort(([left], [right]) => compare(left, right))) {
    const entry = normalize(key, item);
    if (entry) result[entry[0]] = entry[1];
  }
  return result;
}

export function normalizeWord(value) {
  return typeof value === 'string' && value.length <= 128 ? value.trim().normalize('NFC').toLowerCase() : '';
}

function wordSet(values) {
  if (!Array.isArray(values)) return [];
  return [...new Set(values.map(normalizeWord).filter(Boolean))].sort(compare);
}

function asDate(value) {
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    if (!dateKey(value)) throw new TypeError('Invalid study date.');
    return new Date(`${value}T12:00:00`);
  }
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) throw new TypeError('Invalid study date.');
  return date;
}

export function localDate(now = new Date()) {
  const date = asDate(now);
  return [String(date.getFullYear()).padStart(4, '0'), date.getMonth() + 1, date.getDate()]
    .map(part => String(part).padStart(2, '0')).join('-');
}

function localDateAfter(now, days) {
  const date = new Date(asDate(now).getTime());
  date.setHours(12, 0, 0, 0);
  date.setDate(date.getDate() + days);
  return localDate(date);
}

function dateKey(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T12:00:00.000Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value ? value : null;
}

function timestamp(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(value)) return null;
  if (!dateKey(value.slice(0, 10))) return null;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date.toISOString() : null;
}

function nextTimestamp(now, previous) {
  const time = asDate(now).getTime();
  const priorTime = previous ? Date.parse(previous) : -Infinity;
  return new Date(Math.max(time, priorTime + 1)).toISOString();
}

function normalizeStory(story) {
  return {
    read: bounded(story.read, 0, 1),
    zhRevealed: wordSet(story.zhRevealed),
    enRevealed: wordSet(story.enRevealed),
    listDone: story.listDone === true,
    spelled: wordSet(story.spelled),
    spellingCursor: integer(story.spellingCursor, 0, Number.MAX_SAFE_INTEGER),
    scrollFraction: bounded(story.scrollFraction, 0, 1),
    step: integer(story.step, 0, 4),
    paused: story.paused === true,
  };
}

function position(story) {
  return Object.fromEntries(POSITION_KEYS.map(key => [key, story[key]]));
}

function normalizeSettings(settings) {
  const font = Number.isInteger(settings.font) && settings.font >= 12 && settings.font <= 36
    ? settings.font
    : text(settings.font, 80) || null;
  return { goal: integer(settings.goal, 5, 200, 20), font };
}

function normalizeFavorite(word, favorite) {
  const updatedAt = timestamp(favorite.updatedAt);
  if (!updatedAt) return null;
  const status = STATUSES.has(favorite.status) ? favorite.status : 'unmarked';
  return {
    word,
    storyId: storyKey(favorite.storyId) || null,
    gloss: text(favorite.gloss, 2_000),
    zh: text(favorite.zh, 2_000),
    ipa: text(favorite.ipa, 256),
    status,
    repetitions: status === 'unmarked' || status === 'hard'
      ? 0
      : integer(favorite.repetitions, 0, MASTERY_INTERVALS.length),
    due: status === 'unmarked' ? null : dateKey(favorite.due),
    updatedAt,
  };
}

function reviewIdentity(review) {
  return JSON.stringify([review.updatedAt, review.word, review.storyId, review.status, review.repetitions, review.date, review.due]);
}

function normalizeReviewLog(log, now) {
  if (!Array.isArray(log)) return [];
  const cutoff = localDateAfter(now, -364);
  const records = new Map();
  for (const entry of log) {
    if (!isRecord(entry) || !STATUSES.has(entry.status) || entry.status === 'unmarked') continue;
    const word = normalizeWord(entry.word);
    const date = dateKey(entry.date);
    const updatedAt = timestamp(entry.updatedAt);
    const due = dateKey(entry.due);
    if (!word || !date || date < cutoff || !updatedAt || !due) continue;
    const review = {
      word,
      storyId: storyKey(entry.storyId) || null,
      status: entry.status,
      repetitions: entry.status === 'hard' ? 0 : integer(entry.repetitions, 0, MASTERY_INTERVALS.length),
      date,
      due,
      updatedAt,
    };
    records.set(reviewIdentity(review), review);
  }
  return [...records].sort(([left], [right]) => compare(right, left)).map(([, review]) => review);
}

function normalizeSync(sync) {
  const secondsByDevice = mapEntries(sync.secondsByDevice, (date, counters) => {
    if (!dateKey(date) || !isRecord(counters)) return null;
    const devices = mapEntries(counters, (device, seconds) => {
      const count = integer(seconds, 0, MAX_DEVICE_SECONDS);
      return deviceKey(device) && count > 0 ? [device, count] : null;
    });
    return Object.keys(devices).length ? [date, devices] : null;
  });
  const favoriteDeletedAt = mapEntries(sync.favoriteDeletedAt, (rawWord, value) => {
    const word = normalizeWord(rawWord);
    const stamp = timestamp(value);
    return word && stamp ? [word, stamp] : null;
  });
  const storyPositionUpdatedAt = mapEntries(sync.storyPositionUpdatedAt, (rawId, value) => {
    const id = storyKey(rawId);
    const stamp = timestamp(value);
    return id && stamp ? [id, stamp] : null;
  });
  const settingsUpdatedAt = isRecord(sync.settingsUpdatedAt) ? sync.settingsUpdatedAt : {};
  return {
    secondsByDevice,
    favoriteDeletedAt,
    storyPositionUpdatedAt,
    settingsUpdatedAt: { goal: timestamp(settingsUpdatedAt.goal), font: timestamp(settingsUpdatedAt.font) },
    lastStoryUpdatedAt: timestamp(sync.lastStoryUpdatedAt),
    resetAt: timestamp(sync.resetAt),
  };
}

function sumSeconds(devices) {
  return Object.values(devices ?? {}).reduce((sum, seconds) => sum + seconds, 0);
}

function normalizeState(value, now) {
  if (!isRecord(value) || value.version !== STATE_VERSION) {
    throw new TypeError(`Expected a version ${STATE_VERSION} study snapshot.`);
  }
  for (const key of ['stories', 'favorites', 'secondsByDate', 'studyWordsByDate', 'settings', 'sync']) {
    if (Object.hasOwn(value, key) && !isRecord(value[key])) throw new TypeError(`Invalid snapshot field: ${key}.`);
  }
  if (Object.hasOwn(value, 'reviewLog') && !Array.isArray(value.reviewLog)) throw new TypeError('Invalid snapshot review history.');

  const sync = normalizeSync(value.sync ?? {});
  const stories = mapEntries(value.stories, (rawId, story) => {
    const id = storyKey(rawId);
    return id && isRecord(story) ? [id, normalizeStory(story)] : null;
  });
  const favorites = mapEntries(value.favorites, (rawWord, item) => {
    const word = normalizeWord(rawWord);
    const favorite = word && isRecord(item) ? normalizeFavorite(word, item) : null;
    return favorite && favorite.updatedAt > (sync.favoriteDeletedAt[word] ?? '') ? [word, favorite] : null;
  });
  const secondsByDate = mapEntries(value.secondsByDate, (date, seconds) => {
    const count = integer(seconds, 0, Number.MAX_SAFE_INTEGER);
    return dateKey(date) && count > 0 ? [date, count] : null;
  });
  for (const [date, devices] of entries(sync.secondsByDevice)) {
    secondsByDate[date] = Math.max(secondsByDate[date] ?? 0, sumSeconds(devices));
  }
  const studyWordsByDate = mapEntries(value.studyWordsByDate, (date, words) => {
    const list = wordSet(words);
    return dateKey(date) && list.length ? [date, list] : null;
  });
  return {
    version: STATE_VERSION,
    stories,
    favorites,
    secondsByDate,
    studyWordsByDate,
    lastStory: storyKey(value.lastStory) || null,
    reviewLog: normalizeReviewLog(value.reviewLog, now),
    settings: normalizeSettings(value.settings ?? {}),
    sync,
  };
}

function watchState(state, device, snapshot = state) {
  contexts.set(state, {
    device,
    lastStory: snapshot.lastStory,
    settings: { ...snapshot.settings },
    positions: mapEntries(snapshot.stories, (id, story) => [id, position(story)]),
  });
  return state;
}

export function createState() {
  return watchState(normalizeState({ version: STATE_VERSION }, new Date()));
}

export function ensureStory(state, storyId) {
  const id = storyKey(storyId);
  if (!id) throw new TypeError('Expected a story ID.');
  if (!Object.hasOwn(state.stories, id)) {
    Object.defineProperty(state.stories, id, { value: normalizeStory({}), enumerable: true, writable: true, configurable: true });
  }
  return state.stories[id];
}

export function recordStudy(state, word, now = new Date()) {
  const lemma = normalizeWord(word);
  if (!lemma) return false;
  const date = localDate(now);
  const words = state.studyWordsByDate[date] ??= [];
  if (words.includes(lemma)) return false;
  words.push(lemma);
  return true;
}

function newDevice() {
  return globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function storageDevice(storage) {
  if (storage) {
    try {
      const stored = deviceKey(storage.getItem(DEVICE_KEY));
      if (stored) return stored;
      const created = newDevice();
      storage.setItem(DEVICE_KEY, created);
      return created;
    } catch {
      // A blocked storage backend can still use an in-memory counter.
    }
  }
  return sessionDevice ??= newDevice();
}

export function addStudySeconds(state, seconds, now = new Date()) {
  const count = integer(seconds, 0, MAX_DEVICE_SECONDS);
  if (!count) return 0;
  const date = localDate(now);
  const device = contexts.get(state)?.device ?? storageDevice();
  const devices = state.sync.secondsByDevice[date] ??= dictionary();
  const previous = devices[device] ?? 0;
  const next = Math.min(MAX_DEVICE_SECONDS, previous + count);
  devices[device] = next;
  const added = next - previous;
  state.secondsByDate[date] = (state.secondsByDate[date] ?? 0) + added;
  return added;
}

export function setFavorite(state, item, now = new Date()) {
  const word = normalizeWord(item?.word);
  if (!word) return null;
  const favorite = state.favorites[word];
  if (favorite) return favorite;
  const updatedAt = nextTimestamp(now, state.sync.favoriteDeletedAt[word]);
  const created = normalizeFavorite(word, { ...item, status: 'unmarked', updatedAt });
  state.favorites[word] = created;
  return created;
}

export function removeFavorite(state, word, now = new Date()) {
  const lemma = normalizeWord(word);
  if (!lemma || !Object.hasOwn(state.favorites, lemma)) return false;
  state.sync.favoriteDeletedAt[lemma] = nextTimestamp(now, state.favorites[lemma].updatedAt);
  delete state.favorites[lemma];
  return true;
}

export function reviewFavorite(state, word, status, now = new Date()) {
  const lemma = normalizeWord(word);
  const favorite = state.favorites[lemma];
  if (!favorite || !STATUSES.has(status)) return null;
  const updatedAt = nextTimestamp(now, favorite.updatedAt);
  const repetitions = status === 'mastered'
    ? Math.min(MASTERY_INTERVALS.length, favorite.repetitions + 1)
    : status === 'learning' ? favorite.repetitions : 0;
  const due = status === 'unmarked' ? null : localDateAfter(now, MASTERY_INTERVALS[Math.max(0, repetitions - 1)]);
  Object.assign(favorite, { status, repetitions, due, updatedAt });
  if (status !== 'unmarked') {
    recordStudy(state, lemma, now);
    const { storyId } = favorite;
    const review = { word: lemma, storyId, status, repetitions, date: localDate(now), due, updatedAt };
    const cutoff = localDateAfter(now, -364);
    state.reviewLog = [review, ...state.reviewLog.filter(entry => entry.date >= cutoff)];
  }
  return favorite;
}

function progressPercent(fraction) {
  return fraction >= 1 ? 100 : Math.min(99, Math.round(fraction * 100));
}

export function progressSteps(story, targets) {
  const source = story ?? {};
  const targetWords = Array.isArray(targets)
    ? new Set(wordSet(targets.map(target => typeof target === 'string' ? target : target?.word ?? target?.lemma)))
    : null;
  const count = targetWords?.size ?? integer(targets, 0, Number.MAX_SAFE_INTEGER);
  const progress = values => {
    if (!count) return 0;
    const words = wordSet(values);
    const completed = targetWords ? words.filter(word => targetWords.has(word)).length : words.length;
    return progressPercent(completed / count);
  };
  return {
    read: progressPercent(bounded(source.read, 0, 1)),
    zh: progress(source.zhRevealed),
    en: progress(source.enRevealed),
    list: source.listDone === true ? 100 : 0,
    spelling: progress(source.spelled),
  };
}

export function totalProgress(story, targets) {
  const values = Object.values(progressSteps(story, targets));
  return progressPercent(values.reduce((sum, value) => sum + value, 0) / (values.length * 100));
}

function randomIndex(random, size) {
  return Math.min(size - 1, Math.floor(bounded(random(), 0, 1) * size));
}

export function quickReviewBatch(state, _now = new Date(), random = Math.random) {
  const favorites = Object.values(state.favorites);
  const cap = Math.min(favorites.length, 10 + randomIndex(random, 11));
  for (let index = 0; index < cap; index++) {
    const swap = index + randomIndex(random, favorites.length - index);
    [favorites[index], favorites[swap]] = [favorites[swap], favorites[index]];
  }
  return favorites.slice(0, cap);
}

export function priorityReviewBatch(state, now = new Date(), random = Math.random) {
  const today = localDate(now);
  const favorites = Object.values(state.favorites);
  const priorityScore = favorite => Number(!PRIORITY_STATUSES.has(favorite.status));
  const dueScore = favorite => favorite.due ? Number(favorite.due > today) * 2 : 1;
  favorites.sort((left, right) => priorityScore(left) - priorityScore(right)
    || dueScore(left) - dueScore(right)
    || compare(left.due ?? '', right.due ?? '')
    || compare(left.word, right.word));
  return favorites.length <= 15 ? favorites : favorites.slice(0, 8 + randomIndex(random, 11));
}

function sortedJson(value) {
  return JSON.stringify(value, (_, item) => isRecord(item)
    ? Object.fromEntries(Object.keys(item).sort(compare).map(key => [key, item[key]]))
    : item);
}

function assertSnapshotSize(value) {
  if (value.length > MAX_SNAPSHOT_BYTES || new TextEncoder().encode(value).length > MAX_SNAPSHOT_BYTES) {
    throw new RangeError(`The study snapshot exceeds ${MAX_SNAPSHOT_BYTES / (1024 * 1024)} MiB.`);
  }
}

export function importState(snapshot, now = new Date()) {
  let value;
  try {
    value = typeof snapshot === 'string' ? snapshot : JSON.stringify(snapshot);
  } catch {
    throw new TypeError('The study snapshot must contain JSON data.');
  }
  if (typeof value !== 'string') throw new TypeError('The study snapshot must contain JSON data.');
  assertSnapshotSize(value);
  try {
    value = JSON.parse(value);
  } catch {
    throw new TypeError('The study snapshot contains invalid JSON.');
  }
  return watchState(normalizeState(value, now));
}

export function serializeState(state, now = new Date()) {
  const value = sortedJson(normalizeState(state, now));
  assertSnapshotSize(value);
  return value;
}

export function storageKey(email = null) {
  if (email !== null && typeof email !== 'string') throw new TypeError('Expected an account email.');
  const normalized = email?.trim().normalize('NFC').toLowerCase();
  return `${STORAGE_PREFIX}${normalized ? `account:${encodeURIComponent(normalized)}` : 'guest'}`;
}

function availableStorage(storage) {
  if (storage !== undefined) return storage;
  try {
    return globalThis.localStorage;
  } catch {
    return null;
  }
}

export function loadState(email = null, storage, now = new Date()) {
  const key = storageKey(email);
  const backend = availableStorage(storage);
  const device = storageDevice(backend);
  try {
    const stored = backend?.getItem(key);
    if (stored) return watchState(importState(stored, now), device);
  } catch {
    // A malformed snapshot does not prevent the reader from opening.
  }
  return watchState(createState(), device);
}

function stampChanges(state, previous, now) {
  if (previous.lastStory !== state.lastStory) {
    state.sync.lastStoryUpdatedAt = nextTimestamp(now, state.sync.lastStoryUpdatedAt);
  }
  for (const key of SETTINGS_KEYS) {
    if (previous.settings[key] !== state.settings[key]) {
      state.sync.settingsUpdatedAt[key] = nextTimestamp(now, state.sync.settingsUpdatedAt[key]);
    }
  }
  for (const [id, story] of entries(state.stories)) {
    const prior = previous.positions[id] ?? normalizeStory({});
    if (POSITION_KEYS.some(key => story[key] !== prior[key])) {
      state.sync.storyPositionUpdatedAt[id] = nextTimestamp(now, state.sync.storyPositionUpdatedAt[id]);
    }
  }
}

export function saveState(state, email = null, storage, now = new Date()) {
  const key = storageKey(email);
  const backend = availableStorage(storage);
  const previous = contexts.get(state);
  const normalized = normalizeState(state, now);
  if (previous) stampChanges(normalized, previous, now);
  state.sync = normalized.sync;
  state.reviewLog = normalized.reviewLog;
  watchState(state, previous?.device ?? storageDevice(backend), normalized);
  try {
    if (!backend) return false;
    const value = sortedJson(normalized);
    assertSnapshotSize(value);
    backend.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

const keysOf = (left, right) => new Set([...Object.keys(left), ...Object.keys(right)]);
const mostRecent = (left, right) => compare(left ?? '', right ?? '') >= 0 ? left : right;

function pickLatest(left, right, leftTime, rightTime, defaultValue) {
  const order = compare(leftTime ?? '', rightTime ?? '');
  if (order) return order > 0 ? left : right;
  if (left === defaultValue) return right;
  if (right === defaultValue) return left;
  return compare(sortedJson(left), sortedJson(right)) >= 0 ? left : right;
}

export function replaceState(current, replacement, now = new Date()) {
  const state = normalizeState(replacement, now);
  state.sync.resetAt = nextTimestamp(now, mostRecent(current?.sync?.resetAt, state.sync.resetAt));
  return watchState(state, contexts.get(current)?.device);
}

export function resetState(current, now = new Date()) {
  return replaceState(current, { version: STATE_VERSION }, now);
}

export function mergeStates(local, remote, now = new Date()) {
  const left = normalizeState(local, now);
  const right = normalizeState(remote, now);
  const device = contexts.get(local)?.device;
  const order = compare(left.sync.resetAt ?? '', right.sync.resetAt ?? '');
  if (order) return watchState(order > 0 ? left : right, device);

  const merged = normalizeState({ version: STATE_VERSION }, now);
  merged.sync.resetAt = left.sync.resetAt;

  for (const id of keysOf(left.stories, right.stories)) {
    const a = left.stories[id] ?? normalizeStory({});
    const b = right.stories[id] ?? normalizeStory({});
    const aPositionAt = left.sync.storyPositionUpdatedAt[id];
    const bPositionAt = right.sync.storyPositionUpdatedAt[id];
    const stamp = mostRecent(aPositionAt, bPositionAt);
    if (stamp) merged.sync.storyPositionUpdatedAt[id] = stamp;
    const activePosition = left.stories[id] && right.stories[id]
      ? pickLatest(position(a), position(b), aPositionAt, bPositionAt)
      : position(left.stories[id] ?? right.stories[id]);
    merged.stories[id] = {
      read: Math.max(a.read, b.read),
      zhRevealed: wordSet([...a.zhRevealed, ...b.zhRevealed]),
      enRevealed: wordSet([...a.enRevealed, ...b.enRevealed]),
      listDone: a.listDone || b.listDone,
      spelled: wordSet([...a.spelled, ...b.spelled]),
      ...activePosition,
    };
  }
  for (const word of keysOf(left.sync.favoriteDeletedAt, right.sync.favoriteDeletedAt)) {
    merged.sync.favoriteDeletedAt[word] = mostRecent(left.sync.favoriteDeletedAt[word], right.sync.favoriteDeletedAt[word]);
  }
  for (const word of keysOf(left.favorites, right.favorites)) {
    const a = left.favorites[word];
    const b = right.favorites[word];
    const favorite = pickLatest(a, b, a?.updatedAt, b?.updatedAt, undefined);
    if (favorite.updatedAt > (merged.sync.favoriteDeletedAt[word] ?? '')) merged.favorites[word] = favorite;
  }
  for (const date of keysOf(left.secondsByDate, right.secondsByDate)) {
    const a = left.sync.secondsByDevice[date] ?? dictionary();
    const b = right.sync.secondsByDevice[date] ?? dictionary();
    const devices = dictionary();
    for (const device of keysOf(a, b)) devices[device] = Math.max(a[device] ?? 0, b[device] ?? 0);
    if (Object.keys(devices).length) merged.sync.secondsByDevice[date] = devices;
    // Old snapshots have only a daily total, so keep their shared contribution once.
    const legacy = Math.max((left.secondsByDate[date] ?? 0) - sumSeconds(a), (right.secondsByDate[date] ?? 0) - sumSeconds(b));
    merged.secondsByDate[date] = legacy + sumSeconds(devices);
  }
  for (const date of keysOf(left.studyWordsByDate, right.studyWordsByDate)) {
    merged.studyWordsByDate[date] = wordSet([...(left.studyWordsByDate[date] ?? []), ...(right.studyWordsByDate[date] ?? [])]);
  }
  for (const key of SETTINGS_KEYS) {
    const aTime = left.sync.settingsUpdatedAt[key];
    const bTime = right.sync.settingsUpdatedAt[key];
    merged.settings[key] = pickLatest(left.settings[key], right.settings[key], aTime, bTime, merged.settings[key]);
    merged.sync.settingsUpdatedAt[key] = mostRecent(aTime, bTime);
  }
  merged.lastStory = pickLatest(left.lastStory, right.lastStory, left.sync.lastStoryUpdatedAt, right.sync.lastStoryUpdatedAt, null);
  merged.sync.lastStoryUpdatedAt = mostRecent(left.sync.lastStoryUpdatedAt, right.sync.lastStoryUpdatedAt);
  merged.reviewLog = normalizeReviewLog([...left.reviewLog, ...right.reviewLog], now);
  return watchState(merged, device);
}
