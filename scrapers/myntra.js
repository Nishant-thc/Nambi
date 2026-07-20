const cheerio = require('cheerio');
const { fetchPageHtml } = require('../utils/browserFetcher');
const { detectBlocker } = require('../utils/blockerDetector');
const { classifyUrl } = require('../utils/preflightRouter');

/**
 * Parses a Myntra product URL or reviews URL to extract the Style ID and Product Name.
 * If styleId is not found, returns styleId: null (indicates a brand page).
 */
function parseMyntraUrl(url) {
  let styleId = null;
  let productName = 'Myntra Product';
  try {
    const urlObj = new URL(url);
    const pathParts = urlObj.pathname.split('/');
    
    // Check path parts for a numeric segment of at least 5 digits (Style ID)
    for (let part of pathParts) {
      if (part && /^\d+$/.test(part) && part.length >= 5) {
        styleId = part;
        break;
      }
    }
    
    // Fallback: check query parameters or general path regex
    if (!styleId) {
      const match = url.match(/\/(\d{5,10})(?:\/|$|\?)/);
      if (match) styleId = match[1];
    }

    if (styleId) {
      const styleIdIndex = pathParts.indexOf(styleId);
      if (styleIdIndex > 0) {
        const namePart = pathParts[styleIdIndex - 1];
        if (namePart && !['reviews', 'buy', 'pdp'].includes(namePart) && !/^\d+$/.test(namePart)) {
          productName = decodeURIComponent(namePart.replace(/-/g, ' ').replace(/\+/g, ' ')).replace(/\b\w/g, c => c.toUpperCase());
        }
      }
    } else {
      // It is a brand page. Extract brand name from last part of path
      const lastPart = pathParts[pathParts.length - 1] || pathParts[pathParts.length - 2] || '';
      if (lastPart) {
        productName = decodeURIComponent(lastPart.replace(/-/g, ' ').replace(/\+/g, ' ')).replace(/\b\w/g, c => c.toUpperCase());
      } else {
        productName = 'Myntra Brand Page';
      }
    }
  } catch (e) { /* ignore */ }
  return { styleId, productName };
}

/**
 * Scrapes standard product reviews from Myntra.
 */
