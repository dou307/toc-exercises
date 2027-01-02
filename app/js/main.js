import { formatRichText, renderMath } from "./math.js";
import {
  autoStarCard,
  autoStarClassify,
  autoStarQuestion,
  clearAnswer,
  clearClassifyWrong,
  clearWrong,
  exportState,
  getAutoStarWrong,
  getMasteredCount,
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
  setSelfAssessment,
  toggleCardStar,
  toggleClassifyStar,
  toggleStar,
} from "./state.js";
import {
  buildRouteHash,
  computeExamSummary,
  computeTierProgress,
  isAnswerCorrect,
  isCoreObjectiveQuestion,
  parseRouteQuery,
  pickExamQuestions,
  resolveRoute,
} from "./engine.js";

const app = document.querySelector("#app");
const DATA = {};
const CHAPTERS = ["Ch1", "Ch2", "Ch3", "Ch4", "Ch5"];
const CLASSIFY_CATEGORIES = [
  "Regular",
  "CFL (非正则)",
  "Recursive (非CFL)",
  "RE (非Recursive)",
  "non-RE",
];
const CLOSURE_CATEGORIES = ["Regular", "CFL", "Recursive", "RE"];
const TYPE_LABELS = { tf: "判断", single: "单选", multi: "多选", fill: "填空" };
const KIND_LABELS = { theorem: "原书必考定理", mechanism: "模拟机制", reduction: "高频归约" };
const EXAM_DURATION_MS = 30 * 60 * 1000;
const NEEDS_REVIEW_CARD_STATUSES = new Set(["retry", "review", "need-review", "again"]);

const bankView = {
  scope: "core",
  query: "",
  chapter: "",
  sourceGroup: "",
  type: "",
  status: "",
  visible: 20,
  all: false,
};

const examState = {
  items: [],
  index: 0,
  answers: {},
  remainingMs: EXAM_DURATION_MS,
  deadline: 0,
  usedSeconds: 0,
  submitted: false,
  summary: null,
  reviewMode: "all",
};

const classifyView = {
  section: "languages",
  languageMode: "practice",
  languageFilter: "all",
  languageRandom: false,
  randomOrder: [],
  languageVisible: 10,
  tableCategory: "",
  closure: {
    current: null,
    answer: null,
    blind: false,
    blindAnswers: {},
    checked: false,
    revealed: {},
  },
};

const cardView = { kind: "all", assessment: "all" };
const wrongView = { section: "objective" };
let examTimer = null;

const rich = (value) => formatRichText(value ?? "");
const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
}[char]));

async function loadData() {
  const [objective, classify, cards] = await Promise.all([
    fetch("data/objective-bank.json").then((response) => response.json()),
    fetch("data/classify-bank.json").then((response) => response.json()),
    fetch("data/proof-cards.json").then((response) => response.json()),
  ]);
  Object.assign(DATA, { objective, classify, cards });
}

function state() {
  return getState();
}

function isNeedsReviewCardStatus(status) {
  return NEEDS_REVIEW_CARD_STATUSES.has(status);
}

function favoriteLabel(starred) {
  return starred ? "★ 已收藏" : "☆ 收藏";
}

function updateBadge() {
  const badge = document.querySelector("#progress-badge");
  if (badge) badge.textContent = `${getMasteredCount()} 已掌握`;
}

function updateThemeButton() {
  const button = document.querySelector("#theme-toggle");
  const dark = document.documentElement.dataset.theme === "dark";
  button.textContent = dark ? "☀" : "☾";
  button.setAttribute("aria-label", dark ? "切换到亮色模式" : "切换到暗色模式");
  button.title = dark ? "切换到亮色模式" : "切换到暗色模式";
}

function setupTheme() {
  const saved = localStorage.getItem("toc-exercises:theme");
  const initial = saved || (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
  document.documentElement.dataset.theme = initial;
  updateThemeButton();
  document.querySelector("#theme-toggle").addEventListener("click", () => {
    const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    localStorage.setItem("toc-exercises:theme", next);
    updateThemeButton();
  });
}

function renderSelectOptions(values, selected = "", firstLabel = "") {
  return `${firstLabel ? `<option value="">${escapeHtml(firstLabel)}</option>` : ""}${values.map((value) => `<option value="${escapeHtml(value)}" ${value === selected ? "selected" : ""}>${escapeHtml(value)}</option>`).join("")}`;
}

function answerValues(item, saved) {
  const answer = saved?.answer;
  if (item.type === "multi") return Array.isArray(answer) ? answer : [];
  return answer === undefined || answer === null || answer === "" ? [] : [String(answer)];
}

function normalizeSelection(item, form) {
  if (item.type === "fill") return form.querySelector("input[name='answer']")?.value.trim() || "";
  const values = [...form.querySelectorAll("input:checked")].map((input) => input.value);
  return item.type === "multi" ? values.sort() : values[0] || "";
}

function isSelectionEmpty(item, answer) {
  return item.type === "multi" ? !Array.isArray(answer) || answer.length === 0 : !String(answer ?? "").trim();
}

function figureHtml(item) {
  if (!item.figure) return "";
  return `<button class="figure-button figure-box" type="button" data-action="lightbox" data-src="${escapeHtml(item.figure)}" aria-label="放大查看题目配图">
    <img src="${escapeHtml(item.figure)}" alt="题目 ${escapeHtml(item.id)} 配图">
  </button>`;
}

function feedbackHtml(item, answer, correct) {
  const actual = Array.isArray(answer) ? (answer.length ? answer.join(", ") : "未作答") : (answer || "未作答");
  const expected = Array.isArray(item.answer) ? item.answer.join(", ") : item.answer;
  const errataBlock = item.errataNote
    ? `<div class="errata-note"><b>勘误提醒</b><div>${rich(item.errataNote)}</div></div>`
    : "";
  return `<div class="feedback answer-box ${correct ? "ok" : "bad"}" aria-live="polite">
    <strong>${correct ? "回答正确" : "答错了"}</strong>
    <div>${rich(item.explanation)}</div>
    ${errataBlock}
    <div class="faint">你的答案：${escapeHtml(actual)} · 标准答案：${escapeHtml(expected)}</div>
  </div>`;
}

function renderQuestionCard(item, { wrongMode = false } = {}) {
  const current = state();
  const saved = current.answers?.[item.id];
  const selected = answerValues(item, saved);
  const isWrong = Boolean(current.wrong?.[item.id]);
  const starred = isStarred(item.id);
  const isNumericFill = item.type === "fill" && /^\d+$/.test(String(item.answer ?? ""));
  const choices = item.type === "fill"
    ? `<input class="answer-input" name="answer" inputmode="${isNumericFill ? "numeric" : "text"}" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="${isNumericFill ? "填写数字" : "填写答案"}" value="${escapeHtml(selected[0] || "")}">`
    : `<div class="options">${(item.options || []).map((option) => {
      const checked = selected.includes(option.key) ? "checked" : "";
      const inputType = item.type === "multi" ? "checkbox" : "radio";
      return `<label class="option ${checked ? "selected" : ""}">
        <input type="${inputType}" name="${escapeHtml(item.id)}" value="${escapeHtml(option.key)}" ${checked}>
        <span><b>${escapeHtml(option.key)}.</b> ${rich(option.text)}</span>
      </label>`;
    }).join("")}</div>`;
  const statusTag = isWrong
    ? `<span class="tag bad" data-status-tag>错题</span>`
    : saved?.correct
      ? `<span class="tag ok" data-status-tag>已对</span>`
      : `<span class="tag" data-status-tag>未做</span>`;
  const feedback = saved ? feedbackHtml(item, saved.answer, saved.correct) : "";
  return `<article class="question-card card" data-question="${escapeHtml(item.id)}" ${wrongMode ? 'data-wrong-mode="true"' : ""}>
    <div class="split">
      <div>
        <h2>${escapeHtml(item.source)}</h2>
        <div class="question-meta"><span>${escapeHtml(item.chapter)}</span><span>${escapeHtml(TYPE_LABELS[item.type] || item.type)}</span>${item.pdfPage ? `<span>PDF p.${escapeHtml(item.pdfPage)}</span>` : ""}<span>${escapeHtml(item.id)}</span></div>
      </div>
      ${statusTag}
    </div>
    <div class="question-stem">${rich(item.stem)}</div>
    ${figureHtml(item)}
    <form class="answer-form">${choices}
      <div class="card-actions">
        <button class="button primary" type="submit">${saved ? "重新判分" : "提交答案"}</button>
        <button class="button ghost" type="button" data-action="redo" ${saved ? "" : "hidden"}>重做本题</button>
        <button class="button ghost ${isWrong ? "danger" : ""}" type="button" data-action="wrong">${isWrong ? "移出错题" : "加入错题"}</button>
        <button class="button ghost" type="button" data-action="star" aria-pressed="${starred}">${favoriteLabel(starred)}</button>
      </div>
      <div class="feedback-slot">${feedback}</div>
    </form>
  </article>`;
}

function bindQuestionCards(root, rerender) {
  root.querySelectorAll(".answer-form").forEach((form) => {
    form.addEventListener("change", () => {
      form.querySelectorAll(".option").forEach((option) => {
        option.classList.toggle("selected", Boolean(option.querySelector("input")?.checked));
      });
    });
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      const card = form.closest("[data-question]");
      const item = DATA.objective.questions.find((question) => question.id === card.dataset.question);
      const answer = normalizeSelection(item, form);
      if (isSelectionEmpty(item, answer)) {
        form.querySelector(".feedback-slot").innerHTML = `<div class="answer-box">请先选择或填写答案。</div>`;
        return;
      }
      const correct = isAnswerCorrect(item, answer);
      const inWrongPage = card.dataset.wrongMode === "true";
      setAnswer(item.id, answer, correct);
      if (!correct) {
        markWrong(item.id);
        autoStarQuestion(item.id);
      }
      else if (!inWrongPage) clearWrong(item.id);

      form.querySelector(".feedback-slot").innerHTML = feedbackHtml(item, answer, correct);
      const submitBtn = form.querySelector("button[type='submit']");
      if (submitBtn) submitBtn.textContent = "重新判分";
      const redoBtn = form.querySelector("[data-action='redo']");
      if (redoBtn) redoBtn.hidden = false;
      const nowWrong = Boolean(state().wrong?.[item.id]);
      const wrongButton = form.querySelector("[data-action='wrong']");
      if (wrongButton) {
        wrongButton.textContent = nowWrong ? "移出错题" : "加入错题";
        wrongButton.classList.toggle("danger", nowWrong);
      }
      const tag = card.querySelector("[data-status-tag]");
      if (tag) {
        tag.className = `tag ${nowWrong ? "bad" : correct ? "ok" : ""}`;
        tag.textContent = nowWrong ? "错题" : correct ? "已对" : "未做";
      }
      const starButton = card.querySelector("[data-action='star']");
      if (starButton) {
        const nowStarred = isStarred(item.id);
        starButton.setAttribute("aria-pressed", String(nowStarred));
        starButton.textContent = favoriteLabel(nowStarred);
      }
      updateBadge();
    });
  });

  root.querySelectorAll("[data-action='wrong']").forEach((button) => {
    button.addEventListener("click", () => {
      const id = button.closest("[data-question]").dataset.question;
      if (state().wrong?.[id]) clearWrong(id);
      else markWrong(id);
      if (rerender) rerender();
      else route();
    });
  });

  root.querySelectorAll("[data-action='star']").forEach((button) => {
    button.addEventListener("click", () => {
      toggleStar(button.closest("[data-question]").dataset.question);
      if (rerender) rerender();
      else route();
    });
  });

  root.querySelectorAll("[data-action='redo']").forEach((button) => {
    button.addEventListener("click", () => {
      const id = button.closest("[data-question]").dataset.question;
      clearAnswer(id);
      if (rerender) rerender();
      else route();
    });
  });
}

