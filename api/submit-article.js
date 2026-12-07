'use strict';
// POST /api/submit-article — Wisdom Pakistan community submissions.
//
// What this does:
//   1. Validates the submission (see api/lib/validate.js).
//   2. Rate-limits by IP: max 3 submissions per hour (in-memory; resets on
//      a cold start / redeploy — that is acceptable for this volume).
//   3. Creates a GitHub Issue in ayansajid2/wisdom, label "article-submission".
//      That issue IS the moderation queue. Nothing is published here.
//      Publishing happens later, only when Shakeel (or Muse, on his say-so)
//      approves the issue — see scripts/publish-submission.md.
//
// What this does NOT do:
//   - No auto-publish. No file is written to the site, no sitemap change.
//   - No token is hardcoded or committed. The GitHub token comes only from
//     the Vercel env var GITHUB_TOKEN (see ADMIN.md). Without it, this
//     endpoint returns 503 with a setup message — it never fails silently.
//
// Runtime: Vercel Serverless Function, Node.js, zero dependencies.
// GitHub API is called with the built-in global fetch (Node 18+).

const { validateSubmission } = require('./lib/validate');
const { slugify } = require('./lib/slug');

const OWNER = 'ayansajid2';
const REPO = 'wisdom';
const LABEL = 'article-submission';
const RATE_LIMIT_MAX = 3; // submissions per IP per hour
const RATE_LIMIT_WINDOW_MS = 60 * 60 * 1000;

// In-memory store. Vercel may run several function instances, so this is
// a best-effort guard against bursts, not a hard global quota.
const hitsByIp = new Map(); // ip -> [epochMs, ...]

function clientIp(req) {
  const forwarded = req.headers && req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded) return forwarded.split(',')[0].trim();
  if (req.socket && req.socket.remoteAddress) return req.socket.remoteAddress;
  return 'unknown';
}

function rateLimited(ip) {
  const now = Date.now();
  const hits = (hitsByIp.get(ip) || []).filter((t) => now - t < RATE_LIMIT_WINDOW_MS);
  if (hits.length >= RATE_LIMIT_MAX) {
    hitsByIp.set(ip, hits);
    return true;
  }
  hits.push(now);
  hitsByIp.set(ip, hits);
  return false;
}

function readJsonBody(req) {
  // Vercel parses a JSON body for us in most cases; handle a raw string too.
  if (!req.body) return {};
  if (typeof req.body === 'object') return req.body;
  try { return JSON.parse(String(req.body)); } catch { return {}; }
}

function issueBody(cleaned, submittedAt) {
  const slug = slugify(cleaned.title);
  const json = JSON.stringify({
    title: cleaned.title,
    author: cleaned.author,
    category: cleaned.category,
    summary: cleaned.summary,
    body: cleaned.body,
    tags: cleaned.tags,
    language: cleaned.language,
    about: cleaned.about || '',
    submittedAt,
    proposedSlug: slug,
  }, null, 2);

  return [
    '## Community article submission — awaiting review',
    '',
    '**This is NOT published.** It is in the moderation queue. To publish it,',
    'Shakeel (or Muse, on his instruction) runs `scripts/build-article-from-issue.js`',
    'with this issue — see `scripts/publish-submission.md`. To reject it, close',
    'this issue with a comment. Do NOT merge or publish from here directly.',
    '',
    `**Title:** ${cleaned.title}`,
    `**Author:** ${cleaned.author}`,
    `**Category:** ${cleaned.category}`,
    `**Language:** ${cleaned.language}`,
    `**Tags:** ${(cleaned.tags || []).join(', ') || '—'}`,
    `**Submitted:** ${submittedAt}`,
    `**Proposed slug:** \`${slug}\``,
    '',
    '### Summary',
    '',
    cleaned.summary,
    '',
    '### Article (full text)',
    '',
    cleaned.body,
    '',
    '### Structured data (for the publisher — do not edit by hand)',
    '',
    '```json',
    json,
    '```',
  ].join('\n');
}

async function ensureLabel(token) {
  // The "article-submission" label must exist before an issue can use it.
  // Create it if missing; ignore "already exists" (422).
  const res = await fetch(`https://api.github.com/repos/${OWNER}/${REPO}/labels`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'Content-Type': 'application/json',
      'User-Agent': 'wisdom-pk-submit-article',
    },
    body: JSON.stringify({ name: LABEL, color: '0E8A6D', description: 'Community article awaiting review' }),
  });
  if (!res.ok && res.status !== 422) {
    // Non-fatal: issue creation below will surface a clearer error if the
    // label really cannot be used.
    console.error('ensureLabel failed', res.status);
  }
}

module.exports = async (req, res) => {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ ok: false, error: 'Method not allowed — use POST.' });
  }

  const token = process.env.GITHUB_TOKEN;
  if (!token) {
    // Deliberate 503, not a silent failure: the owner has not finished setup.
    return res.status(503).json({
      ok: false,
      error: 'Submissions are not set up yet. The site owner needs to add GITHUB_TOKEN in Vercel — see ADMIN.md.',
    });
  }

  const ip = clientIp(req);
  if (rateLimited(ip)) {
    return res.status(429).json({ ok: false, error: 'Too many submissions — please try again in an hour (max 3 per hour).' });
  }

  const body = readJsonBody(req);
  const { ok, errors, cleaned } = validateSubmission(body);
  if (!ok) {
    return res.status(400).json({ ok: false, errors });
  }

  const submittedAt = new Date().toISOString();
  try {
    await ensureLabel(token);
    const gh = await fetch(`https://api.github.com/repos/${OWNER}/${REPO}/issues`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github+json',
        'Content-Type': 'application/json',
        'User-Agent': 'wisdom-pk-submit-article',
      },
      body: JSON.stringify({
        title: `[Submission] ${cleaned.title}`,
        body: issueBody(cleaned, submittedAt),
        labels: [LABEL],
      }),
    });

    if (!gh.ok) {
      const detail = await gh.text().catch(() => '');
      console.error('GitHub issue creation failed', gh.status, detail.slice(0, 500));
      return res.status(502).json({ ok: false, error: 'Could not save the submission right now — please try again later.' });
    }

    const issue = await gh.json();
    return res.status(201).json({
      ok: true,
      issue_number: issue.number,
      issue_url: issue.html_url,
      message: 'Submitted for review — you will see it on wisdom-pk.com after approval.',
    });
  } catch (err) {
    console.error('submit-article error', err && err.message);
    return res.status(502).json({ ok: false, error: 'Could not save the submission right now — please try again later.' });
  }
};

// Exported for tests (tests/… require this file and stub global fetch).
module.exports._test = { rateLimited, clientIp, readJsonBody, issueBody };
