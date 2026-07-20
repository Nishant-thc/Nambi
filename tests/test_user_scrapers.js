const amazon = require('./scrapers/amazon');
const flipkart = require('./scrapers/flipkart');
const myntra = require('./scrapers/myntra');
const gmb = require('./scrapers/gmb');
const ambitionbox = require('./scrapers/ambitionbox');
const trustpilot = require('./scrapers/trustpilot');
const reddit = require('./scrapers/reddit');

const userUrls = {
  amazon: 'https://www.amazon.in/Shaper-Peach-Shapewear-High-Waisted-Mid-Thigh/dp/B0FVLXPPVN/ref=sxin_14_pa_sp_search_thematic_sspa?content-id=amzn1.sym.ed1dc214-655d-439d-94db-1ad9c2f35607%3Aamzn1.sym.ed1dc214-655d-439d-94db-1ad9c2f35607&crid=3C1XQ9AQAHLL3&cv_ct_cx=shaper%2Bpeach&keywords=shaper%2Bpeach&pd_rd_i=B0FVLXPPVN&pd_rd_r=a14410b8-0c54-4767-92cf-4951ef74cb75&pd_rd_w=O9H6Q&pd_rd_wg=rSL2M&pf_rd_p=ed1dc214-655d-439d-94db-1ad9c2f35607&pf_rd_r=N3V76B3Y3DBG9EG1QEAS&qid=1783522891&sbo=RZvfv%2F%2FHxDF%2BO5021pAnSA%3D%3D&sprefix=shaper%2Bpeach%2Caps%2C540&sr=1-2-883a54c7-f466-4d42-997c-6d482a360a1a-spons&aref=lefGVOtQ4B&sp_csd=d2lkZ2V0TmFtZT1zcF9zZWFyY2hfdGhlbWF0aWM&th=1&psc=1',
  flipkart: 'https://www.flipkart.com/just-herbs-bridal-makeup-kit-perfect-gifting-combo-set-women-party/p/itm2e0af12203119?pid=CBKH6KGDWJ83UPZJ&lid=LSTCBKH6KGDWJ83UPZJPTPV9N&marketplace=FLIPKART&store=g9b&srno=b_1_5&otracker=browse&fm=organic&iid=859b81b5-5b22-4492-86bc-f4ae91c4aaad.CBKH6KGDWJ83UPZJ.SEARCH&ppt=browse&ppn=browse&ssid=dyszn22dzk0000001783529635090&ov_redirect=true&ov_redirect=true',
  myntra: 'https://www.myntra.com/lipstick/just+herbs/just-herbs-set-of-16-ayurvedic-lipstick-micro-mini-kit-long-lasting----7g/13391204/buy',
  ambitionbox: 'https://www.ambitionbox.com/overview/obbserv-online-services-overview',
  trustpilot: 'https://www.trustpilot.com/review/pixelphant.com',
  gmb: 'https://www.google.com/maps/place/Obbserv/@24.590809,73.6616311,15z/data=!4m10!1m2!2m1!1sobbserv!3m6!1s0x3967e50db16d352b:0xffd6f07564c755d7!8m2!3d24.590809!4d73.6806855!15sCgdvYmJzZXJ2WgkiB29iYnNlcnaSARppbnRlcm5ldF9tYXJrZXRpbmdfc2VydmljZeABAA!16s%2Fg%2F11bxg9ssty?entry=ttu&g_ep=EgoyMDI2MDcwNS4wIKXMDSoASAFQAw%3D%3D',
  reddit: 'https://www.reddit.com/r/Appliances/comments/1l36cz1/counter_top_ice_maker_that_stores_the_made_ice/'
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
      console.log(`[${name.toUpperCase()}] First review rating: ${reviews[0].rating}, author: ${reviews[0].author}, date: ${reviews[0].date}`);
      console.log(`[${name.toUpperCase()}] First review text: ${reviews[0].text ? reviews[0].text.substring(0, 150) : ''}...`);
      if (name === 'reddit' && reviews[0].redditComments) {
        console.log(`[REDDIT] Total Comments: ${reviews[0].redditComments.length}`);
      }
    }
  } catch (err) {
    console.error(`[${name.toUpperCase()}] FAILED with error:`, err.message);
  }
}

async function run() {
  await testScraper('amazon', amazon, userUrls.amazon);
  await testScraper('flipkart', flipkart, userUrls.flipkart);
  await testScraper('myntra', myntra, userUrls.myntra);
  await testScraper('gmb', gmb, userUrls.gmb);
  await testScraper('ambitionbox', ambitionbox, userUrls.ambitionbox);
  await testScraper('trustpilot', trustpilot, userUrls.trustpilot);
  await testScraper('reddit', reddit, userUrls.reddit);
  console.log('\n========================================');
  console.log('Testing completed.');
}

run();
