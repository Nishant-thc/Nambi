const { fetchPageHtml } = require('../utils/browserFetcher');

function parseGlassdoorUrl(url) {
  let companyId = null;
  let companyName = 'Company';
  try {
    const urlObj = new URL(url);
    const match = urlObj.pathname.match(/\/Reviews\/([A-Za-z0-9\-]+)-Reviews-E(\d+)/i);
    if (match) {
      companyName = match[1].replace(/-/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
      companyId = match[2];
    }
  } catch (e) { /* ignore */ }
  return { companyId, companyName };
}

function buildGlassdoorReviewUrl(url, page) {
  if (page === 1) return url;
  try {
    const urlObj = new URL(url);
    const pathname = urlObj.pathname;
    const pageMatch = pathname.match(/_P\d+/);
    let newPathname;
    if (pageMatch) {
      newPathname = pathname.replace(/_P\d+/, `_P${page}`);
    } else {
      newPathname = pathname.replace(/\.htm$/, `_P${page}.htm`);
    }
    urlObj.pathname = newPathname;
    return urlObj.toString();
  } catch (e) {
    return url;
  }
}

async function scrape(urlOrObj, maxReviews = 50, logHandler = console.log) {
  const url = typeof urlOrObj === 'object' ? urlOrObj.url : urlOrObj;
  const { companyId, companyName } = parseGlassdoorUrl(url);

  logHandler('INFO', `Attempting live scrape for Glassdoor: "${companyName}" (ID: ${companyId || 'unknown'})`);

  let allReviews = [];
  let pageNum = 1;
  const maxPages = 10;

  while (allReviews.length < maxReviews && pageNum <= maxPages) {
    const pageUrl = buildGlassdoorReviewUrl(url, pageNum);
    logHandler('INFO', `Fetching page ${pageNum}: ${pageUrl}`);

    let html;
    try {
      html = await fetchPageHtml(pageUrl, {
        logHandler,
        headless: true,
        delay: pageNum === 1 ? 10000 : 3000
      });
    } catch (err) {
      logHandler('ERROR', `Glassdoor browser error on page ${pageNum}: ${err.message}.`);
      break;
    }

    if (/challenge-platform|Just a moment/i.test(html) && !html.includes('__NEXT_DATA__') && !html.includes('self.__next_f.push')) {
      logHandler('WARNING', `Glassdoor Cloudflare block triggered on page ${pageNum}.`);
      break;
    }

    let pageReviews = [];

    // 1. Try to find __NEXT_DATA__ or Apollo state
    const nextDataMatch = html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
    if (nextDataMatch) {
      try {
        const data = JSON.parse(nextDataMatch[1]);
        const reviews = data?.props?.pageProps?.reviewsList || data?.props?.pageProps?.reviews || [];
        if (reviews.length > 0) {
          pageReviews = reviews.map((r, i) => ({
            platform: 'Glassdoor',
            sourceUrl: url,
            reviewId: `GD-${r.reviewId || (pageNum + '-' + i)}`,
            rating: r.ratingOverall ?? r.overallRating ?? null,
            title: r.headline || r.summary || '',
            text: [r.pros && `Pros: ${r.pros}`, r.cons && `Cons: ${r.cons}`].filter(Boolean).join('\n'),
            author: r.jobTitle ? `${r.isCurrentJob ? 'Current' : 'Former'} Employee - ${r.jobTitle}` : 'Anonymous',
            date: r.reviewDateTime ? r.reviewDateTime.split('T')[0] : (r.reviewDate || ''),
            verified: '',
            location: r.location || '',
            upVotes: r.helpfulCount || 0,
            downVotes: 0,
            pros: r.pros || '',
            cons: r.cons || '',
            jobTitle: r.jobTitle || '',
            companyRating: String(r.employerRatings?.overallRating || '')
          }));
        }
      } catch (e) {
        logHandler('WARNING', `Could not parse Glassdoor __NEXT_DATA__ on page ${pageNum}: ${e.message}`);
      }
    }

    // 2. Try Next.js App Router (RSC) streaming data fallback
    if (pageReviews.length === 0 && html.includes('self.__next_f.push')) {
      try {
        const scripts = [];
        const regex = /self\.__next_f\.push\(\[\d+,\s*"([\s\S]*?)"\]\)/g;
        let match;
        while ((match = regex.exec(html)) !== null) {
          scripts.push(match[1]);
        }
        
        const rscText = scripts.join('');
        const cleanText = rscText
          .replace(/\\"/g, '"')
          .replace(/\\\\/g, '\\');
          
        const parsedReviews = [];
        let idx = 0;
        
        while (true) {
          idx = cleanText.indexOf('reviewId', idx);
          if (idx === -1) break;
          
          let braceCount = 0;
          let startIdx = -1;
          for (let i = idx; i >= 0; i--) {
            if (cleanText[i] === '}') {
              braceCount--;
            } else if (cleanText[i] === '{') {
              braceCount++;
              if (braceCount === 1) {
                startIdx = i;
                break;
              }
            }
          }
          
          if (startIdx !== -1) {
            braceCount = 0;
            let endIdx = -1;
            for (let i = startIdx; i < cleanText.length; i++) {
              if (cleanText[i] === '{') {
                braceCount++;
              } else if (cleanText[i] === '}') {
                braceCount--;
                if (braceCount === 0) {
                  endIdx = i;
                  break;
                }
              }
            }
            
            if (endIdx !== -1) {
              const jsonCandidate = cleanText.substring(startIdx, endIdx + 1);
              try {
                const r = JSON.parse(jsonCandidate);
                if (r && r.reviewId) {
                  if (!parsedReviews.some(pr => pr.reviewId === r.reviewId)) {
                    parsedReviews.push(r);
                  }
                }
              } catch (e) { /* ignore */ }
            }
          }
          idx += 8;
        }

        if (parsedReviews.length > 0) {
          const ratingOverallMatch = html.match(/"overallRating":\s*([0-9\.]+)/);
          const companyRating = ratingOverallMatch ? ratingOverallMatch[1] : '';

          pageReviews = parsedReviews.map((r) => {
            const jobTitleText = r.jobTitle?.text || r.jobTitle || '';
            const author = (r.isCurrentJob !== undefined)
              ? `${r.isCurrentJob ? 'Current' : 'Former'} Employee - ${jobTitleText || 'Employee'}`
              : 'Anonymous';
            
            return {
              platform: 'Glassdoor',
              sourceUrl: url,
              reviewId: `GD-${r.reviewId}`,
              rating: r.ratingOverall ?? r.rating ?? null,
              title: r.headline || r.summary || '',
              text: [r.pros && `Pros: ${r.pros}`, r.cons && `Cons: ${r.cons}`].filter(Boolean).join('\n'),
              author: author,
              date: r.reviewDateTime ? r.reviewDateTime.split('T')[0] : (r.reviewDate || ''),
              verified: '',
              location: r.location?.name || r.location || '',
              upVotes: r.countHelpful || r.helpfulCount || 0,
              downVotes: 0,
              pros: r.pros || '',
              cons: r.cons || '',
              jobTitle: jobTitleText,
              companyRating: companyRating
            };
          });
        }
      } catch (e) {
        logHandler('WARNING', `Could not parse Glassdoor RSC stream on page ${pageNum}: ${e.message}`);
      }
    }

    if (pageReviews.length === 0) {
      logHandler('INFO', `No reviews found on page ${pageNum}. Ending pagination loop.`);
      break;
    }

    logHandler('SUCCESS', `Extracted ${pageReviews.length} reviews from page ${pageNum}.`);
    allReviews.push(...pageReviews);
    pageNum++;
  }

  if (allReviews.length === 0) {
    throw new Error('Could not extract review data from Glassdoor. The page structure may have changed, or Cloudflare was not bypassed.');
  }

  logHandler('SUCCESS', `Glassdoor: Successfully scraped a total of ${allReviews.length} reviews.`);
  return allReviews.slice(0, maxReviews);
}

module.exports = { scrape, parseGlassdoorUrl };
