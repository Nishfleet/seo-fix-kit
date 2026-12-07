# SEO Fix Kit for n8n

Community nodes that connect SEO Fix Kit to n8n.

- **SEO Fix Kit Trigger** starts a workflow when an audit finishes or fails, a page breaks, search clicks drop, a fix
  comes back or any other SEO Fix Kit event happens. It subscribes its own webhook when the workflow is activated and
  removes it when the workflow is deactivated. Every delivery is checked against its signing secret.
  Set **Only for Site** to get events for one site only.
- **SEO Fix Kit** starts, reads and finds audits and their issues, checks a page, adds a site, checks prospect sites,
  sends review requests, creates a client report link, emails a report to the client, records outreach, adds an email or domain to the do-not-contact list, adds a chart
  note, submits URLs to Bing, answers questions about an audit, tracks questions asked of AI engines, runs an AI
  visibility check and reads a site's AI visibility. It also works as a tool for n8n AI agents.

The package has no runtime dependencies, which n8n requires for verified nodes.

## Install

In n8n, open **Settings, Community Nodes, Install** and enter `n8n-nodes-seofixkit`.

## Credentials

In SEO Fix Kit, open **Account, API** and create a key. In n8n, add an **SEO Fix Kit API** credential and paste the key.

## Publish it (about 15 minutes, then n8n's review)

n8n only verifies nodes published from GitHub Actions with a provenance statement, so publish through the
repository's **Publish npm packages** workflow, never from a laptop.

1. Sign in at https://www.npmjs.com (create a free account if needed) and turn on two-factor authentication under
   **Account, Two-Factor Authentication**.
2. Open **Access Tokens, Generate New Token, Granular Access Token**. Name it "seofixkit GitHub", give it **Read and
   write** on **All packages** (the package doesn't exist yet), set an expiry, and copy the token.
3. On GitHub open the repository, **Settings, Environments, npm** (create the `npm` environment if it isn't there),
   then **Add environment secret** named `NPM_TOKEN` with the token. The same secret already publishes the SDK and CLI,
   so skip this step if it's set.
4. Open **Actions, Publish npm packages, Run workflow**, pick **n8n**, and run it. The run publishes
   `n8n-nodes-seofixkit` with provenance.
5. Check https://www.npmjs.com/package/n8n-nodes-seofixkit shows a green **Provenance** badge.
6. Sign in to the n8n Creator Portal at https://creators.n8n.io with the same npm username, click **Submit node**,
   pick `n8n-nodes-seofixkit`, and submit. n8n checks it automatically, then reviews it by hand.
7. Optional: on npmjs.com open the package, **Settings, Trusted Publisher**, add GitHub Actions with this repository
   and `publish-npm.yml`, then delete the token from step 2.

## Ship a new version

Raise `version` in `package.json`, merge, and run the workflow again with **n8n**.
