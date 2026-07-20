const assert = require('assert');
const taskManager = require('./tasks/taskManager');
const { generateCSV } = require('./utils/csv');
const { parseAmazonUrl } = require('./scrapers/amazon');
const { parseFlipkartUrl } = require('./scrapers/flipkart');
const { parseMyntraUrl } = require('./scrapers/myntra');
const { parseGmbUrl } = require('./scrapers/gmb');
const { parseAmbitionBoxUrl } = require('./scrapers/ambitionbox');
const { parseTrustpilotUrl } = require('./scrapers/trustpilot');

async function testUrlParsers() {
  console.log('Testing URL Parsers...');
  
  // Amazon
  const amz = parseAmazonUrl('https://www.amazon.com/Apple-iPhone-13-Pro-Max/dp/B09G96T2R3');
  assert.strictEqual(amz.asin, 'B09G96T2R3');
  assert.strictEqual(amz.productName, 'Apple IPhone 13 Pro Max');
  
  // Flipkart
  const fk = parseFlipkartUrl('https://www.flipkart.com/motorola-g34-5g-ice-blue-128-gb/product-reviews/itm58f5bc6b825ff?pid=MOBGUZT4BGBA2H98&lid=LSTMOBGUZT4BGBA2H98KCT0E0&marketplace=FLIPKART');
  assert.strictEqual(fk.pid, 'MOBGUZT4BGBA2H98');
  assert.strictEqual(fk.productName, 'Motorola G34 5g Ice Blue 128 Gb');
  
  // Myntra
  const myn = parseMyntraUrl('https://www.myntra.com/lipstick/just+herbs/just-herbs-set-of-16-ayurvedic-lipstick/13391204/buy');
  assert.strictEqual(myn.styleId, '13391204');
  assert.strictEqual(myn.productName, 'Just Herbs Set Of 16 Ayurvedic Lipstick');

  // Google My Business
  const gmb = parseGmbUrl('https://www.google.com/maps/place/Empire+State+Building/@40.7484,-73.9856,17z/data=!3m1!4b1!4m6!3m5!1s0x89c259a9b3117469:0xd134e199a405a163!8m2!3d40.7484!4d-73.9856!16zL20vMDJsY2I');
  assert.strictEqual(gmb.placeName, 'Empire State Building');

  // AmbitionBox
  const ab = parseAmbitionBoxUrl('https://www.ambitionbox.com/reviews/amazon-seller-service-reviews');
  assert.strictEqual(ab.companyName, 'Amazon Seller Service');

  // Trustpilot
  const tp = parseTrustpilotUrl('https://www.trustpilot.com/review/airbnb.com');
  assert.strictEqual(tp.domain, 'airbnb.com');
  assert.strictEqual(tp.companyName, 'Airbnb');
  
  console.log('✅ URL Parsers tested successfully.');
}

async function testTaskManagerAndScrapers() {
  console.log('\nTesting Task Manager and Scraping Pipeline with Live Integration...');

  const testUrls = [
    { url: 'https://www.trustpilot.com/review/stripe.com', platform: 'trustpilot' },
    { url: 'https://www.myntra.com/lipstick/just+herbs/just-herbs-set-of-16-ayurvedic-lipstick-micro-mini-kit-long-lasting----7g/13391204/buy', platform: 'myntra' }
  ];

  // Create a task
  const taskId = taskManager.createTask(testUrls, 5); // max 5 reviews per URL
  console.log(`Created Task with ID: ${taskId}`);

  let statusObj = taskManager.getTaskStatus(taskId);
  assert.ok(statusObj);
  assert.strictEqual(statusObj.status, 'queued');

  // Wait for task to run and finish in background
  console.log('Waiting for background scraping task to finish...');
  
  const maxRetries = 60; // Increase retries for browser execution delay (total 90s max)
  let retries = 0;
  
  while (retries < maxRetries) {
    await new Promise(resolve => setTimeout(resolve, 1500));
    statusObj = taskManager.getTaskStatus(taskId);
    console.log(`Polling status: ${statusObj.status} - Progress: ${statusObj.progress}%`);
    
    if (statusObj.status === 'completed') {
      break;
    }
    if (statusObj.status === 'failed') {
      throw new Error(`Task failed: ${statusObj.error}`);
    }
    retries++;
  }

  assert.strictEqual(statusObj.status, 'completed');
  assert.strictEqual(statusObj.progress, 100);
  assert.ok(statusObj.reviewsCount > 0);
  
  // Verify CSV output
  const csv = taskManager.getTaskCSV(taskId);
  assert.ok(csv);
  assert.ok(csv.startsWith('platform,sourceUrl,reviewId,rating,title,text,author,date'));
  
  // Check that headers count matches CSV rows
  const lines = csv.split('\n');
  assert.ok(lines.length > 1); // 1 header line + at least 1 review line
  
  console.log('Log history details:');
  console.log(statusObj.logs.join('\n'));
  
  console.log('✅ Task Manager and Scraping pipeline verified successfully.');
}

async function runTests() {
  try {
    await testUrlParsers();
    await testTaskManagerAndScrapers();
    console.log('\n🎉 ALL INTEGRATION TESTS PASSED SUCCESSFULLY!');
    process.exit(0);
  } catch (err) {
    console.error('\n❌ TEST SUITE FAILED:');
    console.error(err);
    process.exit(1);
  }
}

runTests();
