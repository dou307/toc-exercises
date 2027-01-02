const CHAPTERS = ["Ch1", "Ch2", "Ch3", "Ch4", "Ch5"];
const DEFAULT_EXAM_QUOTA = { Ch1: 1, Ch2: 6, Ch3: 5, Ch4: 3, Ch5: 5 };
const CLOSURE_CATEGORIES = ["Regular", "CFL", "Recursive", "RE"];
const EARLY_EXAM_PREFIX = /^exam(?:1\d|20)-/i;
const ROUTE_DEFAULTS = {
  home: { allowed: [], defaultSub: null },
  bank: { allowed: ["core", "all"], defaultSub: "core" },
  classify: { allowed: ["languages", "closure"], defaultSub: "languages" },
  cards: { allowed: [], defaultSub: null },
  exam: { allowed: [], defaultSub: null },
  wrong: { allowed: ["objective", "classify", "cards", "favorites"], defaultSub: "objective" },
};

export function resolveRoute(hash) {
  const [rawPath] = String(hash ?? "").split("?");
  const segments = rawPath
    .replace(/^#\/?/, "")
    .replace(/\/+$/, "")
    .split("/")
    .filter(Boolean);
  if (segments.length === 0) return { page: "home", sub: null };
  if (segments.length > 2) return { page: "home", sub: null };
  const [page, sub = null] = segments;
  const spec = ROUTE_DEFAULTS[page];
  if (!spec) return { page: "home", sub: null };
  if (sub === null) return { page, sub: spec.defaultSub };
  if (spec.allowed.includes(sub)) return { page, sub };
  return { page: "home", sub: null };
}

export function parseRouteQuery(hash) {
  const raw = String(hash ?? "");
  const qIndex = raw.indexOf("?");
  if (qIndex < 0) return {};
  return Object.fromEntries(new URLSearchParams(raw.slice(qIndex + 1)).entries());
}

export function buildRouteHash(page, sub = null, params = {}) {
  const base = sub ? `#/${page}/${sub}` : `#/${page}`;
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params || {})) {
    if (v !== undefined && v !== null && v !== "" && v !== "all") {
      qs.set(k, String(v));
    }
  }
  const s = qs.toString();
  return s ? `${base}?${s}` : base;
}

export function isCoreObjectiveQuestion(item) {
  const id = String(item?.id ?? "").trim();
  if (!id) return false;
  return !EARLY_EXAM_PREFIX.test(id);
}

export function computeTierProgress(data, currentState = {}) {
  const objectiveList = Array.isArray(data?.objective?.questions) ? data.objective.questions : [];
  const languageList = Array.isArray(data?.classify?.languages) ? data.classify.languages : [];
  const cardList = Array.isArray(data?.cards?.cards) ? data.cards.cards : [];
  const closureMatrix = data?.classify?.closureMatrix && typeof data.classify.closureMatrix === "object"
    ? data.classify.closureMatrix
    : {};

  const answers = currentState?.answers || {};
  const classifyAnswers = currentState?.classifyAnswers || {};
  const assessments = currentState?.assessments || {};
  const closureStats = currentState?.closureStats || {};
  const examStats = currentState?.examStats || {};

  const objMastered = objectiveList.filter((q) => answers[q.id]?.correct === true).length;
  const objAnswered = objectiveList.filter((q) => Object.hasOwn(answers, q.id)).length;
  const coreList = objectiveList.filter((q) => isCoreObjectiveQuestion(q));
  const coreMastered = coreList.filter((q) => answers[q.id]?.correct === true).length;

  const clsMastered = languageList.filter((lang) => classifyAnswers[lang.id]?.correct === true).length;
  const clsAnswered = languageList.filter((lang) => Object.hasOwn(classifyAnswers, lang.id)).length;

  const cardMastered = cardList.filter((card) => assessments[card.id] === "mastered").length;
  const cardWeak = cardList.filter((card) => assessments[card.id] === "fuzzy" || assessments[card.id] === "retry").length;

  const tier1Total = objectiveList.length + languageList.length + cardList.length;
  const tier1Mastered = objMastered + clsMastered + cardMastered;

  const validClosureKeys = Object.keys(closureMatrix).flatMap((op) => CLOSURE_CATEGORIES.map((cat) => `${op}||${cat}`));
  const closureTotal = validClosureKeys.length;
  let closureMastered = 0;
  let closurePracticed = 0;
  let closureCorrectHits = 0;
  let closureTotalHits = 0;
  for (const key of validClosureKeys) {
    const entry = closureStats[key];
    if (!entry || !(entry.total > 0)) continue;
    closurePracticed += 1;
    if (entry.lastCorrect === true) closureMastered += 1;
    closureCorrectHits += Number(entry.correct) || 0;
    closureTotalHits += Number(entry.total) || 0;
  }
  const closurePct = closureTotal ? Math.round((closureMastered / closureTotal) * 100) : 0;

  const examTarget = 20;
  const attempts = Math.max(0, Number(examStats.attempts) || 0);
  const bestScore = Math.min(examTarget, Math.max(0, Number(examStats.bestScore) || 0));
  const lastScore = examStats.lastScore === null || examStats.lastScore === undefined ? null : Number(examStats.lastScore);
  const lastTotal = Math.max(1, Number(examStats.lastTotal) || examTarget);
  const examPct = Math.round((bestScore / examTarget) * 100);

  return {
    objective: {
      total: objectiveList.length,
      mastered: objMastered,
      answered: objAnswered,
      pct: objectiveList.length ? Math.round((objMastered / objectiveList.length) * 100) : 0,
      coreTotal: coreList.length,
      coreMastered,
      corePct: coreList.length ? Math.round((coreMastered / coreList.length) * 100) : 0,
    },
    classify: {
      total: languageList.length,
      mastered: clsMastered,
      answered: clsAnswered,
      pct: languageList.length ? Math.round((clsMastered / languageList.length) * 100) : 0,
    },
    cards: {
      total: cardList.length,
      mastered: cardMastered,
      weak: cardWeak,
      pct: cardList.length ? Math.round((cardMastered / cardList.length) * 100) : 0,
    },
    tier1: {
      mastered: tier1Mastered,
      total: tier1Total,
      pct: tier1Total ? Math.round((tier1Mastered / tier1Total) * 100) : 0,
    },
    closure: {
      total: closureTotal,
      mastered: closureMastered,
      practiced: closurePracticed,
      pct: closurePct,
      accuracyPct: closureTotalHits ? Math.round((closureCorrectHits / closureTotalHits) * 100) : null,
      totalHits: closureTotalHits,
    },
    exam: {
      target: examTarget,
      attempts,
      bestScore,
      lastScore,
      lastTotal,
      pct: examPct,
    },
    tier2: {
      pct: Math.round((closurePct + examPct) / 2),
    },
  };
}

