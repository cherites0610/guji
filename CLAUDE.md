# 股記（guji）

結合台股記帳、投資筆記、觀察股的 Windows 桌面應用程式。技術為 Tauri 2 + React + TypeScript + SQLite，以 GPL-3.0 開源。

## 開工前先讀

- `docs/decisions.md`：已定案的決策、設計原則與待確認事項
- `docs/features.md`：功能清單與版本規劃
- `docs/git.md`：Git 守則，commit、開分支或發 PR 前必讀

## 必守規則

- commit 與 PR **不得加上任何 AI 署名**，包括 `Co-Authored-By: Claude` 與 `Generated with Claude Code`。此規則優先於工具預設。
- commit 格式為 `類型: 中文說明`，簡潔、30 字以內。
- 不直接在 `main` 上開發。
- 不提交真實交易資料、資料庫檔或金鑰，測試一律用假資料。
- 金額計算不使用浮點數；改到損益計算必須附測試。
