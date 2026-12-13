import { escapeHtml } from "../shared/html.js";

export const DEMO_SITE_NAME = "Tallyloom";
export const DEMO_SITE_ORIGIN = "https://www.tallyloom.example";
export const DEMO_AUDIT_AT = Date.UTC(2026, 10, 3, 9, 0, 0);
export const DEMO_RERUN_AT = Date.UTC(2026, 10, 10, 9, 0, 0);

export const DEMO_FIXES = [
  "Each page sets its own canonical URL, instead of every page pointing at the homepage.",
  "Each blog post has its own meta description.",
  "The pricing page heading is an H1.",
  "The missing team photo on the about page was replaced.",
  "Unknown URLs return a real 404, and URLs with a trailing slash redirect to the version without one.",
  "Each integration page has its own title.",
  "Marketing pages and blog posts are prerendered at build time, so their text is in the HTML. The docs section is still rendered in the browser."
];

const SHELL_ASSETS = `<link rel="icon" type="image/svg+xml" href="/favicon.svg" />
<link rel="apple-touch-icon" href="/apple-touch-icon.png" />
<script type="module" crossorigin src="/assets/index-4f2a9c1e.js"></script>
<link rel="stylesheet" crossorigin href="/assets/index-91b3d0aa.css" />
<script defer src="/stats/umami.js" data-website-id="5c1f0e2a"></script>`;

const SHELL = `<!doctype html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>Tallyloom</title>
${SHELL_ASSETS}
</head>
<body>
<div id="root"></div>
</body>
</html>`;

const NAV = [
  ["/features", "Features"],
  ["/integrations", "Integrations"],
  ["/pricing", "Pricing"],
  ["/customers", "Customers"],
  ["/docs", "Docs"],
  ["/blog", "Blog"]
];

const FOOTER = [
  ["/about", "About"],
  ["/careers", "Careers"],
  ["/contact", "Contact"],
  ["/security", "Security"],
  ["/changelog", "Changelog"],
  ["/legal/privacy", "Privacy"],
  ["/legal/terms", "Terms"]
];

const PRODUCT_COMMON = [
  "Tallyloom sits between the tools your finance team already uses. It reads payouts, invoices and ledger entries, matches them line by line, and shows you the few items that need a person. Nothing is posted to your books until someone on your team approves it.",
  "Most teams connect their first data source in under an hour. You can start with one entity and one bank account, check the matches by hand for a month, and add the rest when you trust the results.",
  "Every part of the product shares the same permissions and the same audit trail. A preparer can do the work, a reviewer approves it, and the history shows both. You never have to export data from one screen to use it on another."
];

const DOCS_COMMON = [
  "Stuck on a step? Every page in these docs has a feedback link at the bottom. Our support team reads each one and replies within one working day. If your question is about your own data, write to us from inside the app so we can see the workspace you mean.",
  "These docs describe the current version of Tallyloom. When a screen changes, we update the page on the same day and note the change in the changelog.",
  "Before you change a setting that affects posted journals, check with the person who owns your ledger. Changes to posting rules apply from the next sync, and entries that were already posted stay as they are. You can see every past setting in the audit trail."
];

const BLOG_COMMON = [
  "Tallyloom writes about month-end close, revenue operations and the small habits that keep finance teams out of spreadsheet trouble. Posts are written by the people who build the product and checked by an accountant on the team before they go out.",
  "Want the next post by email? Sign up for the monthly newsletter. It has one long read, three short links and nothing else.",
  "Have a question this post did not answer, or a better way to do it? Write to us. The best replies end up in a follow-up post, with your name on them if you want it there."
];

const PRODUCT_PAGES = [
  {
    path: "/features/matching",
    title: "Automatic transaction matching",
    h1: "Match payouts to invoices without a spreadsheet",
    description:
      "Tallyloom matches processor payouts, refunds and fees to the invoices they settle, and flags the few it cannot place.",
    body: [
      "A single payout can settle hundreds of invoices, minus fees, refunds and the odd chargeback. Tallyloom breaks every payout into the charges inside it and lines each charge up with the invoice it pays. Fees and refunds are matched to their own ledger accounts, so the totals tie out without a manual journal.",
      "When a charge does not fit, it goes to the review list with the reason spelled out: an amount that is off by a few cents, a customer name that changed, or an invoice that was voided after it was paid. You fix the cause once and the rule remembers it.",
      "Matching runs every hour. By the time your team sits down on the first working day of the month, most of the work is already done and the review list is short.",
      "Under the hood, each match has a confidence level. Exact matches on amount and reference are accepted on their own. Close matches wait for a person the first time, and once approved, the pattern is learned for the next payout."
    ]
  },
  {
    path: "/features/close-checklist",
    title: "Month-end close checklist",
    h1: "A close checklist that knows what is already done",
    description:
      "Plan the month-end close as a checklist of tasks with owners and due dates. Tasks tick themselves off when the data shows they are done.",
    body: [
      "Every finance team has a close checklist. Most of them live in a spreadsheet that someone copies each month. In Tallyloom the checklist is linked to the data, so a task like reconcile the operating account closes on its own when the account balances.",
      "Each task has an owner, a due date and a reviewer. The controller sees one board with every task, who is late, and what is blocking them. Comments stay with the task, so next month starts with last month's notes.",
      "When the close is signed off, the checklist is locked and stored with the period. Auditors can open it later and see who did what and when.",
      "You can start from our template or import last month's spreadsheet. Tasks can repeat monthly, quarterly or yearly, and a task can depend on another, so nobody starts the revenue review before the bank is reconciled."
    ]
  },
  {
    path: "/features/revenue-schedules",
    title: "Revenue schedules",
    h1: "Revenue schedules built from the contracts you already have",
    description:
      "Turn annual and multi-year subscriptions into monthly revenue schedules, with deferred revenue that ties back to every invoice.",
    body: [
      "Annual plans, mid-term upgrades and credits make revenue recognition slow to do by hand. Tallyloom reads each subscription from your billing platform and builds a schedule that spreads the revenue across the months it covers.",
      "Upgrades and downgrades create a new schedule line from the change date, and credits reduce what is left to recognise. The deferred revenue balance on your balance sheet ties back to a list of open contracts you can export at any time.",
      "Schedules post as one summary journal per month, with a link back to the detail. Your general ledger stays clean and your auditors still get the line-level proof.",
      "You can choose daily or monthly spreading, set a different start date for services, and hold back revenue for contracts that have not started. Every choice is recorded, so the method is clear when your auditor asks."
    ]
  },
  {
    path: "/features/audit-trail",
    title: "Audit trail",
    h1: "An audit trail for every match, edit and approval",
    description:
      "Every match, manual edit and approval in Tallyloom is logged with who did it, when, and what changed, ready to export for your auditors.",
    body: [
      "Auditors ask the same questions every year: who approved this entry, what did it look like before, and why was it changed. Tallyloom answers them with a log that records every match, every manual edit and every approval.",
      "Each log line shows the person, the time, the old value and the new one. You can filter by period, account or user, and export the result as a spreadsheet or a PDF with page numbers.",
      "The log cannot be edited, even by an admin. If a match was wrong, the fix is a new line that reverses it, so the history stays complete.",
      "Approvals in the trail show both the preparer and the reviewer. If your policy needs two people for every journal, Tallyloom enforces it and the trail proves it was followed, month after month."
    ]
  },
  {
    path: "/features/alerts",
    title: "Alerts",
    h1: "Alerts that tell you before the close goes wrong",
    description:
      "Get a message when a payout does not arrive, a balance drifts, or the unmatched list grows faster than usual.",
    body: [
      "Problems are cheaper to fix on the day they happen. Tallyloom watches your accounts and sends an alert when something looks off: a payout that did not land, a bank balance that no longer ties to the ledger, or a sudden jump in unmatched items.",
      "Alerts go to email or your team chat, with a link straight to the items involved. You choose which alerts each person gets, so the controller is not woken up by a two-cent rounding difference.",
      "Every alert has a short explanation and a suggested next step. Most of them can be closed in a couple of minutes.",
      "Quiet hours keep alerts out of the evening unless they are urgent. A weekly summary lists every alert from the past seven days with what was done about it, so nothing gets lost in a busy week."
    ]
  },
  {
    path: "/features/reporting",
    title: "Reporting",
    h1: "Close reports your board can read",
    description:
      "Monthly close reports with cash, revenue and deferred balances, built from reconciled data and ready to share with your board.",
    body: [
      "Once the books are reconciled, the report should take minutes, not days. Tallyloom builds a monthly close pack with cash, recognised revenue, deferred revenue and the movement in each, all from data that already ties out.",
      "Each number links back to the transactions behind it. When a board member asks why deferred revenue went up, you can answer with the list of contracts in two clicks.",
      "Reports export to PDF and to your spreadsheet tool. You can add your own commentary to each page before you send it.",
      "You can set up a report once and have it build itself when the period is signed off. The first draft lands in your inbox the morning after the close, with the numbers already checked against the ledger."
    ]
  }
];