export function normalizeAnswer(item, value) {
  if (item.type === "fill") return String(value ?? "").trim();
  if (item.type === "multi") return [...(Array.isArray(value) ? value : [])].map(String).sort();
  return String(value ?? "");
}

export function isAnswerCorrect(item, value) {
  const actual = normalizeAnswer(item, value);
  const expected = normalizeAnswer(item, item.answer);
  if (item.type === "multi") return JSON.stringify(actual) === JSON.stringify(expected);
  if (item.type === "fill") return actual.toLowerCase() === expected.toLowerCase();
  return actual === expected;
}

export function scoreExam(items, answers) {
  return items.reduce((score, item) => score + (isAnswerCorrect(item, answers?.[item.id]) ? 1 : 0), 0);
}

function shuffle(items, rng) {
  const result = [...items];
  for (let index = result.length - 1; index > 0; index -= 1) {
    const random = Number(rng());
    const safeRandom = Number.isFinite(random) ? Math.min(0.999999999, Math.max(0, random)) : 0;
    const swapIndex = Math.floor(safeRandom * (index + 1));
    [result[index], result[swapIndex]] = [result[swapIndex], result[index]];
  }
  return result;
}

function allocateProportionally(questions, count) {
  const pools = Object.fromEntries(CHAPTERS.map((chapter) => [
    chapter,
    questions.filter((question) => question.chapter === chapter),
  ]));
  const total = questions.length || 1;
  const allocations = Object.fromEntries(CHAPTERS.map((chapter) => {
    const raw = count * pools[chapter].length / total;
    return [chapter, { value: Math.floor(raw), remainder: raw - Math.floor(raw) }];
  }));
  let remaining = count - Object.values(allocations).reduce((sum, item) => sum + item.value, 0);
  for (const chapter of [...CHAPTERS].sort((left, right) => allocations[right].remainder - allocations[left].remainder)) {
    if (remaining <= 0) break;
    allocations[chapter].value += 1;
    remaining -= 1;
  }
  for (const chapter of CHAPTERS) {
    allocations[chapter].value = Math.min(allocations[chapter].value, pools[chapter].length);
  }
  return { pools, allocations };
}

export function pickExamQuestions(questions, count = 20, rng = Math.random) {
  const source = Array.isArray(questions) ? questions : [];
  const target = Math.min(Math.max(0, Number(count) || 0), source.length);
  if (!target) return [];

  const { pools, allocations } = target === 20
    ? {
      pools: Object.fromEntries(CHAPTERS.map((chapter) => [
        chapter,
        source.filter((question) => question.chapter === chapter),
      ])),
      allocations: Object.fromEntries(CHAPTERS.map((chapter) => [
        chapter,
        { value: Math.min(DEFAULT_EXAM_QUOTA[chapter], source.filter((question) => question.chapter === chapter).length) },
      ])),
    }
    : allocateProportionally(source, target);

  const picked = [];
  const pickedIds = new Set();
  for (const chapter of CHAPTERS) {
    for (const question of shuffle(pools[chapter], rng).slice(0, allocations[chapter].value)) {
      if (!pickedIds.has(question.id)) {
        picked.push(question);
        pickedIds.add(question.id);
      }
    }
  }
  if (picked.length < target) {
    const selected = new Set(picked.map((question) => question.id));
    for (const question of shuffle(source.filter((item) => !selected.has(item.id)), rng)) {
      picked.push(question);
      selected.add(question.id);
      if (picked.length >= target) break;
    }
  }
  return shuffle(picked, rng);
}

export function computeExamSummary(items, answers) {
  const byChapter = Object.fromEntries(CHAPTERS.map((chapter) => [chapter, { correct: 0, total: 0 }]));
  for (const item of items || []) {
    const chapter = CHAPTERS.includes(item.chapter) ? item.chapter : null;
    if (!chapter) continue;
    byChapter[chapter].total += 1;
    if (isAnswerCorrect(item, answers?.[item.id])) byChapter[chapter].correct += 1;
  }
  const total = (items || []).length;
  const score = Object.values(byChapter).reduce((sum, entry) => sum + entry.correct, 0);
  return {
    score,
    total,
    pct: total ? score / total * 100 : 0,
    byChapter,
  };
}
