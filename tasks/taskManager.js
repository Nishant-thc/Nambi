const crypto = require('crypto');
const scrapers = require('../scrapers/index');
const { generateCSV } = require('../utils/csv');
const { classifyUrl } = require('../utils/preflightRouter');

// In-memory task store
const tasks = {};

function addLog(taskId, level, message) {
  const task = tasks[taskId];
  if (!task) return;
  const timestamp = new Date().toISOString();
  const logEntry = `[${timestamp}] [${level}] ${message}`;
  task.logs.push(logEntry);
  console.log(`[Task ${taskId}] ${logEntry}`);
}

function updateProgress(taskId, progress) {
  const task = tasks[taskId];
  if (!task) return;
  task.progress = Math.round(progress);
}

async function runScrapeTask(taskId, urls, maxReviews) {
  const task = tasks[taskId];
  if (!task) return;

  task.status = 'running';
  addLog(taskId, 'INFO', 'Starting scraping task...');

  try {
    const allReviews = [];
    const totalUrls = urls.length;
    
    // Process each URL concurrently
    let completedUrls = 0;
    
    const scrapePromises = urls.map(async (urlInfo, i) => {
      const currentUrlIndex = i + 1;
      
      const classification = classifyUrl(urlInfo.url);
      addLog(taskId, 'INFO', `[${currentUrlIndex}/${totalUrls}] Preflight routing for ${urlInfo.url}. Strategy: ${classification.strategy || 'generic'}`);
      
      try {
        const scraperLogsHandler = (level, msg) => {
          addLog(taskId, level, `[${urlInfo.platform.toUpperCase()}] ${msg}`);
        };
        
        // Run the scraper
        const reviews = await scrapers.scrapeUrl(urlInfo, maxReviews, scraperLogsHandler);
        
        addLog(taskId, 'SUCCESS', `[${currentUrlIndex}/${totalUrls}] Successfully scraped ${reviews.length} reviews from ${urlInfo.url}`);
        addLog(taskId, 'INFO', `[RUN_STATS] URL: ${urlInfo.url} | Attempted: 1 | Discovered Products: ${classification.isStore ? 'Multiple' : 1} | Accessible: 1 | Review Pages Loaded: OK | Reviews Extracted: ${reviews.length} | Status: SUCCESS`);
        
        return reviews;
      } catch (err) {
        let terminalReason = 'UNKNOWN_SCRAPE_ERROR';
        if (err.message.includes('BLOCKED_WAF_FLIPKART')) {
          terminalReason = 'BLOCKED_WAF_FLIPKART';
        } else if (err.message.includes('BLOCKED_CLOUDFLARE_TRUSTPILOT')) {
          terminalReason = 'BLOCKED_CLOUDFLARE_TRUSTPILOT';
        } else if (err.message.includes('DISCOVERY_ZERO_PRODUCTS_AMAZON_STORE')) {
          terminalReason = 'DISCOVERY_ZERO_PRODUCTS_AMAZON_STORE';
        } else if (err.message.includes('DISCOVERY_ZERO_PRODUCTS_FLIPKART_BRAND')) {
          terminalReason = 'DISCOVERY_ZERO_PRODUCTS_FLIPKART_BRAND';
        } else if (err.message.includes('BLOCKED_WAF_AMAZON')) {
          terminalReason = 'BLOCKED_WAF_AMAZON';
        } else if (err.message.includes('BLOCKED_PX_AMBITIONBOX')) {
          terminalReason = 'BLOCKED_PX_AMBITIONBOX';
        } else if (err.message.includes('BLOCKED_WAF_MYNTRA')) {
          terminalReason = 'BLOCKED_WAF_MYNTRA';
        } else if (err.message.includes('BLOCKED_CAPTCHA_GMB')) {
          terminalReason = 'BLOCKED_CAPTCHA_GMB';
        }
        
        addLog(taskId, 'ERROR', `[${currentUrlIndex}/${totalUrls}] Failed to scrape URL ${urlInfo.url}: ${err.message}`);
        addLog(taskId, 'INFO', `[RUN_STATS] URL: ${urlInfo.url} | Attempted: 1 | Discovered Products: 0 | Accessible: 0 | Review Pages Loaded: 0 | Reviews Extracted: 0 | Status: FAILED | Reason: ${err.message}`);
        addLog(taskId, 'ERROR', `[TERMINAL_REASON] ${terminalReason}`);
        // We continue with other URLs instead of crashing the whole task
        return [];
      } finally {
        completedUrls++;
        updateProgress(taskId, (completedUrls / totalUrls) * 100);
      }
    });
    
    const results = await Promise.allSettled(scrapePromises);
    
    results.forEach(res => {
      if (res.status === 'fulfilled' && res.value) {
        allReviews.push(...res.value);
      }
    });
    
    task.reviews = allReviews;
    task.csvData = generateCSV(allReviews);
    task.status = 'completed';
    task.progress = 100;
    addLog(taskId, 'SUCCESS', `Scraping task completed! Scraped a total of ${allReviews.length} reviews.`);
    
  } catch (err) {
    task.status = 'failed';
    task.error = err.message;
    addLog(taskId, 'ERROR', `Task failed: ${err.message}`);
  }
}

