const MATH_TOKEN = /(\$\$([\s\S]+?)\$\$|\$([^\n$]+?)\$)/g;

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  }[char]));
}

function formatPlainText(value) {
  return escapeHtml(value)
    .replace(/`([^`\n]+)`/g, "<code>$1</code>")
    .replace(/\*\*([^*\n]+)\*\*/g, "<strong>$1</strong>")
    .replace(/(^|\n)( +)/g, (_, lead, spaces) => `${lead}${"&nbsp;".repeat(spaces.length)}`)
    .replace(/\n/g, "<br>");
}

function renderFormula(expr, displayMode) {
  const katex = globalThis.katex;
  const className = displayMode ? "math-display" : "math-inline";
  if (katex?.renderToString) {
    try {
      return `<span class="${className}">${katex.renderToString(expr, {
        displayMode,
        throwOnError: false,
      })}</span>`;
    } catch {
      return `<span class="${className}">${escapeHtml(expr)}</span>`;
    }
  }
  return `<span class="${className}">${escapeHtml(expr)}</span>`;
}

export function formatRichText(text) {
  const source = String(text ?? "");
  MATH_TOKEN.lastIndex = 0;
  let result = "";
  let cursor = 0;
  let match;
  while ((match = MATH_TOKEN.exec(source))) {
    if (match.index > cursor) result += formatPlainText(source.slice(cursor, match.index));
    const displayMode = match[2] !== undefined;
    result += renderFormula(displayMode ? match[2] : match[3], displayMode);
    cursor = match.index + match[0].length;
  }
  return result + formatPlainText(source.slice(cursor));
}

export function renderMath(root) {
  const documentRef = globalThis.document;
  const NodeFilterRef = globalThis.NodeFilter;
  const katex = globalThis.katex;
  if (!root || !documentRef || !NodeFilterRef || !katex?.render) return;
  const walker = documentRef.createTreeWalker(root, NodeFilterRef.SHOW_TEXT);
  const nodes = [];
  while (walker.nextNode()) {
    const node = walker.currentNode;
    if (node.parentElement?.closest("script,style,code,pre,.katex")) continue;
    if (node.nodeValue?.includes("$")) nodes.push(node);
  }
  for (const node of nodes) {
    const text = node.nodeValue || "";
    MATH_TOKEN.lastIndex = 0;
    let match;
    let cursor = 0;
    let found = false;
    const fragment = documentRef.createDocumentFragment();
    while ((match = MATH_TOKEN.exec(text))) {
      found = true;
      if (match.index > cursor) {
        fragment.append(documentRef.createTextNode(text.slice(cursor, match.index)));
      }
      const displayMode = match[2] !== undefined;
      const target = documentRef.createElement("span");
      target.className = displayMode ? "math-display" : "math-inline";
      try {
        katex.render(displayMode ? match[2] : match[3], target, {
          displayMode,
          throwOnError: false,
        });
      } catch {
        target.textContent = match[0];
      }
      fragment.append(target);
      cursor = match.index + match[0].length;
    }
    if (!found) continue;
    if (cursor < text.length) fragment.append(documentRef.createTextNode(text.slice(cursor)));
    node.parentNode?.replaceChild(fragment, node);
  }
}
