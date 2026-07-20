const puppeteer = require('puppeteer-extra');
const StealthPlugin = require('puppeteer-extra-plugin-stealth');
puppeteer.use(StealthPlugin());

let globalBrowser = null;
const warmedUpDomains = new Set();

/**
 * Introduces a random human-like delay with jitter and occasional long pauses.
 */
async function humanDelay(minMs = 1500, maxMs = 4500, longPauseChance = 0.10) {
  let delay = minMs + Math.random() * (maxMs - minMs);
  if (Math.random() < longPauseChance) {
    delay += 5000 + Math.random() * 7000; // Simulates stopping to read
  }
  await new Promise(r => setTimeout(r, delay));
}

/**
 * Retrieves the browser instance. Launches a physical (headless: false) browser
 * but positions it off-screen to avoid interrupting the user while achieving
 * 100% zero-detection against WAFs.
 */
async function getBrowser() {
  if (globalBrowser) {
    try {
      // Check if browser is still responsive
      await globalBrowser.targets();
      return globalBrowser;
    } catch (e) {
      console.log('[BrowserFetcher] Browser disconnected or crashed. Restarting...');
      try {
        await globalBrowser.close();
      } catch (err) { /* ignore */ }
      globalBrowser = null;
      globalBrowserInitPromise = null;
    }
  }

  const launchArgs = [
    '--disable-blink-features=AutomationControlled',
    '--no-sandbox',
    '--disable-setuid-sandbox',
    '--disable-infobars',
    '--disable-dev-shm-usage',
    '--disable-extensions',
    '--window-position=-10000,-10000' // Hide the window completely off-screen
  ];

  // Randomize window size on startup to mimic real display bounds
  const widths = [1280, 1366, 1440, 1600, 1920];
  const heights = [720, 768, 900, 1080];
  const w = widths[Math.floor(Math.random() * widths.length)];
  const h = heights[Math.floor(Math.random() * heights.length)];
  launchArgs.push(`--window-size=${w},${h}`);

  console.log('[BrowserFetcher] Launching off-screen physical browser for zero-detection...');
  
  if (!globalBrowserInitPromise) {
    globalBrowserInitPromise = puppeteer.launch({
      executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
      headless: false, // Must be false to spoof physical rendering pipelines
      args: launchArgs,
      userDataDir: './scraper_chrome_profile', // Isolated profile so it doesn't conflict with user's Chrome
      defaultViewport: null // Let the window size set the viewport natively
    }).then(browser => {
      globalBrowser = browser;
      return browser;
    }).catch(err => {
      globalBrowserInitPromise = null;
      throw err;
    });
  }

  return await globalBrowserInitPromise;
}

let globalBrowserInitPromise = null;

const { requestHtmlFromExtension } = require('./extensionServer');

/**
 * Fetches the HTML content of a page.
 * Primary Method: Sends request to Chrome Extension for 100% zero-detection.
 * Fallback Method: Uses local Puppeteer if extension is not connected.
 * @param {string} url The target page URL
 * @param {object} options Configuration options (headless, delay, headers)
 * @returns {Promise<string|object>} The parsed page HTML or session object
 */
