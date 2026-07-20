const amazon = require('c:\\Users\\ASUS\\Desktop\\Antigravity\\scrapers\\amazon.js');
const flipkart = require('c:\\Users\\ASUS\\Desktop\\Antigravity\\scrapers\\flipkart.js');
const myntra = require('c:\\Users\\ASUS\\Desktop\\Antigravity\\scrapers\\myntra.js');
const gmb = require('c:\\Users\\ASUS\\Desktop\\Antigravity\\scrapers\\gmb.js');
const ambitionbox = require('c:\\Users\\ASUS\\Desktop\\Antigravity\\scrapers\\ambitionbox.js');
const trustpilot = require('c:\\Users\\ASUS\\Desktop\\Antigravity\\scrapers\\trustpilot.js');
const glassdoor = require('c:\\Users\\ASUS\\Desktop\\Antigravity\\scrapers\\glassdoor.js');
const reddit = require('c:\\Users\\ASUS\\Desktop\\Antigravity\\scrapers\\reddit.js');

const testUrls = {
  amazon: 'https://www.amazon.com/dp/B09G96T2R3',
  flipkart: 'https://www.flipkart.com/motorola-g34-5g-ice-blue-128-gb/product-reviews/itm58f5bc6b825ff?pid=MOBGUZT4BGBA2H98',
  myntra: 'https://www.myntra.com/lipstick/just+herbs/just-herbs-set-of-16-ayurvedic-lipstick-micro-mini-kit-long-lasting----7g/13391204/buy',
  gmb: 'https://www.google.com/maps/place/Empire+State+Building/@40.7484,-73.9856,17z/data=!3m1!4b1!4m6!3m5!1s0x89c259a9b3117469:0xd134e199a405a163!8m2!3d40.7484!4d-73.9856!16zL20vMDJsY2I',
  ambitionbox: 'https://www.ambitionbox.com/reviews/tcs-reviews',
  trustpilot: 'https://www.trustpilot.com/review/stripe.com',
  glassdoor: 'https://www.glassdoor.com/Reviews/Google-Reviews-E9079.htm',
  reddit: 'https://www.reddit.com/r/technology/comments/16xsw8h/artificial_intelligence_discussion/'
};

async function testScraper(name, scraper, url, maxReviews = 50) {
  console.log(`\n========================================`);
  console.log(`Testing ${name.toUpperCase()} scraper...`);
  console.log(`URL: ${url}`);
  try {
    const reviews = await scraper.scrape(url, maxReviews, (level, msg) => {
      console.log(`[${name.toUpperCase()}] [${level}] ${msg}`);
    });
    console.log(`[${name.toUpperCase()}] SUCCESS: Scraped ${reviews.length} reviews.`);
    if (reviews.length > 0) {
      console.log(`[${name.toUpperCase()}] First review rating: ${reviews[0].rating}, text length: ${reviews[0].text ? reviews[0].text.length : 0}`);
    }
  } catch (err) {
    console.error(`[${name.toUpperCase()}] FAILED with error:`, err.message);
  }
}

async function run() {
  // We run sequentially to avoid overloading the browser and triggering bot protections
  await testScraper('amazon', amazon, testUrls.amazon);
  await testScraper('flipkart', flipkart, testUrls.flipkart);
  await testScraper('myntra', myntra, testUrls.myntra);
  await testScraper('gmb', gmb, testUrls.gmb);
  await testScraper('ambitionbox', ambitionbox, testUrls.ambitionbox);
  await testScraper('trustpilot', trustpilot, testUrls.trustpilot);
  await testScraper('glassdoor', glassdoor, testUrls.glassdoor);
  await testScraper('reddit', reddit, testUrls.reddit);
}

run();
