const KEY = "toc-exercises:v1";
export const DEFAULT_STATE = {
  answers: {},
  wrong: {},
  classifyAnswers: {},
  classifyWrong: {},
  assessments: {},
  closureStats: {},
  stars: {},
  classifyStars: {},
  cardStars: {},
  prefs: { autoStarWrong: true },
};

const MAP_KEYS = ["answers", "wrong", "classifyAnswers", "classifyWrong", "assessments", "closureStats", "stars", "classifyStars", "cardStars"];

function normalizeMap(value) {
  return value && typeof value === "object" && !Array.isArray(value) ? value : {};
}

function normalizeState(value) {
  const input = value && typeof value === "object" && !Array.isArray(value) ? value : {};
  return {
    ...input,
    ...Object.fromEntries(MAP_KEYS.map((key) => [
      key,
      normalizeMap(input[key]),
    ])),
    prefs: {
      ...normalizeMap(input.prefs),
      autoStarWrong: input.prefs?.autoStarWrong !== false,
    },
  };
}

function getStorage() {
  try {
    return globalThis.localStorage;
  } catch {
    return null;
  }
}

function readRaw() {
  const store = getStorage();
  if (!store) return {};
  try {
    return JSON.parse(store.getItem(KEY) || "{}");
  } catch {
    return {};
  }
}

function emitChange() {
  if (typeof globalThis.dispatchEvent === "function" && typeof globalThis.CustomEvent === "function") {
    globalThis.dispatchEvent(new CustomEvent("toc-state-changed"));
  }
}

function write(value) {
  const next = normalizeState(value);
  const store = getStorage();
  if (store) store.setItem(KEY, JSON.stringify(next));
  emitChange();
  return next;
}

function update(mutator) {
  const state = normalizeState(readRaw());
  mutator(state);
  return write(state);
}

export function getState() {
  return normalizeState(readRaw());
}

export function setAnswer(id, answer, correct) {
  update((state) => {
    state.answers[id] = { answer, correct: Boolean(correct), at: Date.now() };
  });
}

export function clearAnswer(id) {
  update((state) => { delete state.answers[id]; });
}

export function markWrong(id) {
  update((state) => { state.wrong[id] = true; });
}

export function clearWrong(id) {
  update((state) => { delete state.wrong[id]; });
}

export function setClassifyAnswer(id, answer, correct) {
  update((state) => {
    state.classifyAnswers[id] = { answer, correct: Boolean(correct), at: Date.now() };
  });
}

export function clearClassifyAnswer(id) {
  update((state) => { delete state.classifyAnswers[id]; });
}

export function markClassifyWrong(id) {
  update((state) => { state.classifyWrong[id] = true; });
}

export function clearClassifyWrong(id) {
  update((state) => { delete state.classifyWrong[id]; });
}

function setStar(field, id, starred) {
  const key = String(id ?? "").trim();
  if (!key) return getState();
  return update((state) => {
    state[field][key] = Boolean(starred);
  });
}

function autoStarIn(field, id) {
  const key = String(id ?? "").trim();
  if (!key) return getState();
  return update((state) => {
    if (state.prefs?.autoStarWrong === false) return;
    if (Object.hasOwn(state[field], key)) return;
    state[field][key] = true;
  });
}

function isStarredIn(field, id) {
  const key = String(id ?? "").trim();
  return Boolean(key && getState()[field]?.[key] === true);
}

export function isStarred(id) {
  return isStarredIn("stars", id);
}

export function toggleStar(id) {
  return setStar("stars", id, !isStarred(id));
}

export function starQuestion(id) {
  return setStar("stars", id, true);
}

export function autoStarQuestion(id) {
  return autoStarIn("stars", id);
}

export function isClassifyStarred(id) {
  return isStarredIn("classifyStars", id);
}

export function toggleClassifyStar(id) {
  return setStar("classifyStars", id, !isClassifyStarred(id));
}

export function starClassify(id) {
  return setStar("classifyStars", id, true);
}

export function autoStarClassify(id) {
  return autoStarIn("classifyStars", id);
}

export function isCardStarred(id) {
  return isStarredIn("cardStars", id);
}

export function toggleCardStar(id) {
  return setStar("cardStars", id, !isCardStarred(id));
}

export function starCard(id) {
  return setStar("cardStars", id, true);
}

export function autoStarCard(id) {
  return autoStarIn("cardStars", id);
}

export function getAutoStarWrong() {
  return getState().prefs?.autoStarWrong !== false;
}

export function setAutoStarWrong(enabled) {
  return update((state) => {
    state.prefs.autoStarWrong = Boolean(enabled);
  });
}

export function setSelfAssessment(id, status) {
  update((state) => { state.assessments[id] = status; });
}

export function recordClosureResult(operation, category, correct) {
  update((state) => {
    const key = `${operation}||${category}`;
    const previous = state.closureStats[key] || { correct: 0, total: 0 };
    state.closureStats[key] = {
      correct: previous.correct + (correct ? 1 : 0),
      total: previous.total + 1,
      lastCorrect: Boolean(correct),
      at: Date.now(),
      operation,
      category,
    };
  });
}

export function getMasteredCount() {
  const state = getState();
  const objective = Object.values(state.answers).filter((entry) => entry?.correct).length;
  const classify = Object.values(state.classifyAnswers).filter((entry) => entry?.correct).length;
  const cards = Object.values(state.assessments).filter((status) => status === "mastered").length;
  return objective + classify + cards;
}

export function exportState() {
  return JSON.stringify(getState(), null, 2);
}

export function importState(text) {
  const parsed = JSON.parse(text);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("进度文件格式不正确");
  }
  write(parsed);
}

export function resetState() {
  const store = getStorage();
  if (store) store.removeItem(KEY);
  emitChange();
}
