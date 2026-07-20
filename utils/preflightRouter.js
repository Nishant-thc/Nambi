/**
 * Preflight router and URL classifier.
 * Classifies URLs into specific types and assigns a scraping strategy.
 */
function classifyUrl(url) {
  if (!url) return { platform: null, strategy: null, isStore: false };

  const urlStr = url.trim();
  let platform = null;
  let strategy = null;
  let isStore = false;

  if (urlStr.startsWith('reddit://')) {
    return { platform: 'reddit', strategy: 'reddit_search', isStore: false };
  }

  try {
    const urlObj = new URL(urlStr);
    const host = urlObj.hostname.toLowerCase();
    const pathname = urlObj.pathname.toLowerCase();

    if (host.includes('amazon.')) {
      platform = 'amazon';
      if (urlStr.includes('/stores/') || urlStr.includes('/page/')) {
        strategy = 'amazon_storefront_discovery';
        isStore = true;
      } else if (urlStr.includes('/dp/') || urlStr.includes('/gp/product/') || urlStr.includes('/product-reviews/')) {
        strategy = 'amazon_product_reviews';
      } else {
        strategy = 'amazon_generic_fetch';
      }
    } else if (host.includes('flipkart.com')) {
      platform = 'flipkart';
      if (urlStr.includes('/pr?') || urlStr.includes('/pr/') || urlStr.includes('/brand') || (!urlStr.includes('/p/') && !urlStr.includes('/product-reviews/'))) {
        strategy = 'flipkart_brand_discovery';
        isStore = true;
      } else {
        strategy = 'flipkart_product_reviews';
      }
    } else if (host.includes('myntra.com')) {
      platform = 'myntra';
      // Myntra uses styleId Segment of digits
      const pathParts = pathname.split('/');
      let hasStyleId = false;
      for (let part of pathParts) {
        if (part && /^\d+$/.test(part) && part.length >= 5) {
          hasStyleId = true;
          break;
        }
      }
      if (hasStyleId) {
        strategy = 'myntra_product_reviews';
      } else {
        strategy = 'myntra_brand_discovery';
        isStore = true;
      }
    } else if (host.includes('google.') || host.includes('g.page')) {
      platform = 'gmb';
      strategy = 'gmb_place_reviews';
    } else if (host.includes('ambitionbox.com')) {
      platform = 'ambitionbox';
      strategy = 'ambitionbox_company_reviews';
    } else if (host.includes('trustpilot.com')) {
      platform = 'trustpilot';
      strategy = 'trustpilot_company_reviews';
    } else if (host.includes('reddit.com')) {
      platform = 'reddit';
      strategy = 'reddit_thread_reviews';
    }
  } catch (e) {
    // Return generic values on parsing failure
  }

  return { platform, strategy, isStore };
}

module.exports = {
  classifyUrl
};
