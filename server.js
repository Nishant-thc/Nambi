require('dotenv').config();
const express = require('express');
const cors = require('cors');
const path = require('path');
const fs = require('fs');
const taskManager = require('./tasks/taskManager');

const app = express();

// Initialize backend reports directory
const reportsDir = path.join(__dirname, 'reports');
if (!fs.existsSync(reportsDir)) {
  fs.mkdirSync(reportsDir, { recursive: true });
}
const PORT = process.env.PORT || 3000;

// Enable CORS and JSON parsing
app.use(cors());
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ limit: '50mb', extended: true }));

// Serve static dashboard files from the public folder
app.use(express.static(path.join(__dirname, 'public')));

// Auto-detect platform based on URL if not supplied
function autoDetectPlatform(urlStr) {
  if (urlStr.startsWith('reddit://')) return 'reddit';
  try {
    const urlObj = new URL(urlStr);
    const host = urlObj.hostname.toLowerCase();
    
    if (host.includes('amazon.')) return 'amazon';
    if (host.includes('flipkart.com')) return 'flipkart';
    if (host.includes('myntra.com')) return 'myntra';
    if (host.includes('google.') || host.includes('g.page')) return 'gmb';
    if (host.includes('ambitionbox.com')) return 'ambitionbox';
    if (host.includes('trustpilot.com')) return 'trustpilot';
    if (host.includes('reddit.com')) return 'reddit';
  } catch (e) {
    // Return null on invalid URL
  }
  return null;
}

// POST: Start a scraping task
app.post('/api/scrape', (req, res) => {
  const { urls, maxReviews = 50, sortSettings } = req.body;
  
  if (!urls || !Array.isArray(urls) || urls.length === 0) {
    return res.status(400).json({ error: 'At least one URL is required.' });
  }

  // Enforce Max Review Limit constraint
  const enforcedMaxReviews = Math.min(Math.max(parseInt(maxReviews) || 50, 1), 200);

  // Validate, clean, and auto-detect platforms for URLs
  const processedUrls = [];
  const marketplaceCounts = { amazon: 0, flipkart: 0, myntra: 0 };

  for (let item of urls) {
    let urlStr = typeof item === 'string' ? item.trim() : item.url?.trim();
    if (!urlStr) continue;

    // Basic URL validation
    if (!urlStr.startsWith('http://') && !urlStr.startsWith('https://') && !urlStr.startsWith('reddit://')) {
      urlStr = 'https://' + urlStr;
    }

    const platform = (typeof item === 'object' && item.platform) 
      ? item.platform.toLowerCase() 
      : autoDetectPlatform(urlStr);

    if (!platform) {
      return res.status(400).json({ error: `Could not identify review platform for URL: "${urlStr}". Supported: Amazon, Flipkart, Myntra, Google My Business, AmbitionBox, Trustpilot.` });
    }

    // Verify marketplace count limits
    if (platform === 'amazon' || platform === 'flipkart' || platform === 'myntra') {
      marketplaceCounts[platform]++;
      if (marketplaceCounts[platform] > 5) {
        return res.status(400).json({ 
          error: `Validation error: You pasted ${marketplaceCounts[platform]} ${platform.toUpperCase()} URLs. A maximum of 5 product reviews URLs are allowed per marketplace.`
        });
      }
    }

    // Read user sortBy option for this platform (default: '')
    const sortBy = (typeof item === 'object' && item.sortBy) 
      ? item.sortBy 
      : (sortSettings?.[platform] || '');

    processedUrls.push({
      url: urlStr,
      platform,
      sortBy
    });
  }

  if (processedUrls.length === 0) {
    return res.status(400).json({ error: 'No valid URLs provided.' });
  }

  // Create background scraping task
  const taskId = taskManager.createTask(processedUrls, enforcedMaxReviews);

  res.status(201).json({
    message: 'Scraping task started in the background.',
    taskId,
    urlsCount: processedUrls.length
  });
});