function bindLightbox(root = app) {
  root.querySelectorAll("[data-action='lightbox']").forEach((button) => {
    button.addEventListener("click", () => {
      const overlay = document.createElement("div");
      overlay.className = "lightbox";
      overlay.innerHTML = `<button type="button" class="lightbox-close" aria-label="关闭图片">×</button><img src="${escapeHtml(button.dataset.src)}" alt="放大后的题目配图">`;
      const onKey = (event) => {
        if (event.key === "Escape") close();
      };
      const close = () => {
        document.removeEventListener("keydown", onKey);
        overlay.remove();
      };
      overlay.addEventListener("click", (event) => {
        if (event.target === overlay) close();
      });
      overlay.querySelector(".lightbox-close").addEventListener("click", close);
      document.addEventListener("keydown", onKey);
      document.body.append(overlay);
    });
  });
}

function pageHome() {
  const current = state();
  const progress = computeTierProgress(DATA, current);
  const figureCount = DATA.objective.questions.filter((item) => Boolean(item.figure)).length;
  const examStatLine = progress.exam.attempts > 0
    ? `最高 ${progress.exam.bestScore}/${progress.exam.target} · 已考 ${progress.exam.attempts} 次（最近 ${progress.exam.lastScore}/${progress.exam.lastTotal}）`
    : `待开考 · ${progress.exam.target} 题 / 30 分钟`;
  const closureStatLine = progress.closure.accuracyPct !== null
    ? `已通关 ${progress.closure.mastered}/${progress.closure.total} 格 · 累计正确率 ${progress.closure.accuracyPct}%`
    : `已通关 0/${progress.closure.total} 格 · 暂无记录`;

  app.innerHTML = `<section class="overview-head">
      <div>
        <h1>计算理论备考总览</h1>
        <p>先完成第一梯队必刷闭环，再用第二梯队做封闭性强化与限时模考压测。</p>
      </div>
    </section>

    <section class="tier-panel tier-primary" aria-labelledby="tier1-title">
      <div class="tier-head">
        <div class="tier-title-wrap">
          <div class="tier-title-row">
            <span class="tier-pill tier-pill-primary">第一梯队</span>
            <h2 id="tier1-title">必刷核心闭环</h2>
          </div>
          <p class="tier-sub">直击统考核心分值：历年客观真题、语言五档辨析与原书高分证明/归约骨架</p>
        </div>
        <div class="tier-progress-meta">
          <strong>${progress.tier1.mastered} / ${progress.tier1.total} 已掌握（${progress.tier1.pct}%）</strong>
          <span>客观 ${progress.objective.mastered}/${progress.objective.total} · 分类 ${progress.classify.mastered}/${progress.classify.total} · 证明卡 ${progress.cards.mastered}/${progress.cards.total}</span>
        </div>
      </div>
      <div class="tier-progress-track" role="progressbar" aria-label="第一梯队掌握进度" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${progress.tier1.pct}">
        <div class="tier-progress-fill" style="width:${progress.tier1.pct}%"></div>
      </div>
      <div class="tier-grid tier-grid-3">
        <article class="tier-card">
          <div>
            <div class="tier-card-top">
              <h3>客观真题核心</h3>
              <span class="tier-card-count">${progress.objective.total} 题</span>
            </div>
            <p class="tier-card-desc">覆盖 21–26 历年期末与本季小测核心 ${progress.objective.coreTotal} 题（含 ${figureCount} 题原图），另含 17–20 早期卷 ${progress.objective.total - progress.objective.coreTotal} 题。</p>
          </div>
          <div>
            <div class="tier-card-stat">
              <span>总掌握 ${progress.objective.mastered}/${progress.objective.total}</span>
              <span>核心 ${progress.objective.coreMastered}/${progress.objective.coreTotal}</span>
            </div>
            <div class="mini-progress-track"><div class="mini-progress-fill" style="width:${progress.objective.pct}%"></div></div>
            <div class="tier-card-actions">
              <a class="button primary" href="#/bank/core">刷核心 ${progress.objective.coreTotal} 题</a>
              <a class="button ghost" href="#/bank/all">全部 ${progress.objective.total} 题</a>
            </div>
          </div>
        </article>

        <article class="tier-card">
          <div>
            <div class="tier-card-top">
              <h3>语言分类必考辨析</h3>
              <span class="tier-card-count">${progress.classify.total} 题</span>
            </div>
            <p class="tier-card-desc">专练 Regular / CFL / Recursive / RE / non-RE 五档速判与高频反例陷阱。</p>
          </div>
          <div>
            <div class="tier-card-stat">
              <span>已掌握 ${progress.classify.mastered}/${progress.classify.total}</span>
              <span>已作答 ${progress.classify.answered} 题</span>
            </div>
            <div class="mini-progress-track"><div class="mini-progress-fill" style="width:${progress.classify.pct}%"></div></div>
            <div class="tier-card-actions">
              <a class="button primary" href="#/classify/languages">进入语言速判</a>
            </div>
          </div>
        </article>

        <article class="tier-card">
          <div>
            <div class="tier-card-top">
              <h3>英文高分证明卡</h3>
              <span class="tier-card-count">${progress.cards.total} 张</span>
            </div>
            <p class="tier-card-desc">8 个必考原书定理证明 + 2 个三带模拟机制 + 8 道 Ch5 归约五要素，遮答案默写。</p>
          </div>
          <div>
            <div class="tier-card-stat">
              <span>已掌握 ${progress.cards.mastered}/${progress.cards.total}</span>
              <span>${progress.cards.weak ? `待巩固 ${progress.cards.weak} 张` : "支持三态自评"}</span>
            </div>
            <div class="mini-progress-track"><div class="mini-progress-fill" style="width:${progress.cards.pct}%"></div></div>
            <div class="tier-card-actions">
              <a class="button primary" href="#/cards">背写证明卡</a>
            </div>
          </div>
        </article>
      </div>
    </section>

    <section class="tier-panel tier-secondary" aria-labelledby="tier2-title">
      <div class="tier-head">
        <div class="tier-title-wrap">
          <div class="tier-title-row">
            <span class="tier-pill tier-pill-secondary">第二梯队</span>
            <h2 id="tier2-title">拓展加练与限时模考</h2>
          </div>
          <p class="tier-sub">核心闭环过完后按需加练：封闭性矩阵盲测与 20 题全真倒计时压测</p>
        </div>
        <div class="tier-progress-meta">
          <strong>综合训练 ${progress.tier2.pct}%</strong>
          <span>封闭性 ${progress.closure.mastered}/${progress.closure.total} 格 · 模考最高 ${progress.exam.bestScore}/${progress.exam.target}</span>
        </div>
      </div>
      <div class="tier-progress-track" role="progressbar" aria-label="第二梯队训练进度" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${progress.tier2.pct}">
        <div class="tier-progress-fill" style="width:${progress.tier2.pct}%"></div>
      </div>
      <div class="tier-grid tier-grid-2">
        <article class="tier-card">
          <div>
            <div class="tier-card-top">
              <h3>封闭性 3/5/4 性质矩阵专项加练</h3>
              <span class="tier-card-count">12×4 矩阵</span>
            </div>
            <p class="tier-card-desc">随机抽题速测与 48 格盲测核对，逐项巩固 CFL 3 / Recursive 5 / RE 4 规律与反例。</p>
          </div>
          <div>
            <div class="tier-card-stat">
              <span>${closureStatLine}</span>
              <span>${progress.closure.pct}%</span>
            </div>
            <div class="mini-progress-track"><div class="mini-progress-fill" style="width:${progress.closure.pct}%"></div></div>
            <div class="tier-card-actions">
              <a class="button" href="#/classify/closure">进入封闭性加练</a>
            </div>
          </div>
        </article>

        <article class="tier-card">
          <div>
            <div class="tier-card-top">
              <h3>限时仿真模考</h3>
              <span class="tier-card-count">20 题 / 30 分钟</span>
            </div>
            <p class="tier-card-desc">按 Ch1–Ch5 比重分层抽题，倒计时闭卷压测并按章复盘，错题自动收入错题本与收藏。</p>
          </div>
          <div>
            <div class="tier-card-stat">
              <span>${examStatLine}</span>
              <span>${progress.exam.pct}%</span>
            </div>
            <div class="mini-progress-track"><div class="mini-progress-fill" style="width:${progress.exam.pct}%"></div></div>
            <div class="tier-card-actions">
              <a class="button" href="#/exam">进入限时模考</a>
            </div>
          </div>
        </article>
      </div>
    </section>

    <details class="notice"><summary>勘误红榜与闭卷说明</summary><div>${DATA.objective.errata.map((item) => `<p>${rich(item)}</p>`).join("")}</div></details>`;
}

