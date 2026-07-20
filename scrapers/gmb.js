const puppeteer = require('puppeteer-core');

/**
 * Parses a Google Maps Place URL to extract the Place Name.
 * @param {string} url Target URL
 * @returns {object} { placeName }
 */
function parseGmbUrl(url) {
  let placeName = 'Google Place';
  try {
    const urlObj = new URL(url);
    const placeMatch = urlObj.pathname.match(/\/place\/([^\/]+)/);
    if (placeMatch) {
      placeName = decodeURIComponent(placeMatch[1].replace(/\+/g, ' '));
    }
  } catch (e) { /* ignore */ }
  return { placeName };
}

/**
 * Parses Google relative date strings (e.g. "5 months ago") to standard YYYY-MM-DD format.
 * @param {string} relativeStr Relative date string
 * @returns {string} Absolute YYYY-MM-DD date
 */
function parseRelativeDate(relativeStr) {
  if (!relativeStr) return '';
  const now = new Date();
  const parts = relativeStr.toLowerCase().split(/\s+/);
  
  let amount = 0;
  let unit = '';
  
  if (parts[0] === 'a' || parts[0] === 'an' || parts[0] === 'just') {
    amount = 1;
    unit = parts[1];
  } else {
    amount = parseInt(parts[0]) || 1;
    unit = parts[1];
  }
  
  if (!unit) return '';
  
  if (unit.startsWith('second')) {
    now.setSeconds(now.getSeconds() - amount);
  } else if (unit.startsWith('minute')) {
    now.setMinutes(now.getMinutes() - amount);
  } else if (unit.startsWith('hour')) {
    now.setHours(now.getHours() - amount);
  } else if (unit.startsWith('day')) {
    now.setDate(now.getDate() - amount);
  } else if (unit.startsWith('week')) {
    now.setDate(now.getDate() - (amount * 7));
  } else if (unit.startsWith('month')) {
    now.setMonth(now.getMonth() - amount);
  } else if (unit.startsWith('year')) {
    now.setFullYear(now.getFullYear() - amount);
  }
  
  return now.toISOString().split('T')[0];
}

/**
 * Scrapes place reviews from Google My Business (Google Maps).
 * @param {string} url Google Maps place URL
 * @param {number} maxReviews Max reviews to collect (50 by default)
 * @param {function} logHandler Custom logging function
 * @returns {Promise<Array>} List of standardized reviews
 */