const INTEGRATION_PAGES = [
  ["payment-processors", "payment processors", "payouts, charges, refunds and disputes"],
  ["accounting-ledgers", "accounting ledgers", "journal entries, accounts and periods"],
  ["banking-feeds", "banking feeds", "daily bank transactions and balances"],
  ["billing-platforms", "billing platforms", "subscriptions, invoices and credit notes"],
  ["crm", "your CRM", "accounts, contracts and renewal dates"],
  ["data-warehouse", "your data warehouse", "reconciled tables for your own reporting"],
  ["spreadsheets", "spreadsheets", "imports and exports in the formats your team already uses"],
  ["chat-alerts", "team chat", "alerts, approvals and daily summaries"]
].map(([slug, name, data]) => ({
  path: `/integrations/${slug}`,
  name,
  description: `Connect Tallyloom to ${name} to sync ${data}.`,
  body: [
    `Tallyloom connects to ${name} in a few clicks. Once connected, it syncs ${data} every hour and keeps a full history from the day you connect.`,
    "The connection is read-only by default. Tallyloom asks for write access only when you turn on a feature that needs it, and you can turn it off again at any time from the integrations screen.",
    "Setup takes about ten minutes. You sign in to the other tool, choose which accounts or entities to share, and pick a start date for the history. The first sync runs straight away and shows its progress on the screen.",
    "If a sync fails, Tallyloom retries it and tells you what went wrong in plain words, such as an expired login or a missing permission. Nothing is lost while a connection is down; the next sync picks up where the last one stopped.",
    "Every integration is covered by the same security controls as the rest of Tallyloom. Data is encrypted in transit and at rest, and access is logged in the audit trail.",
    `How far back does the history go? As far as ${name} keeps it. Most teams start with three months and load older periods later, one at a time, so the first sync stays fast.`,
    "Can I connect more than one account? Yes. Each account or entity is a separate connection with its own sync schedule, and you can see them side by side on the integrations screen."
  ]
}));

const AUTHORS = [
  { name: "Maren Holt", role: "Head of finance" },
  { name: "Tomas Ferreira", role: "Product lead" },
  { name: "Priya Anand", role: "Controller in residence" }
];