function pageBank() {
  const allQuestions = DATA.objective.questions;
  const coreQuestions = allQuestions.filter((item) => isCoreObjectiveQuestion(item));
  const coreCount = coreQuestions.length;
  const scopedBase = bankView.scope === "core" ? coreQuestions : allQuestions;
  const sourceGroups = [...new Set(scopedBase.map((item) => item.sourceGroup))];
  if (bankView.sourceGroup && !sourceGroups.includes(bankView.sourceGroup)) {
    bankView.sourceGroup = "";
  }
  app.innerHTML = `<section class="hero compact-hero">
      <div>
        <div class="hero-kicker"><span class="tier-pill tier-pill-primary">第一梯队 · 必刷核心</span></div>
        <h1>客观真题库</h1>
        <p>支持一键切换 21–26 核心期末/本季小测与全库 ${allQuestions.length} 题，提交即判分并自动收藏错题。</p>
      </div>
      <div class="stats-inline"><span><b>${coreCount}</b> 核心</span><span><b>${allQuestions.length}</b> 全部</span></div>
    </section>
    <div class="scope-bar">
      <div class="segmented" role="group" aria-label="真题范围切换">
        <button type="button" class="${bankView.scope === "core" ? "active" : ""}" data-bank-scope="core">核心期末与小测（${coreCount} 题）</button>
        <button type="button" class="${bankView.scope === "all" ? "active" : ""}" data-bank-scope="all">全部真题（${allQuestions.length} 题）</button>
      </div>
      <span class="scope-hint">${bankView.scope === "core" ? "已聚焦 21–26 期末/期中真题与本学期顾实/郑乾小测" : "包含 21–26 核心真题、本季小测及 17–20 早期卷"}</span>
    </div>
    <details class="notice"><summary>勘误红榜与说明</summary><div>${DATA.objective.errata.map((item) => `<p>${rich(item)}</p>`).join("")}</div></details>
    <div class="toolbar bank-toolbar">
      <input id="bank-search" type="search" placeholder="搜索题干、标签或来源" aria-label="搜索题库" value="${escapeHtml(bankView.query)}">
      <select id="bank-chapter" aria-label="章节">${renderSelectOptions(CHAPTERS, bankView.chapter, "全部章节")}</select>
      <select id="bank-source" aria-label="来源">${renderSelectOptions(sourceGroups, bankView.sourceGroup, "全部来源")}</select>
      <select id="bank-type" aria-label="题型"><option value="">全部题型</option>${Object.entries(TYPE_LABELS).map(([key, label]) => `<option value="${key}" ${bankView.type === key ? "selected" : ""}>${label}</option>`).join("")}</select>
      <select id="bank-status" aria-label="作答状态"><option value="">全部状态</option><option value="unanswered" ${bankView.status === "unanswered" ? "selected" : ""}>未做</option><option value="wrong" ${bankView.status === "wrong" ? "selected" : ""}>已错</option><option value="correct" ${bankView.status === "correct" ? "selected" : ""}>已对</option><option value="starred" ${bankView.status === "starred" ? "selected" : ""}>已收藏</option></select>
    </div>
    <div class="list-summary" id="bank-summary"></div>
    <div id="bank-list"></div>
    <div class="load-actions" id="bank-actions"></div>`;

  const update = () => {
    bankView.query = document.querySelector("#bank-search").value.trim().toLowerCase();
    bankView.chapter = document.querySelector("#bank-chapter").value;
    bankView.sourceGroup = document.querySelector("#bank-source").value;
    bankView.type = document.querySelector("#bank-type").value;
    bankView.status = document.querySelector("#bank-status").value;

    const current = state();
    const scoped = bankView.scope === "core"
      ? allQuestions.filter((item) => isCoreObjectiveQuestion(item))
      : allQuestions;
    const items = scoped.filter((item) => {
      const saved = current.answers?.[item.id];
      const statusOk = !bankView.status
        || (bankView.status === "unanswered" && !saved)
        || (bankView.status === "wrong" && current.wrong?.[item.id])
        || (bankView.status === "correct" && saved?.correct)
        || (bankView.status === "starred" && isStarred(item.id));
      const haystack = `${item.id} ${item.source} ${item.sourceGroup} ${item.stem} ${(item.tags || []).join(" ")}`.toLowerCase();
      return (!bankView.query || haystack.includes(bankView.query))
        && (!bankView.chapter || item.chapter === bankView.chapter)
        && (!bankView.sourceGroup || item.sourceGroup === bankView.sourceGroup)
        && (!bankView.type || item.type === bankView.type)
        && statusOk;
    });
    const visible = bankView.all ? items.length : Math.min(bankView.visible, items.length);
    document.querySelector("#bank-summary").textContent = `当前显示 ${visible} / 共 ${items.length} 题（${bankView.scope === "core" ? "核心期末与小测" : "全部真题"}）`;
    document.querySelector("#bank-list").innerHTML = items.slice(0, visible).map((item) => renderQuestionCard(item)).join("")
      || `<div class="empty card">没有匹配题目</div>`;
    document.querySelector("#bank-actions").innerHTML = items.length > visible
      ? `<button class="button" data-bank-more>加载下 20 题</button><button class="button ghost" data-bank-all>显示全部 ${items.length} 题</button>`
      : visible > 20 ? `<button class="button ghost" data-bank-less>收起到每页 20 题</button>` : "";
    bindQuestionCards(document.querySelector("#bank-list"), update);
    bindLightbox(document.querySelector("#bank-list"));
  };

  const syncBankHash = () => {
    history.replaceState(null, "", buildRouteHash("bank", bankView.scope, {
      chapter: bankView.chapter,
      sourceGroup: bankView.sourceGroup,
      type: bankView.type,
      status: bankView.status,
      q: bankView.query,
    }));
  };

  app.querySelectorAll("[data-bank-scope]").forEach((button) => {
    button.addEventListener("click", () => {
      bankView.scope = button.dataset.bankScope;
      bankView.visible = 20;
      bankView.all = false;
      syncBankHash();
      pageBank();
    });
  });

  ["#bank-search", "#bank-chapter", "#bank-source", "#bank-type", "#bank-status"].forEach((selector) => {
    document.querySelector(selector).addEventListener("input", () => {
      bankView.visible = 20;
      bankView.all = false;
      update();
      syncBankHash();
    });
  });

  document.querySelector("#bank-actions").addEventListener("click", (event) => {
    if (event.target.matches("[data-bank-more]")) {
      bankView.visible += 20;
      update();
    }
    if (event.target.matches("[data-bank-all]")) {
      bankView.all = true;
      update();
    }
    if (event.target.matches("[data-bank-less]")) {
      bankView.visible = 20;
      bankView.all = false;
      update();
    }
  });
  update();
}

