# 股記（guji）

結合**台股記帳、投資筆記、觀察股**的 Windows 桌面應用程式。

每檔股票一條時間軸，從觀察、買進到賣出都留下紀錄：買進時寫下理由，賣出時自動帶出來對照。資料全部存在自己的電腦。

> 目前為規劃階段，尚未開始開發。

## 文件

- [決策紀錄](docs/decisions.md)：定位、技術選型、待確認事項
- [功能清單](docs/features.md)：v0.1 到 v1.0 的完整功能
- [資料表設計](docs/database.md)：schema 與損益計算規則
- [損益標準答案](docs/golden-cases.md)：計算案例與進位規則
- [程式識別與資料保存](docs/app-data.md)：資料位置、升級與自動備份
- [介面設計](docs/design.md)：風格規則與畫面草圖
- [市場資料來源](docs/market-data.md)：股價來源、授權與更新規則
- [開發流程](docs/workflow.md)：任務、驗收與平行開發規則
- [v0.1 任務清單](docs/tasks.md)：各任務的範圍與驗收條件
- [Git 守則](docs/git.md)：commit、分支與發布規範

## 技術

Tauri 2 + React + TypeScript + SQLite

## 資料來源

股價資料來自臺灣證券交易所與證券櫃檯買賣中心，依[政府資料開放授權條款第 1 版](https://data.gov.tw/license)使用。

## 授權

本專案以 [GPL-3.0](LICENSE) 授權。
