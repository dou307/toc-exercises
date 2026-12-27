const CHAPTERS = ["Ch1", "Ch2", "Ch3", "Ch4", "Ch5"];
const DEFAULT_EXAM_QUOTA = { Ch1: 1, Ch2: 6, Ch3: 5, Ch4: 3, Ch5: 5 };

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