function reshuffleLanguages() {
  const ids = DATA.classify.languages.map((item) => item.id);
  for (let i = ids.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [ids[i], ids[j]] = [ids[j], ids[i]];
  }
  classifyView.randomOrder = ids;
}

function renderClassifyCard(item, { wrongMode = false } = {}) {
  const current = state();
  const saved = current.classifyAnswers?.[item.id];
  const correct = saved?.correct;
  const starred = isClassifyStarred(item.id);
  return `<article class="classify-card card" data-language="${escapeHtml(item.id)}">
    <div class="question-meta"><span>${escapeHtml(item.id)}</span><span>${escapeHtml(item.source)}</span>${saved ? `<span class="tag ${correct ? "ok" : "bad"}">${correct ? (wrongMode ? "本次答对" : "正确") : (wrongMode ? "仍需复盘" : "答错了")}</span>` : ""}</div>
    <div class="language-text">${rich(item.language)}</div>
    <div class="category-buttons">${CLASSIFY_CATEGORIES.map((category) => `<button class="button category-button ${saved?.answer === category ? "selected" : ""}" type="button" data-classify-answer="${escapeHtml(category)}">${escapeHtml(category)}</button>`).join("")}</div>
    ${saved ? `<div class="answer-box ${correct ? "ok" : "bad"}"><strong>${correct ? (wrongMode ? "判断正确，可移出错题本" : "判断正确") : `正确类别：${escapeHtml(item.category)}`}</strong><div>${rich(item.reason)}</div><div class="faint">陷阱：${rich(item.trap)}</div></div>` : ""}
    <div class="card-actions">
      <button class="button ghost" type="button" data-action="classify-star" aria-pressed="${starred}">${favoriteLabel(starred)}</button>
      ${wrongMode ? `<button class="button ghost danger" type="button" data-remove-classify-wrong>移出错题本</button>` : ""}
    </div>
  </article>`;
}

function bindClassifyCards(root, rerender) {
  root.querySelectorAll("[data-classify-answer]").forEach((button) => button.addEventListener("click", () => {
    const item = DATA.classify.languages.find((entry) => entry.id === button.closest("[data-language]").dataset.language);
    const answer = button.dataset.classifyAnswer;
    const correct = answer === item.category;
    setClassifyAnswer(item.id, answer, correct);
    if (correct) clearClassifyWrong(item.id);
    else {
      markClassifyWrong(item.id);
      autoStarClassify(item.id);
    }
    rerender();
    updateBadge();
  }));
  root.querySelectorAll("[data-action='classify-star']").forEach((button) => button.addEventListener("click", () => {
    toggleClassifyStar(button.closest("[data-language]").dataset.language);
    rerender();
  }));
  root.querySelectorAll("[data-remove-classify-wrong]").forEach((button) => button.addEventListener("click", () => {
    clearClassifyWrong(button.closest("[data-language]").dataset.language);
    rerender();
  }));
}

function renderLanguagePractice() {
  const current = state();
  let items = DATA.classify.languages.filter((item) => {
    const saved = current.classifyAnswers?.[item.id];
    return classifyView.languageFilter === "all"
      || (classifyView.languageFilter === "unanswered" && !saved)
      || (classifyView.languageFilter === "wrong" && current.classifyWrong?.[item.id]);
  });
  if (classifyView.languageRandom) {
    if (classifyView.randomOrder.length !== DATA.classify.languages.length) reshuffleLanguages();
    const orderMap = new Map(classifyView.randomOrder.map((id, idx) => [id, idx]));
    items = [...items].sort((a, b) => (orderMap.get(a.id) ?? 0) - (orderMap.get(b.id) ?? 0));
  }
  const visible = Math.min(classifyView.languageVisible, items.length);
  const list = items.slice(0, visible).map((item) => renderClassifyCard(item)).join("");
  document.querySelector("#language-summary").textContent = `当前显示 ${visible} / 共 ${items.length} 题`;
  document.querySelector("#language-list").innerHTML = list || `<div class="empty card">没有匹配题目</div>`;
  document.querySelector("#language-actions").innerHTML = items.length > visible
    ? `<button class="button" data-language-more>加载更多</button><button class="button ghost" data-language-all>显示全部</button>`
    : visible > 10 ? `<button class="button ghost" data-language-less>收起到每页 10 题</button>` : "";

  bindClassifyCards(document.querySelector("#language-list"), renderLanguagePractice);
}

function renderLanguageTable() {
  const filter = classifyView.tableCategory;
  const rows = DATA.classify.languages.filter((item) => !filter || item.category === filter).map((item) => `<tr>
    <td><code>${escapeHtml(item.id)}</code></td><td>${rich(item.language)}</td><td><span class="tag">${escapeHtml(item.category)}</span></td>
    <td>${rich(item.reason)}</td><td>${rich(item.trap)}</td>
  </tr>`).join("");
  document.querySelector("#language-table").innerHTML = rows || `<tr><td colspan="5">没有匹配语言</td></tr>`;
}

function closureEntries() {
  return Object.entries(DATA.classify.closureMatrix).flatMap(([operation, values]) => CLOSURE_CATEGORIES.map((category) => ({
    operation,
    category,
    ...values[category],
  })));
}

function nextClosureQuestion() {
  const entries = closureEntries();
  classifyView.closure.current = entries[Math.floor(Math.random() * entries.length)];
  classifyView.closure.answer = null;
}

function closureAccuracy() {
  const total = Object.values(state().closureStats || {}).reduce((sum, entry) => sum + (entry.total || 0), 0);
  const correct = Object.values(state().closureStats || {}).reduce((sum, entry) => sum + (entry.correct || 0), 0);
  return total ? `${correct}/${total}（${Math.round(correct / total * 100)}%）` : "暂无记录";
}

function renderClosure() {
  if (!classifyView.closure.current) nextClosureQuestion();
  const { current, answer, blind, blindAnswers, checked, revealed } = classifyView.closure;
  const matrixRows = Object.entries(DATA.classify.closureMatrix).map(([operation, values]) => `<tr>
    <th>${rich(operation)}</th>
    ${CLOSURE_CATEGORIES.map((category) => {
      const key = `${operation}||${category}`;
      const cell = values[category];
      const hasPicked = Object.prototype.hasOwnProperty.call(blindAnswers, key);
      const selected = blindAnswers[key];
      const show = !blind || checked || revealed[key];
      const verdict = cell.closed ? "闭" : "不闭";
      const isRight = hasPicked && selected === cell.closed;
      const stateClass = checked && hasPicked ? (isRight ? "cell-correct" : "cell-wrong") : "";
      if (blind && !show) {
        const pickLabel = !hasPicked ? "点选" : selected ? "闭" : "不闭";
        const pickClass = !hasPicked ? "" : selected ? "picked-true" : "picked-false";
        return `<td><button class="matrix-pick ${pickClass}" type="button" data-closure-cell="${escapeHtml(key)}">${pickLabel}</button></td>`;
      }
      const badge = blind && checked
        ? `<span class="matrix-badge">${!hasPicked ? "未选" : isRight ? "答对" : `你选：${selected ? "闭" : "不闭"}`}</span>`
        : "";
      return `<td class="${stateClass}"><div class="matrix-cell">${badge}<b class="${cell.closed ? "closed" : "open"}">${verdict}</b><small>${rich(cell.proof)}</small></div></td>`;
    }).join("")}
  </tr>`).join("");

  const pickedCount = Object.keys(blindAnswers).length;
  document.querySelector("#closure-practice").innerHTML = `<div class="closure-quiz card">
    <div class="split"><div><span class="muted">随机抽题速测</span><h3>${rich(current.operation)} × ${escapeHtml(current.category)}</h3></div><span class="tag ${answer === null ? "" : answer === current.closed ? "ok" : "bad"}">${answer === null ? "待作答" : answer === current.closed ? "答对" : "答错"}</span></div>
    <div class="category-buttons"><button class="button ${answer === true ? "selected" : ""}" data-closure-answer="true">封闭</button><button class="button ${answer === false ? "selected" : ""}" data-closure-answer="false">不封闭</button></div>
    ${answer !== null ? `<div class="answer-box ${answer === current.closed ? "ok" : "bad"}"><strong>标准答案：${current.closed ? "封闭" : "不封闭"}</strong><div>${rich(current.proof)}</div></div>` : ""}
    <div class="card-actions"><span class="muted">累计正确率 ${closureAccuracy()}</span><button class="button ghost" data-next-closure>下一题</button></div>
  </div>
  <div class="matrix-tools">
    <label class="switch"><input id="blind-toggle" type="checkbox" ${blind ? "checked" : ""}>盲测模式（循环点击：闭 / 不闭 / 清空）</label>
    ${blind ? `<span class="muted">已填 ${pickedCount}/48</span><button class="button primary" data-check-closure ${checked ? "disabled" : ""}>${checked ? "已核对" : "核对答案"}</button><button class="button ghost" data-reset-blind>重填</button>` : ""}
  </div>
  <div class="table-wrap"><table class="classify-table closure-table"><thead><tr><th>运算</th><th>Regular</th><th>CFL</th><th>Recursive</th><th>RE</th></tr></thead><tbody>${matrixRows}</tbody></table></div>`;

  document.querySelector("#closure-practice").querySelectorAll("[data-closure-answer]").forEach((button) => {
    button.addEventListener("click", () => {
      if (classifyView.closure.answer !== null) return;
      classifyView.closure.answer = button.dataset.closureAnswer === "true";
      recordClosureResult(current.operation, current.category, classifyView.closure.answer === current.closed);
      renderClosure();
    });
  });
  document.querySelector("[data-next-closure]").addEventListener("click", () => {
    nextClosureQuestion();
    renderClosure();
  });
  document.querySelector("#blind-toggle").addEventListener("change", (event) => {
    classifyView.closure.blind = event.target.checked;
    classifyView.closure.blindAnswers = {};
    classifyView.closure.checked = false;
    classifyView.closure.revealed = {};
    renderClosure();
  });
  document.querySelector("#closure-practice").querySelectorAll("[data-closure-cell]").forEach((button) => {
    button.addEventListener("click", () => {
      const key = button.dataset.closureCell;
      const previous = classifyView.closure.blindAnswers[key];
      if (previous === undefined) classifyView.closure.blindAnswers[key] = true;
      else if (previous === true) classifyView.closure.blindAnswers[key] = false;
      else delete classifyView.closure.blindAnswers[key];
      renderClosure();
    });
  });
  document.querySelector("[data-check-closure]")?.addEventListener("click", () => {
    if (!classifyView.closure.checked) {
      for (const [key, selected] of Object.entries(classifyView.closure.blindAnswers)) {
        const [operation, category] = key.split("||");
        const cell = DATA.classify.closureMatrix?.[operation]?.[category];
        if (cell) recordClosureResult(operation, category, selected === cell.closed);
      }
      classifyView.closure.checked = true;
    }
    renderClosure();
  });
  document.querySelector("[data-reset-blind]")?.addEventListener("click", () => {
    classifyView.closure.blindAnswers = {};
    classifyView.closure.checked = false;
    classifyView.closure.revealed = {};
    renderClosure();
  });
}

