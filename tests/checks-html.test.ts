import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as cheerio from 'cheerio';
import { describe, expect, it } from 'vitest';
import {
  checkCanonical,
  checkH1,
  checkImageAlt,
  checkMetaDescription,
  checkOpenGraph,
  checkTitle,
  checkViewport,
} from '../src/checks/html.js';

const here = dirname(fileURLToPath(import.meta.url));
const goodHtml = readFileSync(join(here, 'fixtures/good.html'), 'utf8');
const poorHtml = readFileSync(join(here, 'fixtures/poor.html'), 'utf8');
const partialHtml = readFileSync(join(here, 'fixtures/partial.html'), 'utf8');

describe('HTML checks — good.html fixture', () => {
  const $ = cheerio.load(goodHtml);
  const pageUrl = 'https://demo.example.org/';

  it('passes all HTML checks', () => {
    expect(checkTitle($).status).toBe('pass');
    expect(checkMetaDescription($).status).toBe('pass');
    expect(checkH1($).status).toBe('pass');
    expect(checkViewport($).status).toBe('pass');
    expect(checkImageAlt($).status).toBe('pass');
    expect(checkOpenGraph($).status).toBe('pass');
    expect(checkCanonical($, pageUrl).status).toBe('pass');
  });

  it('records expected values and details', () => {
    const og = checkOpenGraph($);
    expect(og.value).toBe('3/3 core');

    const alt = checkImageAlt($);
    expect(alt.value).toBe('100% (3/3)');
    expect(alt.details?.emptyAlt).toBe(1);

    const canonical = checkCanonical($, pageUrl);
    expect(canonical.details?.resolvedUrl).toBe('https://demo.example.org/');
  });
});

describe('HTML checks — poor.html fixture', () => {
  const $ = cheerio.load(poorHtml);
  const pageUrl = 'https://poor.example.org/';

  it('fails missing critical tags and warns missing canonical', () => {
    expect(checkTitle($).status).toBe('fail');
    expect(checkMetaDescription($).status).toBe('fail');
    expect(checkH1($).status).toBe('fail');
    expect(checkViewport($).status).toBe('fail');
    expect(checkImageAlt($).status).toBe('fail');
    expect(checkImageAlt($).value).toBe('33% (1/3)');
    expect(checkOpenGraph($).status).toBe('fail');
    expect(checkCanonical($, pageUrl).status).toBe('warn');
  });

  it('includes actionable one-line recommendations on issues', () => {
    for (const check of [
      checkTitle($),
      checkMetaDescription($),
      checkH1($),
      checkViewport($),
      checkImageAlt($),
      checkOpenGraph($),
      checkCanonical($, pageUrl),
    ]) {
      expect(check.recommendation.length).toBeGreaterThan(10);
      expect(check.recommendation.includes('\n')).toBe(false);
    }
  });
});

describe('HTML checks — partial.html fixture', () => {
  const $ = cheerio.load(partialHtml);
  const pageUrl = 'https://partial.example.org/';

  it('warns on short/duplicate title, short meta description, multiple H1s, zoom-disabled viewport, 80% alt, partial OG, conflicting canonicals', () => {
    expect(checkTitle($).status).toBe('warn');
    expect(checkMetaDescription($).status).toBe('warn');
    expect(checkH1($).status).toBe('warn');
    expect(checkH1($).value).toBe('2 H1s');
    expect(checkViewport($).status).toBe('warn');
    expect(checkImageAlt($).status).toBe('warn');
    expect(checkImageAlt($).value).toBe('80% (4/5)');
    expect(checkOpenGraph($).status).toBe('warn');
    expect(checkOpenGraph($).value).toBe('1/3 core');
    expect(checkCanonical($, pageUrl).status).toBe('warn');
    expect(checkCanonical($, pageUrl).value).toBe('Multiple');
  });
});
