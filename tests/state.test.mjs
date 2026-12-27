import test from "node:test";
import assert from "node:assert/strict";
import { computeExamSummary, isAnswerCorrect, pickExamQuestions, scoreExam } from "../app/js/engine.js";
import { formatRichText } from "../app/js/math.js";
import { makeItem } from "./test_support.js";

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
