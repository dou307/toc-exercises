const KEY = "toc-exercises:v1";
const DEFAULT_STATE = {
  answers: {},
  wrong: {},
  classifyAnswers: {},
  classifyWrong: {},
  assessments: {},
  closureStats: {},
};

function normalizeState(value) {
  const input = value && typeof value === "object" && !Array.isArray(value) ? value : {};
  return {
    ...input,
    ...Object.fromEntries(Object.keys(DEFAULT_STATE).map((key) => [
      key,
      input[key] && typeof input[key] === "object" && !Array.isArray(input[key]) ? input[key] : {},
    ])),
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
