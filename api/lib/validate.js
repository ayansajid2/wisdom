'use strict';
// Shared submission validation — used by api/submit-article.js at runtime
// and by scripts/build-article-from-issue.js / tests at publish time.
// Zero dependencies. Pure functions: no I/O, no secrets, no network.
//
// Limits (also documented in ADMIN.md and shown on write.html):
//   title   required, 5–140 chars
//   author  required, 2–80 chars
//   category required, must be in CATEGORIES
//   summary required, 20–220 chars
//   body    required, 100–10,000 words (approx. 600–60,000 chars)
//   tags    optional, max 8 tags, each 2–30 chars, letters/numbers/spaces/hyphens
//   language optional, English / Urdu / Roman Urdu
//   honeypot field "website" must be empty (bots fill it; humans never see it)

const CATEGORIES = [
  'Politics', 'Sport', 'Technology', 'Economy', 'Education',
  'Health', 'Lifestyle', 'Culture', 'Science', 'Other',
];

const CATEGORY_META = {
  Politics:    { icon: '🏛️', bg: '#ede9fe' },
  Sport:       { icon: '🏏', bg: '#fff1e6' },
  Technology:  { icon: '💻', bg: '#e6f4ff' },
  Economy:     { icon: '📈', bg: '#fff8e1' },
  Education:   { icon: '🎓', bg: '#e8f0ff' },
  Health:      { icon: '🩺', bg: '#fde8ef' },
  Lifestyle:   { icon: '✨', bg: '#fff1e6' },
  Culture:     { icon: '🎨', bg: '#f3e8ff' },
  Science:     { icon: '🔬', bg: '#e0f7f4' },
  Other:       { icon: '📝', bg: '#eef0f5' },
};

function wordCount(text) {
  const t = String(text || '').trim();
  if (!t) return 0;
  return t.split(/\s+/).length;
}

function stripHtml(text) {
  // Remove tags, script/style content, and control characters.
  // This is a defence-in-depth step: output is always escaped on render too.
  return String(text || '')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
    .replace(/[ \t]+/g, ' ')
    .trim();
}

function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}

function isLinkHeavy(body) {
  const text = String(body || '');
  const urls = (text.match(/https?:\/\/|www\./gi) || []).length;
  const words = wordCount(text);
  // More than 5 links, or more than 1 link per 50 words, is link-heavy.
  return urls > 5 || (words > 0 && urls / words > 0.02);
}

function isSpammy(body, title, summary) {
  const text = `${title || ''} ${summary || ''} ${body || ''}`.toLowerCase();
  // Repeated characters / words, ALL-CAPS shouting, classic spam phrases.
  if (/(.)\1{7,}/.test(text)) return 'repeated characters';
  const caps = (text.match(/[A-Z]{6,}/g) || []).length;
  if (caps > 3) return 'excessive capitals';
  const spamPhrases = [
    'buy now', 'click here', 'free money', 'make money fast',
    'crypto giveaway', 'double your', 'limited offer', 'earn $',
    'viagra', 'casino', 'lottery winner',
  ];
  const hit = spamPhrases.find((p) => text.includes(p));
  if (hit) return `spam phrase: "${hit}"`;
  return null;
}

// Validate a raw submission object. Returns { ok, errors[], cleaned }.
// `cleaned` is the safe, stripped version to store in the GitHub Issue.
// Never throws on bad input.
function validateSubmission(input) {
  const errors = [];
  const raw = input && typeof input === 'object' ? input : {};

  // Honeypot first: a filled honeypot is a bot, full stop.
  if (raw.website && String(raw.website).trim() !== '') {
    return { ok: false, errors: ['honeypot filled'], cleaned: null };
  }

  const cleaned = {
    title: stripHtml(raw.title).slice(0, 140),
    author: stripHtml(raw.author).slice(0, 80),
    category: String(raw.category || '').trim(),
    summary: stripHtml(raw.summary).slice(0, 220),
    body: stripHtml(raw.body),
    tags: [],
    language: String(raw.language || 'English').trim(),
    about: stripHtml(raw.about || '').slice(0, 500),
  };

  if (!cleaned.title || cleaned.title.length < 5) errors.push('title is required (at least 5 characters)');
  if (cleaned.title.length > 140) errors.push('title must be 140 characters or fewer');
  if (!cleaned.author || cleaned.author.length < 2) errors.push('author name is required');
  if (!CATEGORIES.includes(cleaned.category)) errors.push(`category must be one of: ${CATEGORIES.join(', ')}`);
  if (!cleaned.summary || cleaned.summary.length < 20) errors.push('summary is required (at least 20 characters)');
  if (cleaned.summary.length > 220) errors.push('summary must be 220 characters or fewer');

  const words = wordCount(cleaned.body);
  if (words < 100) errors.push(`body is too short (${words} words — at least 100 words)`);
  if (words > 10000) errors.push(`body is too long (${words} words — at most 10,000 words)`);

  if (raw.tags !== undefined && raw.tags !== null && String(raw.tags).trim() !== '') {
    const tags = String(raw.tags).split(',').map((t) => stripHtml(t).trim()).filter(Boolean);
    if (tags.length > 8) errors.push('at most 8 tags');
    for (const t of tags) {
      if (t.length < 2 || t.length > 30 || !/^[A-Za-z0-9][A-Za-z0-9 \-]*$/.test(t)) {
        errors.push(`invalid tag: "${t}"`);
      }
    }
    cleaned.tags = tags.slice(0, 8);
  }

  if (!['English', 'Urdu', 'Roman Urdu', 'Roman Urdu / other'].includes(cleaned.language)) {
    cleaned.language = 'English';
  }

  if (errors.length === 0) {
    if (isLinkHeavy(cleaned.body)) errors.push('body has too many links for a community article');
    const spam = isSpammy(cleaned.body, cleaned.title, cleaned.summary);
    if (spam) errors.push(`looks like spam (${spam})`);
  }

  return { ok: errors.length === 0, errors, cleaned: errors.length === 0 ? cleaned : null };
}

module.exports = { CATEGORIES, CATEGORY_META, wordCount, stripHtml, escapeHtml, isLinkHeavy, isSpammy, validateSubmission };
