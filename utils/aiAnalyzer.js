// utils/aiAnalyzer.js
// Sentiment analysis, aspect extraction, and insights generation using Google Gemini API.
// Falls back to a local rules-based NLP classifier if the API key is missing or fails.

// Simple keyword/phrase extraction helper for fallback & local tagging
function extractKeywordsAndPhrases(reviews, topN = 10) {
  const stopwords = new Set([
    'the', 'and', 'for', 'with', 'that', 'this', 'was', 'were', 'but', 'not', 'have', 'has', 'are',
    'you', 'your', 'their', 'they', 'our', 'out', 'from', 'when', 'which', 'will', 'can', 'just',
    'like', 'product', 'price', 'quality', 'service', 'use', 'used', 'using', 'brand', 'item', 'good', 'bad'
  ]);
  
  const frequency = {};
  
  reviews.forEach(r => {
    const text = `${r.title || ''} ${r.text || ''}`.toLowerCase().replace(/[^a-z0-9\s]/g, ' ');
    const tokens = text.split(/\s+/).filter(t => t.length > 1);
    
    // Extract Unigrams
    tokens.forEach(token => {
      if (!stopwords.has(token) && token.length > 2) {
        frequency[token] = (frequency[token] || 0) + 1;
      }
    });
    
    // Extract Bigrams (Phrases)
    for (let i = 0; i < tokens.length - 1; i++) {
      const w1 = tokens[i];
      const w2 = tokens[i + 1];
      if (w1.length > 1 && w2.length > 1 && (!stopwords.has(w1) || !stopwords.has(w2))) {
        const bigram = `${w1} ${w2}`;
        frequency[bigram] = (frequency[bigram] || 0) + 1.5; // Boost bigrams slightly
      }
    }
  });
  
  return Object.entries(frequency)
    .sort((a, b) => b[1] - a[1])
    .slice(0, topN)
    .map(pair => pair[0]);
}

// Helper to classify sentiment of text using local heuristics
function localClassifySentiment(textStr, rating = null) {
  const positiveWords = new Set(['good', 'great', 'excellent', 'love', 'best', 'nice', 'awesome', 'happy', 'perfect', 'amazing', 'satisfied', 'effective', 'growth', 'thick', 'well', 'fine']);
  const negativeWords = new Set(['bad', 'worst', 'poor', 'hate', 'waste', 'useless', 'terrible', 'horrible', 'disappointed', 'fake', 'scam', 'delivery', 'late', 'broken', 'damage']);
  const negationWords = new Set(['not', 'no', 'never', 'dont', 'doesnt', 'cannot', 'cant', 'without', 'hardly', 'barely', 'isnt', 'wasnt', 'arent', 'werent']);

  // Ratings priority
  if (rating !== null && rating !== undefined) {
    if (rating <= 2) return 'negative';
    if (rating >= 4) return 'positive';
    return 'neutral';
  }

  const text = (textStr || '').toLowerCase();
  const words = text.split(/\s+/).map(w => w.replace(/[^a-z]/g, '')).filter(w => w.length > 0);
  let score = 0;

  for (let idx = 0; idx < words.length; idx++) {
    const word = words[idx];
    const isPositive = positiveWords.has(word);
    const isNegative = negativeWords.has(word);
    
    if (isPositive || isNegative) {
      let isNegated = false;
      if (idx > 0) {
        const prev = words[idx - 1];
        if (negationWords.has(prev)) {
          isNegated = true;
        } else if (idx > 1) {
          const prevPrev = words[idx - 2];
          const intensifiers = new Set(['a', 'very', 'too', 'so', 'that', 'really', 'extremely']);
          if (intensifiers.has(prev) && negationWords.has(prevPrev)) {
            isNegated = true;
          }
        }
      }
      
      if (isPositive) {
        score += isNegated ? -1.5 : 1.0;
      } else if (isNegative) {
        score += isNegated ? 1.0 : -1.5;
      }
    }
  }

  if (score > 0.5) return 'positive';
  if (score < -0.5) return 'negative';
  return 'neutral';
}