function pageClassify() {
  const isClosure = classifyView.section === "closure";
  app.innerHTML = `<section class="hero compact-hero">
      <div>
        <div class="hero-kicker"><span class="tier-pill ${isClosure ? "tier-pill-secondary" : "tier-pill-primary"}">${isClosure ? "第二梯队 · 专项加练" : "第一梯队 · 必刷核心"}</span></div>
        <h1>${isClosure ? "封闭性 3/5/4 性质矩阵专项加练" : "语言分类必考辨析"}</h1>
        <p>${isClosure ? "12×4 运算封闭性抽题速测与盲测核对，强化基础 5 运算 3/5/4 规律。" : "高频语言五档速判（Regular / CFL / Recursive / RE / non-RE）与反例陷阱。"}</p>
      </div>
    </section>
    <div class="segmented"><button type="button" class="${!isClosure ? "active" : ""}" data-classify-section="languages">第一梯队 · 语言速判（${DATA.classify.languages.length} 题）</button><button type="button" class="${isClosure ? "active" : ""}" data-classify-section="closure">第二梯队 · 封闭性矩阵（12×4）</button></div>
    <div id="classify-content"></div>`;
  app.querySelectorAll("[data-classify-section]").forEach((button) => button.addEventListener("click", () => {
    classifyView.section = button.dataset.classifySection;
    history.replaceState(null, "", `#/classify/${classifyView.section}`);
    pageClassify();
  }));
  const content = document.querySelector("#classify-content");
  if (classifyView.section === "closure") {
    content.innerHTML = `<details class="notice"><summary>三句速记口诀（基础 5 运算 3/5/4 规律）</summary>${DATA.classify.notes.map((note) => `<p>${rich(note)}</p>`).join("")}</details><div id="closure-practice"></div>`;
    renderClosure();
    return;
  }
  content.innerHTML = `<div class="subtabs"><button class="${classifyView.languageMode === "practice" ? "active" : ""}" data-language-mode="practice">交互刷题</button><button class="${classifyView.languageMode === "table" ? "active" : ""}" data-language-mode="table">总表速览</button></div>`;
  content.querySelectorAll("[data-language-mode]").forEach((button) => button.addEventListener("click", () => {
    classifyView.languageMode = button.dataset.languageMode;
    pageClassify();
  }));
  if (classifyView.languageMode === "practice") {
    content.insertAdjacentHTML("beforeend", `<div class="toolbar"><select id="language-filter" aria-label="状态筛选"><option value="all">全部</option><option value="unanswered">未做</option><option value="wrong">仅错题</option></select><label class="switch"><input id="language-random" type="checkbox" ${classifyView.languageRandom ? "checked" : ""}>随机顺序</label>${classifyView.languageRandom ? `<button class="button ghost" type="button" id="language-reshuffle">重新洗牌</button>` : ""}</div><div class="list-summary" id="language-summary"></div><div id="language-list"></div><div class="load-actions" id="language-actions"></div>`);
    document.querySelector("#language-filter").value = classifyView.languageFilter;
    document.querySelector("#language-filter").addEventListener("change", (event) => {
      classifyView.languageFilter = event.target.value;
      classifyView.languageVisible = 10;
      renderLanguagePractice();
    });
    document.querySelector("#language-random").addEventListener("change", (event) => {
      classifyView.languageRandom = event.target.checked;
      if (classifyView.languageRandom) reshuffleLanguages();
      pageClassify();
    });
    document.querySelector("#language-reshuffle")?.addEventListener("click", () => {
      reshuffleLanguages();
      renderLanguagePractice();
    });
    document.querySelector("#language-actions").addEventListener("click", (event) => {
      if (event.target.matches("[data-language-more]")) classifyView.languageVisible += 10;
      if (event.target.matches("[data-language-all]")) classifyView.languageVisible = DATA.classify.languages.length;
      if (event.target.matches("[data-language-less]")) classifyView.languageVisible = 10;
      renderLanguagePractice();
    });
    renderLanguagePractice();
  } else {
    content.insertAdjacentHTML("beforeend", `<div class="toolbar"><select id="classify-category-filter" aria-label="类别筛选">${renderSelectOptions(CLASSIFY_CATEGORIES, classifyView.tableCategory, "全部类别")}</select></div><div class="table-wrap"><table class="classify-table"><thead><tr><th>ID</th><th>语言</th><th>类别</th><th>判定理由</th><th>常见陷阱</th></tr></thead><tbody id="language-table"></tbody></table></div>`);
    document.querySelector("#classify-category-filter").addEventListener("change", (event) => {
      classifyView.tableCategory = event.target.value;
      renderLanguageTable();
    });
    renderLanguageTable();
  }
}

function renderCardDetails(card, summaryText = "展开英文采分点与骨架") {
  const elements = card.kind === "reduction" && card.fiveElements
    ? `<h3>归约五要素核对</h3><div class="five-elements">${[
      ["verdict", "类别结论"],
      ["baselineAndDirection", "基准与方向"],
      ["construction", "构造思路"],
      ["malformedInput", "非法编码"],
      ["equivalence", "双向等价"],
    ].map(([key, label]) => `<div><b>${label}</b><span>${rich(card.fiveElements[key])}</span></div>`).join("")}</div>`
    : "";
  return `<details><summary>${escapeHtml(summaryText)}</summary>${elements}<h3>英文证明骨架</h3><div class="skeleton">${rich(card.englishSkeleton)}</div><h3>中文采分要点</h3><ul>${card.keyPoints.map((point) => `<li>${rich(point)}</li>`).join("")}</ul><div class="pitfall"><b>避坑与勘误提醒</b><div>${rich(card.pitfalls)}</div></div></details>`;
}