function createTask(urls, maxReviews) {
  const taskId = crypto.randomUUID();
  tasks[taskId] = {
    id: taskId,
    status: 'queued',
    progress: 0,
    logs: [],
    reviews: [],
    csvData: '',
    error: null,
    createdAt: new Date()
  };
  
  addLog(taskId, 'INFO', `Task created. Live scraping queued: ${urls.length} URLs.`);
  
  // Execute in the background asynchronously
  setTimeout(() => {
    runScrapeTask(taskId, urls, maxReviews);
  }, 0);
  
  return taskId;
}

function getTaskStatus(taskId) {
  const task = tasks[taskId];
  if (!task) return null;
  
  // Return a lightweight status object (excluding raw reviews and heavy CSV to save bandwidth)
  return {
    id: task.id,
    status: task.status,
    progress: task.progress,
    logs: task.logs,
    error: task.error,
    reviewsCount: task.reviews.length,
    hasData: !!task.csvData,
    keywords: task.keywords || null,
    reportMarkdown: task.reportMarkdown || null
  };
}

function getTaskCSV(taskId) {
  const task = tasks[taskId];
  return task ? task.csvData : null;
}

function getTaskReviews(taskId) {
  const task = tasks[taskId];
  return task ? task.reviews : null;
}

function updateTaskAnalysis(taskId, analyzedReviews, keywords, reportMarkdown) {
  const task = tasks[taskId];
  if (!task) return false;
  
  const analyzedMap = new Map();
  analyzedReviews.forEach(r => analyzedMap.set(r.reviewId, r));
  
  task.reviews = task.reviews.map(r => {
    return analyzedMap.has(r.reviewId) ? analyzedMap.get(r.reviewId) : r;
  });

  task.keywords = keywords;
  task.reportMarkdown = reportMarkdown;
  task.csvData = generateCSV(task.reviews);
  return true;
}

function deleteReviewFromTask(taskId, reviewId) {
  const task = tasks[taskId];
  if (!task) return false;
  task.reviews = task.reviews.filter(r => r.reviewId !== reviewId);
  task.csvData = generateCSV(task.reviews);
  return true;
}

// Automatically clean up tasks older than 24 hours to prevent memory leaks
setInterval(() => {
  const now = new Date();
  const TTL = 24 * 60 * 60 * 1000; // 24 hours
  Object.keys(tasks).forEach(taskId => {
    const task = tasks[taskId];
    if (task && (now - task.createdAt > TTL)) {
      delete tasks[taskId];
      console.log(`[Task Manager] Purged expired task: ${taskId}`);
    }
  });
}, 60 * 60 * 1000); // Check once every hour

module.exports = {
  createTask,
  getTaskStatus,
  getTaskCSV,
  getTaskReviews,
  updateTaskAnalysis,
  deleteReviewFromTask
};

