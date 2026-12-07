'use strict';
/**
 * build-article-from-issue.js — publish ONE approved community submission.
 *
 * This is the ONLY way a community submission becomes a live article.
 * It never runs automatically: it runs only when Shakeel tells Muse
 * "publish issue #N" (or applies the "approved" label, which Muse checks).
 * Creating a GitHub Issue, labelling it, or submitting the form does NOT
 * publish anything — see scripts/publish-submission.md and ADMIN.md.
 *
 * Usage:
 *   node scripts/build-article-from-issue.js --issue <file.json> [--site <dir>] [--date YYYY-MM-DD] [--slug <slug>] [--image <path-or-url>] [--dry-run]
 *
 * Optional image: pass --image assets/images/<slug>.jpg (a local file already
 * placed in the site, the normal case) or an "image" field in the issue JSON.
 * The generated page then uses it as the hero photo, og:image and JSON-LD
 * image, and the articles.js entry + index card carry it too. With no image
 * the page keeps the previous behaviour (typographic cover, favicon og:image,
 * twitter summary card) — nothing else changes.
 *
 * Input file — one of:
 *   (a) the structured JSON from the issue body (the ```json block that
 *       api/submit-article.js put in the issue), e.g.:
 *       {"title":"…","author":"…","category":"Technology","summary":"…",
 *        "body":"…","tags":["…"],"language":"English","submittedAt":"…",
 *        "issueNumber": 12}
 *   (b) a file containing a whole GitHub Issue body (Markdown) — the script
 *       extracts the first ```json block from it.
 *   (c) {"issueNumber": 12, ...} plus the fields above.
 *
 * What it does (in order, and it stops on the first failure):
 *   1. Re-validates the submission with api/lib/validate.js (same rules
 *      as the form). A submission that fails here is NOT published.
 *   2. Picks a clean slug (api/lib/slug.js), unique against existing
 *      articles/*.html files. --slug overrides, but still must be valid
 *      and unused.
 *   3. Generates articles/<slug>.html from the SAME template as the
 *      existing 10 editorial articles: unique title, meta description,
 *      canonical, OG + Twitter, NewsArticle JSON-LD, H1, byline,
 *      Key Takeaways (extracted from the article's own paragraphs —
 *      never invented), FAQ (only from the summary / takeaways),
 *      related-article links, share links, breadcrumbs.
 *   4. Updates assets/articles.js (new entry, id = slug), assets/app.js
 *      SLUGS map, article.html SLUGS maps (head redirect + fallback),
 *      index.html (new server-rendered card at the top of the grid,
 *      article count), and sitemap.xml (new <url>, lastmod = publish date).
 *   5. Prints a checklist. In --dry-run mode it prints the checklist and
 *      writes nothing.
 *
 * The script does NOT commit, push, or deploy. After it runs, review the
 * diff, then commit + push to GitHub main (Vercel deploys automatically),
 * then verify live and submit the new URL in Search Console.
 * See scripts/publish-submission.md for the full checklist.
 */
const fs = require('fs');
const path = require('path');
const { validateSubmission, CATEGORY_META, escapeHtml, wordCount } = require('../api/lib/validate');
const { slugify, isValidSlug } = require('../api/lib/slug');

const SITE_URL = 'https://wisdom-pk.com';

function parseArgs(argv) {
  const out = { site: path.join(__dirname, '..'), date: null, slug: null, dryRun: false, issue: null, image: null };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--issue') out.issue = argv[++i];
    else if (a === '--site') out.site = argv[++i];
    else if (a === '--date') out.date = argv[++i];
    else if (a === '--slug') out.slug = argv[++i];
    else if (a === '--image') out.image = argv[++i];
    else if (a === '--dry-run') out.dryRun = true;
    else if (a === '--help' || a === '-h') { console.log(USAGE); process.exit(0); }
    else { console.error(`Unknown argument: ${a}\n${USAGE}`); process.exit(2); }
  }
  if (!out.issue) { console.error(`--issue <file.json> is required\n${USAGE}`); process.exit(2); }
  return out;
}
const USAGE = 'Usage: node scripts/build-article-from-issue.js --issue <file.json> [--site <dir>] [--date YYYY-MM-DD] [--slug <slug>] [--image <path-or-url>] [--dry-run]';

function loadIssueData(file) {
  const raw = fs.readFileSync(file, 'utf8');
  // (a) plain JSON
  try { return JSON.parse(raw); } catch { /* fall through */ }
  // (b) Markdown issue body containing a ```json block
  const m = raw.match(/```json\s*([\s\S]*?)```/);
  if (!m) throw new Error(`Could not find JSON in ${file}: expected a JSON file or a GitHub Issue body with a \`\`\`json block.`);
  return JSON.parse(m[1]);
}