const BLOG_POSTS = [
  {
    slug: "close-the-books-in-five-days",
    title: "How to close the books in five working days",
    body: [
      "A five-day close sounds ambitious until you look at where the time goes. For most small finance teams, two or three of the days are spent waiting: for bank statements, for a payout report, for someone to answer a question about a refund. The work itself fits in far less.",
      "Start by writing down every task in last month's close and how long it really took. Then mark each one as waiting, matching or judging. Waiting can be removed with better data feeds. Matching can be automated. Judging is the part that needs your people, and it should get most of their time.",
      "Move every task you can to before month end. Reconcile the bank daily instead of monthly. Review accruals in the last week of the month, not the first week of the next. The teams we work with that close fastest do most of the close before the month is over.",
      "Finally, agree on what done means. A close is done when the balance sheet ties out and the controller signs off, not when the last spreadsheet is saved. Put that sign-off on the calendar and protect it."
    ]
  },
  {
    slug: "payout-reconciliation-guide",
    title: "A plain guide to payout reconciliation",
    body: [
      "Payment processors pay you in batches. A single deposit in your bank can contain hundreds of charges, minus fees, refunds and disputes. Payout reconciliation is the work of proving that each deposit matches the charges inside it.",
      "The basic method has three steps. Download the payout report from the processor. Match each charge in the report to an invoice in your ledger. Book the fees and refunds to their own accounts. If the totals tie to the bank deposit, the payout is reconciled.",
      "The hard cases are the exceptions: a refund that settles in a later payout, a dispute that reverses a charge from last quarter, or a currency conversion that adds a few cents. Keep a short list of these with notes, because the same cases come back every month.",
      "Doing this by hand works up to a few hundred charges a month. After that, the spreadsheet gets slow and mistakes slip through. That is the point where most teams look for a tool."
    ]
  },
  {
    slug: "deferred-revenue-explained",
    title: "Deferred revenue, explained with one invoice",
    body: [
      "Deferred revenue confuses people because the cash and the revenue arrive at different times. The easiest way to see it is with one invoice. A customer pays twelve hundred for a year of your product on the first of January.",
      "On that day you have the cash, but you have not done the work. So the twelve hundred goes on the balance sheet as deferred revenue, which is a liability: you owe the customer a year of service.",
      "At the end of January you have delivered one month. You move one hundred from deferred revenue to revenue. You do the same each month until December, when the deferred balance for this invoice reaches zero.",
      "Upgrades, refunds and multi-year deals change the numbers but not the idea. Revenue follows the service. Cash follows the invoice. The deferred balance is the gap between the two."
    ]
  },
  {
    slug: "month-end-checklist-template",
    title: "A month-end checklist for small finance teams",
    body: [
      "This is the checklist we give new customers on their first day. It is short on purpose. A checklist that tries to cover everything ends up covering nothing, because nobody reads to the end.",
      "Week before month end: reconcile the bank to date, chase missing receipts, and review open purchase orders. Last day of the month: run the final payout and bank sync, and freeze changes to the billing platform.",
      "First two days of the new month: reconcile every cash account, review unmatched items, and book accruals and prepayments. Day three: post revenue schedules and review the deferred revenue balance.",
      "Day four: run the variance review against budget and last month. Day five: controller review and sign-off. Copy the list, change it to fit your team, and keep the changes from month to month."
    ]
  },
  {
    slug: "why-spreadsheets-break-at-scale",
    title: "Why reconciliation spreadsheets break as you grow",
    body: [
      "Spreadsheets are a good place to start. They are flexible, everyone knows them, and they cost nothing. The trouble starts when the business grows and the spreadsheet grows with it.",
      "The first sign is speed. A file with fifty thousand rows and a few lookups takes minutes to recalculate. People start pasting values instead of formulas to make it faster, and the file stops showing its working.",
      "The second sign is trust. When three people edit the same file, nobody is sure which version is right. Someone overwrites a formula, and the error is found two months later by the auditor.",
      "None of this means spreadsheets are bad. It means they are a poor database. Keep them for analysis, and move the matching and the history into a system that was built to hold it."
    ]
  },
  {
    slug: "handling-refunds-and-disputes",
    title: "Handling refunds and disputes in your books",
    body: [
      "Refunds and disputes are small in number and large in confusion. They often settle in a different month from the original charge, and they rarely carry the invoice number you need to match them.",
      "For refunds, book the reversal against the original invoice when you can find it, and against a refunds clearing account when you cannot. Review the clearing account every month and clear it down to zero.",
      "Disputes need two entries. When the dispute opens, the processor holds the money, so book it to a disputes receivable account. When it closes, either release it back to cash or write it off as a loss.",
      "Keep a note of the reason for each dispute. A cluster of the same reason usually points to a problem in the product or the billing setup, and fixing it is worth more than any accounting entry."
    ]
  },
  {
    slug: "choosing-a-chart-of-accounts",
    title: "Choosing a chart of accounts for a software company",
    body: [
      "A chart of accounts is the list of buckets your money goes into. Get it right early and your reports almost write themselves. Get it wrong and every month starts with a reclass.",
      "Keep revenue split by type: subscriptions, services and usage. Keep cost of revenue separate from operating costs, because investors will ask for gross margin before anything else.",
      "Resist the urge to create an account for every vendor. Use departments or tags for that detail. A good chart for a company under fifty people fits on one page.",
      "Write down what goes into each account and share it with anyone who codes transactions. Most chart problems are not design problems; they are two people using the same account for different things."
    ]
  },
  {
    slug: "multi-currency-basics",
    title: "Multi-currency basics for finance teams",
    body: [
      "Selling in more than one currency adds a layer to every reconciliation. The charge is in one currency, the payout in another, and the books in a third.",
      "Pick one rate source and stick to it. Book each transaction at the rate on the day it happened, and book the difference at settlement as a realised gain or loss.",
      "At month end, revalue open balances in foreign currencies at the closing rate. The change is an unrealised gain or loss and it reverses next month.",
      "Most surprises come from fees charged in a different currency from the payout. Match them separately, and the totals will tie.",
      "Finally, write the method down. When your auditor asks how you chose the rates, a one-page note saves an afternoon of searching through old spreadsheets."
    ]
  },
  {
    slug: "preparing-for-your-first-audit",
    title: "Preparing for your first financial audit",
    body: [
      "Your first audit is mostly about evidence. The auditor wants to see that each number in your accounts is backed by something they can check, and that the process that produced it is controlled.",
      "Start three months before the audit with a list of the accounts that matter most: cash, revenue, deferred revenue and receivables. For each one, gather the reconciliation, the supporting reports and the approvals.",
      "Expect sample requests. The auditor will pick twenty invoices and ask for the contract, the invoice and the cash receipt for each. If you can pull these in minutes, the audit moves fast.",
      "Keep a single shared folder for the audit with one sub-folder per request. It sounds simple, and it saves days."
    ]
  },
  {
    slug: "accruals-without-the-guesswork",
    title: "Accruals without the guesswork",
    body: [
      "An accrual records a cost you have incurred but not yet been billed for. The classic example is the last week of a contractor's work, invoiced in the next month.",
      "Good accruals are based on evidence, not memory. Use purchase orders, contracts and last month's invoices to estimate the amount, and write down how you got there.",
      "Reverse every accrual on the first day of the next month. When the real invoice arrives, it books in full and the reversal cancels the estimate.",
      "Review the size of each accrual against the actual invoice. If your estimates are often far off, the method needs work, and the review will show you where.",
      "Keep a short list of recurring accruals, such as cloud hosting and contractors, with the evidence you use for each. A new team member can then book them without guessing."
    ]
  },
  {
    slug: "cash-flow-forecast-from-reconciled-data",
    title: "Building a cash flow forecast from reconciled data",
    body: [
      "A cash forecast is only as good as the starting balance. If last month's cash does not tie out, every week of the forecast inherits the error.",
      "Start from the reconciled closing balance. Add the receipts you expect from open invoices, using each customer's real payment habits rather than the due date on the invoice.",
      "Subtract payroll, rent and the bills already in your payables. Add a line for the things that are not in any system yet, such as a planned hire or a tax payment.",
      "Compare the forecast with what actually happened every week. After a quarter, you will know which lines you tend to get wrong, and the forecast will get better."
    ]
  },
  {
    slug: "what-auditors-ask-for",
    title: "What auditors ask for, and how to have it ready",
    body: [
      "After a few audits, the requests start to look familiar. Auditors ask for bank reconciliations, a revenue listing, a deferred revenue roll-forward, a list of journal entries over a threshold, and the approvals behind them.",
      "Prepare each of these monthly, not once a year. A reconciliation done in the month is easy to explain. One done eleven months later is a research project.",
      "Store the reports with the period they belong to, and lock them when the period closes. If a number changes after the close, record why and who approved it.",
      "The aim is not to impress the auditor. It is to make the audit boring, which is the best result a finance team can get."
    ]
  }
];