function pageCards() {
  const current = state();
  const filtered = DATA.cards.cards.filter((card) => {
    const assessment = current.assessments?.[card.id];
    const kindOk = cardView.kind === "all" || card.kind === cardView.kind;
    const assessmentOk = cardView.assessment === "all"
      || (cardView.assessment === "unrated" && !assessment)
      || assessment === cardView.assessment;
    return kindOk && assessmentOk;
  });
  app.innerHTML = `<div class="cards-page"><section class="hero compact-hero"><div><div class="hero-kicker"><span class="tier-pill tier-pill-primary">第一梯队 · 必刷核心</span></div><h1>英文高分证明卡</h1><p>默认遮住答案，纸笔手写后再展开对照英文采分点与归约五要素。</p></div></section>
    <details class="notice"><summary>勘误与闭卷提醒</summary>${DATA.cards.errata.map((item) => `<p>${rich(item)}</p>`).join("")}</details>
    <div class="toolbar"><select id="card-kind" aria-label="卡片类型"><option value="all">全部 18 张</option><option value="theorem">原书必考定理 8</option><option value="mechanism">模拟机制 2</option><option value="reduction">高频归约 8</option></select><select id="card-assessment" aria-label="自评状态"><option value="all">全部自评</option><option value="unrated">未评</option><option value="mastered">已掌握</option><option value="fuzzy">模糊</option><option value="retry">需再练</option></select></div>
    <div class="cards-column">${filtered.map((card) => {
      const assessment = current.assessments?.[card.id];
      const starred = isCardStarred(card.id);
      return `<article class="proof-card card" data-card="${escapeHtml(card.id)}">
        <div class="question-meta"><span class="tag">${escapeHtml(KIND_LABELS[card.kind] || card.kind)}</span><span>${escapeHtml(card.priority)}</span>${card.pdfPage ? `<span>PDF p.${escapeHtml(card.pdfPage)}</span>` : ""}</div>
        <h2>${escapeHtml(card.title)}</h2>
        <p class="prompt">${rich(card.prompt)}</p>
        ${renderCardDetails(card)}
        <div class="card-source">${escapeHtml(card.source)}${card.pdfPage ? ` · 60 页分类题集 p.${escapeHtml(card.pdfPage)}` : ""}</div>
        <div class="card-actions assessment-actions"><button class="button ghost" type="button" data-action="card-star" aria-pressed="${starred}">${favoriteLabel(starred)}</button>${["mastered", "fuzzy", "retry"].map((status) => `<button class="button ${assessment === status ? "primary" : ""}" type="button" data-assess="${status}">${status === "mastered" ? "已掌握" : status === "fuzzy" ? "模糊" : "需再练"}</button>`).join("")}</div>
      </article>`;
    }).join("") || `<div class="empty card">没有匹配证明卡</div>`}</div></div>`;

  document.querySelector("#card-kind").value = cardView.kind;
  document.querySelector("#card-assessment").value = cardView.assessment;
  const syncCardHash = () => {
    history.replaceState(null, "", buildRouteHash("cards", null, {
      kind: cardView.kind,
      assessment: cardView.assessment,
    }));
  };
  document.querySelector("#card-kind").addEventListener("change", (event) => {
    cardView.kind = event.target.value;
    syncCardHash();
    pageCards();
  });
  document.querySelector("#card-assessment").addEventListener("change", (event) => {
    cardView.assessment = event.target.value;
    syncCardHash();
    pageCards();
  });
  app.querySelectorAll("[data-assess]").forEach((button) => button.addEventListener("click", () => {
    const id = button.closest("[data-card]").dataset.card;
    const status = button.dataset.assess;
    setSelfAssessment(id, status);
    if (isNeedsReviewCardStatus(status)) autoStarCard(id);
    pageCards();
    updateBadge();
  }));
  app.querySelectorAll("[data-action='card-star']").forEach((button) => button.addEventListener("click", () => {
    toggleCardStar(button.closest("[data-card]").dataset.card);
    pageCards();
  }));
}

function stopExamTimer({ pause = true } = {}) {
  if (examTimer) {
    clearInterval(examTimer);
    examTimer = null;
  }
  if (pause && examState.items.length && !examState.submitted && examState.deadline > 0) {
    examState.remainingMs = Math.max(0, examState.deadline - Date.now());
    examState.deadline = 0;
  }
}

function examRemainingSeconds() {
  if (examState.deadline > 0) return Math.max(0, Math.ceil((examState.deadline - Date.now()) / 1000));
  return Math.max(0, Math.ceil(examState.remainingMs / 1000));
}

function formatDuration(seconds) {
  const minutes = Math.floor(seconds / 60).toString().padStart(2, "0");
  const rest = (seconds % 60).toString().padStart(2, "0");
  return `${minutes}:${rest}`;
}

function examAnswerCount() {
  return Object.values(examState.answers).filter((answer) => (Array.isArray(answer) ? answer.length > 0 : Boolean(String(answer ?? "").trim()))).length;
}

function renderExamQuestion(item) {
  const selected = answerValues(item, { answer: examState.answers[item.id] });
  const isNumericFill = item.type === "fill" && /^\d+$/.test(String(item.answer ?? ""));
  const choices = item.type === "fill"
    ? `<input class="answer-input" name="answer" inputmode="${isNumericFill ? "numeric" : "text"}" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="${isNumericFill ? "填写数字" : "填写答案"}" value="${escapeHtml(selected[0] || "")}">`
    : `<div class="options">${(item.options || []).map((option) => `<label class="option ${selected.includes(option.key) ? "selected" : ""}">
      <input type="${item.type === "multi" ? "checkbox" : "radio"}" name="exam-${escapeHtml(item.id)}" value="${escapeHtml(option.key)}" ${selected.includes(option.key) ? "checked" : ""}>
      <span><b>${escapeHtml(option.key)}.</b> ${rich(option.text)}</span>
    </label>`).join("")}</div>`;
  return `<article class="question-card card exam-question" data-exam-question="${escapeHtml(item.id)}">
    <div class="question-meta"><span>${escapeHtml(item.source)}</span><span>${escapeHtml(item.chapter)}</span><span>${escapeHtml(TYPE_LABELS[item.type] || item.type)}</span>${item.pdfPage ? `<span>PDF p.${escapeHtml(item.pdfPage)}</span>` : ""}</div>
    <h2>第 ${examState.index + 1} / ${examState.items.length} 题</h2>
    <div class="question-stem">${rich(item.stem)}</div>
    ${figureHtml(item)}
    <form class="exam-form">${choices}</form>
    <div class="exam-pager"><button class="button" type="button" data-exam-prev ${examState.index === 0 ? "disabled" : ""}>上一题</button><button class="button primary" type="button" data-exam-next ${examState.index === examState.items.length - 1 ? "disabled" : ""}>下一题</button></div>
  </article>`;
}

function renderExamNav() {
  return examState.items.map((item, index) => {
    const val = examState.answers[item.id];
    const answered = val !== undefined && (Array.isArray(val) ? val.length > 0 : Boolean(String(val).trim()));
    return `<button type="button" class="${index === examState.index ? "current" : ""} ${answered ? "answered" : ""}" data-exam-index="${index}" aria-label="第 ${index + 1} 题${answered ? " 已答" : " 未答"}">${index + 1}</button>`;
  }).join("");
}

function updateExamTimerDisplay() {
  const timer = document.querySelector("#exam-timer");
  const seconds = examRemainingSeconds();
  if (timer) {
    timer.textContent = formatDuration(seconds);
    timer.classList.toggle("warning", seconds < 300);
  }
}

function updateExamNavPanel() {
  const count = document.querySelector("#exam-count");
  if (count) count.textContent = `已作答 ${examAnswerCount()}/${examState.items.length}`;
  const nav = document.querySelector(".number-grid");
  if (!nav) return;
  nav.innerHTML = renderExamNav();
  nav.querySelectorAll("[data-exam-index]").forEach((button) => button.addEventListener("click", () => {
    const form = document.querySelector(".exam-form");
    const currentItem = examState.items[examState.index];
    if (form && currentItem) examState.answers[currentItem.id] = normalizeSelection(currentItem, form);
    examState.index = Number(button.dataset.examIndex);
    renderExamWorkspace();
  }));
}

function bindExamForm() {
  const form = document.querySelector(".exam-form");
  const item = examState.items[examState.index];
  const saveAnswer = () => {
    examState.answers[item.id] = normalizeSelection(item, form);
    form.querySelectorAll(".option").forEach((option) => option.classList.toggle("selected", Boolean(option.querySelector("input")?.checked)));
    updateExamNavPanel();
  };
  form?.addEventListener("submit", (event) => event.preventDefault());
  form?.addEventListener("change", saveAnswer);
  form?.addEventListener("input", saveAnswer);
  document.querySelector("[data-exam-prev]")?.addEventListener("click", () => {
    examState.answers[item.id] = normalizeSelection(item, form);
    examState.index -= 1;
    renderExamWorkspace();
  });
  document.querySelector("[data-exam-next]")?.addEventListener("click", () => {
    examState.answers[item.id] = normalizeSelection(item, form);
    examState.index += 1;
    renderExamWorkspace();
  });
}

function renderExamWorkspace() {
  const item = examState.items[examState.index];
  const host = document.querySelector("#exam-question");
  host.innerHTML = renderExamQuestion(item);
  bindExamForm();
  updateExamNavPanel();
  updateExamTimerDisplay();
  bindLightbox(host);
}

