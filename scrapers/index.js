const amazon = require('./amazon');
const flipkart = require('./flipkart');
const myntra = require('./myntra');
const gmb = require('./gmb');
const ambitionbox = require('./ambitionbox');
const trustpilot = require('./trustpilot');
const reddit = require('./reddit');

const SCRAPERS = {
  amazon,
  flipkart,
  myntra,
  gmb,
  ambitionbox,
  trustpilot,
  reddit
};

async function scrapeUrl(urlInfo, maxReviews, logHandler) {
  const { platform, url } = urlInfo;
  
  const scraper = SCRAPERS[platform];
  if (!scraper) {
    throw new Error(`Unsupported platform: ${platform}`);
  }
  
  logHandler('INFO', `Dispatching URL to ${platform.toUpperCase()} scraper module.`);
  
  // Pass the entire urlInfo object (containing url and sortBy option)
  const reviews = await scraper.scrape(urlInfo, maxReviews, logHandler);
  
  return reviews;
}

module.exports = {
  scrapeUrl
};
