const cheerio = require('cheerio');
const { fetchPageHtml, humanDelay } = require('../utils/browserFetcher');
const { detectBlocker } = require('../utils/blockerDetector');
const { classifyUrl } = require('../utils/preflightRouter');

/**
 * Parses a Flipkart URL to determine if it is a product page, a reviews page, or a brand/category list page.
 */
function parseFlipkartUrl(url) {
  let pid = null;
  let itemId = null;
  let productName = 'Flipkart Product';
  let isBrandPage = false;
  try {
    const urlObj = new URL(url);
    if (url.includes('/pr?') || url.includes('/pr/') || url.includes('/brand') || (!url.includes('/p/') && !url.includes('/product-reviews/'))) {
      isBrandPage = true;
      const pathParts = urlObj.pathname.split('/');
      const lastPart = pathParts[pathParts.length - 1] || pathParts[pathParts.length - 2] || '';
      if (lastPart) {
        productName = decodeURIComponent(lastPart.replace(/-/g, ' ')).replace(/\b\w/g, c => c.toUpperCase());
      } else {
        productName = 'Flipkart Brand Page';
      }
    } else {
      const pidMatch = url.match(/[?&]pid=([A-Z0-9]{16})/i);
      if (pidMatch) pid = pidMatch[1];
      
      const itemMatch = url.match(/\/itm([a-z0-9]{13})/i);
      if (itemMatch) itemId = 'itm' + itemMatch[1];

      const pathParts = urlObj.pathname.split('/');
      for (let part of pathParts) {
        if (part && !['product-reviews', 'p', 'itm'].includes(part) && part.length > 4 && !/^[A-Z0-9]{16}$/i.test(part) && !/^itm[a-z0-9]{13}$/i.test(part)) {
          productName = decodeURIComponent(part).replace(/-/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
          break;
        }
      }
    }
  } catch (e) { /* ignore */ }
  return { pid, itemId, productName, isBrandPage };
}

/**
 * Custom function to expand truncated review text by clicking "more" buttons.
 */
async function expandReviewsOnPage(page) {
  await page.evaluate(() => {
    const spans = Array.from(document.querySelectorAll('span'));
    const moreSpans = spans.filter(s => s.textContent.trim().toLowerCase() === 'more');
    moreSpans.forEach(s => s.click());
  });
  await new Promise(resolve => setTimeout(resolve, 1000));
}

/**
 * Parses review cards from Flipkart HTML content.
 */
function parseReviewsFromHtml(html, sourceUrl) {
  const stateMatch = html.match(/window\.__INITIAL_STATE__\s*=\s*({[\s\S]+?});\s*(?:window\.|<\/script>|$)/);
  if (stateMatch) {
    try {
      const state = JSON.parse(stateMatch[1]);
      const reviews = [];
      const slots = [];
      if (state.multiWidgetState && state.multiWidgetState.widgetsData) {
        if (state.multiWidgetState.widgetsData.slots) slots.push(...state.multiWidgetState.widgetsData.slots);
        if (state.multiWidgetState.widgetsData.completeSlots) slots.push(...state.multiWidgetState.widgetsData.completeSlots);
      }
      slots.forEach(slot => {
        const widget = slot.slotData?.widget;
        if (widget && widget.type === 'REVIEWS' && widget.data && widget.data.renderableComponents) {
          widget.data.renderableComponents.forEach(rc => {
            if (rc.value && rc.value.type === 'ProductReviewValue') {
              const r = rc.value;
              const upVotes = r.upvote?.value?.count || r.helpfulCount || 0;
              const downVotes = r.downvote?.value?.count || 0;
              const verified = r.certifiedBuyer ? 'Certified Buyer' : '';
              const city = r.location?.city || '';
              const stateName = r.location?.state || '';
              const loc = [city, stateName].filter(Boolean).join(', ') || 'India';
              
              reviews.push({
                platform: 'Flipkart',
                sourceUrl: sourceUrl,
                reviewId: r.id ? `FK-${r.id}` : `FK-${Date.now()}-${Math.random().toString(36).substring(2, 6).toUpperCase()}`,
                rating: r.rating || null,
                title: r.title || '',
                text: r.text || '',
                author: r.author || 'Anonymous',
                date: r.created || '',
                verified: verified,
                location: loc,
                upVotes,
                downVotes,
                pros: '', cons: '', jobTitle: '', companyRating: ''
              });
            }
          });
        }
      });
      if (reviews.length > 0) return reviews;
    } catch (e) { }
  }

  const $ = cheerio.load(html);
  const reviews = [];
  const cards = [];

  const anchorElements = [];
  $('*').each((i, el) => {
    if ($(el).children().length === 0) {
      const text = $(el).text().trim();
      if (text.includes('Certified Buyer') || text.includes('Verified Purchase')) {
        anchorElements.push(el);
      }
    }
  });

  for (let anchorEl of anchorElements) {
    let container = $(anchorEl);
    let found = null;
    for (let depth = 0; depth < 15; depth++) {
      const parent = container.parent();
      if (!parent || parent.length === 0) break;
      const text = parent.text().replace(/\s+/g, ' ').trim();
      if ((text.includes(' • ') || text.includes('★') || /^[1-5]\.[0-9]/.test(text) || /[1-5]\.[0-9]\s*•/.test(text)) && text.length > 50) {
        found = parent;
      }
      container = parent;
    }
    if (found) {
      const foundHtml = found.html();
      if (!cards.some(c => c.html() === foundHtml)) {
        cards.push(found);
      }
    }
  }

  if (cards.length === 0) {
    $('*').each((i, el) => {
      const text = $(el).text().trim();
      const className = $(el).attr('class') || '';
      if (/^[1-5]★$/.test(text) || (className.includes('_3LWZlK') && /^[1-5]$/.test(text))) {
        let container = $(el);
        let found = null;
        for (let depth = 0; depth < 10; depth++) {
          const parent = container.parent();
          if (!parent || parent.length === 0) break;
          const ptext = parent.text().trim();
          if (ptext.includes('Certified Buyer') || ptext.includes('Verified Purchase')) found = parent;
          container = parent;
        }
        if (found) {
          const foundHtml = found.html();
          if (!cards.some(c => c.html() === foundHtml)) cards.push(found);
        }
      }
    });
  }

  cards.forEach((card, i) => {
    const leafEls = [];
    card.find('*').each((j, el) => {
      if ($(el).children().length === 0) {
        const text = $(el).text().trim();
        if (text && text !== '★') leafEls.push(text);
      }
    });

    const cardText = card.text().replace(/\s+/g, ' ').trim();
    let rating = null;
    let title = '';

    const ratingIndex = leafEls.findIndex(txt => /^[1-5](\.[0-9])?$/.test(txt));
    if (ratingIndex !== -1) {
       rating = parseInt(leafEls[ratingIndex]);
       if (leafEls[ratingIndex + 1] === '•' || leafEls[ratingIndex + 1].charCodeAt(0) === 8226) {
         title = leafEls[ratingIndex + 2];
       } else {
         title = leafEls[ratingIndex + 1];
       }
    } else {
       const match = cardText.match(/([1-5])★\s*([A-Za-z\s!]+?)(?:Certified Buyer|Verified Purchase|Review for|$)/i);
       if (match) {
         rating = parseInt(match[1]);
         title = match[2].trim();
       }
    }

    let reviewText = '';
    for (const txt of leafEls) {
      if (txt.length > reviewText.length && 
          !txt.includes('Verified Purchase') && 
          !txt.includes('Certified Buyer') && 
          !txt.includes('Helpful for') && 
          !txt.startsWith('Review for:') &&
          txt.toLowerCase() !== 'more' && 
          txt.toLowerCase() !== 'less' &&
          !/^[1-5](\.[0-9])?$/.test(txt) &&
          txt !== title &&
          txt.charCodeAt(0) !== 8226) {
        reviewText = txt;
      }
    }

    if (!reviewText) reviewText = title;

    const verified = leafEls.includes('Verified Purchase') || leafEls.includes('Certified Buyer') ? 'Certified Buyer' : '';

    let date = '';
    const dateRegex = /(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s*,?\s*\d{4}|\d+\s*(?:day|month|year)s?\s*ago/i;
    const dateEl = leafEls.find(txt => dateRegex.test(txt) || txt.includes('·') || txt.includes('•'));
    
    if (dateEl) {
      date = dateEl.replace('·', '').replace('•', '').trim();
      const match = date.match(dateRegex);
      if (match) date = match[0];
    }
    
    if (!date) {
      const regexMatch = cardText.match(dateRegex);
      if (regexMatch) date = regexMatch[0];
    }

    let location = 'India';
    const locIndex = leafEls.findIndex(txt => txt.startsWith(','));
    if (locIndex !== -1) location = leafEls[locIndex].replace(',', '').trim();

    let author = 'Anonymous';
    if (locIndex > 0) {
      author = leafEls[locIndex - 1];
    } else {
      const hpIndex = leafEls.findIndex(txt => txt.startsWith('Helpful for') || txt === 'Verified Purchase' || txt === 'Certified Buyer');
      if (hpIndex > 0) author = leafEls[hpIndex - 1];
    }

    let upVotes = 0;
    const hpEl = leafEls.find(txt => txt.startsWith('Helpful for'));
    if (hpEl) {
      const hpMatch = hpEl.match(/Helpful for\s*(\d+(\.\d+)?[Kk]?)/);
      if (hpMatch) {
        let val = hpMatch[1].toUpperCase();
        if (val.endsWith('K')) upVotes = Math.round(parseFloat(val) * 1000);
        else upVotes = parseInt(val) || 0;
      }
    }

    reviews.push({
      platform: 'Flipkart',
      sourceUrl: sourceUrl,
      reviewId: `FK-${Date.now()}-${i}-${Math.random().toString(36).substring(2, 6).toUpperCase()}`,
      rating,
      title,
      text: reviewText,
      author,
      date,
      verified,
      location,
      upVotes,
      downVotes: 0,
      pros: '', cons: '', jobTitle: '', companyRating: ''
    });
  });

  return reviews;
}

/**
 * Scrapes standard product reviews from Flipkart reviews pages.
 */
async function scrapeProductReviews(urlOrObj, maxReviews = 50, logHandler = console.log) {
  const url = typeof urlOrObj === 'object' ? urlOrObj.url : urlOrObj;
  const sortBy = typeof urlOrObj === 'object' ? urlOrObj.sortBy : 'recent';
  const { itemId, productName } = parseFlipkartUrl(url);
  let reviewsUrl = url;

  const isProductPage = url.includes('/p/') || (itemId && !url.includes('/product-reviews/'));
  if (isProductPage) {
    logHandler('INFO', 'Product landing page detected. Loading page to extract the reviews URL...');
    let prodHtml;
    try {
      prodHtml = await fetchPageHtml(url, {
        logHandler,
        headless: true,
        delay: 5000
      });
    } catch (err) {
      throw new Error(`Flipkart product page fetch failed: ${err.message}`);
    }

    const blocker = detectBlocker(prodHtml, '', 'flipkart');
    if (blocker.blocked) {
      logHandler('WARNING', `Flipkart product page load blocked: ${blocker.reason}`);
      throw new Error(blocker.reason);
    }

    const $ = cheerio.load(prodHtml);
    let reviewsLink = '';
    $('a').each((i, el) => {
      const href = $(el).attr('href') || '';
      if (href.includes('/product-reviews/')) {
        reviewsLink = href;
      }
    });

    if (reviewsLink) {
      reviewsUrl = reviewsLink.startsWith('http') ? reviewsLink : `https://www.flipkart.com${reviewsLink}`;
      logHandler('SUCCESS', `Found Reviews URL: ${reviewsUrl}`);
    } else {
      logHandler('WARNING', 'Could not locate reviews link on product page. Proceeding with product page URL directly.');
    }
  }

  let allReviews = [];
  let pageNum = 1;
  const maxPages = 15; // safety cap of 150 reviews
  
  let sessionCookies = [];
  let sessionUserAgent = '';

  while (allReviews.length < maxReviews && pageNum <= maxPages) {
    let targetPageUrl = reviewsUrl;
    try {
      const urlObj = new URL(reviewsUrl);
      urlObj.searchParams.set('page', pageNum);
      if (sortBy === 'recent') {
        urlObj.searchParams.set('sortOrder', 'MOST_RECENT');
      } else if (sortBy === 'helpful') {
        urlObj.searchParams.set('sortOrder', 'MOST_HELPFUL');
      }
      targetPageUrl = urlObj.toString();
    } catch (e) {
      targetPageUrl = reviewsUrl.includes('?') ? `${reviewsUrl}&page=${pageNum}` : `${reviewsUrl}?page=${pageNum}`;
      if (sortBy === 'recent') {
        targetPageUrl += '&sortOrder=MOST_RECENT';
      } else if (sortBy === 'helpful') {
        targetPageUrl += '&sortOrder=MOST_HELPFUL';
      }
    }

    logHandler('INFO', `Fetching Page ${pageNum}: ${targetPageUrl}`);
    await humanDelay(2500, 6000, 0.15); // Humanize page transitions
    
    let pageHtml;
    try {
      // Use the Chrome Extension for every page, since it guarantees 100% WAF bypass
      // and executes JavaScript (unlike got-scraping).
      // We set delay to 4000ms to allow Flipkart's React SPA to mount the reviews in the DOM.
      const session = await fetchPageHtml(targetPageUrl, {
        logHandler,
        headless: true,
        delay: 4000,
        returnSessionData: true
      });
      pageHtml = session.html;
    } catch (err) {
      logHandler('ERROR', `Failed to fetch page ${pageNum}: ${err.message}`);
      break;
    }

    const blocker = detectBlocker(pageHtml, '', 'flipkart');
    if (blocker.blocked) {
      logHandler('ERROR', `Flipkart bot protection page triggered on page ${pageNum}: ${blocker.reason}`);
      break;
    }

    const pageReviews = parseReviewsFromHtml(pageHtml, url);
    logHandler('INFO', `Extracted ${pageReviews.length} reviews from Page ${pageNum}`);

    if (pageReviews.length === 0) {
      logHandler('INFO', 'No reviews found on page. Dumping HTML for debugging.');
      require('fs').writeFileSync('flipkart_dump.html', pageHtml);
      break;
    }

    allReviews.push(...pageReviews);
    pageNum++;
  }

  const uniqueReviews = [];
  const seenTexts = new Set();
  for (const r of allReviews) {
    const key = `${r.author}-${r.text}`;
    if (!seenTexts.has(key)) {
      seenTexts.add(key);
      uniqueReviews.push(r);
    }
  }

  return uniqueReviews.slice(0, maxReviews);
}

/**
 * Scrapes reviews for Flipkart Brand/Category pages by extracting top 10 products.
 */
async function scrapeBrandReviews(urlOrObj, maxReviews = 50, logHandler = console.log) {
  const url = typeof urlOrObj === 'object' ? urlOrObj.url : urlOrObj;
  const { productName } = parseFlipkartUrl(url);
  logHandler('INFO', `Live scraping Flipkart Brand/Category page: "${productName}"`);

  let brandHtml;
  try {
    brandHtml = await fetchPageHtml(url, {
        logHandler,
      headless: true,
      delay: 5000
    });
  } catch (err) {
    throw new Error(`Flipkart Brand page fetch failed: ${err.message}`);
  }

  const blocker = detectBlocker(brandHtml, '', 'flipkart');
  if (blocker.blocked) {
    throw new Error(blocker.reason);
  }

  const $ = cheerio.load(brandHtml);
  const productLinks = new Set();
  
  $('a').each((i, el) => {
    const href = $(el).attr('href') || '';
    if (href.includes('/p/') && (href.includes('pid=') || href.match(/\/itm/))) {
      const fullUrl = href.startsWith('http') ? href : `https://www.flipkart.com${href.startsWith('/') ? '' : '/'}${href}`;
      productLinks.add(fullUrl);
    }
  });

  const uniqueLinks = Array.from(productLinks);
  logHandler('INFO', `Found ${uniqueLinks.length} unique products on Flipkart category/brand page.`);
  
  if (uniqueLinks.length === 0) {
    throw new Error('DISCOVERY_ZERO_PRODUCTS_FLIPKART_BRAND');
  }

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
    const batchResults = [];
    for (let index = 0; index < batch.length; index++) {
      const productUrl = batch[index];
      const globalIdx = b * limit + index + 1;
      logHandler('INFO', `[Product ${globalIdx}/${targetLinks.length}] Scraping reviews for ${productUrl}`);
      try {
        const customUrlObj = typeof urlOrObj === 'object' 
          ? { ...urlOrObj, url: productUrl } 
          : { url: productUrl, sortBy: 'recent' };
        
        // Jitter delay between product hits to look organic
        if (globalIdx > 1) {
          await humanDelay(3000, 7000, 0.20);
        }
        
        const res = await scrapeProductReviews(customUrlObj, 50, logHandler);
        batchResults.push(res);
      } catch (e) {
        logHandler('WARNING', `Failed to scrape reviews for Flipkart product: ${e.message}`);
        batchResults.push([]);
      }
    }
    batchResults.forEach(res => allReviews.push(...res));
  }

  logHandler('SUCCESS', `Aggregated ${allReviews.length} reviews from top brand/category products.`);
  return allReviews;
}

/**
 * Main scraper entry point.
 */
async function scrape(urlOrObj, maxReviews = 50, logHandler = console.log) {
  const url = typeof urlOrObj === 'object' ? urlOrObj.url : urlOrObj;
  const classification = classifyUrl(url);
  if (classification.strategy === 'flipkart_brand_discovery') {
    return scrapeBrandReviews(urlOrObj, maxReviews, logHandler);
  } else {
    return scrapeProductReviews(urlOrObj, maxReviews, logHandler);
  }
}

module.exports = { scrape, parseFlipkartUrl };
