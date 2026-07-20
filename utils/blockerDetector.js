/**
 * Shared blocker and anti-bot detector module.
 * Examines page HTML and page title to find block triggers.
 */
function detectBlocker(html, title = '', platform = '') {
  if (!html) return { blocked: false, reason: null };

  const htmlLower = html.toLowerCase();
  const titleLower = title.toLowerCase();

  // Common Cloudflare/WAF signatures
  const cfSignatures = [
    'cf-browser-verification',
    'verify you are human',
    'challenge-platform',
    'just a moment...',
    'checking your browser',
    'access denied',
    'security check',
    'security challenge',
    'attention required',
    'ddos protection',
    'bot verification',
    'please verify'
  ];

  const hasCfSignature = cfSignatures.some(sig => htmlLower.includes(sig) || titleLower.includes(sig));

  // Platform specific overrides
  if (platform === 'flipkart') {
    if (htmlLower.includes('captcha') || htmlLower.includes('bot.protection') || htmlLower.includes('access.denied') || titleLower.includes('security check') || htmlLower.includes('_2r98_u') || htmlLower.includes('captcha-box')) {
      return { blocked: true, reason: 'BLOCKED_WAF_FLIPKART' };
    }
  }

  if (platform === 'amazon') {
    if (htmlLower.includes('api-services-support@amazon.com') || htmlLower.includes('captcha') || htmlLower.includes('robot check') || titleLower.includes('robot check') || htmlLower.includes('type the characters you see in this image')) {
      return { blocked: true, reason: 'BLOCKED_WAF_AMAZON' };
    }
  }

  if (platform === 'trustpilot') {
    if (!html.includes('__NEXT_DATA__')) {
      return { blocked: true, reason: 'BLOCKED_CLOUDFLARE_TRUSTPILOT' };
    }
  }

  if (platform === 'ambitionbox') {
    if (htmlLower.includes('perimeterx') || htmlLower.includes('px-captcha') || htmlLower.includes('captcha') || titleLower.includes('access denied') || htmlLower.includes('px-block-container') || htmlLower.includes('px-button')) {
      return { blocked: true, reason: 'BLOCKED_PX_AMBITIONBOX' };
    }
  }

  if (platform === 'myntra') {
    if (htmlLower.includes('e002') || htmlLower.includes('access denied') || htmlLower.includes('security check') || titleLower.includes('access denied')) {
      return { blocked: true, reason: 'BLOCKED_WAF_MYNTRA' };
    }
  }

  if (platform === 'gmb') {
    if (htmlLower.includes('google.com/sorry/index') || titleLower.includes('sorry')) {
      return { blocked: true, reason: 'BLOCKED_CAPTCHA_GMB' };
    }
  }

  if (hasCfSignature) {
    return { blocked: true, reason: `BLOCKED_WAF_GENERIC` };
  }

  return { blocked: false, reason: null };
}

module.exports = {
  detectBlocker
};
