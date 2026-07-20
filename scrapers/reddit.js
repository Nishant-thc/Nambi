const cheerio = require('cheerio');
const { fetchPageHtml } = require('../utils/browserFetcher');

/**
 * Parses search parameters from a reddit:// search URL or a standard Reddit URL.
 */
function parseRedditUrl(url) {
  let isSearch = false;
  let brands = [];
  let keywords = [];
  let threadUrl = null;

  try {
    if (url.startsWith('reddit://search')) {
      isSearch = true;
      const urlObj = new URL(url);
      const brandsParam = urlObj.searchParams.get('brands');
      const keywordsParam = urlObj.searchParams.get('keywords');
      if (brandsParam) {
        brands = brandsParam.split(',').map(s => s.trim()).filter(Boolean);
      }
      if (keywordsParam) {
        keywords = keywordsParam.split(',').map(s => s.trim()).filter(Boolean);
      }
    } else if (url.includes('reddit.com/r/')) {
      threadUrl = url;
    }
  } catch (e) { /* ignore */ }

  return { isSearch, brands, keywords, threadUrl };
}

/**
 * Searches Google using Puppeteer to find Reddit threads.
 */
async function searchGoogleForReddit(query, logHandler) {
  const url = `https://www.google.com/search?q=${encodeURIComponent(query)}`;
  logHandler('INFO', `Searching Google: "${query}"`);
  
  let html;
  try {
    html = await fetchPageHtml(url, {
        logHandler,
      headless: true,
      delay: 5000
    });
  } catch (err) {
    logHandler('WARNING', `Google Search failed for "${query}": ${err.message}`);
    return [];
  }

  const $ = cheerio.load(html);
  const links = [];
  $('a').each((i, el) => {
    const href = $(el).attr('href') || '';
    if (href.includes('reddit.com/r/') && !href.includes('google.com') && !href.includes('webcache')) {
      links.push(href);
    }
  });

  return links;
}

/**
 * Scrapes a single Reddit thread.
 */
async function scrapeThread(url, logHandler = console.log, targetBrands = []) {
  logHandler('INFO', `Scraping Reddit thread: ${url}`);

  let html;
  try {
    html = await fetchPageHtml(url, { logHandler, delay: 1500 });
  } catch (err) {
    logHandler('WARNING', `Reddit scrape failed for ${url}: ${err.message}`);
    return null;
  }

  const $ = cheerio.load(html);
  
  // 1. Post Details
  const postTitle = $('shreddit-post').attr('post-title') || $('h1').first().text().trim() || 'Reddit Discussion';
  const postAuthor = $('shreddit-post').attr('author') || 'Anonymous';
  const postScore = parseInt($('shreddit-post').attr('score')) || 0;
  const commentCount = parseInt($('shreddit-post').attr('comment-count')) || 0;
  
  // Extract Post Content
  let postContent = '';
  $('[id$="-post-rtjson-content"] p, div.text-neutral-content p').each((i, el) => {
    postContent += $(el).text().trim() + '\n';
  });
  if (!postContent) {
    // Fallback to text inside main content divs
    postContent = $('shreddit-post').text().trim().substring(0, 500);
  }
  postContent = postContent.trim();

  // Extract comments
  const comments = [];
  $('shreddit-comment').each((i, el) => {
    if (comments.length >= 10) return false; // top 10 comments only
    const author = $(el).attr('author') || 'Anonymous';
    const score = parseInt($(el).attr('score')) || 0;
    const depth = parseInt($(el).attr('depth')) || 0;
    
    let text = '';
    $(el).find('div[id$="-comment-rtjson-content"] p, div.md p, p').each((j, cel) => {
      const txt = $(cel).text().trim();
      if (txt && !txt.includes('level ') && txt.length > text.length) {
        text = txt;
      }
    });

    if (text) {
      comments.push({ author, score, depth, text });
    }
  });

  // Determine if branded
  let isBranded = false;
  const fullText = (postTitle + ' ' + postContent + ' ' + comments.map(c => c.text).join(' ')).toLowerCase();
  if (targetBrands && targetBrands.length > 0) {
    isBranded = targetBrands.some(brand => fullText.includes(brand.toLowerCase()));
  } else {
    // Fallback heuristic if no target brands provided
    isBranded = true;
  }

  // Also try to find subreddit
  let subreddit = '';
  try {
    subreddit = url.split('/r/')[1].split('/')[0];
  } catch(e) {}

  return {
    platform: 'Reddit',
    sourceUrl: url,
    reviewId: `REDDIT-${Date.now()}-${Math.random().toString(36).substring(2, 6).toUpperCase()}`,
    rating: null, // Reddit doesn't have 1-5 ratings
    title: postTitle, // Post Title
    text: postContent, // Post Content
    author: postAuthor,
    date: new Date().toISOString().split('T')[0], // Use current date since relative timestamps are complicated
    verified: '',
    location: '',
    upVotes: postScore,
    downVotes: 0,
    repliesCount: commentCount,
    isBranded,
    subreddit,
    // Store comments directly in the review object
    redditComments: comments,
    pros: '', cons: '', jobTitle: '', companyRating: ''
  };
}

