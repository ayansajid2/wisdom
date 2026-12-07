# Publishing a community submission — the checklist

**Rule 1: nothing is published automatically.** A writer submitting the
form creates a GitHub Issue only. An issue being created, labelled, or
commented on does not publish anything. A submission becomes a live article
only when a human (Shakeel, or Muse acting on Shakeel's explicit instruction
for that issue) runs the steps below and pushes the result.

**Rule 2: review before you publish.** Read the whole submission. Check
facts you can check, cut anything defamatory, plagiarised, or unsafe, and
fix obvious errors. If you edit the text, edit it in the issue (or in the
JSON file you feed to the script) and note the edit — do not silently
rewrite someone else's article.

---

## 1. Find the submission

Review queue (all open submissions):

https://github.com/ayansajid2/wisdom/issues?q=is%3Aissue+is%3Aopen+label%3Aarticle-submission

Each submission issue is titled `[Submission] <title>` and contains:
- a readable Summary + full Article text, and
- a ` ```json ` block with the structured data (title, author, category,
  summary, body, tags, language, submittedAt, proposedSlug).

## 2. Decide: publish or reject

| Decision | What to do |
|---|---|
| **Publish** | Continue to step 3. Add the `approved` label if you use it (optional — the label alone does not publish anything; it is only a marker for Muse to check). |
| **Reject / spam** | Close the issue with a short comment explaining why (e.g. "Too short / off-topic / spam"). Do not delete the issue — the closed issue is the audit trail. |
| **Needs changes** | Comment on the issue asking the author for the specific change, and leave it open. Do not publish a half-finished piece. |

## 3. Get the submission data into a file

Copy the ` ```json ` block from the issue body into a file, e.g.
`scripts/test-data/issue-12.json`, and add the issue number:

```json
{
  "issueNumber": 12,
  "title": "…",
  "author": "…",
  "category": "Technology",
  "summary": "…",
  "body": "…",
  "tags": ["…"],
  "language": "English",
  "submittedAt": "2026-12-07T10:00:00.000Z"
}
```

The script also accepts a file containing the whole issue body (Markdown)
— it extracts the first ` ```json ` block. Either way, keep the file
outside the published site (in `scripts/test-data/` or `/tmp`); it is a
working file, not a page.

## 4. Build the article (dry run first)

From the site root (`~/workspace/wisdom-publishing/site/` locally, or the
repo root once deployed):

```bash
node scripts/build-article-from-issue.js --issue scripts/test-data/issue-12.json --dry-run
```

Read the checklist it prints (slug, URL, dates, word count, related
articles). If the slug is wrong, re-run with `--slug <better-slug>`.
If validation fails, the script refuses to publish — fix the submission
in the issue / JSON file, do not bypass the check.

Then run it for real (same command, without `--dry-run`):

```bash
node scripts/build-article-from-issue.js --issue scripts/test-data/issue-12.json --date 2026-12-07
```

`--date` is the publish date (YYYY-MM-DD, defaults to the submission
date). It sets `dateModified` in the page and `lastmod` in the sitemap.

This writes / updates exactly six things:
1. `articles/<slug>.html` — the new static article page.
2. `assets/articles.js` — a new entry (id = slug), so the homepage
   filter and JS grid know about it.
3. `assets/app.js` — the SLUGS map, so cards link to the clean URL.
4. `article.html` — both SLUGS maps + the "All articles" list, so old
   `article.html?id=<slug>` links redirect to the clean URL.
5. `index.html` — a new server-rendered card at the top of the grid,
   and the article count +1.
6. `sitemap.xml` — a new `<url>` for the article.

## 5. Review, commit, push, verify

```bash
# Review every change — never push blind.
git status
git diff --stat
git diff index.html sitemap.xml | head -100

git add articles/<slug>.html assets/articles.js assets/app.js article.html index.html sitemap.xml
git commit -m "Publish community article: <title> (issue #N)"
git push origin main
```

Vercel deploys automatically from `main`. Then verify live (do not skip
this — a deploy can succeed while a page is broken):

```bash
curl -s -o /dev/null -w "article %{http_code}\n" https://wisdom-pk.com/articles/<slug>.html
curl -s https://wisdom-pk.com/articles/<slug>.html | grep -o "<title>[^<]*</title>"
curl -s https://wisdom-pk.com/sitemap.xml | grep -c "<loc>"
```

Then in Google Search Console: URL Inspection → the new URL → Request
indexing. Close the GitHub Issue with a comment linking the live URL
(e.g. "Published: https://wisdom-pk.com/articles/<slug>.html").

## 6. If something goes wrong

- **Script refuses (validation):** the submission is too short, has a bad
  category, too many links, or looks like spam. Fix the submission or
  reject it — do not edit the validator to let it through.
- **Slug already exists:** the script stops. Pick a different `--slug`
  (e.g. add `-pakistan` or the year). Never overwrite an existing article.
- **Bad deploy / broken page:** revert the commit (`git revert <sha>`),
  push again, and re-check. The old article pages are untouched by a
  revert of the publish commit.
- **Spam flood:** close the issues, and if the form is being abused,
  tighten the rate limit in `api/submit-article.js` (RATE_LIMIT_MAX) or
  temporarily disable the form (see ADMIN.md §7).
