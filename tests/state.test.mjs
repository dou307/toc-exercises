import test from "node:test";
import assert from "node:assert/strict";
import {
  buildRouteHash,
  computeExamSummary,
  computeTierProgress,
  isAnswerCorrect,
  isCoreObjectiveQuestion,
  parseRouteQuery,
  pickExamQuestions,
  resolveRoute,
  scoreExam,
} from "../app/js/engine.js";
import { formatRichText } from "../app/js/math.js";
import {
  autoStarCard,
  autoStarClassify,
  autoStarQuestion,
  getAutoStarWrong,
  getState,
  importState,
  isCardStarred,
  isClassifyStarred,
  isStarred,
  markClassifyWrong,
  markWrong,
  recordClosureResult,
  recordExamResult,
  resetState,
  setAnswer,
  setAutoStarWrong,
  setClassifyAnswer,
  starCard,
  starClassify,
  starQuestion,
  setSelfAssessment,
  toggleCardStar,
  toggleClassifyStar,
  toggleStar,
} from "../app/js/state.js";
import { makeItem } from "./test_support.js";

class MemoryStorage {
  #values = new Map();

  getItem(key) {
    return this.#values.has(key) ? this.#values.get(key) : null;
  }

  setItem(key, value) {
    this.#values.set(String(key), String(value));
  }

  removeItem(key) {
    this.#values.delete(String(key));
  }
}

globalThis.localStorage = new MemoryStorage();

test.after(() => {
  delete globalThis.localStorage;
});

test.beforeEach(() => {
  resetState();
});

test("判断题与单选判分", () => {
  assert.equal(isAnswerCorrect(makeItem("tf", "T"), "T"), true);
  assert.equal(isAnswerCorrect(makeItem("single", "B"), "A"), false);
});

test("多选顺序无关", () => {
  assert.equal(isAnswerCorrect(makeItem("multi", ["A", "C"]), ["C", "A"]), true);
  assert.equal(isAnswerCorrect(makeItem("multi", ["A", "C"]), ["A"]), false);
});

test("填空空白容错与右线性文法文本填空", () => {
  assert.equal(isAnswerCorrect(makeItem("fill", "3"), " 3 "), true);
  assert.equal(isAnswerCorrect(makeItem("fill", "3"), "4"), false);
  assert.equal(isAnswerCorrect(makeItem("fill", "abS"), " abS "), true);
  assert.equal(isAnswerCorrect(makeItem("fill", "aT"), "aT"), true);
  assert.equal(isAnswerCorrect(makeItem("fill", "abS"), "aSb"), false);
});

test("模考计分", () => {
  const items = [makeItem("tf", "T"), makeItem("single", "B"), makeItem("fill", "3")];
  const answers = { "test-tf": "T", "test-single": "B", "test-fill": " 3 " };
  assert.equal(scoreExam(items, answers), 3);
});

test("模考分层抽题保持配额、唯一性与输入不变", async () => {
  const objective = JSON.parse(await import("node:fs/promises").then(({ readFile }) => readFile(new URL("../data/objective-bank.json", import.meta.url), "utf8")));
  const originalIds = objective.questions.map((item) => item.id);
  const rng = () => 0.37;
  const picked = pickExamQuestions(objective.questions, 20, rng);
  assert.equal(picked.length, 20);
  assert.equal(new Set(picked.map((item) => item.id)).size, 20);
  assert.deepEqual(
    Object.fromEntries(["Ch1", "Ch2", "Ch3", "Ch4", "Ch5"].map((chapter) => [
      chapter,
      picked.filter((item) => item.chapter === chapter).length,
    ])),
    { Ch1: 1, Ch2: 6, Ch3: 5, Ch4: 3, Ch5: 5 },
  );
  assert.deepEqual(objective.questions.map((item) => item.id), originalIds);
  assert.deepEqual(
    picked.map((item) => item.id),
    pickExamQuestions(objective.questions, 20, rng).map((item) => item.id),
  );
});