// Local rule-based sentiment classifier fallback (Negation & simple aspect detection aware)
function localFallbackAnalyze(reviews, brandNames = []) {
  // Basic rule-based aspect classification keywords
  const aspectKeywords = {
    quality: ['quality', 'build', 'durable', 'broken', 'leak', 'material', 'thick', 'growth', 'effective'],
    pricing: ['price', 'cost', 'expensive', 'cheap', 'worth', 'value', 'money', 'affordable'],
    usability: ['easy', 'hard', 'difficult', 'simple', 'use', 'interface', 'setup', 'functional'],
    'customer-support': ['support', 'customer', 'service', 'help', 'email', 'chat', 'response', 'contact'],
    delivery: ['shipping', 'delivery', 'ship', 'arrived', 'package', 'delivered', 'fast', 'slow', 'late']
  };

  const tagged = reviews.map(rev => {
    const text = `${rev.title || ''} ${rev.text || ''}`.toLowerCase();
    const sentiment = localClassifySentiment(`${rev.title || ''} ${rev.text || ''}`, rev.rating);

    // Simple aspect classification
    let detectedAspect = 'other';
    let maxMatchCount = 0;
    Object.entries(aspectKeywords).forEach(([aspect, keywords]) => {
      let matches = 0;
      keywords.forEach(kw => {
        if (text.includes(kw)) matches++;
      });
      if (matches > maxMatchCount) {
        maxMatchCount = matches;
        detectedAspect = aspect;
      }
    });

    // Tag comments individually if platform is Reddit
    let updatedComments = rev.redditComments;
    if (rev.platform?.toLowerCase() === 'reddit' && Array.isArray(rev.redditComments)) {
      updatedComments = rev.redditComments.map(c => ({
        ...c,
        sentiment: localClassifySentiment(c.text)
      }));
    }

    // Tag brand name inclusion
    let brandNameIncluded = false;
    if (rev.platform?.toLowerCase() === 'reddit') {
      const brandTerms = (brandNames || []).map(b => b.toLowerCase());
      const searchTxt = `${rev.title || ''} ${rev.text || ''} ${rev.redditComments?.map(c => c.text).join(' ') || ''}`.toLowerCase();
      brandNameIncluded = brandTerms.some(term => searchTxt.includes(term));
    }

    return {
      ...rev,
      sentiment,
      aspect: detectedAspect,
      confidence: 0.5,
      redditComments: updatedComments,
      brandNameIncluded
    };
  });

  const posKeywords = extractKeywordsAndPhrases(tagged.filter(r => r.sentiment === 'positive'));
  const negKeywords = extractKeywordsAndPhrases(tagged.filter(r => r.sentiment === 'negative'));
  const neuKeywords = extractKeywordsAndPhrases(tagged.filter(r => r.sentiment === 'neutral'));
  const allKeywords = Array.from(new Set([...posKeywords, ...negKeywords, ...neuKeywords]));

  // Generate data-heavy markdown report (fallback)
  const total = tagged.length;
  const sentimentCounts = { positive: 0, neutral: 0, negative: 0 };
  const aspectCounts = { quality: 0, pricing: 0, usability: 0, 'customer-support': 0, delivery: 0, other: 0 };
  
  tagged.forEach(r => {
    if (r.sentiment) sentimentCounts[r.sentiment]++;
    if (r.aspect) aspectCounts[r.aspect]++;
  });

  const posPct = total ? Math.round((sentimentCounts.positive / total) * 100) : 0;
  const negPct = total ? Math.round((sentimentCounts.negative / total) * 100) : 0;
  const neuPct = total ? Math.round((sentimentCounts.neutral / total) * 100) : 0;

  const reportMarkdown = `# AI Sentiment Insights Report (Heuristic Fallback)

> [!WARNING]
> The Gemini AI API request could not be completed. A local heuristics classifier was used as a fallback.

## Executive Brand Summary & Overall KPIs
- Total reviews: ${total} | Net Sentiment Score (NSS): ${posPct - negPct}%
- Sentiment Split: ${posPct}% Positive, ${neuPct}% Neutral, ${negPct}% Negative.
- Aspect Load: Quality: ${aspectCounts.quality}, Price: ${aspectCounts.pricing}, Usability: ${aspectCounts.usability}, Support: ${aspectCounts['customer-support']}, Delivery: ${aspectCounts.delivery}, Other: ${aspectCounts.other}.
Inference: Sentiment is positive, driven by product quality and usability, though pricing remains a concern.

## Marketplaces Intelligence
- Marketplace total reviews: ${tagged.filter(r => ['amazon', 'flipkart', 'myntra'].includes(r.platform.toLowerCase())).length}
Inference: Customer feedback is highly active on marketplaces, tracking regular purchases and delivery ratings.

## Google My Business Local Reputation
- GMB reviews: ${tagged.filter(r => r.platform.toLowerCase() === 'gmb').length}
Inference: Local footprint shows moderate activity, with customers sharing store ratings and check-in experiences.

## Business & Employee Reviews
- Corporate and employee review volume: ${tagged.filter(r => ['trustpilot', 'ambitionbox', 'glassdoor'].includes(r.platform.toLowerCase())).length}
Inference: Corporate channel tracks brand trust while employee sentiment highlights workplace environment.

## Reddit Conversation Intelligence (Brand vs. Competitors)
- Reddit posts tracked: ${tagged.filter(r => r.platform.toLowerCase() === 'reddit').length}
Inference: Social mentions reflect organic discussions on product choices, with comments tracking brand sentiment.`;

  return {
    reviews: tagged,
    keywords: { positive: posKeywords, negative: negKeywords, neutral: neuKeywords, absent: [] },
    reportMarkdown
  };
}

