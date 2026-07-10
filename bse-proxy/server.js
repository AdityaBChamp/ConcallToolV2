const express = require('express');
const cors = require('cors');
const axios = require('axios');

const app = express();
const PORT = 3001;

// Enable CORS for frontend
app.use(cors());
app.use(express.json());

// BSE API Base URL
const BSE_API_BASE = 'https://api.bseindia.com/BseIndiaAPI/api';

// Headers to mimic browser request
const BSE_HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
  'Accept': 'application/json',
  'Referer': 'https://www.bseindia.com/',
  'Origin': 'https://www.bseindia.com'
};

/**
 * GET /api/quote/:bseCode
 * Get live price for a single stock by BSE code
 * Example: GET /api/quote/500325 (Reliance)
 */
app.get('/api/quote/:bseCode', async (req, res) => {
  try {
    const { bseCode } = req.params;
    
    const response = await axios.get(
      `${BSE_API_BASE}/StockReachGraph/w?scripcode=${bseCode}&flag=0&fromdate=&todate=&seression=`,
      { headers: BSE_HEADERS }
    );
    
    res.json({
      success: true,
      bseCode,
      data: response.data
    });
  } catch (error) {
    console.error(`Error fetching quote for ${req.params.bseCode}:`, error.message);
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

/**
 * GET /api/quote-details/:bseCode
 * Get detailed stock info including LTP, high, low, volume
 * Example: GET /api/quote-details/500325
 */
app.get('/api/quote-details/:bseCode', async (req, res) => {
  try {
    const { bseCode } = req.params;
    
    const response = await axios.get(
      `${BSE_API_BASE}/getScripHeaderData/w?Ession=&scripcode=${bseCode}`,
      { headers: BSE_HEADERS }
    );
    
    const data = response.data?.Header || response.data;
    
    res.json({
      success: true,
      bseCode,
      ltp: data?.LTP || data?.CurrRate,
      change: data?.Change,
      pctChange: data?.PcntChange,
      high: data?.High,
      low: data?.Low,
      open: data?.Open,
      prevClose: data?.PrevClose,
      volume: data?.TotalQty,
      companyName: data?.ScripName,
      raw: data
    });
  } catch (error) {
    console.error(`Error fetching details for ${req.params.bseCode}:`, error.message);
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

/**
 * POST /api/quotes/bulk
 * Get live prices for multiple stocks
 * Body: { "bseCodes": ["500325", "532174", "500180"] }
 */
app.post('/api/quotes/bulk', async (req, res) => {
  try {
    const { bseCodes } = req.body;
    
    if (!bseCodes || !Array.isArray(bseCodes)) {
      return res.status(400).json({
        success: false,
        error: 'bseCodes array is required'
      });
    }
    
    const results = await Promise.allSettled(
      bseCodes.map(async (bseCode) => {
        const response = await axios.get(
          `${BSE_API_BASE}/getScripHeaderData/w?Session=&scripcode=${bseCode}`,
          { headers: BSE_HEADERS }
        );
        const data = response.data?.Header || response.data;
        return {
          bseCode,
          ltp: data?.LTP || data?.CurrRate,
          change: data?.Change,
          pctChange: data?.PcntChange,
          companyName: data?.ScripName
        };
      })
    );
    
    const quotes = results.map((result, index) => {
      if (result.status === 'fulfilled') {
        return result.value;
      }
      return {
        bseCode: bseCodes[index],
        error: result.reason?.message || 'Failed to fetch'
      };
    });
    
    res.json({
      success: true,
      count: quotes.length,
      quotes
    });
  } catch (error) {
    console.error('Error in bulk quotes:', error.message);
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

/**
 * GET /api/search/:query
 * Search for stocks by name or code
 * Example: GET /api/search/reliance
 */
app.get('/api/search/:query', async (req, res) => {
  try {
    const { query } = req.params;
    
    const response = await axios.get(
      `${BSE_API_BASE}/Suggest/w?flag=0&query=${encodeURIComponent(query)}`,
      { headers: BSE_HEADERS }
    );
    
    res.json({
      success: true,
      query,
      results: response.data
    });
  } catch (error) {
    console.error(`Error searching for ${req.params.query}:`, error.message);
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

// Health check
app.get('/health', (req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

app.listen(PORT, () => {
  console.log(`BSE Proxy Server running on http://localhost:${PORT}`);
  console.log('\nEndpoints:');
  console.log('  GET  /api/quote/:bseCode        - Get live price');
  console.log('  GET  /api/quote-details/:bseCode - Get detailed quote');
  console.log('  POST /api/quotes/bulk           - Get multiple quotes');
  console.log('  GET  /api/search/:query         - Search stocks');
  console.log('  GET  /health                    - Health check');
});