const DOCS_PAGES = [
  {
    slug: "getting-started",
    title: "Getting started",
    body: [
      "This guide takes you from a new workspace to your first reconciled payout. It takes about an hour, most of which is waiting for the first sync to finish.",
      "First, invite the people who will work on the close and give each one a role. Then connect your payment processor and your accounting ledger from the integrations screen. Choose a start date for the history; three months is a good default.",
      "When the first sync finishes, open the matching screen. You will see each payout with the share of charges Tallyloom matched. Review the unmatched items, fix any rules that need it, and mark the payout as reconciled. Read connect a ledger and matching rules next."
    ],
    links: ["/docs/connect-a-ledger", "/docs/matching-rules"]
  },
  {
    slug: "connect-a-ledger",
    title: "Connect a ledger",
    body: [
      "Tallyloom posts summary journals to your accounting ledger and reads your chart of accounts from it. You connect the ledger once per entity.",
      "Open integrations, pick your ledger, and sign in with an account that can create journal entries. Tallyloom asks you to map its accounts, such as processor fees and refunds clearing, to accounts in your chart. You can change the mapping later.",
      "Posting is off until you turn it on. Most teams leave it off for the first month and post by hand while they check the results. See roles and permissions for who can turn posting on."
    ],
    links: ["/docs/roles-and-permissions", "/docs/getting-started"]
  },
  {
    slug: "matching-rules",
    title: "Matching rules",
    body: [
      "Matching rules tell Tallyloom how to pair transactions that do not match on their own, for example when a customer pays from a different company name, or when a fee is netted from a payout.",
      "Each rule has conditions and an action. Conditions can look at the amount, the date, the description and the customer. The action can match, ignore, or send the item to a named person for review.",
      "Rules run in order from top to bottom, and the first rule that fits wins. Test a new rule on last month's data before you turn it on; the test shows how many items it would change. Read exports to get the results out."
    ],
    links: ["/docs/exports", "/docs/getting-started"]
  },
  {
    slug: "exports",
    title: "Exports",
    body: [
      "You can export any list in Tallyloom: matches, unmatched items, schedules, the audit trail and close reports. Exports keep the filters you set on the screen.",
      "Choose spreadsheet for analysis, CSV for loading into another system, or PDF for sharing. Large exports run in the background and you get an email with a download link when they are ready. Links last seven days.",
      "For scheduled exports to your own storage, use the API. Each export file starts with a header row, uses commas and UTF-8, and names the period and entity in the file name."
    ],
    links: ["/docs/api", "/docs/matching-rules"]
  },
  {
    slug: "roles-and-permissions",
    title: "Roles and permissions",
    body: [
      "Tallyloom has four roles. Viewers can see everything but change nothing. Preparers can match, edit and comment. Reviewers can approve. Admins can also manage integrations, billing and people.",
      "Roles apply per entity. A person can be a reviewer for one entity and a viewer for another, which suits groups where each country has its own finance lead.",
      "Posting journals to your ledger needs both a preparer and a reviewer, and they must be different people. This keeps a second pair of eyes on every entry that reaches your books.",
      "Admins can see the full audit trail of permission changes. If someone leaves, remove them from the people screen; their history stays in the audit trail."
    ],
    links: ["/docs/getting-started", "/docs/connect-a-ledger"]
  },
  {
    slug: "api",
    title: "API",
    body: [
      "The Tallyloom API lets you read reconciled data and push your own transactions. It is a JSON API over HTTPS with token authentication.",
      "Create a token from the developer screen and give it the smallest scope that works. Tokens can read, write or both, and you can limit each one to a single entity.",
      "Requests are rate limited per token. Every response includes the remaining allowance in a header, and a request over the limit gets a clear error with the time to wait. Webhooks tell you when a payout is reconciled or a close is signed off."
    ],
    links: ["/docs/exports", "/docs/roles-and-permissions"]
  }
];