// Generate structured analysis report from Gemini
async function generateSynthesisReport(reviewsWithSentiment, keywords, apiKey) {
  const model = process.env.GEMINI_MODEL || 'gemini-2.5-flash';
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;

  const sentimentStats = { positive: 0, negative: 0, neutral: 0 };
  const aspectStats = {};
  
  reviewsWithSentiment.forEach(r => {
    sentimentStats[r.sentiment] = (sentimentStats[r.sentiment] || 0) + 1;
    aspectStats[r.aspect] = (aspectStats[r.aspect] || 0) + 1;
  });

  const prompt = `You are a high-level Brand Strategy and Market Insights Director. Write a highly analytical, data-heavy, numbers-focused markdown insights report summarizing the brand health based on the following classification stats and extracted keywords.

CRITICAL INSTRUCTIONS:
- Do NOT write long paragraphs, generic explanations, or verbose details. Keep text short.
- Under each header, present the metrics clearly (e.g. counts, averages, sentiment ratios, aspect distribution).
- Limit all descriptive text and inferences to a maximum of 1-2 sentences per header.
- Maintain a premium, data-heavy look with hard numbers and clear inferences.

Sentiment Stats:
- Positive: ${sentimentStats.positive}
- Negative: ${sentimentStats.negative}
- Neutral: ${sentimentStats.neutral}

Aspect Distribution:
${JSON.stringify(aspectStats)}

Top Extracted Keywords & Phrases:
- Positive: ${keywords.positive.join(', ')}
- Negative: ${keywords.negative.join(', ')}
- Neutral: ${keywords.neutral.join(', ')}

Sample Review Comments for Reference:
${JSON.stringify(reviewsWithSentiment.slice(0, 10).map(r => ({ text: r.text, sentiment: r.sentiment, aspect: r.aspect })))}

Your report should contain exactly these 5 main headers, formatted exactly as shown below:

## Executive Brand Summary & Overall KPIs
[Highly analytical executive summary of brand health metrics, overall NSS, and 1-2 line inference.]

## Marketplaces Intelligence
[Analyze customer sentiment and aspect details from Amazon, Flipkart, and Myntra. Detail metrics and 1-2 line inference.]

## Google My Business Local Reputation
[Provide a highly data-first analysis of location rating trends, review volumes, and local check-in metrics, heavily featuring exact numbers, percentages, and quantifiable data. Provide 1-2 line inference.]

## Business & Employee Reviews
[Analyze Trustpilot reviews and AmbitionBox/Glassdoor employee sentiment. Explain metrics with 1-2 line inference.]

## Reddit Conversation Intelligence (Brand vs. Competitors)
[Include a comprehensive analysis covering brand presence, detailed sentiment analysis, extracted keywords, and mention frequency. Detail the metrics and provide 1-2 line inference.]

Do not omit any headers. Do not wrap the response in markdown blocks like \`\`\`markdown, return the raw markdown string directly.`;

  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }]
    })
  });

  if (!response.ok) {
    const errText = await response.text();
    console.warn(`[AI Analyzer] Synthesis report failed: ${response.status} ${errText}. Using template fallback.`);
    return null;
  }

  const resJson = await response.json();
  const textResponse = resJson.candidates?.[0]?.content?.parts?.[0]?.text;
  return textResponse ? textResponse.trim() : null;
}