async function fetchPageHtml(url, options = {}) {
  const log = (msg) => {
    console.log(msg);
    if (options.logHandler) options.logHandler('INFO', msg.replace('[BrowserFetcher] ', ''));
  };

  try {
    log(`[BrowserFetcher] Attempting to scrape via Chrome Extension: ${url}`);
    const data = await requestHtmlFromExtension(url, options);
    log(`[BrowserFetcher] Extension scrape successful!`);
    
    if (options.returnSessionData) {
      return data;
    }
    return data.html;
  } catch (extErr) {
    log(`[BrowserFetcher] Extension scrape failed or not connected: ${extErr.message}`);
    log(`[BrowserFetcher] Falling back to local Puppeteer...`);
  }

  const isHeadless = options.headless !== undefined ? options.headless : true;
  
  let browser;
  let isShared = false;
  
  if (isHeadless) {
    browser = await getBrowser();
    isShared = true;
  } else {
    const launchArgs = [
      '--disable-blink-features=AutomationControlled',
      '--no-sandbox',
      '--disable-setuid-sandbox',
      '--disable-infobars',
      '--disable-dev-shm-usage',
      '--disable-extensions'
    ];
    // Randomize window size for non-headless too
    const widths = [1280, 1366, 1440, 1600, 1920];
    const heights = [720, 768, 900, 1080];
    const w = widths[Math.floor(Math.random() * widths.length)];
    const h = heights[Math.floor(Math.random() * heights.length)];
    launchArgs.push(`--window-size=${w},${h}`);

    browser = await puppeteer.launch({
      executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
      headless: false,
      args: launchArgs,
      defaultViewport: null
    });
  }

  let page = null;
  let context = null;
  try {
    page = await browser.newPage();

    const userAgentsList = [
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/121.0.0.0 Safari/537.36',
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/121.0.0.0 Safari/537.36',
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
    ];
    const randomUserAgent = userAgentsList[Math.floor(Math.random() * userAgentsList.length)];
    const userAgent = options.userAgent || randomUserAgent;
    await page.setUserAgent(userAgent);

    if (options.isMobile) {
      await page.setViewport({ width: 375, height: 812, isMobile: true, hasTouch: true });
    }

    const defaultHeaders = {
      'Accept-Language': 'en-US,en;q=0.9',
      'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,image/apng,*/*;q=0.8',
      'upgrade-insecure-requests': '1'
    };
    
    if (!options.isMobile) {
      defaultHeaders['sec-ch-ua'] = '"Chromium";v="122", "Not(A:Brand";v="24", "Google Chrome";v="122"';
      defaultHeaders['sec-ch-ua-mobile'] = '?0';
      defaultHeaders['sec-ch-ua-platform'] = '"Windows"';
    }

    await page.setExtraHTTPHeaders(Object.assign(defaultHeaders, options.headers || {}));

    // Determine the homepage of the target domain for session initialization
    let homeUrl = null;
    try {
      const parsedUrl = new URL(url);
      const hostname = parsedUrl.hostname.toLowerCase();
      if (hostname.includes('flipkart.')) {
        homeUrl = `https://${hostname}/`;
      } else if (hostname.includes('amazon.')) {
        homeUrl = `${parsedUrl.protocol}//${hostname}/`;
      } else if (hostname.includes('myntra.')) {
        homeUrl = `https://${hostname}/`;
      } else if (hostname.includes('google.')) {
        homeUrl = `https://${hostname}/maps/`;
      } else if (hostname.includes('trustpilot.')) {
        homeUrl = `${parsedUrl.protocol}//${hostname}/`;
      }
    } catch (e) { /* ignore */ }

    // Multi-step navigation: visit homepage first to acquire session cookies
    let hostname = '';
    try { hostname = new URL(url).hostname.toLowerCase(); } catch (e) {}
    const forceWarmup = hostname.includes('amazon.') || hostname.includes('flipkart.') || hostname.includes('trustpilot.');
    
    if (homeUrl && (forceWarmup || !warmedUpDomains.has(homeUrl))) {
      log(`[BrowserFetcher] Initializing session via homepage: ${homeUrl}`);
      try {
        await page.goto(homeUrl, { waitUntil: 'domcontentloaded', timeout: 30000 });
        const dwellTime = 3000 + Math.random() * 2000;
        await new Promise(resolve => setTimeout(resolve, dwellTime));
        warmedUpDomains.add(homeUrl);
      } catch (e) {
        log(`[BrowserFetcher] Warning: homepage initialization failed: ${e.message}`);
      }
    }

    // Navigate to the actual target reviews URL
    log(`[BrowserFetcher] Navigating to target: ${url}`);
    let retryCount = 0;
    while (retryCount < 2) {
      try {
        await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 });
        break;
      } catch (err) {
        if (err.message.includes('ERR_SSL_BAD_RECORD_MAC_ALERT') && retryCount < 1) {
          log(`[BrowserFetcher] SSL Mac Alert encountered. Retrying navigation...`);
          retryCount++;
          await new Promise(r => setTimeout(r, 2000));
        } else {
          throw err;
        }
      }
    }

    // Wait for the page WAF challenges/redirects to stabilize
    const defaultDelay = homeUrl && warmedUpDomains.has(homeUrl) ? 1500 : 8000;
    const delay = options.delay !== undefined ? options.delay : defaultDelay;
    if (delay > 0) {
      await new Promise(resolve => setTimeout(resolve, delay));
    }

    let html = await page.content();
    let title = '';
    try {
      title = await page.title();
    } catch (e) {}

    const cfSignatures = [
      'cf-browser-verification',
      'verify you are human',
      'challenge-platform',
      'just a moment',
      'checking your browser',
      'verifying your connection',
      'ddos protection'
    ];

    const hasCf = cfSignatures.some(sig => html.toLowerCase().includes(sig) || title.toLowerCase().includes(sig));
    if (hasCf) {
      log(`[BrowserFetcher] Cloudflare/WAF challenge page detected ("${title}"). Polling for bypass redirect...`);
      let bypassed = false;
      // Poll every 3 seconds, up to 6 times (18s total)
      for (let attempt = 0; attempt < 6; attempt++) {
        await new Promise(resolve => setTimeout(resolve, 3000));
        html = await page.content();
        let currentTitle = '';
        try {
          currentTitle = await page.title();
        } catch (e) {}
        const currentHasCf = cfSignatures.some(sig => html.toLowerCase().includes(sig) || currentTitle.toLowerCase().includes(sig));
        if (!currentHasCf) {
          log(`[BrowserFetcher] Cloudflare/WAF bypassed successfully. Redirected to: ${page.url()}`);
          bypassed = true;
          break;
        }
      }
      if (!bypassed) {
        log('[BrowserFetcher] Cloudflare/WAF bypass attempt timed out.');
      }
    }

    if (options.onPage) {
      try {
        await options.onPage(page);
      } catch (err) {
        log(`[BrowserFetcher] onPage execution error: ${err.message}`);
      }
    }

    if (options.returnSessionData) {
      const cookies = await page.cookies();
      const userAgent = await page.evaluate(() => navigator.userAgent);
      html = await page.content();
      return { html, cookies, userAgent };
    }

    html = await page.content();
    return html;
  } finally {
    if (page) {
      try {
        await page.close();
      } catch (e) { /* ignore */ }
    }
    if (context) {
      try {
        await context.close();
      } catch (e) { /* ignore */ }
    }
    if (!isShared && browser) {
      try {
        await browser.close();
      } catch (e) { /* ignore */ }
    }
  }
}

module.exports = {
  fetchPageHtml,
  humanDelay
};
