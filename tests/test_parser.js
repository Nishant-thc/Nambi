const fs = require('fs');

function parseReviewsFromHtml(html, sourceUrl) {
  const cheerio = require('cheerio');
  const $ = cheerio.load(html);
  const reviews = [];
  const cards = [];

  const anchorElements = [];
  $('*').each((i, el) => {
    if ($(el).children().length === 0) {
      const text = $(el).text().trim();
      if (text.includes('Certified Buyer') || text.includes('Verified Purchase')) {
        anchorElements.push(el);
      }
    }
  });

  for (let anchorEl of anchorElements) {
    let container = $(anchorEl);
    let found = null;
    
    for (let depth = 0; depth < 15; depth++) {
      const parent = container.parent();
      if (!parent || parent.length === 0) break;
      const text = parent.text().replace(/\s+/g, ' ').trim();
      if ((text.includes(' • ') || text.includes('?') || /^[1-5]\.[0-9]/.test(text) || /[1-5]\.[0-9]\s*•/.test(text)) && text.length > 50) {
        found = parent;
      }
      container = parent;
    }
    
    if (found) {
      const foundHtml = found.html();
      if (!cards.some(c => c.html() === foundHtml)) {
        cards.push(found);
      }
    }
  }

  if (cards.length === 0) {
    $('*').each((i, el) => {
      const text = $(el).text().trim();
      const className = $(el).attr('class') || '';
      if (/^[1-5]?$/.test(text) || (className.includes('_3LWZlK') && /^[1-5]$/.test(text))) {
        let container = $(el);
        let found = null;
        for (let depth = 0; depth < 10; depth++) {
          const parent = container.parent();
          if (!parent || parent.length === 0) break;
          const ptext = parent.text().trim();
          if (ptext.includes('Certified Buyer') || ptext.includes('Verified Purchase')) {
            found = parent;
          }
          container = parent;
        }
        if (found) {
          const foundHtml = found.html();
          if (!cards.some(c => c.html() === foundHtml)) {
            cards.push(found);
          }
        }
      }
    });
  }

  cards.forEach((card, i) => {
    const leafEls = [];
    card.find('*').each((j, el) => {
      if ($(el).children().length === 0) {
        const text = $(el).text().trim();
        if (text && text !== '?') {
          leafEls.push(text);
        }
      }
    });

    const cardText = card.text().replace(/\s+/g, ' ').trim();
    
    let rating = null;
    let title = '';

    const ratingIndex = leafEls.findIndex(txt => /^[1-5](\.[0-9])?$/.test(txt));
    if (ratingIndex !== -1) {
       rating = parseInt(leafEls[ratingIndex]);
       if (leafEls[ratingIndex + 1] === '•' || leafEls[ratingIndex + 1].charCodeAt(0) === 8226) {
         title = leafEls[ratingIndex + 2];
       } else {
         title = leafEls[ratingIndex + 1];
       }
    } else {
       const match = cardText.match(/([1-5])?\s*([A-Za-z\s!]+?)(?:Certified Buyer|Verified Purchase|Review for|$)/i);
       if (match) {
         rating = parseInt(match[1]);
         title = match[2].trim();
       }
    }

    let reviewText = '';
    for (const txt of leafEls) {
      if (txt.length > reviewText.length && 
          !txt.includes('Verified Purchase') && 
          !txt.includes('Certified Buyer') && 
          !txt.includes('Helpful for') && 
          !txt.startsWith('Review for:') &&
          txt.toLowerCase() !== 'more' && 
          txt.toLowerCase() !== 'less' &&
          !/^[1-5](\.[0-9])?$/.test(txt) &&
          txt !== title &&
          txt.charCodeAt(0) !== 8226) {
        reviewText = txt;
      }
    }

    if (!reviewText) reviewText = title;

    const verified = leafEls.includes('Verified Purchase') || leafEls.includes('Certified Buyer') ? 'Certified Buyer' : '';

    let date = '';
    const dateEl = leafEls.find(txt => txt.startsWith('·') || txt.startsWith('•') || /^[A-Z][a-z]{2},\s*\d{4}$/.test(txt) || /·\s*[A-Z][a-z]{2},\s*\d{4}/.test(txt) || /^[a-zA-Z]+,\s*\d{4}$/.test(txt));
    if (dateEl) {
      date = dateEl.replace('·', '').replace('•', '').replace(' ', '').trim();
    }

    let location = 'India';
    const locIndex = leafEls.findIndex(txt => txt.startsWith(','));
    if (locIndex !== -1) {
      location = leafEls[locIndex].replace(',', '').trim();
    }

    let author = 'Anonymous';
    if (locIndex > 0) {
      author = leafEls[locIndex - 1];
    } else {
      const hpIndex = leafEls.findIndex(txt => txt.startsWith('Helpful for') || txt === 'Verified Purchase' || txt === 'Certified Buyer');
      if (hpIndex > 0) {
        author = leafEls[hpIndex - 1];
      }
    }

    let upVotes = 0;
    const hpEl = leafEls.find(txt => txt.startsWith('Helpful for'));
    if (hpEl) {
      const hpMatch = hpEl.match(/Helpful for\s*(\d+(\.\d+)?[Kk]?)/);
      if (hpMatch) {
        let val = hpMatch[1].toUpperCase();
        if (val.endsWith('K')) {
          upVotes = Math.round(parseFloat(val) * 1000);
        } else {
          upVotes = parseInt(val) || 0;
        }
      }
    }

    reviews.push({
      platform: 'Flipkart',
      sourceUrl,
      reviewId: i,
      rating,
      title,
      text: reviewText,
      author,
      date,
      verified,
      location,
      upVotes
    });
  });

  return reviews;
}

const html = fs.readFileSync('flipkart_dump.html', 'utf8');
const results = parseReviewsFromHtml(html, 'http://test.com');
console.log('Extracted Reviews:', results.length);
if (results.length > 0) {
  console.log(results[0]);
}

