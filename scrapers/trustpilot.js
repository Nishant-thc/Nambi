const { fetchPageHtml, humanDelay } = require('../utils/browserFetcher');
const { detectBlocker } = require('../utils/blockerDetector');
const { classifyUrl } = require('../utils/preflightRouter');

function parseTrustpilotUrl(url) {
  let domain = '';
  let companyName = 'Company';
  try {
    const urlObj = new URL(url);
    const match = urlObj.pathname.match(/\/review\/([A-Za-z0-9\-\.]+)/i);
    if (match) {
      domain = match[1];
      companyName = domain.split('.')[0].replace(/-/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
    }
  } catch (e) { /* ignore */ }
  return { domain, companyName };
}

async function scrape(urlOrObj, maxReviews = 50, logHandler = console.log) {
  const url = typeof urlOrObj === 'object' ? urlOrObj.url : urlOrObj;
  const sortBy = typeof urlOrObj === 'object' ? urlOrObj.sortBy : 'recent';
  
  let targetUrl = url;
  if (sortBy === 'recent') {
    targetUrl += (url.includes('?') ? '&' : '?') + 'sort=recency';
  }

  const { domain, companyName } = parseTrustpilotUrl(targetUrl);

  logHandler('INFO', `Attempting live scrape for Trustpilot: "${companyName}" (${domain})`);

  let allReviews = [];
  let pageNum = 1;
  let totalPages = 1;
  
  let sessionCookies = [];
  let sessionUserAgent = '';

  while (allReviews.length < maxReviews && pageNum <= totalPages) {
    let pageUrl = targetUrl;
    if (pageNum > 1) {
      const urlObj = new URL(targetUrl);
      urlObj.searchParams.set('page', pageNum);
      pageUrl = urlObj.toString();
    }

    logHandler('INFO', `Fetching Trustpilot page ${pageNum}: ${pageUrl}`);
    await humanDelay(2500, 6000, 0.15); // Evasion via jitter

    let html;
    try {
      // Use Chrome Extension (which fetchPageHtml routes to) for all pages
      // Set delay so that any lazy loading or Cloudflare transitions can complete
      const session = await fetchPageHtml(pageUrl, {
        logHandler,
        headless: true,
        delay: 2000,
        returnSessionData: true
      });
      html = session.html;
    } catch (err) {
      logHandler('ERROR', `Failed to load Trustpilot page ${pageNum}: ${err.message}`);
      break;
    }

    const blocker = detectBlocker(html, '', 'trustpilot');
    if (blocker.blocked) {
      logHandler('WARNING', `Trustpilot WAF/bot protection blocked page ${pageNum}: ${blocker.reason}`);
      throw new Error(blocker.reason);
    }

    const nextDataMatch = html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
    if (!nextDataMatch) {
      logHandler('WARNING', `Could not find __NEXT_DATA__ JSON on page ${pageNum}`);
      break;
    }

    let data;
    try {
      data = JSON.parse(nextDataMatch[1]);
    } catch (e) {
      logHandler('WARNING', `Failed to parse Trustpilot JSON on page ${pageNum}: ${e.message}`);
      break;
    }

    const pageProps = data?.props?.pageProps || {};
    const reviewsList = Array.isArray(pageProps.reviews) 
      ? pageProps.reviews 
      : (pageProps.reviews?.reviews || pageProps.reviewsList || pageProps.reviewsData?.reviews || null);

    if (!Array.isArray(reviewsList) || reviewsList.length === 0) {
      logHandler('WARNING', `No reviews array found on page ${pageNum}. Stopping.`);
      break;
    }

    logHandler('SUCCESS', `Page ${pageNum}: Extracted ${reviewsList.length} reviews.`);
    const overallRating = String(pageProps.businessUnit?.trustScore || pageProps.score || '');

    if (pageNum === 1) {
      const filters = pageProps.filters || {};
      const pagination = pageProps.pagination || filters.pagination || {};
      totalPages = parseInt(pagination.totalPages || pagination.lastPage || pageProps.totalPages || 1);
      logHandler('INFO', `Trustpilot reported total pages: ${totalPages}`);
    }

    const pageReviews = reviewsList.map((r, i) => ({
      platform: 'Trustpilot',
      sourceUrl: url,
      reviewId: `TP-${r.id || r.reviewId || (pageNum + '-' + i)}`,
      rating: Number(r.rating?.stars ?? r.stars ?? r.rating ?? 0) || null,
      title: r.title || r.headline || '',
      text: r.text || r.body || r.content || '',
      author: r.consumer?.displayName || r.reviewerName || 'Anonymous',
      date: r.dates?.publishedDate ? r.dates.publishedDate.split('T')[0] : (r.createdAt || r.date || ''),
      verified: r.labels?.verification?.verificationLevel ? 'Verified Reviewer' : '',
      location: r.consumer?.countryCode || '',
      upVotes: r.likes || 0,
      downVotes: 0,
      pros: '', cons: '', jobTitle: '',
      companyRating: overallRating
    }));

    allReviews.push(...pageReviews);
    pageNum++;
  }

  logHandler('SUCCESS', `Trustpilot: Successfully scraped a total of ${allReviews.length} reviews.`);
  return allReviews.slice(0, maxReviews);
}

module.exports = { scrape, parseTrustpilotUrl };
