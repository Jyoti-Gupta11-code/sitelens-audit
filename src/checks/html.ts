import * as cheerio from 'cheerio';
import type { CheckResult } from '../types.js';
import { CHECK_WEIGHTS, createCheckResult } from '../scoring/score.js';
import { resolveHttpUrl, truncateText } from '../utils/url.js';

export const TITLE_MIN_LENGTH = 30;
export const TITLE_MAX_LENGTH = 60;

export const META_DESC_MIN_LENGTH = 120;
export const META_DESC_MAX_LENGTH = 160;

function normalizeWhitespace(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

export function checkTitle($: cheerio.CheerioAPI): CheckResult {
  const titleNodes = $('head title');
  const effectiveNodes = titleNodes.length > 0 ? titleNodes : $('title');
  const count = effectiveNodes.length;
  const text = normalizeWhitespace(effectiveNodes.first().text());
  const length = text.length;

  if (count === 0 || length === 0) {
    return createCheckResult({
      id: 'title',
      name: 'Title Tag',
      category: 'SEO',
      status: 'fail',
      weight: CHECK_WEIGHTS.title,
      value: 'Missing',
      message: 'Page is missing a non-empty <title> tag.',
      recommendation: 'Add a unique, descriptive <title> tag (30–60 characters) inside <head>.',
      details: { count, length: 0, text: '' },
    });
  }

  const multipleNote = count > 1 ? ` Found ${count} <title> tags.` : '';

  if (length >= TITLE_MIN_LENGTH && length <= TITLE_MAX_LENGTH && count === 1) {
    return createCheckResult({
      id: 'title',
      name: 'Title Tag',
      category: 'SEO',
      status: 'pass',
      weight: CHECK_WEIGHTS.title,
      value: `${length} chars`,
      message: `Title tag is well-sized (${length} chars): "${truncateText(text, 70)}".`,
      recommendation: 'No action needed — keep titles unique and keyword-relevant.',
      details: { count, length, text },
    });
  }

  const reason =
    length < TITLE_MIN_LENGTH
      ? `too short (${length} chars, recommended ${TITLE_MIN_LENGTH}–${TITLE_MAX_LENGTH})`
      : length > TITLE_MAX_LENGTH
        ? `too long (${length} chars, recommended ${TITLE_MIN_LENGTH}–${TITLE_MAX_LENGTH})`
        : `duplicated (${count} tags found)`;

  return createCheckResult({
    id: 'title',
    name: 'Title Tag',
    category: 'SEO',
    status: 'warn',
    weight: CHECK_WEIGHTS.title,
    value: `${length} chars`,
    message: `Title tag is ${reason}: "${truncateText(text, 70)}".${multipleNote}`,
    recommendation:
      count > 1
        ? 'Keep only a single <title> tag (30–60 characters) inside <head>.'
        : length < TITLE_MIN_LENGTH
          ? 'Expand the <title> tag to 30–60 characters with descriptive keywords.'
          : 'Trim the <title> tag to 30–60 characters so search results do not truncate it.',
    details: { count, length, text },
  });
}

export function checkMetaDescription($: cheerio.CheerioAPI): CheckResult {
  const matches = $('meta').filter((_, el) => {
    const name = $(el).attr('name');
    return typeof name === 'string' && name.trim().toLowerCase() === 'description';
  });

  const count = matches.length;
  const content = normalizeWhitespace(matches.first().attr('content') ?? '');
  const length = content.length;

  if (count === 0 || length === 0) {
    return createCheckResult({
      id: 'meta-description',
      name: 'Meta Description',
      category: 'SEO',
      status: 'fail',
      weight: CHECK_WEIGHTS.metaDescription,
      value: 'Missing',
      message: 'Page is missing a non-empty meta description.',
      recommendation: 'Add a <meta name="description" content="..."> tag (120–160 characters).',
      details: { count, length: 0, content: '' },
    });
  }

  if (length >= META_DESC_MIN_LENGTH && length <= META_DESC_MAX_LENGTH && count === 1) {
    return createCheckResult({
      id: 'meta-description',
      name: 'Meta Description',
      category: 'SEO',
      status: 'pass',
      weight: CHECK_WEIGHTS.metaDescription,
      value: `${length} chars`,
      message: `Meta description length is optimal (${length} chars).`,
      recommendation: 'No action needed — ensure each page uses a unique summary.',
      details: { count, length, content },
    });
  }

  const issue =
    count > 1
      ? `Multiple meta descriptions found (${count})`
      : length < META_DESC_MIN_LENGTH
        ? `Meta description is short (${length} chars; aim for ${META_DESC_MIN_LENGTH}–${META_DESC_MAX_LENGTH})`
        : `Meta description is long (${length} chars; aim for ${META_DESC_MIN_LENGTH}–${META_DESC_MAX_LENGTH})`;

  return createCheckResult({
    id: 'meta-description',
    name: 'Meta Description',
    category: 'SEO',
    status: 'warn',
    weight: CHECK_WEIGHTS.metaDescription,
    value: `${length} chars`,
    message: `${issue}.`,
    recommendation:
      count > 1
        ? 'Remove duplicate meta description tags and keep one concise summary (120–160 chars).'
        : length < META_DESC_MIN_LENGTH
          ? 'Expand the meta description to 120–160 characters summarizing the page value.'
          : 'Shorten the meta description to 120–160 characters to avoid snippet truncation.',
    details: { count, length, content },
  });
}

export function checkH1($: cheerio.CheerioAPI): CheckResult {
  const h1Texts: string[] = [];
  $('h1').each((_, el) => {
    const text = normalizeWhitespace($(el).text());
    if (text.length > 0) {
      h1Texts.push(text);
    }
  });

  const count = h1Texts.length;
  const totalElements = $('h1').length;

  if (count === 1) {
    const text = h1Texts[0] ?? '';
    return createCheckResult({
      id: 'h1',
      name: 'H1 Heading',
      category: 'Mobile & UX',
      status: 'pass',
      weight: CHECK_WEIGHTS.h1,
      value: '1 H1',
      message: `Single H1 heading found: "${truncateText(text, 70)}".`,
      recommendation: 'No action needed — keep one descriptive H1 per page.',
      details: { count, totalElements, headings: h1Texts },
    });
  }

  if (count === 0) {
    return createCheckResult({
      id: 'h1',
      name: 'H1 Heading',
      category: 'Mobile & UX',
      status: 'fail',
      weight: CHECK_WEIGHTS.h1,
      value: totalElements > 0 ? 'Empty H1' : '0 H1s',
      message:
        totalElements > 0
          ? 'Found empty <h1> element(s) with no readable text.'
          : 'Page is missing an <h1> heading.',
      recommendation: 'Add a single, clear <h1> heading that summarizes the main page topic.',
      details: { count, totalElements, headings: h1Texts },
    });
  }

  return createCheckResult({
    id: 'h1',
    name: 'H1 Heading',
    category: 'Mobile & UX',
    status: 'warn',
    weight: CHECK_WEIGHTS.h1,
    value: `${count} H1s`,
    message: `Found ${count} non-empty <h1> headings (recommended: exactly 1).`,
    recommendation: 'Use one <h1> for the main page title and demote secondary headings to <h2>–<h6>.',
    details: { count, totalElements, headings: h1Texts },
  });
}

export function checkViewport($: cheerio.CheerioAPI): CheckResult {
  const matches = $('meta').filter((_, el) => {
    const name = $(el).attr('name');
    return typeof name === 'string' && name.trim().toLowerCase() === 'viewport';
  });

  const content = normalizeWhitespace(matches.first().attr('content') ?? '');
  if (matches.length === 0 || !content) {
    return createCheckResult({
      id: 'viewport',
      name: 'Mobile Viewport',
      category: 'Mobile & UX',
      status: 'fail',
      weight: CHECK_WEIGHTS.viewport,
      value: 'Missing',
      message: 'Page is missing a <meta name="viewport"> tag.',
      recommendation:
        'Add <meta name="viewport" content="width=device-width, initial-scale=1"> inside <head>.',
      details: { present: false, content: '' },
    });
  }

  const hasDeviceWidth = /width\s*=\s*device-width/i.test(content);
  const disablesZoom = /user-scalable\s*=\s*(no|0)/i.test(content);

  if (hasDeviceWidth && !disablesZoom) {
    return createCheckResult({
      id: 'viewport',
      name: 'Mobile Viewport',
      category: 'Mobile & UX',
      status: 'pass',
      weight: CHECK_WEIGHTS.viewport,
      value: 'Valid',
      message: `Responsive viewport configured ("${content}").`,
      recommendation: 'No action needed — mobile scaling is configured properly.',
      details: { present: true, content, hasDeviceWidth, disablesZoom },
    });
  }

  return createCheckResult({
    id: 'viewport',
    name: 'Mobile Viewport',
    category: 'Mobile & UX',
    status: 'warn',
    weight: CHECK_WEIGHTS.viewport,
    value: disablesZoom ? 'Zoom disabled' : 'Incomplete',
    message: disablesZoom
      ? `Viewport disables pinch-to-zoom ("${content}"), hurting accessibility.`
      : `Viewport tag is missing width=device-width ("${content}").`,
    recommendation:
      'Use content="width=device-width, initial-scale=1" without disabling user zoom.',
    details: { present: true, content, hasDeviceWidth, disablesZoom },
  });
}

export function checkImageAlt($: cheerio.CheerioAPI): CheckResult {
  const images = $('img');
  const total = images.length;

  if (total === 0) {
    return createCheckResult({
      id: 'image-alt',
      name: 'Image Alt Text',
      category: 'Mobile & UX',
      status: 'pass',
      weight: CHECK_WEIGHTS.imageAlt,
      value: 'No images',
      message: 'No <img> elements found on the page.',
      recommendation: 'No action needed — add descriptive alt text whenever images are introduced.',
      details: { total: 0, withAlt: 0, missingAlt: 0, emptyAlt: 0, coveragePercent: 100 },
    });
  }

  let withAlt = 0;
  let missingAlt = 0;
  let emptyAlt = 0;
  const missingSamples: string[] = [];

  images.each((_, el) => {
    const rawAlt = $(el).attr('alt');

    if (rawAlt === undefined) {
      missingAlt++;
      if (missingSamples.length < 5) {
        missingSamples.push($(el).attr('src') ?? '(no src)');
      }
      return;
    }

    if (rawAlt.trim() === '') {
      emptyAlt++;
      // Explicit empty alt is valid for decorative images in HTML/WCAG, so count as covered
      // while surfacing empty alt="" count for manual verification.
      withAlt++;
      return;
    }

    withAlt++;
  });

  const coveragePercent = Math.round((withAlt / total) * 100);
  const emptyNote = emptyAlt > 0 ? ` (${emptyAlt} with empty alt="" — verify decorative)` : '';

  if (missingAlt === 0) {
    return createCheckResult({
      id: 'image-alt',
      name: 'Image Alt Text',
      category: 'Mobile & UX',
      status: 'pass',
      weight: CHECK_WEIGHTS.imageAlt,
      value: `${coveragePercent}% (${withAlt}/${total})`,
      message: `All ${total} image(s) include an alt attribute${emptyNote}.`,
      recommendation: 'No action needed — keep alt text concise and meaningful.',
      details: { total, withAlt, missingAlt, emptyAlt, coveragePercent, missingSamples },
    });
  }

  if (coveragePercent >= 80) {
    return createCheckResult({
      id: 'image-alt',
      name: 'Image Alt Text',
      category: 'Mobile & UX',
      status: 'warn',
      weight: CHECK_WEIGHTS.imageAlt,
      value: `${coveragePercent}% (${withAlt}/${total})`,
      message: `${missingAlt} of ${total} image(s) are missing an alt attribute${emptyNote}.`,
      recommendation: 'Add descriptive alt attributes to the remaining images (or alt="" if purely decorative).',
      details: { total, withAlt, missingAlt, emptyAlt, coveragePercent, missingSamples },
    });
  }

  return createCheckResult({
    id: 'image-alt',
    name: 'Image Alt Text',
    category: 'Mobile & UX',
    status: 'fail',
    weight: CHECK_WEIGHTS.imageAlt,
    value: `${coveragePercent}% (${withAlt}/${total})`,
    message: `${missingAlt} of ${total} image(s) are missing an alt attribute${emptyNote}.`,
    recommendation: 'Add descriptive alt attributes to all informative <img> tags for accessibility and SEO.',
    details: { total, withAlt, missingAlt, emptyAlt, coveragePercent, missingSamples },
  });
}

export function checkOpenGraph($: cheerio.CheerioAPI): CheckResult {
  const tags: Record<string, string> = {};
  $('meta').each((_, el) => {
    const property = ($(el).attr('property') ?? '').trim().toLowerCase();
    const content = normalizeWhitespace($(el).attr('content') ?? '');
    if (property.startsWith('og:') && content) {
      tags[property] = content;
    }
  });

  const coreTags = ['og:title', 'og:description', 'og:image'] as const;
  const presentCore = coreTags.filter((tag) => Boolean(tags[tag]));
  const missingCore = coreTags.filter((tag) => !tags[tag]);
  const optionalPresent = ['og:url', 'og:type'].filter((tag) => Boolean(tags[tag]));

  if (presentCore.length === coreTags.length) {
    return createCheckResult({
      id: 'open-graph',
      name: 'Open Graph Tags',
      category: 'SEO',
      status: 'pass',
      weight: CHECK_WEIGHTS.openGraph,
      value: `${presentCore.length}/3 core`,
      message: `All core Open Graph tags present (${presentCore.join(', ')})${
        optionalPresent.length > 0 ? ` plus ${optionalPresent.join(', ')}` : ''
      }.`,
      recommendation: 'No action needed — verify social preview images remain reachable.',
      details: { presentCore, missingCore, optionalPresent, tags },
    });
  }

  if (presentCore.length > 0) {
    return createCheckResult({
      id: 'open-graph',
      name: 'Open Graph Tags',
      category: 'SEO',
      status: 'warn',
      weight: CHECK_WEIGHTS.openGraph,
      value: `${presentCore.length}/3 core`,
      message: `Missing core Open Graph tag(s): ${missingCore.join(', ')}.`,
      recommendation: `Add the missing Open Graph meta tag(s): ${missingCore.join(', ')}.`,
      details: { presentCore, missingCore, optionalPresent, tags },
    });
  }

  return createCheckResult({
    id: 'open-graph',
    name: 'Open Graph Tags',
    category: 'SEO',
    status: 'fail',
    weight: CHECK_WEIGHTS.openGraph,
    value: '0/3 core',
    message: 'No core Open Graph tags (og:title, og:description, og:image) found.',
    recommendation: 'Add og:title, og:description, and og:image meta tags for rich social link previews.',
    details: { presentCore, missingCore, optionalPresent, tags },
  });
}

export function checkCanonical($: cheerio.CheerioAPI, pageUrl: string): CheckResult {
  const canonicals = $('link').filter((_, el) => {
    const rel = ($(el).attr('rel') ?? '').toLowerCase().split(/\s+/);
    return rel.includes('canonical');
  });

  if (canonicals.length === 0) {
    return createCheckResult({
      id: 'canonical',
      name: 'Canonical Tag',
      category: 'SEO',
      status: 'warn',
      weight: CHECK_WEIGHTS.canonical,
      value: 'Missing',
      message: 'No <link rel="canonical"> tag found.',
      recommendation: 'Add <link rel="canonical" href="..."> pointing to the preferred URL.',
      details: { count: 0, href: null, resolvedUrl: null },
    });
  }

  const rawHref = (canonicals.first().attr('href') ?? '').trim();
  const resolved = resolveHttpUrl(rawHref, pageUrl);

  if (!rawHref || !resolved) {
    return createCheckResult({
      id: 'canonical',
      name: 'Canonical Tag',
      category: 'SEO',
      status: 'warn',
      weight: CHECK_WEIGHTS.canonical,
      value: 'Invalid',
      message: `Canonical link has an empty or invalid href ("${rawHref}").`,
      recommendation: 'Set <link rel="canonical"> to a valid absolute https:// URL.',
      details: { count: canonicals.length, href: rawHref, resolvedUrl: null },
    });
  }

  if (canonicals.length > 1) {
    const uniqueHrefs = new Set<string>();
    canonicals.each((_, el) => {
      const h = (($(el).attr('href') ?? '').trim());
      const r = resolveHttpUrl(h, pageUrl);
      uniqueHrefs.add(r ? r.href : h);
    });
    if (uniqueHrefs.size > 1) {
      return createCheckResult({
        id: 'canonical',
        name: 'Canonical Tag',
        category: 'SEO',
        status: 'warn',
        weight: CHECK_WEIGHTS.canonical,
        value: 'Multiple',
        message: `Found ${canonicals.length} conflicting canonical tags.`,
        recommendation: 'Keep only a single <link rel="canonical"> tag per page.',
        details: { count: canonicals.length, href: rawHref, resolvedUrl: resolved.href },
      });
    }
  }

  return createCheckResult({
    id: 'canonical',
    name: 'Canonical Tag',
    category: 'SEO',
    status: 'pass',
    weight: CHECK_WEIGHTS.canonical,
    value: 'Present',
    message: `Canonical URL set to ${resolved.href}.`,
    recommendation: 'No action needed — ensure canonical URL matches the preferred indexed page.',
    details: { count: canonicals.length, href: rawHref, resolvedUrl: resolved.href },
  });
}

export function runHtmlChecks($: cheerio.CheerioAPI, pageUrl: string): CheckResult[] {
  return [
    checkTitle($),
    checkMetaDescription($),
    checkH1($),
    checkViewport($),
    checkImageAlt($),
    checkOpenGraph($),
    checkCanonical($, pageUrl),
  ];
}
