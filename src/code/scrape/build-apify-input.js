// Build Apify Input — turns the search config into LinkedIn job-search URLs and
// the actor input. One URL per keyword × location, with LinkedIn's own filters:
//   f_TPR = time posted, f_E = experience level, f_WT = workplace type, sortBy=DD (newest).
const config = $input.first().json;
const { search, apify } = config;
if (!search || !apify) throw new Error('Scrape sub-workflow expects the pipeline config as input');

const urls = [];
for (const keyword of search.keywords) {
  for (const location of search.locations) {
    const url = new URL('https://www.linkedin.com/jobs/search/');
    url.searchParams.set('keywords', keyword);
    url.searchParams.set('location', location);
    if (search.datePostedParam) url.searchParams.set('f_TPR', search.datePostedParam);
    if (search.experienceParam) url.searchParams.set('f_E', search.experienceParam);
    if (search.workTypeParam) url.searchParams.set('f_WT', search.workTypeParam);
    url.searchParams.set('sortBy', 'DD');
    urls.push(url.toString());
  }
}

const input = {
  urls,
  scrapeCompany: false,
  limitPerSource: search.maxJobsPerSearch,
  ...apify.inputOverrides,
};

return [{
  json: {
    actorId: apify.actorId,
    input,
    maxPolls: Math.max(1, Math.ceil(apify.maxWaitSeconds / 60)),
    searchCount: urls.length,
  },
}];
