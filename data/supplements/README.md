# Supplements 目录（增量题库挂入点）

本目录用于无损挂入后续新增小测或模考题（例如 12-29 郑乾 L16 20 题闭卷模拟小测）。

## 增量格式

新增任意 `*.json` 文件（如 `zq26-l16-mock.json`），结构为：

```json
{
  "sourceId": "zq26-l16-mock",
  "title": "26-27 郑乾 L16 闭卷模考（20题）",
  "questions": [
    {
      "id": "zq26-l16-01",
      "source": "26-27 郑乾 L16 模考 #1",
      "sourceGroup": "26-27 郑乾 L16 模考",
      "chapter": "Ch5",
      "type": "tf",
      "stem": "...",
      "options": [{"key": "T", "text": "True"}, {"key": "F", "text": "False"}],
      "answer": "F",
      "explanation": "...",
      "tags": ["Ch5", "模考"]
    }
  ]
}
```

运行 `python scripts/build_bank.py --merge-supplements` 会按 `id` 稳定追加新题到 `data/objective-bank.json`（绝不改动已有题目的 `id`），随后运行 `python scripts/verify.py` 和 `python scripts/build_pages.py` 即可重新校验与构建。