test("模考汇总包含章节分布", () => {
  const items = [
    { ...makeItem("tf", "T"), id: "a", chapter: "Ch1" },
    { ...makeItem("single", "B"), id: "b", chapter: "Ch2" },
    { ...makeItem("fill", "3"), id: "c", chapter: "Ch2" },
  ];
  const summary = computeExamSummary(items, { a: "T", b: "A", c: "3" });
  assert.equal(summary.score, 2);
  assert.equal(summary.total, 3);
  assert.ok(Math.abs(summary.pct - 200 / 3) < 1e-12);
  assert.deepEqual(summary.byChapter.Ch1, { correct: 1, total: 1 });
  assert.deepEqual(summary.byChapter.Ch2, { correct: 1, total: 2 });
});

test("富文本格式化转义普通文本并保留公式符号", () => {
  const output = formatRichText("<script>alert(1)</script> **bold** `code`\n$a*b_c$");
  assert.match(output, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.match(output, /<strong>bold<\/strong>/);
  assert.match(output, /<code>code<\/code>/);
  assert.match(output, /<br>/);
  assert.match(output, /math-inline/);
  assert.match(output, /a\*b_c/);
});

test("收藏 API 支持客观题、分类题与证明卡的切换和固定收藏", () => {
  assert.equal(isStarred("q-1"), false);
  starQuestion("q-1");
  assert.equal(isStarred("q-1"), true);
  toggleStar("q-1");
  assert.equal(isStarred("q-1"), false);
  toggleStar("q-1");
  assert.equal(isStarred("q-1"), true);

  starClassify("lang-1");
  assert.equal(isClassifyStarred("lang-1"), true);
  toggleClassifyStar("lang-1");
  assert.equal(isClassifyStarred("lang-1"), false);

  starCard("card-1");
  assert.equal(isCardStarred("card-1"), true);
  toggleCardStar("card-1");
  assert.equal(isCardStarred("card-1"), false);
});

test("错题自动收藏默认开启，并覆盖客观、分类与证明卡的触发路径，且尊重手动取消", () => {
  assert.equal(getAutoStarWrong(), true);
  markWrong("q-wrong");
  autoStarQuestion("q-wrong");
  markClassifyWrong("lang-wrong");
  autoStarClassify("lang-wrong");
  setSelfAssessment("card-retry", "retry");
  autoStarCard("card-retry");
  assert.equal(isStarred("q-wrong"), true);
  assert.equal(isClassifyStarred("lang-wrong"), true);
  assert.equal(isCardStarred("card-retry"), true);

  toggleStar("q-wrong");
  toggleClassifyStar("lang-wrong");
  toggleCardStar("card-retry");
  assert.equal(isStarred("q-wrong"), false);
  assert.equal(isClassifyStarred("lang-wrong"), false);
  assert.equal(isCardStarred("card-retry"), false);

  autoStarQuestion("q-wrong");
  autoStarClassify("lang-wrong");
  autoStarCard("card-retry");
  assert.equal(isStarred("q-wrong"), false);
  assert.equal(isClassifyStarred("lang-wrong"), false);
  assert.equal(isCardStarred("card-retry"), false);
  assert.equal(getState().stars["q-wrong"], false);
  assert.equal(getState().classifyStars["lang-wrong"], false);
  assert.equal(getState().cardStars["card-retry"], false);
});

test("关闭自动收藏后错题标记不会新增收藏", () => {
  setAutoStarWrong(false);
  assert.equal(getAutoStarWrong(), false);
  markWrong("q-manual");
  markClassifyWrong("lang-manual");
  autoStarQuestion("q-manual");
  autoStarClassify("lang-manual");
  autoStarCard("card-manual");
  assert.equal(isStarred("q-manual"), false);
  assert.equal(isClassifyStarred("lang-manual"), false);
  assert.equal(isCardStarred("card-manual"), false);
});

test("旧版 JSON 备份导入后平稳补齐收藏字段与自动收藏偏好", () => {
  importState(JSON.stringify({
    answers: { "q-old": { answer: "A", correct: true } },
    wrong: { "q-wrong": true },
    classifyAnswers: {},
    classifyWrong: {},
    assessments: {},
    closureStats: {},
  }));
  const current = getState();
  assert.deepEqual(current.stars, {});
  assert.deepEqual(current.classifyStars, {});
  assert.deepEqual(current.cardStars, {});
  assert.deepEqual(current.examStats, { attempts: 0, bestScore: 0, lastScore: null, lastTotal: 20, lastAt: null });
  assert.equal(current.prefs.autoStarWrong, true);
  assert.deepEqual(current.answers["q-old"], { answer: "A", correct: true });
});

test("核心真题判定精确区分 21–26 期末与本季小测（114 题）及 17–20 早期卷（24 题）", async () => {
  const { readFile } = await import("node:fs/promises");
  const objective = JSON.parse(await readFile(new URL("../data/objective-bank.json", import.meta.url), "utf8"));
  const core = objective.questions.filter((item) => isCoreObjectiveQuestion(item));
  const early = objective.questions.filter((item) => !isCoreObjectiveQuestion(item));
  assert.equal(core.length, 114);
  assert.equal(early.length, 24);
  assert.ok(early.every((item) => /^exam(?:17|19|20)-/.test(item.id)));
  assert.equal(isCoreObjectiveQuestion({ id: "zq26-l16-01" }), true);
  assert.equal(isCoreObjectiveQuestion({ id: "exam20-01" }), false);
  assert.equal(isCoreObjectiveQuestion(null), false);
});

test("模考成绩统计记录历史最高分与最近一次结果", () => {
  recordExamResult(14, 20);
  recordExamResult(18, 20);
  recordExamResult(15, 20);
  const stats = getState().examStats;
  assert.equal(stats.attempts, 3);
  assert.equal(stats.bestScore, 18);
  assert.equal(stats.lastScore, 15);
  assert.equal(stats.lastTotal, 20);
  assert.equal(typeof stats.lastAt, "number");
});

test("双梯队实时进度汇总准确计算第一、二梯队掌握率与各模块指标", async () => {
  const { readFile } = await import("node:fs/promises");
  const [objective, classify, cards] = await Promise.all([
    readFile(new URL("../data/objective-bank.json", import.meta.url), "utf8").then(JSON.parse),
    readFile(new URL("../data/classify-bank.json", import.meta.url), "utf8").then(JSON.parse),
    readFile(new URL("../data/proof-cards.json", import.meta.url), "utf8").then(JSON.parse),
  ]);
  const data = { objective, classify, cards };

  const empty = computeTierProgress(data, getState());
  assert.equal(empty.objective.total, 138);
  assert.equal(empty.objective.coreTotal, 114);
  assert.equal(empty.tier1.total, 196);
  assert.equal(empty.tier1.mastered, 0);
  assert.equal(empty.closure.total, 48);
  assert.equal(empty.closure.accuracyPct, null);
  assert.equal(empty.tier2.pct, 0);

  const coreId = objective.questions.find((item) => isCoreObjectiveQuestion(item)).id;
  const earlyId = objective.questions.find((item) => !isCoreObjectiveQuestion(item)).id;
  setAnswer(coreId, "A", true);
  setAnswer(earlyId, "T", true);
  setClassifyAnswer(classify.languages[0].id, classify.languages[0].category, true);
  setClassifyAnswer(classify.languages[1].id, "Regular", false);
  setSelfAssessment(cards.cards[0].id, "mastered");
  setSelfAssessment(cards.cards[1].id, "fuzzy");
  const firstOp = Object.keys(classify.closureMatrix)[0];
  recordClosureResult(firstOp, "Regular", true);
  recordClosureResult(firstOp, "CFL", false);
  recordClosureResult("NonExistentOp", "Regular", true);
  recordExamResult(16, 20);

  const progress = computeTierProgress(data, getState());
  assert.equal(progress.objective.mastered, 2);
  assert.equal(progress.objective.coreMastered, 1);
  assert.equal(progress.classify.mastered, 1);
  assert.equal(progress.classify.answered, 2);
  assert.equal(progress.cards.mastered, 1);
  assert.equal(progress.cards.weak, 1);
  assert.equal(progress.tier1.mastered, 4);
  assert.equal(progress.tier1.pct, Math.round((4 / 196) * 100));
  assert.equal(progress.closure.mastered, 1);
  assert.equal(progress.closure.practiced, 2);
  assert.equal(progress.closure.accuracyPct, 50);
  assert.equal(progress.exam.bestScore, 16);
  assert.equal(progress.exam.pct, 80);
  assert.equal(progress.tier2.pct, Math.round((Math.round((1 / 48) * 100) + 80) / 2));
});

test("路由解析正确复位默认子视图并回退未知路径到首页", () => {
  assert.deepEqual(resolveRoute(""), { page: "home", sub: null });
  assert.deepEqual(resolveRoute("#/"), { page: "home", sub: null });
  assert.deepEqual(resolveRoute("#/home"), { page: "home", sub: null });
  assert.deepEqual(resolveRoute("#/bank"), { page: "bank", sub: "core" });
  assert.deepEqual(resolveRoute("#/bank/core"), { page: "bank", sub: "core" });
  assert.deepEqual(resolveRoute("#/bank/all"), { page: "bank", sub: "all" });
  assert.deepEqual(resolveRoute("#/classify"), { page: "classify", sub: "languages" });
  assert.deepEqual(resolveRoute("#/classify/languages"), { page: "classify", sub: "languages" });
  assert.deepEqual(resolveRoute("#/classify/closure"), { page: "classify", sub: "closure" });
  assert.deepEqual(resolveRoute("#/cards"), { page: "cards", sub: null });
  assert.deepEqual(resolveRoute("#/exam"), { page: "exam", sub: null });
  assert.deepEqual(resolveRoute("#/wrong"), { page: "wrong", sub: "objective" });
  assert.deepEqual(resolveRoute("#/wrong/favorites"), { page: "wrong", sub: "favorites" });
  assert.deepEqual(resolveRoute("#/bank/unknown"), { page: "home", sub: null });
  assert.deepEqual(resolveRoute("#/classify/other"), { page: "home", sub: null });
  assert.deepEqual(resolveRoute("#/wrong/other"), { page: "home", sub: null });
  assert.deepEqual(resolveRoute("#/cards/extra"), { page: "home", sub: null });
  assert.deepEqual(resolveRoute("#/bank/core/extra"), { page: "home", sub: null });
  assert.deepEqual(resolveRoute("#/does-not-exist"), { page: "home", sub: null });

  // 深链查询参数兼容
  assert.deepEqual(resolveRoute("#/bank/core?chapter=Ch2"), { page: "bank", sub: "core" });
  assert.deepEqual(resolveRoute("#/bank/all?chapter=Ch5&sourceGroup=26-27%20%E9%A1%BE%E5%AE%9E%20Q2"), { page: "bank", sub: "all" });
  assert.deepEqual(resolveRoute("#/cards?kind=theorem"), { page: "cards", sub: null });
  assert.deepEqual(resolveRoute("#/classify/languages?category=Regular"), { page: "classify", sub: "languages" });
  assert.deepEqual(parseRouteQuery("#/bank/core?chapter=Ch2&type=tf"), { chapter: "Ch2", type: "tf" });
  assert.deepEqual(parseRouteQuery("#/cards?kind=reduction"), { kind: "reduction" });
  assert.deepEqual(parseRouteQuery("#/bank/core"), {});
  assert.equal(buildRouteHash("bank", "core", { chapter: "Ch2", status: "" }), "#/bank/core?chapter=Ch2");
  assert.equal(buildRouteHash("cards", null, { kind: "theorem", assessment: "all" }), "#/cards?kind=theorem");
  assert.equal(buildRouteHash("cards", null, { kind: "all", assessment: "all" }), "#/cards");
});
