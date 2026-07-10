# BSE Live Price Proxy Server

Backend proxy to fetch live stock prices from BSE India (bypasses CORS).

## Setup

```bash
cd bse-proxy
npm install
npm start
```

Server runs on `http://localhost:3001`

## API Endpoints

### 1. Get Live Price (Single Stock)
```
GET /api/quote/:bseCode
```
Example:
```bash
curl http://localhost:3001/api/quote/500325
```

### 2. Get Detailed Quote
```
GET /api/quote-details/:bseCode
```
Example:
```bash
curl http://localhost:3001/api/quote-details/500325
```
Response:
```json
{
  "success": true,
  "bseCode": "500325",
  "ltp": 2920.50,
  "change": 25.30,
  "pctChange": 0.87,
  "high": 2935.00,
  "low": 2890.00,
  "open": 2895.00,
  "prevClose": 2895.20,
  "volume": 1234567,
  "companyName": "RELIANCE INDUSTRIES LTD."
}
```

### 3. Bulk Quotes (Multiple Stocks)
```
POST /api/quotes/bulk
Content-Type: application/json

{
  "bseCodes": ["500325", "532174", "500180"]
}
```
Example:
```bash
curl -X POST http://localhost:3001/api/quotes/bulk \
  -H "Content-Type: application/json" \
  -d '{"bseCodes": ["500325", "532174", "500180"]}'
```

### 4. Search Stocks
```
GET /api/search/:query
```
Example:
```bash
curl http://localhost:3001/api/search/reliance
```

## Common BSE Codes

| Company | BSE Code |
|---------|----------|
| Reliance | 500325 |
| HDFC Bank | 500180 |
| Infosys | 500209 |
| TCS | 532540 |
| ICICI Bank | 532174 |

## Frontend Usage

```javascript
// Fetch live price
const response = await fetch('http://localhost:3001/api/quote-details/500325');
const data = await response.json();
console.log(`Reliance LTP: ₹${data.ltp}`);

// Bulk fetch
const bulkResponse = await fetch('http://localhost:3001/api/quotes/bulk', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ bseCodes: ['500325', '500180', '532174'] })
});
const bulkData = await bulkResponse.json();
```
