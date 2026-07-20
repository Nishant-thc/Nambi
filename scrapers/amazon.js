const cheerio = require('cheerio');
const { fetchPageHtml } = require('../utils/browserFetcher');
const { detectBlocker } = require('../utils/blockerDetector');
const { classifyUrl } = require('../utils/preflightRouter');

/**
 * Parses Amazon URLs to extract ASIN, product name, store detection, and regional hostname.
 */
function parseAmazonUrl(url) {
  let asin = null;
  let productName = 'Amazon Product';
  let isStore = false;
  let hostname = 'www.amazon.com';
  try {
    const urlObj = new URL(url);
    hostname = urlObj.hostname;
    
    // Detect brand store or page URLs
    if (url.includes('/stores/') || url.includes('/page/')) {
      isStore = true;
      const pathParts = urlObj.pathname.split('/');
      const storeIndex = pathParts.indexOf('stores');
      if (storeIndex !== -1 && pathParts[storeIndex + 1]) {
        productName = decodeURIComponent(pathParts[storeIndex + 1]).replace(/-/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
      } else {
        productName = 'Amazon Brand Store';
      }
    } else {
      const asinMatch = url.match(/\/dp\/([A-Z0-9]{10})/i) 
        || url.match(/\/gp\/product\/([A-Z0-9]{10})/i) 
        || url.match(/\/product-reviews\/([A-Z0-9]{10})/i);
      if (asinMatch) asin = asinMatch[1];
      const pathParts = urlObj.pathname.split('/');
      for (let part of pathParts) {
        if (part && !['dp','gp','product','product-reviews','ref'].includes(part) && !/^[A-Z0-9]{10}$/i.test(part)) {
          productName = decodeURIComponent(part).replace(/-/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
          break;
        }
      }
    }
  } catch (e) { /* ignore */ }
  return { asin, productName, isStore, hostname };
}

/**
 * Scrapes standard product reviews from Amazon.
 */
/**
 * Parses Amazon relative or absolute date strings to standard YYYY-MM-DD format.
 */
function parseAmazonDate(dateText) {
  if (!dateText) return '';
  const onMatch = dateText.match(/on\s+(.*)$/i);
  const datePart = onMatch ? onMatch[1].trim() : dateText;
  try {
    const d = new Date(datePart);
    if (!isNaN(d.getTime())) {
      return d.toISOString().split('T')[0];
    }
  } catch (e) {}

  const parts = datePart.split(/\s+/);
  try {
    const cleanDateStr = parts.join(' ').replace(/,/g, '');
    const d = new Date(cleanDateStr);
    if (!isNaN(d.getTime())) {
      return d.toISOString().split('T')[0];
    }
  } catch (e) {}
  return '';
}

/**
 * Scrapes standard product reviews from Amazon.
 */
async function scrapeProductReviews(urlOrObj, maxReviews = 50, logHandler = console.log) {
  const url = typeof urlOrObj === 'object' ? urlOrObj.url : urlOrObj;
  const sortBy = typeof urlOrObj === 'object' ? urlOrObj.sortBy : 'recent';
  const { asin, productName, hostname } = parseAmazonUrl(url);

  if (!asin) {
    throw new Error(`Could not find ASIN in product URL: ${url}`);
  }

  logHandler('INFO', `Live scraping Amazon reviews for product: "${productName}" (ASIN: ${asin}) on ${hostname}`);

  let allReviews = [];
  let pageNum = 1;
  const maxPages = 15; // safety cap of 150 reviews
  let wasRedirectedToSignIn = false;

  while (allReviews.length < maxReviews && pageNum <= maxPages) {
    let reviewsPageUrl = `https://${hostname}/product-reviews/${asin}?pageNumber=${pageNum}`;
    if (sortBy === 'helpful') {
      reviewsPageUrl += '&sortBy=helpful';
    } else if (sortBy === 'recent') {
      reviewsPageUrl += '&sortBy=recent';
    } // top reviews is default (omit sortBy)
    logHandler('INFO', `Fetching Page ${pageNum}: ${reviewsPageUrl}`);
    
    let html;
    try {
      html = await fetchPageHtml(reviewsPageUrl, {
        logHandler,
        headless: true,
        delay: pageNum === 1 ? 5000 : 2500
      });
    } catch (err) {
      logHandler('WARNING', `Failed to load Amazon reviews page ${pageNum}: ${err.message}`);
      break;
    }

    const blocker = detectBlocker(html, '', 'amazon');
    if (blocker.blocked) {
      logHandler('WARNING', `Amazon WAF/CAPTCHA blocker detected on page ${pageNum}: ${blocker.reason}`);
      break;
    }

    if (html.includes('Amazon Sign-In') || /Sign-In/i.test(html)) {
      logHandler('WARNING', `Amazon Sign-In redirection detected on reviews page ${pageNum}.`);
      wasRedirectedToSignIn = true;
      break;
    }

    const $ = cheerio.load(html);
    const reviewElements = $('[data-hook="review"]');

    if (reviewElements.length === 0) {
      logHandler('INFO', `No review elements found on page ${pageNum}. Stopping.`);
      break;
    }

    const pageReviews = [];
    reviewElements.each((i, el) => {
      const $el = $(el);
      const reviewId = $el.attr('id') || `AMZN-${asin}-${pageNum}-${i}`;
      
      const ratingAlt = $el.find('[data-hook="review-star-rating"] .a-icon-alt, .review-rating .a-icon-alt').text();
      const normalizedRatingStr = ratingAlt.replace(',', '.');
      const rating = parseFloat(normalizedRatingStr) || null;

      let title = $el.find('[data-hook="review-title"] span').not('.a-icon-alt').first().text().trim();
      if (!title) {
        title = $el.find('[data-hook="reviewTitle"]').first().text().trim();
      }

      let text = $el.find('[data-hook="review-body"] span').text().trim();
      if (!text) {
        text = $el.find('[data-hook="reviewRichContentContainer"]').text().trim();
      }
      if (!text) {
        text = $el.find('[data-hook="reviewText"]').text().trim();
      }

      const author = $el.find('.a-profile-name').text().trim() || 'Anonymous';
      const dateText = $el.find('[data-hook="review-date"]').text().trim();
      const date = parseAmazonDate(dateText);
      const verified = $el.find('[data-hook="avp-badge"]').text().trim() || '';

      pageReviews.push({
        platform: 'Amazon',
        sourceUrl: url,
        reviewId,
        rating,
        title,
        text,
        author,
        date,
        verified,
        location: hostname.endsWith('.in') ? 'India' : 'United States',
        upVotes: 0,
        downVotes: 0,
        pros: '',
        cons: '',
        jobTitle: '',
        companyRating: ''
      });
    });

    if (pageReviews.length === 0) {
      break;
    }

    allReviews.push(...pageReviews);
    pageNum++;
  }

  // Fallback to scraping the DP product page directly if reviews page is blocked or redirected to sign-in
  if ((allReviews.length === 0 || wasRedirectedToSignIn) && pageNum === 1) {
    logHandler('INFO', `Falling back to scraping reviews directly from Amazon product page: https://${hostname}/dp/${asin}`);
    let dpHtml;
    try {
      dpHtml = await fetchPageHtml(`https://${hostname}/dp/${asin}`, {
        logHandler,
        headless: true
      });
      
      const blocker = detectBlocker(dpHtml, '', 'amazon');
      if (blocker.blocked) {
        logHandler('WARNING', `Amazon fallback page blocked: ${blocker.reason}`);
        return [];
      }
      
      const $ = cheerio.load(dpHtml);
      let reviewElements = $('[data-hook="review"]');
      if (reviewElements.length === 0) {
        reviewElements = $('.review, [id^="customer_review-"], .a-section.review');
      }
      logHandler('INFO', `Found ${reviewElements.length} review elements on product page fallback.`);
      
      reviewElements.each((i, el) => {
        const $el = $(el);
        const reviewId = $el.attr('id') || `AMZN-DP-${asin}-${i}`;
        
        const ratingAlt = $el.find('[data-hook="review-star-rating"] .a-icon-alt, .review-rating .a-icon-alt, .a-icon-star .a-icon-alt').text();
        const normalizedRatingStr = ratingAlt.replace(',', '.');
        const rating = parseFloat(normalizedRatingStr) || null;

        let title = $el.find('[data-hook="review-title"] span').not('.a-icon-alt').first().text().trim();
        if (!title) {
          title = $el.find('[data-hook="reviewTitle"], .review-title, .a-size-base.review-title').first().text().trim();
        }

        let text = $el.find('[data-hook="review-body"] span').text().trim();
        if (!text) {
          text = $el.find('[data-hook="reviewRichContentContainer"]').text().trim();
        }
        if (!text) {
          text = $el.find('[data-hook="reviewText"], .review-text, .review-data').text().trim();
        }
        if (!text) {
          text = $el.find('.review-text-content').text().trim();
        }

        const author = $el.find('.a-profile-name').text().trim() || 'Anonymous';
        const dateText = $el.find('[data-hook="review-date"]').text().trim();
        const date = parseAmazonDate(dateText);
        const verified = $el.find('[data-hook="avp-badge"]').text().trim() || '';

        allReviews.push({
          platform: 'Amazon',
          sourceUrl: url,
          reviewId,
          rating,
          title,
          text,
          author,
          date,
          verified,
          location: hostname.endsWith('.in') ? 'India' : 'United States',
          upVotes: 0,
          downVotes: 0,
          pros: '',
          cons: '',
          jobTitle: '',
          companyRating: ''
        });
      });
    } catch (err) {
      logHandler('WARNING', `Failed to scrape reviews from product details page fallback: ${err.message}`);
    }
  }

  // Deduplicate reviews
  const uniqueReviews = [];
  const seenIds = new Set();
  for (const r of allReviews) {
    if (!seenIds.has(r.reviewId)) {
      seenIds.add(r.reviewId);
      uniqueReviews.push(r);
    }
  }

  logHandler('SUCCESS', `Extracted ${uniqueReviews.length} real reviews for ASIN ${asin}.`);
  return uniqueReviews.slice(0, maxReviews);
}

/**
 * Scrapes reviews for Amazon Store / Brand page by extracting top 10 products.
 */
/**
 * Scrapes reviews for Amazon Store / Brand page by extracting top 10 products.
 */
async function scrapeStoreReviews(urlOrObj, maxReviews = 50, logHandler = console.log) {
  const url = typeof urlOrObj === 'object' ? urlOrObj.url : urlOrObj;
  const { productName, hostname } = parseAmazonUrl(url);
  logHandler('INFO', `Live scraping Amazon Brand Store: "${productName}" on ${hostname}`);

  let storeHtml;
  try {
    storeHtml = await fetchPageHtml(url, {
        logHandler,
      headless: true,
      delay: 5000,
      onPage: async (page) => {
        logHandler('INFO', 'Scrolling store page down to trigger lazy loading of products...');
        await page.evaluate(async () => {
          await new Promise((resolve) => {
            let totalHeight = 0;
            const distance = 250;
            const timer = setInterval(() => {
              const scrollHeight = document.body.scrollHeight;
              window.scrollBy(0, distance);
              totalHeight += distance;
              if (totalHeight >= scrollHeight - window.innerHeight || totalHeight > 6000) {
                clearInterval(timer);
                resolve();
              }
            }, 120);
          });
        });
        await new Promise(resolve => setTimeout(resolve, 3000));
      }
    });
  } catch (err) {
    throw new Error(`Amazon Brand Store fetch error: ${err.message}`);
  }

  const blocker = detectBlocker(storeHtml, '', 'amazon');
  if (blocker.blocked) {
    throw new Error(blocker.reason);
  }

  const productAsins = new Set();
  
  // Extract ASINs from links, data attributes, and embedded script JSON data
  const $ = cheerio.load(storeHtml);
  $('a').each((i, el) => {
    const href = $(el).attr('href') || '';
    const match = href.match(/\/dp\/([A-Z0-9]{10})/i) || href.match(/\/gp\/product\/([A-Z0-9]{10})/i) || href.match(/\/product-reviews\/([A-Z0-9]{10})/i);
    if (match) {
      productAsins.add(match[1]);
    }
  });

  $('[data-asin]').each((i, el) => {
    const asin = $(el).attr('data-asin');
    if (asin && /^[A-Z0-9]{10}$/i.test(asin)) {
      productAsins.add(asin);
    }
  });

  const jsonMatches = storeHtml.match(/"asin"\s*:\s*"([A-Z0-9]{10})"/gi);
  if (jsonMatches) {
    jsonMatches.forEach(m => {
      const match = m.match(/"asin"\s*:\s*"([A-Z0-9]{10})"/i);
      if (match) productAsins.add(match[1]);
    });
  }

  const uniqueAsins = Array.from(productAsins);
  logHandler('INFO', `Found ${uniqueAsins.length} unique products on store page.`);

  if (uniqueAsins.length === 0) {
    throw new Error('DISCOVERY_ZERO_PRODUCTS_AMAZON_STORE');
  }
  
  const targetAsins = uniqueAsins.slice(0, 10);
  logHandler('INFO', `Will scrape reviews for top ${targetAsins.length} products (max 50 reviews each).`);

  const allReviews = [];
  const limit = 3;
  const batches = [];
  for (let i = 0; i < targetAsins.length; i += limit) {
    batches.push(targetAsins.slice(i, i + limit));
  }

  for (let b = 0; b < batches.length; b++) {
    const batch = batches[b];
    logHandler('INFO', `Scraping batch ${b + 1}/${batches.length} of brand products...`);
    const batchResults = await Promise.all(batch.map(async (asin, index) => {
      const globalIdx = b * limit + index + 1;
      const productUrl = `https://${hostname}/dp/${asin}`;
      logHandler('INFO', `[Product ${globalIdx}/${targetAsins.length}] Scraping reviews for ${productUrl}`);
      try {
        const customUrlObj = typeof urlOrObj === 'object' 
          ? { ...urlOrObj, url: productUrl } 
          : { url: productUrl, sortBy: 'recent' };
        return await scrapeProductReviews(customUrlObj, 50, logHandler);
      } catch (e) {
        logHandler('WARNING', `Failed to scrape reviews for product ${asin}: ${e.message}`);
        return [];
      }
    }));
    batchResults.forEach(res => allReviews.push(...res));
  }

  logHandler('SUCCESS', `Aggregated ${allReviews.length} reviews from top store products.`);
  return allReviews;
}

/**
 * Main scraper entry point.
 */
async function scrape(urlOrObj, maxReviews = 50, logHandler = console.log) {
  const url = typeof urlOrObj === 'object' ? urlOrObj.url : urlOrObj;
  const classification = classifyUrl(url);
  if (classification.strategy === 'amazon_storefront_discovery') {
    return scrapeStoreReviews(urlOrObj, maxReviews, logHandler);
  } else {
    return scrapeProductReviews(urlOrObj, maxReviews, logHandler);
  }
}

module.exports = { scrape, parseAmazonUrl };
