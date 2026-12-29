import test from "node:test";
import assert from "node:assert/strict";
import { computeExamSummary, isAnswerCorrect, pickExamQuestions, scoreExam } from "../app/js/engine.js";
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
  resetState,
  setAutoStarWrong,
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

test("填空空白容错", () => {
  assert.equal(isAnswerCorrect(makeItem("fill", "3"), " 3 "), true);
  assert.equal(isAnswerCorrect(makeItem("fill", "3"), "4"), false);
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
  assert.equal(current.prefs.autoStarWrong, true);
  assert.deepEqual(current.answers["q-old"], { answer: "A", correct: true });
});
