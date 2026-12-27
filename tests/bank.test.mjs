import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const objective = JSON.parse(await readFile(new URL("../data/objective-bank.json", import.meta.url), "utf8"));
const classify = JSON.parse(await readFile(new URL("../data/classify-bank.json", import.meta.url), "utf8"));
const cards = JSON.parse(await readFile(new URL("../data/proof-cards.json", import.meta.url), "utf8"));

test("题库稳定 ID 与分布", () => {
  assert.equal(objective.questions.length, 107);
  assert.equal(new Set(objective.questions.map((item) => item.id)).size, 107);
  assert.ok(objective.questions.some((item) => item.id === "zq26-q2-20" && item.pdfPage === 50));
  assert.deepEqual(objective.questions.filter((item) => item.figure).length, 16);
  for (const item of objective.questions) {
    assert.doesNotMatch(item.stem, /[\u4e00-\u9fff]/, `${item.id} stem contains CJK`);
    for (const option of item.options) {
      assert.doesNotMatch(option.text, /[\u4e00-\u9fff]/, `${item.id} option ${option.key} contains CJK`);
    }
  }
});

test("分类库与证明卡结构", () => {
  assert.equal(classify.languages.length, 40);
  assert.equal(Object.keys(classify.closureMatrix).length, 12);
  assert.equal(cards.cards.length, 18);
  for (const card of cards.cards) {
    assert.equal(typeof card.englishSkeleton, "string");
    assert.ok(card.englishSkeleton.trim());
    assert.ok(Array.isArray(card.keyPoints) && card.keyPoints.length > 0);
    if (card.kind === "reduction") {
      assert.deepEqual(Object.keys(card.fiveElements).sort(), [
        "baselineAndDirection",
        "construction",
        "equivalence",
        "malformedInput",
        "verdict",
      ]);
    }
  }
});

test("超纲文本与隐私路径断言", () => {
  const publicText = JSON.stringify({ objective, classify, cards });
  assert.doesNotMatch(publicText, /WSAT|BPP|OR, NOT|m2\^n|f,g in P/i);
  const backslash = String.fromCharCode(92);
  const slash = String.fromCharCode(47);
  const driveRoots = ["Users", "home", "desk", "Windows", "Program Files"];
  assert.equal(driveRoots.some((root) => [..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"].some((letter) => publicText.includes(`${letter}:${backslash}${root}${backslash}`))), false);
  assert.equal([`${slash}Users${slash}`, `${slash}home${slash}`].some((marker) => publicText.includes(marker)), false);
  assert.doesNotMatch(publicText, /\b\d{9,12}\b/);
  assert.doesNotMatch(publicText, /\b(?:github_pat_[A-Za-z0-9_]{10,}|ghp_[A-Za-z0-9]{10,}|gho_[A-Za-z0-9]{10,})\b/);
});