function submitExam() {
  const form = document.querySelector(".exam-form");
  const currentItem = examState.items[examState.index];
  if (form && currentItem) examState.answers[currentItem.id] = normalizeSelection(currentItem, form);
  const remaining = examRemainingSeconds();
  examState.usedSeconds = Math.min(EXAM_DURATION_MS / 1000, Math.max(0, EXAM_DURATION_MS / 1000 - remaining));
  stopExamTimer({ pause: false });
  examState.deadline = 0;

  examState.items.forEach((item) => {
    const answer = examState.answers[item.id] ?? (item.type === "multi" ? [] : "");
    const correct = isAnswerCorrect(item, answer);
    setAnswer(item.id, answer, correct);
    if (correct) clearWrong(item.id);
    else {
      markWrong(item.id);
      autoStarQuestion(item.id);
    }
  });
  examState.submitted = true;
  examState.summary = computeExamSummary(examState.items, examState.answers);
  recordExamResult(examState.summary.score, examState.summary.total);
  examState.reviewMode = "all";
  renderExamResult();
  updateBadge();
}

function renderExamResult() {
  const summary = examState.summary || computeExamSummary(examState.items, examState.answers);
  const items = examState.reviewMode === "wrong"
    ? examState.items.filter((item) => !isAnswerCorrect(item, examState.answers[item.id]))
    : examState.items;
  app.innerHTML = `<section class="hero-card exam-result">
    <div class="split"><div><span class="muted">模考完成</span><h1>${summary.score}/${summary.total}</h1><p>正确率 ${Math.round(summary.pct)}% · 用时 ${formatDuration(examState.usedSeconds)}</p></div><div class="score-ring">${Math.round(summary.pct)}%</div></div>
    <div class="chapter-scores">${CHAPTERS.map((chapter) => `<div><span>${chapter}</span><b>${summary.byChapter[chapter].correct}/${summary.byChapter[chapter].total}</b></div>`).join("")}</div>
    <div class="card-actions"><button class="button primary" data-new-exam>再来一套</button><a class="button" href="#/wrong">去错题本</a></div>
  </section>
  <div class="review-toolbar"><button class="${examState.reviewMode === "all" ? "active" : ""}" data-review="all">全部 ${examState.items.length} 题</button><button class="${examState.reviewMode === "wrong" ? "active" : ""}" data-review="wrong">仅看错题 ${examState.items.length - summary.score}</button></div>
  <div class="review-list">${items.map((item) => {
    const answer = examState.answers[item.id] ?? (item.type === "multi" ? [] : "");
    const correct = isAnswerCorrect(item, answer);
    const actualText = Array.isArray(answer) ? (answer.length ? answer.join(", ") : "未作答") : (answer || "未作答");
    const expectedText = Array.isArray(item.answer) ? item.answer.join(", ") : item.answer;
    return `<article class="review-card card ${correct ? "review-ok" : "review-bad"}">
      <div class="split"><b>${escapeHtml(item.source)} · ${escapeHtml(item.chapter)}</b><span class="tag ${correct ? "ok" : "bad"}">${correct ? "正确" : "答错了"}</span></div>
      <div class="question-stem">${rich(item.stem)}</div>
      ${figureHtml(item)}
      <p>你的答案：<strong>${escapeHtml(actualText)}</strong> · 标准答案：<strong>${escapeHtml(expectedText)}</strong></p>
      <div class="answer-box">${rich(item.explanation)}${item.errataNote ? `<div class="errata-note"><b>勘误提醒</b><div>${rich(item.errataNote)}</div></div>` : ""}</div>
    </article>`;
  }).join("") || `<div class="empty card">全部答对，没有错题。</div>`}</div>`;

  document.querySelector("[data-new-exam]").addEventListener("click", () => {
    createExam();
    renderExamPage();
  });
  app.querySelectorAll("[data-review]").forEach((button) => button.addEventListener("click", () => {
    examState.reviewMode = button.dataset.review;
    renderExamResult();
  }));
  bindLightbox(app);
}

function createExam() {
  examState.items = pickExamQuestions(DATA.objective.questions, 20);
  examState.index = 0;
  examState.answers = {};
  examState.remainingMs = EXAM_DURATION_MS;
  examState.deadline = Date.now() + EXAM_DURATION_MS;
  examState.usedSeconds = 0;
  examState.submitted = false;
  examState.summary = null;
}

function startExamTimer() {
  stopExamTimer({ pause: false });
  if (examState.deadline <= 0) examState.deadline = Date.now() + examState.remainingMs;
  updateExamTimerDisplay();
  examTimer = setInterval(() => {
    if (examRemainingSeconds() <= 0) {
      submitExam();
      return;
    }
    updateExamTimerDisplay();
  }, 1000);
}

function renderExamPage() {
  if (!examState.items.length) createExam();
  if (examState.submitted) {
    renderExamResult();
    return;
  }
  app.innerHTML = `<section class="exam-header"><div><div class="hero-kicker"><span class="tier-pill tier-pill-secondary">第二梯队 · 限时模考</span></div><span class="muted">20 题分层抽题 · 30 分钟</span><h1>限时仿真模考</h1></div><div class="exam-status"><strong id="exam-timer">30:00</strong><span id="exam-count">已作答 0/20</span><button class="button ghost" data-redraw-exam>重新抽题</button><button class="button primary" data-submit-exam>立即交卷</button></div></section>
    <div class="exam-layout"><div id="exam-question"></div><aside class="question-nav card"><b>题号导航</b><div class="number-grid"></div><div class="legend"><span class="current-dot">当前题</span><span class="answered-dot">已答</span><span>未答</span></div></aside></div>`;
  renderExamWorkspace();
  document.querySelector("[data-submit-exam]").addEventListener("click", () => {
    const form = document.querySelector(".exam-form");
    const currentItem = examState.items[examState.index];
    if (form && currentItem) examState.answers[currentItem.id] = normalizeSelection(currentItem, form);
    const missing = examState.items.length - examAnswerCount();
    if (missing > 0 && !window.confirm(`还有 ${missing} 题未作答，确认立即交卷？`)) return;
    submitExam();
  });
  document.querySelector("[data-redraw-exam]").addEventListener("click", () => {
    if (examAnswerCount() && !window.confirm("重新抽题将清除当前模考进度，确认继续？")) return;
    createExam();
    renderExamPage();
  });
  startExamTimer();
}

function pageExam() {
  renderExamPage();
}

function renderWrongObjective() {
  const ids = new Set(Object.keys(state().wrong || {}));
  const items = DATA.objective.questions.filter((item) => ids.has(item.id));
  const host = document.querySelector("#wrong-content");
  host.innerHTML = items.length
    ? items.map((item) => renderQuestionCard(item, { wrongMode: true })).join("")
    : `<div class="empty card">当前没有客观错题。</div>`;
  bindQuestionCards(host, renderWrong);
  bindLightbox(host);
}

function renderWrongClassify() {
  const current = state();
  const ids = new Set(Object.keys(current.classifyWrong || {}));
  const items = DATA.classify.languages.filter((item) => ids.has(item.id));
  const host = document.querySelector("#wrong-content");
  host.innerHTML = items.length
    ? items.map((item) => renderClassifyCard(item, { wrongMode: true })).join("")
    : `<div class="empty card">当前没有分类错题。</div>`;
  bindClassifyCards(host, renderWrong);
}

function renderWrongCards() {
  const current = state();
  const items = DATA.cards.cards.filter((card) => ["fuzzy", "retry"].includes(current.assessments?.[card.id]));
  const host = document.querySelector("#wrong-content");
  host.innerHTML = items.length ? `<div class="cards-column">${items.map((card) => {
    const status = current.assessments?.[card.id];
    const starred = isCardStarred(card.id);
    return `<article class="proof-card card" data-card="${escapeHtml(card.id)}">
      <div class="question-meta"><span class="tag">${escapeHtml(KIND_LABELS[card.kind] || card.kind)}</span><span class="tag bad">${status === "retry" ? "需再练" : "模糊"}</span><span>${escapeHtml(card.priority)}</span></div>
      <h2>${escapeHtml(card.title)}</h2>
      <p class="prompt">${rich(card.prompt)}</p>
      ${renderCardDetails(card, "展开复习骨架与采分点")}
      <div class="card-actions"><button class="button ghost" type="button" data-action="card-star" aria-pressed="${starred}">${favoriteLabel(starred)}</button><button class="button primary" type="button" data-master-card>标记已掌握并移出</button></div>
    </article>`;
  }).join("")}</div>` : `<div class="empty card">当前没有薄弱证明卡。</div>`;

  host.querySelectorAll("[data-master-card]").forEach((button) => button.addEventListener("click", () => {
    setSelfAssessment(button.closest("[data-card]").dataset.card, "mastered");
    renderWrong();
    updateBadge();
  }));
  host.querySelectorAll("[data-action='card-star']").forEach((button) => button.addEventListener("click", () => {
    toggleCardStar(button.closest("[data-card]").dataset.card);
    renderWrong();
  }));
}