const STATIC_PAGES = {
  "/": {
    title: "Tallyloom | Revenue reconciliation for SaaS finance teams",
    h1: "Close the books on recurring revenue, not on spreadsheets",
    description:
      "Tallyloom matches payouts, invoices and ledger entries for SaaS finance teams, so month-end close takes days instead of weeks.",
    body: [
      "Tallyloom is revenue reconciliation software for finance teams at subscription software companies. It connects to your payment processor, billing platform, bank and accounting ledger, matches every payout to the invoices it settles, and leaves your team with a short list of real exceptions.",
      "Teams use Tallyloom to close the month faster, keep deferred revenue tied to real contracts, and give auditors a clean trail for every entry. It is built for companies with a small finance team and a large number of transactions.",
      "Start with the feature tour, see what it connects to on the integrations page, or read how other finance teams use it on the customers page. Plans are on the pricing page, and every plan starts with a free trial on your own data.",
      "How it works: connect your processor, billing platform, bank and ledger. Tallyloom syncs them every hour and matches each payout to the invoices it settles. Your team reviews the short list of exceptions, approves the summary journals, and signs off the close.",
      "Who it is for: finance teams of two to twenty people at subscription software companies, usually with thousands of transactions a month and one or more entities. If your close depends on one person and one large spreadsheet, Tallyloom was built for you."
    ],
    links: ["/features", "/integrations", "/customers", "/pricing"],
    jsonLd: true
  },
  "/pricing": {
    title: "Pricing | Tallyloom",
    h2: "Simple plans that grow with your transaction volume",
    description:
      "Tallyloom plans are priced by monthly transaction volume. Every plan includes matching, the close checklist and the audit trail.",
    body: [
      "Every plan includes automatic matching, the close checklist, revenue schedules, alerts and the full audit trail. Plans differ by the number of transactions you reconcile each month and the number of entities you manage.",
      "Annual billing saves two months compared with paying monthly, and nonprofit and early-stage discounts are available on request.",
      "Starter is for teams with one entity and up to five thousand transactions a month. Growth adds more entities, more volume and scheduled exports. Scale is for groups with many entities and custom security reviews.",
      "Every plan starts with a free trial on your own data. You can change plans at any time, and the change applies from the next billing date. Questions about which plan fits? Contact our team and we will look at your volumes with you.",
      "Can we pay by invoice? Yes, on annual Growth and Scale plans. Monthly plans are paid by card, and every invoice shows the volume it covers so your own team can reconcile it.",
      "What counts as a transaction? Each charge, refund, payout line or bank entry that Tallyloom matches counts once, however many times it is reviewed. Fees inside a payout are not counted separately.",
      "What happens if we go over our plan? Nothing stops working. We tell you when you reach eighty percent of your volume, and if you go over for two months in a row we suggest the plan that fits."
    ],
    links: ["/contact", "/security"]
  },
  "/features": {
    title: "Features | Tallyloom",
    h1: "Everything your finance team needs to close on time",
    description:
      "Tour Tallyloom: automatic matching, a close checklist, revenue schedules, an audit trail, alerts and board-ready reporting.",
    body: [
      "Tallyloom brings the month-end close into one place. Data comes in from the tools you already use, matching runs on its own, and your team spends its time on the items that need judgment.",
      "The product has six parts. Each one works on its own, and they share one set of data. Start with matching and the checklist, then add revenue schedules when your contracts get more complex.",
      "Each part is described on its own page below, with the questions finance teams ask us most about it."
    ],
    links: PRODUCT_PAGES.map((page) => page.path),
    linkLabels: PRODUCT_PAGES.map((page) => page.title),
    linkNotes: PRODUCT_PAGES.map((page) => page.description)
  },
  "/integrations": {
    title: "Integrations | Tallyloom",
    h1: "Integrations",
    description:
      "Tallyloom connects to payment processors, accounting ledgers, banks, billing platforms, CRMs, data warehouses and team chat.",
    body: [
      "Tallyloom connects to the tools that hold your revenue data. Each connection syncs every hour, keeps a full history, and is read-only unless you turn on a feature that needs to write.",
      "Pick a category below to see what each connection syncs, how setup works and what permissions it asks for. If a tool you use is not listed, the spreadsheet import and the API cover most cases while we build more connections.",
      "Every connection is set up by the customer, not by our staff. We never ask for your passwords; each tool signs you in on its own page and gives Tallyloom a token you can revoke at any time."
    ],
    links: INTEGRATION_PAGES.map((page) => page.path),
    linkLabels: INTEGRATION_PAGES.map((page) => `Connect ${page.name}`),
    linkNotes: INTEGRATION_PAGES.map((page) => page.description)
  },
  "/customers": {
    title: "Customers | Tallyloom",
    h1: "Finance teams that close faster with Tallyloom",
    description:
      "How finance teams at subscription software companies use Tallyloom to cut their close time and prepare for audits.",
    body: [
      "Our customers are finance teams of two to twenty people at subscription software companies. They have more transactions than people, and they want their evenings back at month end.",
      "Most of them started with payout matching. A controller at a design software company told us the first month took the same time as before, because the team checked every match by hand. By the third month, the close was two days shorter and the checks had stopped.",
      "One team of three handles four entities in two currencies. Before Tallyloom, their close took nine working days and two of them were spent on refunds alone. They now finish in five, and refunds take an afternoon.",
      "Others came to Tallyloom before their first audit. They wanted a clean trail from each invoice to the cash and the revenue it produced, and they wanted it without hiring. The audit trail and the revenue schedules gave them both.",
      "A third group moved to Tallyloom when a second entity or a new currency made the old spreadsheet impossible to keep. For them, the first win was simply seeing every entity on one screen.",
      "Talk to our team if you want to hear from a customer with a setup like yours. We will introduce you to someone who has been through the same change.",
      "The names on this page are customers who agreed to be listed. We never publish a customer's numbers, and the stories here use round figures that the customer checked before we wrote them down."
    ],
    links: ["/contact", "/features"],
    logos: ["northwind", "harbor-analytics", "quarry-labs", "lumen-hr", "pinecrest-apps", "fieldnote"]
  },
  "/security": {
    title: "Security | Tallyloom",
    h1: "Security at Tallyloom",
    description:
      "How Tallyloom protects your financial data: encryption, access controls, audits, backups and how to report a vulnerability.",
    body: [
      "Your financial data is the most sensitive data your company has, and we treat it that way. All data is encrypted in transit with TLS and at rest with keys that are rotated every year.",
      "Access to production systems is limited to a small group of engineers, needs a hardware security key, and is logged. Customer data is never used to test new features.",
      "Every change to the product is reviewed by a second engineer before it ships, and automated tests run on every change. Dependencies are scanned every day, and critical updates are applied within a week.",
      "We back up every database daily, keep backups for thirty days in a separate region, and test a full restore every quarter. Our security program is reviewed by an independent auditor each year, and the report is available under a non-disclosure agreement.",
      "Our hosting providers hold their own independent security certifications, and we review each provider's report every year. We publish the list of providers that handle customer data and tell customers before we add a new one.",
      "Found a security issue? Email our security team. We reply within two working days and keep you updated until the issue is fixed.",
      "Inside the product, admins can require single sign-on, set session lengths and limit access by role. Every sign-in and every permission change is recorded in the audit trail, so you can show your own auditors who had access and when."
    ],
    links: ["/contact", "/legal/privacy"]
  },
  "/about": {
    title: "About | Tallyloom",
    h1: "We build the tools we wished we had at month end",
    description:
      "Tallyloom was started by former finance and engineering leads who spent too many month ends inside spreadsheets.",
    body: [
      "Tallyloom started in a finance team, not a product meeting. The founders ran finance and engineering at a subscription software company and spent too many month ends matching payouts by hand.",
      "We are a small team of accountants and engineers. Every feature is designed by both, and every release is tested against the books of a real close before it ships.",
      "Our support team is staffed by the same people who build the product. When you write in, the person who answers can usually fix the cause, not only the symptom, and they will tell you when the fix ships.",
      "We are a remote company with people in six countries. We meet in person twice a year, and we close our own books with Tallyloom every month. If you want to join us, see the careers page.",
      "Since we started, we have shipped a release every week, and every release note is on the changelog. We publish what we are working on next, and customers vote on it from inside the product.",
      "We are funded by our customers and a small group of angel investors who have run finance teams themselves. That lets us build at the pace our customers need, and say no to features that would make the close harder rather than easier."
    ],
    links: ["/careers", "/contact"],
    image: "/images/team-offsite.jpg"
  },
  "/careers": {
    title: "Careers | Tallyloom",
    h1: "Work with us",
    description:
      "Open roles at Tallyloom across engineering, product and customer success. Remote, with two team weeks a year.",
    body: [
      "We hire people who care about getting the details right and who explain their work clearly. Most of our team has worked in finance or with finance teams before joining.",
      "We are remote and work in overlapping hours across Europe and the Americas. We write things down, keep meetings short, and meet in person twice a year.",
      "Open roles are listed below. If none fits but you think you would, write to us anyway with a short note about what you would do here.",
      "Senior backend engineer: you will work on the matching engine and the integrations that feed it. You have built systems that move money or keep financial records, and you care about correctness more than speed.",
      "Customer success lead: you will help new customers through their first close on Tallyloom. You have worked in a finance team, you can read a balance sheet, and you like teaching people a better way to work.",
      "How we hire: one call to get to know each other, one paid take-home task that takes about three hours, and one conversation with the people you would work with. We reply to every application within ten working days, whatever the answer.",
      "We pay the same salary band for a role wherever you live, publish the bands in every job post, and give everyone the same holiday allowance and a yearly budget for learning."
    ],
    links: ["/about", "/contact"]
  },
  "/contact": {
    title: "Contact | Tallyloom",
    h1: "Contact us",
    description: "Talk to the Tallyloom team about plans, a product demo, support or security.",
    body: [
      "Want to see Tallyloom on your own data? Book a call with our team and we will set up a trial workspace with you.",
      "Existing customers can reach support from inside the app, where we can see the workspace you mean. For security reports, write to our security team directly.",
      "Sales and demos: we will show you Tallyloom on a sample company first, then set up a trial on your own data if it looks like a fit. Calls take thirty minutes and there is no sales pitch at the end.",
      "Support hours: our team answers from eight in the morning to six in the evening on working days, across European and American time zones. Urgent issues during the close, such as a sync that stopped, are answered faster, including on the last and first days of the month.",
      "Press and partnerships: write to us with a short note about what you have in mind and when you need an answer. We reply to every message within three working days, even when the answer is no.",
      "Billing questions: write to our billing team with your workspace name. We can change the billing contact, add a purchase order number to your invoices, or move you to annual billing without any change to your data.",
      "Whichever way you write, a person reads it. We do not use a chatbot for support or sales."
    ],
    links: ["/pricing", "/security"]
  },
  "/changelog": {
    title: "Changelog | Tallyloom",
    h1: "Changelog",
    description: "What changed in Tallyloom each month: new features, improvements and fixes.",
    body: [
      "October: matching rules can now look at the customer email as well as the name. Exports of more than fifty thousand rows run in the background and arrive by email.",
      "September: revenue schedules support mid-term downgrades, and the close checklist can copy tasks from any earlier month, not only the last one.",
      "August: alerts can go to team chat. The audit trail export includes page numbers and the period on every page.",
      "July: matching now handles partial refunds that settle in a later payout, and links them to the original charge. The review list can be sorted by amount, age or customer.",
      "June: the API gained webhooks for reconciled payouts and signed-off periods. Tokens can be limited to a single entity, and every token shows when it was last used.",
      "May: close reports can include your own commentary on each page, and the PDF export keeps your company logo. Revenue schedules can start on a date other than the invoice date, for services that begin later.",
      "April: a new close checklist template for small teams, based on the one we use ourselves. Tasks can depend on other tasks, so nobody starts a review before the work behind it is done.",
      "March: the first version of revenue schedules, with monthly spreading for annual plans. Every entry in a schedule links back to the invoice that created it."
    ],
    links: ["/features", "/docs"]
  },
  "/blog": {
    title: "Blog | Tallyloom",
    h1: "The Tallyloom blog",
    description:
      "Guides to month-end close, revenue recognition and reconciliation for finance teams at software companies.",
    body: [
      "Practical guides for finance teams at software companies. Each post covers one problem from the month-end close and how to solve it, with or without our product."
    ],
    links: BLOG_POSTS.map((post) => `/blog/${post.slug}`),
    linkLabels: BLOG_POSTS.map((post) => post.title),
    linkNotes: BLOG_POSTS.map((post) => `${post.body[0].split(". ")[0]}.`)
  },
  "/docs": {
    title: "Docs | Tallyloom",
    h1: "Tallyloom documentation",
    description: "Set up Tallyloom, connect your tools, write matching rules and use the API.",
    body: [
      "Start with getting started if you are new. It takes you from an empty workspace to your first reconciled payout. The other guides cover one task each.",
      "Each guide lists what you need before you start, the steps in order, and how to check that it worked. If you manage more than one entity, the steps are the same for each; repeat them per entity, or ask our team to copy the setup for you.",
      "Looking for something that is not here? Search the docs from the box at the top of every page, or ask in the app. Questions we get more than twice become a new guide, usually within a month."
    ],
    links: DOCS_PAGES.map((page) => `/docs/${page.slug}`),
    linkLabels: DOCS_PAGES.map((page) => page.title),
    linkNotes: DOCS_PAGES.map((page) => `${page.body[0].split(". ")[0]}.`)
  },
  "/legal/privacy": {
    title: "Privacy policy | Tallyloom",
    h1: "Privacy policy",
    description: "How Tallyloom collects, uses and protects personal data, and the rights you have over it.",
    body: [
      "This policy explains what personal data Tallyloom collects, why we collect it, and what you can do about it. It covers our website and the Tallyloom product.",
      "We collect the details you give us when you sign up, such as your name and work email, and the data your company connects to the product. We use it to run the service, to support you and to keep the service secure. We do not sell personal data.",
      "Our website uses a privacy-friendly analytics tool that does not set cookies or track you across other sites. The product itself uses only the cookies it needs to keep you signed in.",
      "We keep account data for as long as your company has an account, and delete it within ninety days after the account closes. You can ask us for a copy of your data, or ask us to correct or delete it, by writing to our privacy team.",
      "We use a small number of service providers to run Tallyloom, such as hosting and email. Each one is bound by a data processing agreement, and the list is available on request.",
      "If you are in a region with its own privacy law, you may have extra rights, such as the right to object to some uses of your data. Write to us and we will answer within thirty days."
    ],
    links: ["/legal/terms", "/contact"]
  },
  "/legal/terms": {
    title: "Terms of service | Tallyloom",
    h1: "Terms of service",
    description: "The terms that apply when your company uses Tallyloom.",
    body: [
      "These terms apply when your company uses Tallyloom. By creating a workspace, you agree to them on behalf of your company.",
      "You own your data. We use it only to provide the service to you. You are responsible for the accounts of people you invite and for keeping their access up to date.",
      "We will keep the service available and secure, fix problems we find, and tell you about planned maintenance at least two days in advance. Our service levels for each plan are listed on the pricing page.",
      "Plans renew each month or year, depending on the plan you choose. You can cancel at any time, and the cancellation takes effect at the end of the current billing period. We do not refund partial periods unless the law requires it.",
      "We may update these terms. If a change affects you materially, we will tell you by email at least thirty days before it applies.",
      "Either side can end the agreement if the other breaches it and does not fix the breach within thirty days of notice. When the agreement ends, you can export your data for thirty days before we delete it.",
      "These terms are governed by the law of the country where Tallyloom is registered. If there is a dispute, we will first try to settle it by talking, and only then go to court."
    ],
    links: ["/legal/privacy", "/contact"]
  }
};

