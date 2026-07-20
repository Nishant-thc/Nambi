function escapeCSVValue(val) {
  if (val === undefined || val === null) return '';
  let str = String(val).trim();
  // Double quotes must be escaped by duplicating them
  str = str.replace(/"/g, '""');
  // If the value contains commas, double quotes, or newlines, wrap in double quotes
  if (str.includes(',') || str.includes('"') || str.includes('\n') || str.includes('\r')) {
    return `"${str}"`;
  }
  return str;
}

function generateCSV(reviews) {
  const headers = [
    'platform',
    'sourceUrl',
    'reviewId',
    'rating',
    'title',
    'text',
    'author',
    'date',
    'verified',
    'location',
    'upVotes',
    'downVotes',
    'pros',
    'cons',
    'jobTitle',
    'companyRating',
    'sentiment'
  ];

  const lines = [headers.join(',')];

  for (const review of reviews) {
    const row = headers.map(header => {
      let val = review[header];
      // Normalize field names if they differed slightly between scrapers
      if (header === 'jobTitle' && !val) val = review.jobProfile;
      if (header === 'companyRating' && !val) val = review.overallCompanyRating;
      
      return escapeCSVValue(val);
    });
    lines.push(row.join(','));
  }

  return lines.join('\n');
}

module.exports = {
  generateCSV
};
