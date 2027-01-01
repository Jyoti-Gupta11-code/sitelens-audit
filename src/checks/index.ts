import * as cheerio from 'cheerio';
import type { CheckResult, FetchResult } from '../types.js';
import type { SafeFetchOptions } from '../fetcher/http.js';
import { runTransportChecks } from './transport.js';
import { runHtmlChecks } from './html.js';
import {
  checkBrokenLinks,
  checkFavicon,
  checkRobotsTxt,
  checkSitemapXml,
  DEFAULT_MAX_LINKS,
} from './resources.js';

export interface RunAllChecksOptions {
  maxLinks?: number;
  fetchOptions?: SafeFetchOptions;
}

export async function runAllChecks(
  page: FetchResult,
  options: RunAllChecksOptions = {},
): Promise<CheckResult[]> {
  const $ = cheerio.load(page.body);
  const fetchOptions = options.fetchOptions ?? {};
  const maxLinks = options.maxLinks ?? DEFAULT_MAX_LINKS;

  const transportChecks = runTransportChecks(page);
  const htmlChecks = runHtmlChecks($, page.finalUrl);

  // Run robots.txt first so sitemap.xml can inspect any Sitemap: directives,
  // while checking favicon and broken links concurrently.
  const [robotsOutcome, brokenLinksResult, faviconResult] = await Promise.all([
    checkRobotsTxt(page.finalUrl, fetchOptions),
    checkBrokenLinks($, page.finalUrl, maxLinks, fetchOptions),
    checkFavicon($, page.finalUrl, fetchOptions),
  ]);

  const sitemapResult = await checkSitemapXml(
    page.finalUrl,
    robotsOutcome.sitemapUrls,
    fetchOptions,
  );

  return [
    ...transportChecks,
    ...htmlChecks,
    robotsOutcome.result,
    sitemapResult,
    brokenLinksResult,
    faviconResult,
  ];
}

export { runTransportChecks } from './transport.js';
export { runHtmlChecks } from './html.js';
export {
  checkRobotsTxt,
  checkSitemapXml,
  checkBrokenLinks,
  checkFavicon,
  extractSitemapUrlsFromRobots,
} from './resources.js';