// GET: Check status of scraping task
app.get('/api/status/:taskId', (req, res) => {
  const { taskId } = req.params;
  const status = taskManager.getTaskStatus(taskId);
  
  if (!status) {
    return res.status(404).json({ error: 'Scraping task not found.' });
  }
  
  res.json(status);
});

// GET: Download consolidated CSV
app.get('/api/download/:taskId', (req, res) => {
  const { taskId } = req.params;
  const status = taskManager.getTaskStatus(taskId);

  if (!status) {
    return res.status(404).json({ error: 'Scraping task not found.' });
  }

  if (status.status !== 'completed') {
    return res.status(400).json({ error: `Cannot download CSV. Scraping task status is "${status.status}".` });
  }

  const csvContent = taskManager.getTaskCSV(taskId);
  if (!csvContent) {
    return res.status(500).json({ error: 'Failed to retrieve CSV data.' });
  }

  // Set response headers for CSV download
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="scraped_reviews_${taskId.substring(0, 8)}.csv"`);
  
  res.send(csvContent);
});

// GET: Fetch all reviews for a task
app.get('/api/reviews/:taskId', (req, res) => {
  const { taskId } = req.params;
  const reviews = taskManager.getTaskReviews(taskId);
  if (!reviews) {
    return res.status(404).json({ error: 'Scraping task not found or has no reviews.' });
  }
  res.json({ reviews });
});

// GET: Fetch first few reviews (preview)
app.get('/api/preview/:taskId', (req, res) => {
  const { taskId } = req.params;
  const reviews = taskManager.getTaskReviews(taskId);

  if (!reviews) {
    return res.status(404).json({ error: 'Scraping task not found or has no reviews.' });
  }

  // Diverse preview generation: take up to 3 reviews per unique sourceUrl, up to 15 total reviews
  const uniqueSources = [...new Set(reviews.map(r => r.sourceUrl))];
  const preview = [];
  const countPerSource = Math.max(1, Math.floor(15 / uniqueSources.length));
  
  // First pass: take countPerSource reviews from each source
  for (let source of uniqueSources) {
    const sourceReviews = reviews.filter(r => r.sourceUrl === source);
    preview.push(...sourceReviews.slice(0, countPerSource));
  }
  
  // If we have remaining slots, fill them from the start of the list
  if (preview.length < 15 && reviews.length > preview.length) {
    const addedIds = new Set(preview.map(r => r.reviewId));
    for (let r of reviews) {
      if (preview.length >= 15) break;
      if (!addedIds.has(r.reviewId)) {
        preview.push(r);
        addedIds.add(r.reviewId);
      }
    }
  }

  res.json({
    totalReviews: reviews.length,
    preview: preview.slice(0, 15)
  });
});

// POST: Trigger AI Sentiment & Keyword Analysis on scraped reviews
app.post('/api/analyze', async (req, res) => {
  const { taskId, brandNames } = req.body;
  const apiKey = req.body.apiKey || process.env.GEMINI_API_KEY;

  if (!taskId) {
    return res.status(400).json({ error: 'Task ID is required.' });
  }

  // Use client-provided reviews list if filtered in Stage 2, fallback to all task reviews
  const reviews = req.body.reviews || taskManager.getTaskReviews(taskId);
  if (!reviews) {
    return res.status(404).json({ error: 'Scraped reviews not found or task does not exist.' });
  }

  const aiAnalyzer = require('./utils/aiAnalyzer');
  try {
    const result = await aiAnalyzer.analyzeReviews(reviews, apiKey, brandNames || []);
    // Save the analysis results into the task manager store
    taskManager.updateTaskAnalysis(taskId, result.reviews, result.keywords, result.reportMarkdown);
    
    res.json({
      success: true,
      reviewsCount: result.reviews.length,
      keywords: result.keywords,
      reportMarkdown: result.reportMarkdown
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// DELETE: Delete a specific review row (data cleanup)
app.delete('/api/reviews/:taskId/:reviewId', (req, res) => {
  const { taskId, reviewId } = req.params;
  const success = taskManager.deleteReviewFromTask(taskId, reviewId);
  if (!success) {
    return res.status(404).json({ error: 'Scraping task or review not found.' });
  }

  const reviews = taskManager.getTaskReviews(taskId);
  res.json({
    success: true,
    message: 'Review row deleted successfully.',
    reviewsCount: reviews ? reviews.length : 0
  });
});

// GET: Check server key config
app.get('/api/config', (req, res) => {
  res.json({
    hasServerKey: !!(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim() !== '')
  });
});

// GET: List all saved reports metadata
app.get('/api/reports', (req, res) => {
  try {
    const files = fs.readdirSync(reportsDir);
    const list = [];
    for (const file of files) {
      if (file.endsWith('.json')) {
        try {
          const content = fs.readFileSync(path.join(reportsDir, file), 'utf8');
          const data = JSON.parse(content);
          list.push({
            id: data.id,
            title: data.title,
            date: data.date,
            reviewsCount: Array.isArray(data.reviews) ? data.reviews.length : 0,
            taskId: data.taskId
          });
        } catch (e) {
          // Ignore corrupt files
        }
      }
    }
    // Sort reports by date descending
    list.sort((a, b) => new Date(b.date) - new Date(a.date));
    res.json(list);
  } catch (err) {
    res.status(500).json({ error: 'Failed to read reports list: ' + err.message });
  }
});

// POST: Save a generated report
app.post('/api/reports', (req, res) => {
  const { title, taskId, reportMarkdown, keywords, reviews } = req.body;
  if (!title) {
    return res.status(400).json({ error: 'Report title is required.' });
  }

  const reportId = Date.now().toString();
  const reportData = {
    id: reportId,
    title,
    taskId: taskId || '',
    reportMarkdown: reportMarkdown || '',
    keywords: keywords || { positive: [], negative: [], neutral: [], absent: [] },
    reviews: reviews || [],
    date: new Date().toISOString()
  };

  try {
    fs.writeFileSync(
      path.join(reportsDir, `${reportId}.json`),
      JSON.stringify(reportData, null, 2),
      'utf8'
    );
    res.status(201).json({ success: true, report: reportData });
  } catch (err) {
    res.status(500).json({ error: 'Failed to save report: ' + err.message });
  }
});

// GET: Fetch details of a single report
app.get('/api/reports/:id', (req, res) => {
  const { id } = req.params;
  const filePath = path.join(reportsDir, `${id}.json`);
  if (!fs.existsSync(filePath)) {
    return res.status(404).json({ error: 'Report not found.' });
  }

  try {
    const content = fs.readFileSync(filePath, 'utf8');
    res.json(JSON.parse(content));
  } catch (err) {
    res.status(500).json({ error: 'Failed to read report: ' + err.message });
  }
});

// DELETE: Delete a saved report
app.delete('/api/reports/:id', (req, res) => {
  const { id } = req.params;
  const filePath = path.join(reportsDir, `${id}.json`);
  if (!fs.existsSync(filePath)) {
    return res.status(404).json({ error: 'Report not found.' });
  }

  try {
    fs.unlinkSync(filePath);
    res.json({ success: true, message: 'Report deleted successfully.' });
  } catch (err) {
    res.status(500).json({ error: 'Failed to delete report: ' + err.message });
  }
});

// Fallback index.html router for SPA behavior
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// Start Express App
const server = app.listen(PORT, () => {
  console.log(`==================================================`);
  console.log(`⚡ Scraper Server is running on: http://localhost:${PORT}`);
  console.log(`==================================================`);
});

// Initialize WebSocket server for Chrome Extension integration
const { initExtensionServer } = require('./utils/extensionServer');
initExtensionServer(server);
