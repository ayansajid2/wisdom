'use strict';
// Shared slug helper — used by api/submit-article.js (for the issue body)
// and by scripts/build-article-from-issue.js (for the article filename).
// Zero dependencies, Node only. No network, no secrets.

function slugify(title) {
  if (typeof title !== 'string') return '';
  return title
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '') // strip accents
    .replace(/['’]/g, '') // apostrophes disappear: "Pakistan's" -> "pakistans", not "pakistan-s"
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80)
    .replace(/-+$/, '');
}

// A slug is valid only if it is URL-safe, non-empty and not a reserved name.
function isValidSlug(slug) {
  if (typeof slug !== 'string' || !slug) return false;
  if (slug.length > 80) return false;
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)) return false;
  const reserved = new Set(['index', 'write', 'article', 'articles', 'api', 'assets', 'sitemap', 'robots', 'admin']);
  return !reserved.has(slug);
}

// If the proposed slug collides with an existing file, append -2, -3, …
function uniqueSlug(proposed, existingSlugs) {
  const base = slugify(proposed) || 'article';
  const taken = new Set(existingSlugs || []);
  if (!taken.has(base)) return base;
  let n = 2;
  while (taken.has(`${base}-${n}`)) n++;
  return `${base}-${n}`;
}

module.exports = { slugify, isValidSlug, uniqueSlug };