/**
 * Main scraper entry point.
 */
async function scrape(urlOrObj, maxReviews = 50, logHandler = console.log) {
  const url = typeof urlOrObj === 'object' ? urlOrObj.url : urlOrObj;
  const { isSearch, brands, keywords, threadUrl } = parseRedditUrl(url);

  if (threadUrl) {
    // Use Case A: direct URL
    const review = await scrapeThread(threadUrl, logHandler, brands);
    return review ? [review] : [];
  }

  if (isSearch) {
    // Use Case B: search operator-based brand keywords
    logHandler('INFO', `Starting Reddit brand query search with Brands: [${brands.join(', ')}] and Keywords: [${keywords.join(', ')}]`);
    
    // Generate search queries
    const queries = [];
    
    // Limits: Max 5 brands and 5 keywords (enforced by UI, but handled here too)
    const targetBrands = brands.slice(0, 5);
    const targetKeywords = keywords.slice(0, 5);
    
    // 1. Brand queries
    for (const b of targetBrands) {
      queries.push(`site:reddit.com "${b}"`);
    }
    
    // 2. Keyword queries
    for (const k of targetKeywords) {
      queries.push(`site:reddit.com "${k}"`);
    }
    
    // 3. Combined queries
    for (const b of targetBrands) {
      for (const k of targetKeywords) {
        queries.push(`site:reddit.com "${b}" "${k}"`);
      }
    }

    // Deduplicate queries and run them up to a reasonable limit (max 8 queries to prevent Google blocking)
    const uniqueQueries = [...new Set(queries)].slice(0, 8);
    logHandler('INFO', `Generated ${uniqueQueries.length} search queries. Executing...`);

    const threadUrls = new Set();
    for (const q of uniqueQueries) {
      const links = await searchGoogleForReddit(q, logHandler);
      links.forEach(l => threadUrls.add(l));
      
      // Stop searching if we already gathered enough links
      if (threadUrls.size >= 20) break;
    }

    const uniqueThreads = Array.from(threadUrls).slice(0, 20);
    logHandler('SUCCESS', `Google search finished. Found ${uniqueThreads.length} unique Reddit thread URLs.`);

    const reviews = [];
    for (const thread of uniqueThreads) {
      try {
        const item = await scrapeThread(thread, logHandler, targetBrands);
        if (item) reviews.push(item);
      } catch (err) {
        logHandler('WARNING', `Failed to scrape thread ${thread}: ${err.message}`);
      }
    }

    logHandler('SUCCESS', `Reddit: Scraped a total of ${reviews.length} threads/posts.`);
    return reviews;
  }

  throw new Error('Unsupported Reddit configuration.');
}

module.exports = { scrape, parseRedditUrl };