const FIXED_IMAGE = "/images/team-2026.png";

function pageModel(path) {
  if (STATIC_PAGES[path]) return { kind: "static", ...STATIC_PAGES[path] };
  const product = PRODUCT_PAGES.find((page) => page.path === path);
  if (product)
    return {
      kind: "product",
      title: `${product.title} | Tallyloom`,
      h1: product.h1,
      description: product.description,
      body: [...product.body, ...PRODUCT_COMMON],
      links: ["/features", "/pricing"]
    };
  const integration = INTEGRATION_PAGES.find((page) => page.path === path);
  if (integration)
    return {
      kind: "integration",
      title: "Integrations | Tallyloom",
      fixedTitle: `Connect ${integration.name} | Tallyloom`,
      h1: `Connect Tallyloom to ${integration.name}`,
      description: integration.description,
      body: integration.body,
      links: ["/integrations", "/docs/getting-started"]
    };
  const postIndex = BLOG_POSTS.findIndex((entry) => `/blog/${entry.slug}` === path);
  const post = BLOG_POSTS[postIndex];
  if (post)
    return {
      author: AUTHORS[postIndex % AUTHORS.length],
      published: `2026-${String(10 - Math.floor(postIndex / 2)).padStart(2, "0")}-${String(4 + postIndex).padStart(2, "0")}`,
      kind: "post",
      title: `${post.title} | Tallyloom`,
      h1: post.title,
      description: "",
      fixedDescription: `${post.body[0].split(". ")[0]}.`,
      body: [...post.body, ...BLOG_COMMON],
      links: ["/blog", "/features/matching"],
      article: post.title
    };
  const doc = DOCS_PAGES.find((entry) => `/docs/${entry.slug}` === path);
  if (doc)
    return {
      kind: "doc",
      title: `${doc.title} | Tallyloom Docs`,
      h1: doc.title,
      description: `${doc.body[0].split(". ")[0]}.`,
      body: [...doc.body, ...DOCS_COMMON],
      links: ["/docs", ...doc.links]
    };
  return null;
}