async function scrapeProductReviews(urlOrObj, maxReviews = 50, logHandler = console.log) {
  const url = typeof urlOrObj === 'object' ? urlOrObj.url : urlOrObj;
  const sortBy = typeof urlOrObj === 'object' ? urlOrObj.sortBy : 'recent';
  const { styleId, productName } = parseMyntraUrl(url);

  if (!styleId) {
    throw new Error('Invalid Myntra URL. Could not extract Style ID.');
  }

  logHandler('INFO', `Live scraping Myntra reviews for style ID: ${styleId} ("${productName}")`);

  let allReviews = [];
  let pageNum = 1;
  const maxPages = 15; // safety cap of 180 reviews

  while (allReviews.length < maxReviews && pageNum <= maxPages) {
    let targetUrl = `https://www.myntra.com/reviews/${styleId}?page=${pageNum}`;
    if (sortBy === 'recent') {
      targetUrl += '&sortBy=newest';
    } else if (sortBy === 'helpful') {
      targetUrl += '&sortBy=helpful';
    }
    logHandler('INFO', `Fetching Myntra page ${pageNum}: ${targetUrl}`);
    
    let html = "";
    try {
      html = await fetchPageHtml(targetUrl, { logHandler, headless: true, delay: 5000 });
    } catch (err) {
      logHandler('ERROR', `Myntra Product fetch failed or blocked by WAF: ${err.message}`);
      return [];
    }

    const blocker = detectBlocker(html, '', 'myntra');
    if (blocker.blocked) {
      logHandler('WARNING', `Myntra bot protection triggered on page ${pageNum}: ${blocker.reason}. Stopping.`);
      break;
    }

    // Extract window.__myx script content
    const $ = cheerio.load(html);
    let myxText = '';
    $('script').each((i, el) => {
      const text = $(el).html() || '';
      if (text.startsWith('window.__myx = ')) {
        myxText = text;
      }
    });

    if (!myxText) {
      logHandler('WARNING', `Could not find window.__myx script on page ${pageNum}`);
      break;
    }

    let pageReviews = [];
    try {
      const jsonStr = myxText.replace('window.__myx = ', '').replace(/;$/, '').trim();
      const stateData = JSON.parse(jsonStr);
      
      const reviewsList = stateData?.reviewsData?.reviews 
        || stateData?.pdpData?.ratings?.reviewInfo?.topReviews 
        || [];

      const companyRating = String(stateData?.pdpData?.ratings?.averageRating || '');

      if (reviewsList && Array.isArray(reviewsList) && reviewsList.length > 0) {
        pageReviews = reviewsList.map((r, i) => {
          // Parse date
          let dateStr = '';
          const timestamp = r.updatedAt || r.timestamp;
          if (timestamp) {
            try {
              dateStr = new Date(parseInt(timestamp)).toISOString().split('T')[0];
            } catch (e) {
              dateStr = r.date || '';
            }
          }
          
          return {
            platform: 'Myntra',
            sourceUrl: url,
            reviewId: r.id || r.reviewId || `MYN-${styleId}-${pageNum}-${i}`,
            rating: r.userRating ?? null,
            title: '',
            text: r.review || r.reviewText || '',
            author: r.userName || 'Anonymous',
            date: dateStr,
            verified: r.status === 'ACTIVE' ? 'Verified Purchase' : '',
            location: 'India',
            upVotes: parseInt(r.upvotes) || 0,
            downVotes: parseInt(r.downvotes) || 0,
            pros: '', cons: '', jobTitle: '',
            companyRating: companyRating
          };
        });
      }
    } catch (e) {
      logHandler('WARNING', `Failed to parse window.__myx on page ${pageNum}: ${e.message}`);
      break;
    }

    if (pageReviews.length === 0) {
      logHandler('INFO', `No reviews extracted on page ${pageNum}. Stopping pagination.`);
      break;
    }

    allReviews.push(...pageReviews);
    logHandler('SUCCESS', `Extracted ${pageReviews.length} reviews from page ${pageNum}.`);

    pageNum++;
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

  logHandler('SUCCESS', `Myntra: returning ${uniqueReviews.length} reviews.`);
  return uniqueReviews.slice(0, maxReviews);
}

/**
 * Scrapes reviews for Myntra Brand page by extracting top 10 products.
 */
async function scrapeBrandReviews(urlOrObj, maxReviews = 50, logHandler = console.log) {
  const url = typeof urlOrObj === 'object' ? urlOrObj.url : urlOrObj;
  const { productName } = parseMyntraUrl(url);
  logHandler('INFO', `Live scraping Myntra Brand landing page for brand: "${productName}"`);

  let brandHtml = "";
  try {
    brandHtml = await fetchPageHtml(url, { logHandler, headless: true, delay: 5000 });
  } catch (err) {
    logHandler('ERROR', `Myntra Brand page fetch failed or blocked by WAF: ${err.message}`);
    return [];
  }

  const blocker = detectBlocker(brandHtml, '', 'myntra');
  if (blocker.blocked) {
    throw new Error(blocker.reason);
  }

  const $ = cheerio.load(brandHtml);
  const productLinks = new Set();
  
  $('a').each((i, el) => {
    const href = $(el).attr('href') || '';
    const match = href.match(/\/(\d{5,10})(?:\/|$|\?)/);
    if (match && !href.includes('/reviews/')) {
      const fullUrl = href.startsWith('http') ? href : `https://www.myntra.com${href.startsWith('/') ? '' : '/'}${href}`;
      productLinks.add(fullUrl);
    }
  });

  const uniqueLinks = Array.from(productLinks);
  logHandler('INFO', `Found ${uniqueLinks.length} unique products on Myntra brand page.`);
  
  const targetLinks = uniqueLinks.slice(0, 10);
  logHandler('INFO', `Will scrape reviews for top ${targetLinks.length} products (max 50 reviews each).`);

  const allReviews = [];
  const limit = 3;
  const batches = [];
  for (let i = 0; i < targetLinks.length; i += limit) {
    batches.push(targetLinks.slice(i, i + limit));
  }

  for (let b = 0; b < batches.length; b++) {
    const batch = batches[b];
    logHandler('INFO', `Scraping batch ${b + 1}/${batches.length} of brand products...`);
    const batchResults = await Promise.all(batch.map(async (productUrl, index) => {
      const globalIdx = b * limit + index + 1;
      logHandler('INFO', `[Product ${globalIdx}/${targetLinks.length}] Scraping reviews for ${productUrl}`);
      try {
        const customUrlObj = typeof urlOrObj === 'object' 
          ? { ...urlOrObj, url: productUrl } 
          : { url: productUrl, sortBy: 'recent' };
        return await scrapeProductReviews(customUrlObj, 50, logHandler);
      } catch (e) {
        logHandler('WARNING', `Failed to scrape reviews for Myntra product: ${e.message}`);
        return [];
      }
    }));
    batchResults.forEach(res => allReviews.push(...res));
  }

  logHandler('SUCCESS', `Aggregated ${allReviews.length} reviews from top brand products.`);
  return allReviews;
}

/**
 * Main scraper entry point.
 */
async function scrape(urlOrObj, maxReviews = 50, logHandler = console.log) {
  const url = typeof urlOrObj === 'object' ? urlOrObj.url : urlOrObj;
  const classification = classifyUrl(url);
  if (classification.strategy === 'myntra_brand_discovery') {
    return scrapeBrandReviews(urlOrObj, maxReviews, logHandler);
  } else {
    return scrapeProductReviews(urlOrObj, maxReviews, logHandler);
  }
}

module.exports = { scrape, parseMyntraUrl };