async function scrape(urlOrObj, maxReviews = 50, logHandler = console.log) {
  const url = typeof urlOrObj === 'object' ? urlOrObj.url : urlOrObj;
  const { placeName } = parseGmbUrl(url);

  logHandler('INFO', `Live scraping Google My Business reviews for: "${placeName}"`);

  // Automatically append reviews dialog flag if not already present
  let targetUrl = url;
  if (url.includes('/data=') && !url.includes('!4m1!1i2')) {
    targetUrl = url + '!4m1!1i2';
  }

  logHandler('INFO', 'Initializing session to bypass Lite Mode...');
  const browser = await puppeteer.launch({
    executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    headless: true,
    args: [
      '--disable-blink-features=AutomationControlled',
      '--no-sandbox',
      '--disable-setuid-sandbox',
      '--window-size=1280,800'
    ]
  });

  try {
    const page = await browser.newPage();
    await page.setUserAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36');
    await page.setViewport({ width: 1280, height: 800 });

    // Bypassing automated webdriver check
    await page.evaluateOnNewDocument(() => {
      Object.defineProperty(navigator, 'webdriver', {
        get: () => false,
      });
    });

    logHandler('INFO', 'Visiting Google homepage for cookies...');
    await page.goto('https://www.google.com/', { waitUntil: 'domcontentloaded', timeout: 30000 });
    await new Promise(resolve => setTimeout(resolve, 2000));

    logHandler('INFO', 'Visiting Google Maps homepage...');
    await page.goto('https://www.google.com/maps/', { waitUntil: 'domcontentloaded', timeout: 30000 });
    await new Promise(resolve => setTimeout(resolve, 2000));

    logHandler('INFO', `Navigating to GMB Place reviews page...`);
    await page.goto(targetUrl, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await new Promise(resolve => setTimeout(resolve, 8000));

    // Handle Google Consent popups if they block the viewport
    const consentButtons = await page.$$('button');
    for (let btn of consentButtons) {
      const text = await page.evaluate(el => el.textContent, btn);
      if (text.includes('Accept all') || text.includes('I agree') || text.includes('Accept cookies')) {
        logHandler('INFO', `Bypassing Google consent: "${text.trim()}"`);
        await btn.click();
        await new Promise(resolve => setTimeout(resolve, 5000));
        break;
      }
    }

    // Check if reviews panel is visible
    const scrollContainerSelector = 'div.m6QErb[scrollable="true"]';
    let containerExists = await page.evaluate((sel) => {
      return document.querySelector(sel) !== null;
    }, scrollContainerSelector);

    if (!containerExists) {
      logHandler('INFO', 'Reviews panel not open on load. Attempting Reviews tab click...');
      const clickedTab = await page.evaluate(() => {
        const tabs = Array.from(document.querySelectorAll('[role="tab"]'));
        const reviewsTab = tabs.find(t => t.textContent.includes('Reviews'));
        if (reviewsTab) {
          reviewsTab.click();
          return 'Clicked Reviews tab';
        }
        
        const buttons = Array.from(document.querySelectorAll('button'));
        const reviewsBtn = buttons.find(b => b.textContent.includes('reviews') && /\d+/.test(b.textContent));
        if (reviewsBtn) {
           reviewsBtn.click();
           return 'Clicked Reviews count button fallback';
        }
        return null;
      });

      if (clickedTab) {
        logHandler('INFO', `Triggered Reviews panel: ${clickedTab}`);
        await new Promise(resolve => setTimeout(resolve, 6000));
      } else {
        logHandler('WARNING', 'Could not locate Reviews tab or button triggers.');
      }
    }

    // Scroll dynamically inside page context
    logHandler('INFO', 'Scrolling reviews list dynamically...');
    let scrollCount = 0;
    let lastReviewsCount = 0;
    const maxScrolls = Math.ceil(maxReviews / 10) + 2;

    while (scrollCount < maxScrolls) {
      // Scroll to bottom
      await page.evaluate(() => {
        const card = document.querySelector('div.jftiEf');
        if (!card) return;
        let p = card.parentElement;
        while (p) {
          const style = window.getComputedStyle(p);
          if (style.overflowY === 'auto' || style.overflowY === 'scroll') {
            p.scrollTop = p.scrollHeight;
            break;
          }
          p = p.parentElement;
        }
      });

      // Wait for reviews to load/render
      await new Promise(resolve => setTimeout(resolve, 2500));

      // Get count
      const reviewsCount = await page.evaluate(() => {
        return document.querySelectorAll('div.jftiEf').length;
      });

      logHandler('INFO', `Scroll #${scrollCount + 1}: Found ${reviewsCount} reviews.`);

      if (reviewsCount >= maxReviews) {
        break;
      }
      
      if (reviewsCount === lastReviewsCount) {
        logHandler('INFO', `Count did not change (${reviewsCount}). Retrying scroll once more to handle network delay...`);
        // Scroll again
        await page.evaluate(() => {
          const card = document.querySelector('div.jftiEf');
          if (!card) return;
          let p = card.parentElement;
          while (p) {
            const style = window.getComputedStyle(p);
            if (style.overflowY === 'auto' || style.overflowY === 'scroll') {
              p.scrollTop = p.scrollHeight;
              break;
            }
            p = p.parentElement;
          }
        });
        await new Promise(resolve => setTimeout(resolve, 3000));
        const retryCount = await page.evaluate(() => {
          return document.querySelectorAll('div.jftiEf').length;
        });
        if (retryCount === reviewsCount) {
          logHandler('INFO', `Reached the end of reviews or page is stuck at ${reviewsCount} reviews.`);
          break;
        }
      }

      lastReviewsCount = reviewsCount;
      scrollCount++;
    }

    // Expand truncated review text elements
    logHandler('INFO', 'Expanding long reviews ("See more")...');
    await page.evaluate(() => {
      const buttons = Array.from(document.querySelectorAll('button[aria-label="See more"], button.w8nwRe.kyuRq'));
      buttons.forEach(b => b.click());
    });
    await new Promise(resolve => setTimeout(resolve, 1500));

    // Extract reviews details
    logHandler('INFO', 'Extracting review card details...');
    const rawReviews = await page.evaluate(() => {
      const cards = Array.from(document.querySelectorAll('div.jftiEf'));
      return cards.map(card => {
        const reviewId = card.getAttribute('data-review-id') || '';
        
        // Reviewer Name & badge
        const nameEl = card.querySelector('button.al6Kxe, .d475ec, div.d475ec button');
        const authorRaw = nameEl ? nameEl.textContent.trim() : 'Anonymous';
        
        // Star Rating
        const ratingEl = card.querySelector('span[aria-label*="star"], span[aria-label*="stars"]');
        let rating = null;
        if (ratingEl) {
          const label = ratingEl.getAttribute('aria-label') || '';
          const match = label.match(/(\d+)/);
          if (match) {
            rating = parseInt(match[1]);
          }
        }
        
        // Review Text content and Owner Response
        const textNodes = Array.from(card.querySelectorAll('span.wi77eb, div.MyEned'));
        const text = textNodes.length > 0 ? textNodes[0].textContent.trim() : '';
        let ownerResponse = '';
        if (textNodes.length > 1) {
            ownerResponse = textNodes[textNodes.length - 1].textContent.trim();
        }
        
        // Date
        const dateEl = card.querySelector('span.rsqaWe, .rsqaWe');
        const dateRaw = dateEl ? dateEl.textContent.trim() : '';

        return { reviewId, authorRaw, rating, text, dateRaw, ownerResponse };
      });
    });

    if (rawReviews.length > 0) {
      logHandler('SUCCESS', `Extracted ${rawReviews.length} raw reviews.`);
      
      const cleanedReviews = rawReviews.slice(0, maxReviews).map((r, i) => {
        // Clean reviewer name by stripping guide badges
        let author = r.authorRaw;
        if (author.includes('Local Guide')) {
          author = author.split('Local Guide')[0].trim();
        } else if (author.includes('·')) {
          author = author.split('·')[0].trim();
        }
        if (!author) author = 'Anonymous';

        return {
          platform: 'GMB',
          sourceUrl: url,
          reviewId: r.reviewId ? `GMB-${r.reviewId}` : `GMB-${i}`,
          rating: r.rating,
          title: '',
          text: r.text,
          author: author,
          date: parseRelativeDate(r.dateRaw),
          verified: '',
          location: '',
          upVotes: 0,
          downVotes: 0,
          pros: '',
          cons: '',
          jobTitle: '',
          companyRating: '',
          ownerResponse: r.ownerResponse || ''
        };
      });

      return cleanedReviews;
    }
  } catch (err) {
    throw new Error(`Google Maps scraping error: ${err.message}`);
  } finally {
    await browser.close();
  }

  throw new Error('Could not find review cards in Google Maps page. The page layout may have changed, or access was blocked.');
}

module.exports = { scrape, parseGmbUrl };