function renderFavorites() {
  const current = state();
  const objective = DATA.objective.questions.filter((item) => isStarred(item.id));
  const classify = DATA.classify.languages.filter((item) => isClassifyStarred(item.id));
  const cards = DATA.cards.cards.filter((card) => isCardStarred(card.id));
  const host = document.querySelector("#wrong-content");
  host.innerHTML = `
    <section class="favorites-section">
      <div class="split"><h2>客观题收藏 <span class="muted">${objective.length}</span></h2></div>
      <div class="favorites-objective">${objective.map((item) => renderQuestionCard(item)).join("") || `<div class="empty card">暂无客观题收藏。</div>`}</div>
    </section>
    <section class="favorites-section">
      <div class="split"><h2>分类题收藏 <span class="muted">${classify.length}</span></h2></div>
      <div class="favorites-classify">${classify.map((item) => renderClassifyCard(item)).join("") || `<div class="empty card">暂无分类题收藏。</div>`}</div>
    </section>
    <section class="favorites-section">
      <div class="split"><h2>证明卡收藏 <span class="muted">${cards.length}</span></h2></div>
      <div class="cards-column">${cards.map((card) => {
        const assessment = current.assessments?.[card.id];
        return `<article class="proof-card card" data-card="${escapeHtml(card.id)}">
          <div class="question-meta"><span class="tag">${escapeHtml(KIND_LABELS[card.kind] || card.kind)}</span><span>${escapeHtml(card.priority)}</span>${assessment ? `<span class="tag ${assessment === "mastered" ? "ok" : "bad"}">${assessment === "mastered" ? "已掌握" : assessment === "retry" ? "需再练" : "模糊"}</span>` : ""}</div>
          <h2>${escapeHtml(card.title)}</h2>
          <p class="prompt">${rich(card.prompt)}</p>
          ${renderCardDetails(card, "展开复习骨架与采分点")}
          <div class="card-source">${escapeHtml(card.source)}${card.pdfPage ? ` · 60 页分类题集 p.${escapeHtml(card.pdfPage)}` : ""}</div>
          <div class="card-actions assessment-actions"><button class="button ghost" type="button" data-action="card-star" aria-pressed="true">${favoriteLabel(true)}</button>${["mastered", "fuzzy", "retry"].map((status) => `<button class="button ${assessment === status ? "primary" : ""}" type="button" data-favorite-assess="${status}">${status === "mastered" ? "已掌握" : status === "fuzzy" ? "模糊" : "需再练"}</button>`).join("")}</div>
        </article>`;
      }).join("") || `<div class="empty card">暂无证明卡收藏。</div>`}</div>
    </section>`;

  bindQuestionCards(host.querySelector(".favorites-objective"), renderFavorites);
  bindLightbox(host);
  bindClassifyCards(host.querySelector(".favorites-classify"), renderFavorites);
  host.querySelectorAll("[data-favorite-assess]").forEach((button) => button.addEventListener("click", () => {
    const id = button.closest("[data-card]").dataset.card;
    const status = button.dataset.favoriteAssess;
    setSelfAssessment(id, status);
    if (isNeedsReviewCardStatus(status)) autoStarCard(id);
    renderFavorites();
    updateBadge();
  }));
  host.querySelectorAll("[data-action='card-star']").forEach((button) => button.addEventListener("click", () => {
    toggleCardStar(button.closest("[data-card]").dataset.card);
    renderFavorites();
  }));
}

function renderWrong() {
  const current = state();
  const objectiveCount = Object.keys(current.wrong || {}).length;
  const classifyCount = Object.keys(current.classifyWrong || {}).length;
  const cardCount = DATA.cards.cards.filter((card) => ["fuzzy", "retry"].includes(current.assessments?.[card.id])).length;
  const countTrue = (map) => Object.values(map || {}).filter((value) => value === true).length;
  const favoriteCount = countTrue(current.stars) + countTrue(current.classifyStars) + countTrue(current.cardStars);
  app.innerHTML = `<section class="hero compact-hero"><div><h1>错题与收藏</h1><p>集中重做错题与收藏内容，支持本地进度 JSON 备份迁移。</p></div><div class="card-actions"><button class="button" type="button" data-export>导出 JSON</button><label class="button">导入 JSON<input type="file" accept="application/json" data-import hidden></label><button class="button danger" type="button" data-reset>清空本地进度</button></div></section>
    <div class="toolbar"><label class="switch"><input id="auto-star-wrong" type="checkbox" ${getAutoStarWrong() ? "checked" : ""}>做错自动收藏</label></div>
    <div class="wrong-tabs"><button class="${wrongView.section === "objective" ? "active" : ""}" data-wrong-section="objective">客观错题 <b>${objectiveCount}</b></button><button class="${wrongView.section === "classify" ? "active" : ""}" data-wrong-section="classify">分类错题 <b>${classifyCount}</b></button><button class="${wrongView.section === "cards" ? "active" : ""}" data-wrong-section="cards">薄弱证明卡 <b>${cardCount}</b></button><button class="${wrongView.section === "favorites" ? "active" : ""}" data-wrong-section="favorites">我的收藏 <b>${favoriteCount}</b></button></div>
    <div id="wrong-content"></div>`;
  app.querySelectorAll("[data-wrong-section]").forEach((button) => button.addEventListener("click", () => {
    wrongView.section = button.dataset.wrongSection;
    history.replaceState(null, "", `#/wrong/${wrongView.section}`);
    renderWrong();
  }));
  document.querySelector("[data-export]").addEventListener("click", () => {
    const blob = new Blob([exportState()], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "toc-exercises-progress.json";
    anchor.click();
    URL.revokeObjectURL(url);
  });
  document.querySelector("[data-import]").addEventListener("change", async (event) => {
    const input = event.target;
    const file = input.files?.[0];
    if (!file) return;
    try {
      if (!window.confirm("导入 JSON 将覆盖当前浏览器的全部答题、错题与自评进度，确认继续？")) return;
      importState(await file.text());
      renderWrong();
      updateBadge();
    } catch (error) {
      window.alert(error.message);
    } finally {
      input.value = "";
    }
  });
  document.querySelector("[data-reset]").addEventListener("click", () => {
    if (!window.confirm("将清空本浏览器中的全部答题、错题与证明卡自评记录，建议先导出 JSON 备份。是否继续？")) return;
    if (!window.confirm("请再次确认：清空后无法恢复，确定立即清空？")) return;
    resetState();
    renderWrong();
    updateBadge();
  });
  document.querySelector("#auto-star-wrong").addEventListener("change", (event) => {
    setAutoStarWrong(event.target.checked);
  });
  if (wrongView.section === "objective") renderWrongObjective();
  if (wrongView.section === "classify") renderWrongClassify();
  if (wrongView.section === "cards") renderWrongCards();
  if (wrongView.section === "favorites") renderFavorites();
}

function route() {
  stopExamTimer({ pause: true });
  const resolved = resolveRoute(location.hash);
  const params = parseRouteQuery(location.hash);
  if (resolved.page === "bank") {
    bankView.scope = resolved.sub;
    bankView.chapter = CHAPTERS.includes(params.chapter) ? params.chapter : "";
    bankView.sourceGroup = params.sourceGroup || "";
    bankView.type = Object.prototype.hasOwnProperty.call(TYPE_LABELS, params.type) ? params.type : "";
    bankView.status = ["unanswered", "wrong", "correct", "starred"].includes(params.status) ? params.status : "";
    bankView.query = String(params.q || "").trim().toLowerCase();
    bankView.visible = 20;
    bankView.all = false;
  } else if (resolved.page === "classify") {
    classifyView.section = resolved.sub;
    if (resolved.sub === "languages") {
      if (CLASSIFY_CATEGORIES.includes(params.category)) {
        classifyView.languageMode = "table";
        classifyView.tableCategory = params.category;
      } else {
        classifyView.languageMode = params.mode === "table" ? "table" : "practice";
        classifyView.tableCategory = "";
      }
      classifyView.languageFilter = ["all", "unanswered", "wrong"].includes(params.filter) ? params.filter : "all";
    }
  } else if (resolved.page === "cards") {
    cardView.kind = ["all", "theorem", "mechanism", "reduction"].includes(params.kind) ? params.kind : "all";
    cardView.assessment = ["all", "unrated", "mastered", "fuzzy", "retry"].includes(params.assessment) ? params.assessment : "all";
  } else if (resolved.page === "wrong") {
    wrongView.section = resolved.sub;
  }
  const activeKey = resolved.page;
  document.querySelectorAll(".nav a").forEach((link) => link.classList.toggle("active", link.getAttribute("href") === `#/${activeKey}`));
  ({ home: pageHome, bank: pageBank, classify: pageClassify, cards: pageCards, exam: pageExam, wrong: renderWrong }[activeKey] || pageHome)();
  updateBadge();
  renderMath(app);
  app.focus({ preventScroll: true });
}

window.addEventListener("hashchange", route);
window.addEventListener("toc-state-changed", updateBadge);
setupTheme();
loadData().then(route).catch((error) => {
  app.innerHTML = `<div class="empty card">数据加载失败：${escapeHtml(error.message)}</div>`;
});
