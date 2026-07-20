const cheerio = require('cheerio');
const { fetchPageHtml } = require('../utils/browserFetcher');
const { detectBlocker } = require('../utils/blockerDetector');

function parseAmbitionBoxUrl(url) {
  let companySlug = '';
  let companyName = 'Company';

  try {
    const urlObj = new URL(url);
    const pathname = urlObj.pathname;
    // Pattern: /reviews/tcs-reviews  or  /overview/obbserv-online-services-overview
    const match = pathname.match(/\/(?:reviews|overview)\/([A-Za-z0-9\-]+?)(?:-reviews|-overview)?\/?$/i);
    if (match) {
      companySlug = match[1];
      if (companySlug.endsWith('-overview')) {
        companySlug = companySlug.substring(0, companySlug.length - 9);
      }
      companyName = companySlug.replace(/-/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
    }
  } catch (e) { /* ignore */ }

  return { companySlug, companyName };
}

// Build a canonical review URL (normalize to /reviews/<slug>-reviews)
function buildReviewUrl(url, page = 1) {
  const { companySlug } = parseAmbitionBoxUrl(url);
  if (!companySlug) return url;
  
  const normalized = `https://www.ambitionbox.com/reviews/${companySlug}-reviews`;
  if (page > 1) return `${normalized}?page=${page}`;
  return normalized;
}

// Parse reviews from the __NEXT_DATA__ JSON that AmbitionBox embeds in its page HTML
function parseReviewsFromNextData(html, sourceUrl) {
  const match = html.match(/<script id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/);
  if (!match) return null;

  let data;
  try {
    data = JSON.parse(match[1]);
  } catch (e) {
    return null;
  }

  // The review array is at props.pageProps.reviewsData (it's a flat array, not an object with .reviews)
  const reviewsData = data?.props?.pageProps?.reviewsData;
  if (!Array.isArray(reviewsData) || reviewsData.length === 0) return null;

  const companyName = data?.props?.pageProps?.companyHeaderData?.companyName || 'Company';
  const overallRating = String(data?.props?.pageProps?.companyHeaderData?.rating || '');
  const totalPages = data?.props?.pageProps?.totalPages || 1;

  const reviews = reviewsData.map((item) => {
    const rating = item.overallCompanyRating ?? item.rating ?? null;
    const jobTitle = item.jobProfile?.name || item.division || '';
    const location = item.jobLocation?.name || '';
    const pros = item.likesText || '';
    const cons = item.disLikesText || '';
    const title = item.reviewTitle || `${jobTitle ? jobTitle + ' at ' : ''}${companyName}`;
    const text = [pros && `Pros: ${pros}`, cons && `Cons: ${cons}`].filter(Boolean).join('\n');
    const date = item.modifiedMachineReadable || (item.created ? item.created.split(' ')[0] : '');
    const author = item.userName || 'Anonymous';
    const reviewId = `AB-${item.id || Math.random().toString(36).substring(2, 10).toUpperCase()}`;
    const verified = item.verified ? 'Verified Reviewer' : '';
    const upVotes = item.helpfulCount || 0;
    const downVotes = item.notHelpfulCount || 0;

    return {
      platform: 'AmbitionBox',
      sourceUrl,
      reviewId,
      rating,
      title,
      text,
      author,
      date,
      verified,
      location,
      upVotes,
      downVotes,
      pros,
      cons,
      jobTitle,
      companyRating: overallRating
    };
  });

  return { reviews, totalPages };
}

async function scrape(urlOrObj, maxReviews = 50, logHandler = console.log) {
  const url = typeof urlOrObj === 'object' ? urlOrObj.url : urlOrObj;
  const { companySlug, companyName } = parseAmbitionBoxUrl(url);

  logHandler('INFO', `Live scraping AmbitionBox reviews for: "${companyName}"`);

  const allReviews = [];
  let page = 1;

  while (allReviews.length < maxReviews) {
    const pageUrl = buildReviewUrl(url, page);
    logHandler('INFO', `Fetching page ${page}: ${pageUrl}`);

    let html;
    try {
      html = await fetchPageHtml(pageUrl, {
        logHandler,
        headless: true,
        delay: 1500
      });
    } catch (err) {
      logHandler('ERROR', `Network or browser error on page ${page}: ${err.message}`);
      break;
    }

    const blocker = detectBlocker(html, '', 'ambitionbox');
    if (blocker.blocked) {
      logHandler('WARNING', `AmbitionBox bot protection triggered on page ${page}: ${blocker.reason}`);
      throw new Error(blocker.reason);
    }

    const parsed = parseReviewsFromNextData(html, url);

    if (!parsed || parsed.reviews.length === 0) {
      logHandler('WARNING', `No reviews found in __NEXT_DATA__ on page ${page}. The page structure may have changed.`);
      break;
    }

    logHandler('SUCCESS', `Page ${page}: extracted ${parsed.reviews.length} real reviews.`);
    allReviews.push(...parsed.reviews);

    if (page >= parsed.totalPages) {
      logHandler('INFO', `Reached last page (${parsed.totalPages}). Done.`);
      break;
    }

    page++;
  }

  const result = allReviews.slice(0, maxReviews);
  logHandler('SUCCESS', `AmbitionBox: returning ${result.length} real reviews.`);
  return result;
}

module.exports = { scrape, parseAmbitionBoxUrl };