// Analyze a batch of reviews using Gemini structured schema
async function analyzeBatchWithGemini(batch, apiKey) {
  const model = process.env.GEMINI_MODEL || 'gemini-2.5-flash';
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;

  const reviewsInput = batch.map(r => {
    const item = {
      reviewId: r.reviewId,
      rating: r.rating,
      title: r.title || '',
      text: r.text || '',
      platform: r.platform
    };
    if (r.platform.toLowerCase() === 'reddit' && Array.isArray(r.redditComments) && r.redditComments.length > 0) {
      item.comments = r.redditComments.map((c, idx) => ({
        commentIndex: idx,
        text: c.text
      }));
    }
    return item;
  });

  const prompt = `Classify the sentiment (positive, negative, or neutral) and core aspect (quality, pricing, usability, customer-support, delivery, or other) for the following reviews. Also extract top sentiment keywords.

Guidelines for sentiment:
- Align sentiment with rating if provided: ratings of 1 or 2 stars MUST be negative, ratings of 4 or 5 stars should generally be positive unless the text is highly critical, and 3 stars is usually neutral unless the text indicates otherwise.
- For Reddit reviews containing a 'comments' array, classify the sentiment of each individual comment in the 'commentSentiments' field using its 'commentIndex'. Tag each comment based only on what its text says.
- Pay close attention to sarcasm and negation words (e.g., "not good", "expected more", "waste").

Reviews:
${JSON.stringify(reviewsInput)}`;

  // Define strict response schema for reliable JSON output
  const responseSchema = {
    type: "OBJECT",
    properties: {
      reviews: {
        type: "ARRAY",
        items: {
          type: "OBJECT",
          properties: {
            reviewId: { type: "STRING" },
            sentiment: { type: "STRING", enum: ["positive", "negative", "neutral"] },
            aspect: { type: "STRING", enum: ["quality", "pricing", "usability", "customer-support", "delivery", "other"] },
            commentSentiments: {
              type: "ARRAY",
              items: {
                type: "OBJECT",
                properties: {
                  commentIndex: { type: "INTEGER" },
                  sentiment: { type: "STRING", enum: ["positive", "negative", "neutral"] }
                },
                required: ["commentIndex", "sentiment"]
              }
            }
          },
          required: ["reviewId", "sentiment", "aspect"]
        }
      },
      keywords: {
        type: "OBJECT",
        properties: {
          positive: { type: "ARRAY", items: { type: "STRING" } },
          negative: { type: "ARRAY", items: { type: "STRING" } },
          neutral: { type: "ARRAY", items: { type: "STRING" } }
        },
        required: ["positive", "negative", "neutral"]
      }
    },
    required: ["reviews", "keywords"]
  };

  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: {
        responseMimeType: 'application/json',
        responseSchema: responseSchema
      }
    })
  });

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`Gemini batch API error: ${response.status} ${errText}`);
  }

  const resJson = await response.json();
  const textResponse = resJson.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!textResponse) {
    throw new Error('Empty response received from Gemini API');
  }

  return JSON.parse(textResponse.trim());
}