export const DEMO_SITE_PATHS = [
  "/",
  "/features",
  ...PRODUCT_PAGES.map((page) => page.path),
  "/integrations",
  ...INTEGRATION_PAGES.map((page) => page.path),
  "/pricing",
  "/customers",
  "/docs",
  ...DOCS_PAGES.map((page) => `/docs/${page.slug}`),
  "/blog",
  ...BLOG_POSTS.map((post) => `/blog/${post.slug}`),
  "/about",
  "/careers",
  "/contact",
  "/security",
  "/changelog",
  "/legal/privacy",
  "/legal/terms"
];

const LABELS = new Map([
  ...NAV.map(([href, label]) => [href, label]),
  ...FOOTER.map(([href, label]) => [href, label]),
  ...PRODUCT_PAGES.map((page) => [page.path, page.title]),
  ...INTEGRATION_PAGES.map((page) => [page.path, `Connect ${page.name}`]),
  ...BLOG_POSTS.map((post) => [`/blog/${post.slug}`, post.title]),
  ...DOCS_PAGES.map((page) => [`/docs/${page.slug}`, page.title])
]);

const anchor = (href, label = LABELS.get(href) || href) => `<a href="${href}">${escapeHtml(label)}</a>`;

const prerendered = (state, path) => state === "after" && !path.startsWith("/docs") && DEMO_SITE_PATHS.includes(path);