function formatDisplayDate(iso) {
  const d = new Date(`${iso}T00:00:00Z`);
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
}
function todayIso() { return new Date().toISOString().slice(0, 10); }
function readMinutes(words) { return Math.max(1, Math.ceil(words / 200)); }

function splitParagraphs(body) {
  return String(body || '').split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
}

// Extractive takeaways: first sentence of the first 3–5 substantive
// paragraphs. Nothing is invented — if a paragraph has no usable sentence,
// it is skipped. Returns [] if the body is too short to support any.
function extractTakeaways(paragraphs) {
  const out = [];
  for (const p of paragraphs) {
    if (out.length >= 5) break;
    if (p.startsWith('## ')) continue;
    const first = p.split(/(?<=[.!?])\s+/)[0].trim();
    if (first.length >= 40 && first.length <= 220) out.push(first);
  }
  return out.slice(0, 5);
}

function existingArticles(siteDir) {
  // From articles/*.html: canonical URL + <title> — the source of truth
  // for related links and for slug collision checks.
  const dir = path.join(siteDir, 'articles');
  const list = [];
  if (!fs.existsSync(dir)) return list;
  for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.html')).sort()) {
    const html = fs.readFileSync(path.join(dir, file), 'utf8');
    const title = (html.match(/<title>([^<]*)<\/title>/) || [])[1] || file;
    const cleanTitle = title.replace(/ \| Wisdom Pakistan$/, '');
    const section = (html.match(/article:section" content="([^"]*)"/) || [])[1] || 'Other';
    list.push({ slug: file.replace(/\.html$/, ''), title: cleanTitle, category: section, file });
  }
  return list;
}

function renderArticlePage(d) {
  // d: {title, author, category, summary, body, tags, language, slug,
  //      datePublished, dateModified, icon, bg, takeaways, related,
  //      image?, imageCredit?} — image is optional: a local site path
  //      "assets/images/<slug>.jpg" or an absolute https:// URL.
  const url = `${SITE_URL}/articles/${d.slug}.html`;
  const esc = escapeHtml;
  const authorType = d.author === 'Wisdom Editorial' ? 'Organization' : 'Person';
  // Resolve the image to a page-relative src and an absolute OG URL.
  const imageAbs = d.image
    ? (d.image.startsWith('http') ? d.image : `${SITE_URL}/${d.image.replace(/^\//, '')}`)
    : null;
  const imageSrc = d.image
    ? (d.image.startsWith('http') ? d.image : `../${d.image.replace(/^\//, '')}`)
    : null;
  const ogImage = imageAbs || `${SITE_URL}/favicon.svg`;
  const twitterCard = imageAbs ? 'summary_large_image' : 'summary';
  const coverHtml = imageSrc
    ? `<figure class="cover-photo"><img src="${esc(imageSrc)}" alt="${esc(d.title)}" width="1200" height="675" loading="eager" fetchpriority="high">${d.imageCredit ? `<figcaption>${esc(d.imageCredit)}</figcaption>` : ''}</figure>`
    : `<div class="cover" style="background:${d.bg}">${d.icon}</div>`;
  const paragraphs = splitParagraphs(d.body);
  const prose = paragraphs.map((p) => {
    if (p.startsWith('## ')) return `<h2>${esc(p.slice(3).trim())}</h2>`;
    return `<p>${esc(p)}</p>`;
  }).join('\n');
  const takeawaysHtml = d.takeaways.length
    ? `<div class="takeaways"><h2>Key takeaways</h2><ul>${d.takeaways.map((t) => `<li>${esc(t)}</li>`).join('')}</ul></div>`
    : '';
  const faqHtml = d.takeaways.length
    ? `<div class="faq"><h2>Frequently asked questions</h2>\n<p><b>What is this article about?</b> ${esc(d.summary)}</p>\n<p><b>What should readers take away?</b> ${esc(d.takeaways[0])}</p></div>`
    : '';
  const relatedHtml = d.related.length
    ? `<div class="related"><h2>Related articles</h2><ul>${d.related.map((r) => `<li><a href="${r.slug}.html">${esc(r.title)}</a></li>`).join('')}</ul></div>`
    : '';
  const jsonLd = {
    '@context': 'https://schema.org', '@type': 'NewsArticle',
    headline: d.title, datePublished: d.datePublished, dateModified: d.dateModified,
    author: { '@type': authorType, name: d.author },
    publisher: { '@type': 'Organization', name: 'Wisdom Pakistan', url: `${SITE_URL}/` },
    articleSection: d.category, mainEntityOfPage: url, description: d.summary,
  };
  if (imageAbs) jsonLd.image = imageAbs;
  const shareText = encodeURIComponent(d.title);
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(d.title)} | Wisdom Pakistan</title>
<meta name="description" content="${esc(d.summary)}">
<link rel="canonical" href="${url}">
<meta name="robots" content="index, follow">
<meta property="og:type" content="article">
<meta property="og:title" content="${esc(d.title)}">
<meta property="og:description" content="${esc(d.summary)}">
<meta property="og:url" content="${url}">
<meta property="og:image" content="${ogImage}">
${imageAbs ? `<meta property="og:image:width" content="1200">\n<meta property="og:image:height" content="675">` : ''}
<meta property="article:published_time" content="${d.datePublished}">
<meta property="article:section" content="${esc(d.category)}">
<meta name="twitter:card" content="${twitterCard}">
<meta name="twitter:title" content="${esc(d.title)}">
<meta name="twitter:description" content="${esc(d.summary)}">
<link rel="icon" type="image/svg+xml" href="../favicon.svg">
<link rel="stylesheet" href="../assets/style.css">
<script type="application/ld+json">
${JSON.stringify(jsonLd)}
</script>
</head>
<body>
<nav><a class="logo" href="../index.html">🦉 <span>WIS</span>DOM</a><ul><li><a href="../index.html">Home</a></li><li><a href="../index.html#cats">Categories</a></li><li><a href="../index.html#articles">Articles</a></li><li><a href="../index.html#about">About</a></li><li><a href="../write.html">✍️ Write</a></li></ul></nav>
<main class="post">
<div class="crumbs"><a href="../index.html">Home</a> › <a href="../index.html#articles">Articles</a> › ${esc(d.category)}</div>
<span class="kicker">${esc(d.category)}</span> <span class="badge">Community</span>
<h1>${esc(d.title)}</h1>
<div class="byline"><span>By ${esc(d.author)}</span><span>${formatDisplayDate(d.datePublished)}</span><span>${readMinutes(wordCount(d.body))} min read</span></div>
${coverHtml}
<p class="lede">${esc(d.summary)}</p>
<article class="prose">
${prose}
</article>
${takeawaysHtml}
${faqHtml}
<div class="author"><b>${esc(d.author)}</b><span>Sharing stories and perspectives with Wisdom readers.</span></div>
<div class="note">This is a community article, reviewed by Wisdom before publication. The views expressed are the author’s own.</div>
<div class="share"><span>Share this article:</span><button id="copy">Copy link</button><a target="_blank" href="https://wa.me/?text=${shareText}%20${encodeURIComponent(url)}">WhatsApp</a><a target="_blank" href="https://twitter.com/intent/tweet?text=${shareText}&amp;url=${encodeURIComponent(url)}">X</a></div>
${relatedHtml}
<a class="btn back" href="../index.html#articles">← Back to all articles</a>
</main><footer>© 2026 Wisdom · Built with care</footer>
<script>document.getElementById("copy").onclick=async()=>{await navigator.clipboard.writeText(location.href);document.getElementById("copy").textContent="Copied!"};</script>
</body></html>
`;
}

function main() {
  const opts = parseArgs(process.argv);
  const siteDir = path.resolve(opts.site);
  const data = loadIssueData(opts.issue);
  const issueNumber = data.issueNumber || data.issue_number || null;

  // 1. Re-validate (same rules as the form).
  const { ok, errors, cleaned } = validateSubmission(data);
  if (!ok) {
    console.error(`Refusing to publish${issueNumber ? ` issue #${issueNumber}` : ''} — validation failed:`);
    for (const e of errors) console.error(`  - ${e}`);
    process.exit(1);
  }

  const publishDate = opts.date || (cleaned.submittedAt ? String(cleaned.submittedAt).slice(0, 10) : todayIso());
  if (!/^\d{4}-\d{2}-\d{2}$/.test(publishDate)) { console.error(`--date must be YYYY-MM-DD, got "${publishDate}"`); process.exit(2); }
  // datePublished is the submission date if present, else the publish date;
  // dateModified is the publish date.
  const datePublished = cleaned.submittedAt ? String(cleaned.submittedAt).slice(0, 10) : publishDate;
  const dateModified = publishDate;

  // 2. Slug.
  const existing = existingArticles(siteDir);
  const existingSlugs = existing.map((a) => a.slug);
  let slug;
  if (opts.slug) {
    if (!isValidSlug(opts.slug)) { console.error(`Invalid --slug "${opts.slug}" (lowercase letters, numbers and hyphens only, max 80 chars).`); process.exit(2); }
    if (existingSlugs.includes(opts.slug)) { console.error(`Slug "${opts.slug}" already exists at articles/${opts.slug}.html — choose another slug.`); process.exit(1); }
    slug = opts.slug;
  } else {
    // No silent "-2" suffix: if this title's slug already exists, refuse.
    // A near-duplicate URL would be a worse outcome than stopping and
    // asking for a different slug (see scripts/publish-submission.md §6).
    slug = slugify(cleaned.title);
    if (!slug) { console.error('Could not make a slug from the title.'); process.exit(1); }
    if (existingSlugs.includes(slug)) {
      console.error(`Slug "${slug}" already exists at articles/${slug}.html — choose another slug with --slug (e.g. add "-pakistan" or the year).`);
      process.exit(1);
    }
  }

  const meta = CATEGORY_META[cleaned.category] || CATEGORY_META.Other;
  const paragraphs = splitParagraphs(cleaned.body);
  const takeaways = extractTakeaways(paragraphs);
  const sameCat = existing.filter((a) => a.category === cleaned.category);
  const other = existing.filter((a) => a.category !== cleaned.category);
  const related = [...sameCat, ...other].slice(0, 3);
  const url = `${SITE_URL}/articles/${slug}.html`;

  // Optional image: --image wins, else an "image" field in the issue JSON.
  // Only a local site path (assets/images/…) or an absolute https:// URL
  // is accepted — anything else is refused rather than hotlinked blindly.
  const image = opts.image || cleaned.image || null;
  if (image && !(image.startsWith('assets/images/') || image.startsWith('https://'))) {
    console.error(`Invalid --image "${image}": use a local path like assets/images/<slug>.jpg or an absolute https:// URL.`);
    process.exit(2);
  }
  const imageCredit = cleaned.imageCredit || null;

  const page = renderArticlePage({
    ...cleaned, slug, datePublished, dateModified,
    icon: meta.icon, bg: meta.bg, takeaways, related, image, imageCredit,
  });

  const words = wordCount(cleaned.body);
  const checklist = [
    `Publish${issueNumber ? ` issue #${issueNumber}` : ''}: "${cleaned.title}" by ${cleaned.author} (${cleaned.category})`,
    `  Slug / URL: articles/${slug}.html — ${url}`,
    `  Dates: published ${datePublished}, modified ${dateModified}`,
    `  Body: ${words} words, ${readMinutes(words)} min read; takeaways: ${takeaways.length}; FAQ: ${takeaways.length ? 'yes (from summary/takeaways)' : 'no — body too short to support one'}`,
    `  Image: ${image || 'none (typographic cover, favicon og:image)'}`,
    `  Related: ${related.map((r) => r.slug).join(', ') || 'none'}`,
    `  Files to write: articles/${slug}.html, assets/articles.js, assets/app.js, article.html, index.html, sitemap.xml`,
    `  After this: review the diff, commit + push to GitHub main, Vercel deploys, verify live, request indexing in Search Console for ${url}.`,
  ];

  if (opts.dryRun) {
    console.log('[dry-run] Nothing was written.\n' + checklist.join('\n'));
    return;
  }

  // 3. Write the article page.
  fs.writeFileSync(path.join(siteDir, 'articles', `${slug}.html`), page);

  // 4. assets/articles.js — append entry (id = slug, so SLUGS[id] = slug).
  const articlesJsPath = path.join(siteDir, 'assets', 'articles.js');
  let articlesJs = fs.readFileSync(articlesJsPath, 'utf8');
  const entry = {
    id: slug, category: cleaned.category, icon: meta.icon,
    ...(image ? { image } : {}),
    title: cleaned.title, author: cleaned.author,
    date: formatDisplayDate(datePublished), summary: cleaned.summary,
    body: paragraphs[0] || cleaned.summary,
  };
  const entryText = JSON.stringify(entry, null, 2).replace(/^/gm, '  ');
  // Insert before the closing "];" of window.WISDOM_ARTICLES.
  if (!articlesJs.includes(`"id": "${slug}"`)) {
    articlesJs = articlesJs.replace(/\n\];\s*$/, `,\n${entryText}\n];\n`);
    fs.writeFileSync(articlesJsPath, articlesJs);
  }

  // 5. assets/app.js — add to SLUGS map.
  const appJsPath = path.join(siteDir, 'assets', 'app.js');
  let appJs = fs.readFileSync(appJsPath, 'utf8');
  if (!appJs.includes(`"${slug}":"${slug}"`)) {
    appJs = appJs.replace(/const SLUGS=\{/, `const SLUGS={"${slug}":"${slug}",`);
    fs.writeFileSync(appJsPath, appJs);
  }

  // 6. article.html — add to both SLUGS maps (head redirect, fallback).
  // There are exactly two `var SLUGS={` occurrences: the first is the
  // head redirect map {"id":"slug",…}, the second is the fallback map
  // {"id":1,…}. Replace each by occurrence index, not by a blind replace.
  const articleHtmlPath = path.join(siteDir, 'article.html');
  let articleHtml = fs.readFileSync(articleHtmlPath, 'utf8');
  if (!articleHtml.includes(`"${slug}":"${slug}"`)) {
    const replaceNth = (str, needle, replacement, n) => {
      let count = 0; let idx = -1;
      while (count <= n) { idx = str.indexOf(needle, idx + 1); if (idx === -1) return str; count++; }
      return str.slice(0, idx) + replacement + str.slice(idx + needle.length);
    };
    articleHtml = replaceNth(articleHtml, 'var SLUGS={', `var SLUGS={"${slug}":"${slug}",`, 0);
    articleHtml = replaceNth(articleHtml, 'var SLUGS={', `var SLUGS={"${slug}":1,`, 1);
    if (!articleHtml.includes(`"${slug}":"${slug}"`) || !articleHtml.includes(`"${slug}":1`)) {
      console.error('ERROR: could not update both SLUGS maps in article.html — check its format before publishing.');
      process.exit(1);
    }
    // Add the new article to the "All articles" list in article.html.
    const listItem = `<li><a href="articles/${slug}.html">${escapeHtml(cleaned.title)}</a></li>\n`;
    articleHtml = articleHtml.replace(/(<div class="related"><h2>All articles<\/h2><ul>\n)/, `$1${listItem}`);
    fs.writeFileSync(articleHtmlPath, articleHtml);
  }

  // 7. index.html — new card at the top of the grid + count.
  const indexPath = path.join(siteDir, 'index.html');
  let indexHtml = fs.readFileSync(indexPath, 'utf8');
  const thumb = image
    ? `<div class="thumb thumb-photo"><span class="pill">${cleaned.category.toUpperCase()}</span><img src="${escapeHtml(image)}" alt="" width="1200" height="675" loading="lazy"></div>`
    : `<div class="thumb" style="background:${meta.bg}"><span class="pill">${cleaned.category.toUpperCase()}</span>${meta.icon}</div>`;
  const card = `<a class="card" href="articles/${slug}.html">${thumb}<div class="cb"><h3>${escapeHtml(cleaned.title)}</h3><div class="by">By ${escapeHtml(cleaned.author)} · ${formatDisplayDate(datePublished)} <span class="badge">Community</span></div><p>${escapeHtml(cleaned.summary)}</p><div class="foot"><b>Free</b><span class="rd">Read Article →</span></div></div></a>\n`;
  if (!indexHtml.includes(`articles/${slug}.html`)) {
    indexHtml = indexHtml.replace(/(<div class="grid" id="grid">\n)/, `$1${card}`);
    indexHtml = indexHtml.replace(/(<b id="total">)(\d+)(<\/b>)/, (m, a, n, b) => `${a}${Number(n) + 1}${b}`);
    fs.writeFileSync(indexPath, indexHtml);
  }

  // 8. sitemap.xml — new <url> before the write.html entry.
  const sitemapPath = path.join(siteDir, 'sitemap.xml');
  let sitemap = fs.readFileSync(sitemapPath, 'utf8');
  if (!sitemap.includes(url)) {
    const entryXml = `  <url><loc>${url}</loc><lastmod>${dateModified}</lastmod><changefreq>monthly</changefreq><priority>0.8</priority></url>\n`;
    sitemap = sitemap.replace(/(  <url><loc>https:\/\/wisdom-pk\.com\/write\.html<\/loc>)/, `${entryXml}$1`);
    if (!sitemap.includes(url)) { console.error('ERROR: could not insert into sitemap.xml — check its format.'); process.exit(1); }
    fs.writeFileSync(sitemapPath, sitemap);
  }

  console.log(checklist.join('\n'));
  console.log('\nDone. Review the diff before committing — nothing was pushed or deployed by this script.');
}

if (require.main === module) main();
module.exports = { loadIssueData, renderArticlePage, extractTakeaways, splitParagraphs, existingArticles };
