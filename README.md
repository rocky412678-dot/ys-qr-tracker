# YS QR Tracker

有限会社山本ステンレス向けの工程進捗・検収確認 Web アプリ（Vite + React + TypeScript）。

## セットアップ

```bash
npm install
cp .env.example .env
# .env の VITE_GAS_API_URL を Google Apps Script Web App URL に置き換え
npm run dev
```

## 画面

| パス | 用途 |
| --- | --- |
| `/` `/new` | 案件登録・一覧（受注金額 / 見積変動費 / T） |
| `/tvc?order={orderId}` | 変動費ログ・スループット管理（PIN） |
| `/internal?order={orderId}` | 現場工程更新（初回のみ4桁PIN） |
| `/customer?order={orderId}` | お客様検収 |
| `/print?order={orderId}` | A4印刷用QRカード |

現場PINは Apps Script の `verify_pin` で検証し、成功後に localStorage へ保存します。

## API

- `GET ${VITE_GAS_API_URL}?mode=list`
- `GET ${VITE_GAS_API_URL}?order={orderId}&mode=internal|customer`
- `POST ${VITE_GAS_API_URL}`  
  `Content-Type: text/plain;charset=utf-8` + `JSON.stringify(payload)`（CORSプリフライト回避）  
  `type`: `verify_pin` / `create_order` / `add_tvc` / `process_update` / `customer_acceptance`