function headTags(state, path, model) {
  const fixed = state === "after";
  const title = fixed && model.fixedTitle ? model.fixedTitle : model.title;
  const description = model.description || (fixed ? model.fixedDescription || "" : "");
  const canonical = `${DEMO_SITE_ORIGIN}${fixed ? path : "/"}`;
  const tags = [
    `<title>${escapeHtml(title)}</title>`,
    description ? `<meta name="description" content="${escapeHtml(description)}" />` : "",
    `<link rel="canonical" href="${canonical}" />`,
    `<meta property="og:title" content="${escapeHtml(title)}" />`,
    description ? `<meta property="og:description" content="${escapeHtml(description)}" />` : "",
    `<meta property="og:type" content="${model.article ? "article" : "website"}" />`,
    `<meta property="og:url" content="${canonical}" />`,
    `<meta property="og:image" content="${DEMO_SITE_ORIGIN}/og/default.png" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
    `<meta name="twitter:image" content="${DEMO_SITE_ORIGIN}/og/default.png" />`,
    model.noindex && !fixed ? `<meta name="robots" content="noindex" />` : ""
  ];
  if (model.article)
    tags.push(
      `<script type="application/ld+json">${JSON.stringify({
        "@context": "https://schema.org",
        "@type": "BlogPosting",
        headline: model.article,
        datePublished: model.published,
        author: { "@type": "Person", name: model.author.name, url: `${DEMO_SITE_ORIGIN}/about` },
        publisher: { "@type": "Organization", name: DEMO_SITE_NAME, url: `${DEMO_SITE_ORIGIN}/` }
      })}</script>`
    );
  if (model.jsonLd)
    tags.push(
      `<script type="application/ld+json">${JSON.stringify({
        "@context": "https://schema.org",
        "@graph": [
          {
            "@type": "Organization",
            name: DEMO_SITE_NAME,
            url: `${DEMO_SITE_ORIGIN}/`,
            logo: `${DEMO_SITE_ORIGIN}/logo.png`
          },
          { "@type": "WebSite", name: DEMO_SITE_NAME, url: `${DEMO_SITE_ORIGIN}/` }
        ]
      })}</script>`
    );
  return tags.filter(Boolean).join("\n");
}

function bodyHtml(state, model) {
  const fixed = state === "after";
  const heading = model.h1
    ? `<h1>${escapeHtml(model.h1)}</h1>`
    : fixed
      ? `<h1>${escapeHtml(model.h2)}</h1>`
      : `<div class="hero-title"><h2>${escapeHtml(model.h2)}</h2></div>`;
  const paragraphs = model.body.map((text) => `<p>${escapeHtml(text)}</p>`).join("\n");
  const linkLabels = model.linkLabels || [];
  const linkNotes = model.linkNotes || [];
  const links = model.links?.length
    ? `<ul class="related">${model.links
        .map(
          (href, index) =>
            `<li>${anchor(href, linkLabels[index])}${linkNotes[index] ? ` <p>${escapeHtml(linkNotes[index])}</p>` : ""}</li>`
        )
        .join("")}</ul>`
    : "";
  const logos = model.logos
    ? `<ul class="logos">${model.logos
        .map(
          (name) =>
            `<li><img src="/images/logos/${name}.svg" width="120" height="40" alt="${escapeHtml(name.replace(/-/g, " "))} logo" /></li>`
        )
        .join("")}</ul>`
    : "";
  const image = model.image
    ? `<img src="${fixed ? FIXED_IMAGE : model.image}" width="960" height="540" alt="The Tallyloom team at a team week" />`
    : "";
  const byline = model.author
    ? `<div class="byline">By ${anchor("/about", model.author.name)}, ${escapeHtml(model.author.role)} · <time datetime="${model.published}">${model.published}</time></div>`
    : "";
  const content = `${heading}
${byline}
${image}
${paragraphs}
${logos}
${links}`;
  return `<header class="site-header">${anchor("/", DEMO_SITE_NAME)}<nav aria-label="Main">${NAV.map(([href, label]) => anchor(href, label)).join("")}</nav></header>
<main>
${model.article ? `<article>${content}</article>` : content}
</main>
<footer><nav aria-label="Company">${FOOTER.map(([href, label]) => anchor(href, label)).join("")}</nav><p>Tallyloom is a fictional company made up for an SEO Fix Kit sample report.</p></footer>`;
}

function notFoundBody() {
  return `<header class="site-header">${anchor("/", DEMO_SITE_NAME)}<nav aria-label="Main">${NAV.map(([href, label]) => anchor(href, label)).join("")}</nav></header>
<main><h1>Page not found</h1><p>Sorry, we could not find that page. It may have moved.</p>${anchor("/", "Go to the homepage")}</main>`;
}

export function renderedPage(state, path) {
  const model = pageModel(path);
  if (!model) {
    return `<!doctype html><html lang="en"><head><meta charset="UTF-8" /><meta name="viewport" content="width=device-width, initial-scale=1.0" />${SHELL_ASSETS}<title>Page not found | Tallyloom</title></head><body><div id="root">${notFoundBody()}</div></body></html>`;
  }
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
${SHELL_ASSETS}
${headTags(state, path, model)}
</head>
<body>
<div id="root">${bodyHtml(state, model)}</div>
</body>
</html>`;
}

const SECURITY_HEADERS = {
  "strict-transport-security": "max-age=31536000; includeSubDomains",
  "x-content-type-options": "nosniff",
  "x-frame-options": "DENY",
  "referrer-policy": "strict-origin-when-cross-origin",
  "content-security-policy": "default-src 'self'; frame-ancestors 'none'"
};

const response = (body, status, type, extra = {}) =>
  new Response(body, { status, headers: { "content-type": type, ...SECURITY_HEADERS, ...extra } });

const SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10"/></svg>';
const pngHeader = (width, height) =>
  Uint8Array.from([
    137,
    80,
    78,
    71,
    13,
    10,
    26,
    10,
    0,
    0,
    0,
    13,
    73,
    72,
    68,
    82,
    ...[width, height].flatMap((size) => [0, 0, size >> 8, size & 255])
  ]);
const IMAGE_SIZES = {
  [FIXED_IMAGE]: [960, 540],
  "/apple-touch-icon.png": [180, 180],
  "/og/default.png": [1200, 630],
  "/logo.png": [512, 512]
};

function sitemapXml() {
  const paths = DEMO_SITE_PATHS;
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${paths
  .map(
    (path, index) =>
      `<url><loc>${DEMO_SITE_ORIGIN}${path}</loc><lastmod>2026-${String(4 + (index % 6)).padStart(2, "0")}-${String(3 + ((index * 7) % 25)).padStart(2, "0")}</lastmod></url>`
  )
  .join("\n")}
</urlset>`;
}

/** @param {"before" | "after"} state */
export function demoSiteFetch(state) {
  return async (/** @type {string | URL | Request} */ input) => {
    const url = new URL(typeof input === "string" || input instanceof URL ? String(input) : input.url);
    if (url.origin !== DEMO_SITE_ORIGIN) return response("Not found", 404, "text/plain");
    const path = url.pathname;
    if (path === "/robots.txt")
      return response(`User-agent: *\nAllow: /\n\nSitemap: ${DEMO_SITE_ORIGIN}/sitemap.xml\n`, 200, "text/plain");
    if (path === "/sitemap.xml") return response(sitemapXml(), 200, "application/xml");
    if (path === "/.well-known/security.txt")
      return response("Contact: mailto:security@tallyloom.example\nExpires: 2027-10-01T00:00:00Z\n", 200, "text/plain");
    if (path.startsWith("/assets/") || path.startsWith("/stats/"))
      return response("export {};", 200, path.endsWith(".css") ? "text/css" : "text/javascript");
    if (path.endsWith(".svg")) return response(SVG, 200, "image/svg+xml");
    if (IMAGE_SIZES[path]) return response(pngHeader(...IMAGE_SIZES[path]), 200, "image/png");
    if (/\.[a-z0-9]+$/i.test(path)) return response("Not found", 404, "text/plain");
    if (state === "after") {
      if (path !== "/" && path.endsWith("/"))
        return response("", 301, "text/plain", { location: `${DEMO_SITE_ORIGIN}${path.replace(/\/+$/, "")}` });
      if (!pageModel(path)) return response(renderedPage(state, path), 404, "text/html; charset=utf-8");
      if (prerendered(state, path)) return response(renderedPage(state, path), 200, "text/html; charset=utf-8");
    }
    return response(SHELL, 200, "text/html; charset=utf-8");
  };
}