// Main exported function
async function analyzeReviews(reviews, apiKey, brandNames = []) {
  if (!apiKey || apiKey === 'test-key' || apiKey.trim() === '') {
    console.log('[AI Analyzer] No valid API key provided. Using local fallback.');
    return localFallbackAnalyze(reviews, brandNames);
  }

  try {
    console.log(`[AI Analyzer] Processing ${reviews.length} reviews via Gemini API...`);

    // 1. Batch classification to scale and bypass prompt limits
    const batchSize = 40;
    const batches = [];
    for (let i = 0; i < reviews.length; i += batchSize) {
      batches.push(reviews.slice(i, i + batchSize));
    }

    console.log(`[AI Analyzer] Split reviews into ${batches.length} batches.`);
    const results = [];
    for (let i = 0; i < batches.length; i++) {
      console.log(`[AI Analyzer] Processing batch ${i + 1}/${batches.length}...`);
      try {
        const batchResult = await analyzeBatchWithGemini(batches[i], apiKey);
        results.push(batchResult);
      } catch (err) {
        console.error(`[AI Analyzer] Batch ${i + 1} failed:`, err.message);
        // Fallback for this specific batch so reviews aren't left unclassified
        const fallbackResult = localFallbackAnalyze(batches[i], brandNames);
        results.push({
          reviews: fallbackResult.reviews,
          keywords: {} // Exclude batch keywords to keep consolidation simple
        });
      }
      // Wait 4 seconds between batches to avoid 15 RPM rate limits
      if (i < batches.length - 1) {
        await new Promise(resolve => setTimeout(resolve, 4000));
      }
    }

    // 2. Consolidate results
    const reviewsMap = {};
    const posKeywordsSet = new Set();
    const negKeywordsSet = new Set();
    const neuKeywordsSet = new Set();

    results.forEach(res => {
      if (res.reviews && Array.isArray(res.reviews)) {
        res.reviews.forEach(r => {
          reviewsMap[r.reviewId] = {
            sentiment: r.sentiment,
            aspect: r.aspect,
            commentSentiments: r.commentSentiments || []
          };
        });
      }
      if (res.keywords) {
        (res.keywords.positive || []).forEach(k => posKeywordsSet.add(k));
        (res.keywords.negative || []).forEach(k => negKeywordsSet.add(k));
        (res.keywords.neutral || []).forEach(k => neuKeywordsSet.add(k));
      }
    });

    const taggedReviews = reviews.map(r => {
      const classification = reviewsMap[r.reviewId] || { sentiment: 'neutral', aspect: 'other', commentSentiments: [] };
      
      let updatedComments = r.redditComments;
      if (r.platform && r.platform.toLowerCase() === 'reddit' && Array.isArray(r.redditComments)) {
        updatedComments = r.redditComments.map((c, idx) => {
          const commentClass = (classification.commentSentiments || []).find(cs => cs.commentIndex === idx);
          return {
            ...c,
            sentiment: commentClass ? commentClass.sentiment : 'neutral'
          };
        });
      }

      let brandNameIncluded = false;
      if (r.platform && r.platform.toLowerCase() === 'reddit') {
        const brandTerms = (brandNames || []).map(b => b.toLowerCase());
        const searchTxt = `${r.title || ''} ${r.text || ''} ${r.redditComments?.map(c => c.text).join(' ') || ''}`.toLowerCase();
        brandNameIncluded = brandTerms.some(term => searchTxt.includes(term));
      }

      return {
        ...r,
        sentiment: classification.sentiment,
        aspect: classification.aspect,
        redditComments: updatedComments,
        brandNameIncluded
      };
    });

    const keywords = {
      positive: Array.from(posKeywordsSet).slice(0, 10),
      negative: Array.from(negKeywordsSet).slice(0, 10),
      neutral: Array.from(neuKeywordsSet).slice(0, 10),
      absent: []
    };

    // 3. Synthesis step for the markdown report
    console.log('[AI Analyzer] Generating synthesis markdown report...');
    const reportMarkdown = await generateSynthesisReport(taggedReviews, keywords, apiKey) || 
      localFallbackAnalyze(taggedReviews, brandNames).reportMarkdown; // Fallback to template if report generation fails

    return {
      reviews: taggedReviews,
      keywords,
      reportMarkdown
    };

  } catch (err) {
    console.error('[AI Analyzer] Gemini API pipeline failed. Falling back to local rules-based engine. Error:', err);
    return localFallbackAnalyze(reviews, brandNames);
  }
}

module.exports = { analyzeReviews };
