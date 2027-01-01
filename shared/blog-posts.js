export const BLOG_POSTS = [
  {
    slug: "business-profile-december-2026-changes",
    date: "2026-12-20",
    title: "Three Google Business Profile changes from December to check today",
    searchTitle: "Google Business Profile: 3 December changes",
    description:
      "You can now switch off third-party booking partners, add a Messenger chat, and get your own logo beside the Order online link. What each needs from you.",
    sections: [
      {
        heading: "Switch off booking partners you don't want",
        paragraphs: [
          "Google adds Book and Order buttons from partner sites on its own, and those partners can charge a fee for every booking or order. Until now the only defence was adding your own link and marking it preferred.",
          "Owners can now turn each partner off. In your profile dashboard, open Bookings, then Manage preferences, and switch off any provider you don't use. Then check that your own booking or ordering link is set and marked preferred, so the button still works."
        ]
      },
      {
        heading: "Add a chat customers already use",
        paragraphs: [
          "Google Maps shows a Message button next to Call when your profile has a chat link. WhatsApp and text links have worked since November, and Facebook Messenger is now offered too in some regions. Google has also been adding m.me Messenger links to some profiles by itself.",
          "Open Edit profile, then Contact, and check which chat links are set. Keep only the ones someone answers: an unanswered chat costs you more than no button at all."
        ]
      },
      {
        heading: "Get your logo beside Order online",
        paragraphs: [
          "Google now shows a restaurant's own logo next to its Order online link instead of a grey globe, but only when two things hold. The link must be on the same domain as the website on your profile, and the site needs a square favicon.",
          "If your ordering runs on a third-party domain, give it a page on your own site that it can live on, and check that your favicon is square and at least 48 by 48 pixels. Google also needs that size to show your icon in search results."
        ]
      },
      {
        heading: "Checking all three at once",
        paragraphs: [
          "SEO Fix Kit reads your Business Profile's buttons and links when you connect it, and the site audit measures your favicon. It flags a partner link Google prefers over yours, a missing chat, and an Order link that won't get your logo, with the exact step to fix each."
        ]
      }
    ]
  },
  {
    slug: "can-ai-crawlers-read-your-site",
    date: "2026-12-04",
    title: "Can AI crawlers read your site? A five-minute check",
    description:
      "Most AI crawlers don't run JavaScript. Here is how to check what ChatGPT, Claude and Perplexity actually receive from your pages, and what to fix first.",
    sections: [
      {
        heading: "Why this matters",
        paragraphs: [
          "Google renders JavaScript before it indexes a page. Most AI crawlers, including the ones behind ChatGPT search, Claude and Perplexity, fetch the raw HTML and stop there. If your text, prices or product details only appear after scripts run, those crawlers see an empty shell.",
          "Pages they can't read can't be quoted in AI answers, however good they look in a browser."
        ]
      },
      {
        heading: "Check 1: is your text in the raw HTML?",
        paragraphs: [
          "Open the page, view the source (not the inspector), and search for a sentence from the middle of the page. If it isn't there, the text is added by JavaScript.",
          "The fix is server-side rendering or static generation for content pages. Most frameworks support it: Next.js, Nuxt, Astro, SvelteKit and Remix all render HTML on the server by default."
        ]
      },
      {
        heading: "Check 2: does robots.txt let them in?",
        paragraphs: [
          "Look at yoursite.com/robots.txt for GPTBot, OAI-SearchBot, ClaudeBot, Claude-SearchBot and PerplexityBot. A Disallow: / under any of them keeps that assistant out.",
          "Blocking training crawlers while allowing search crawlers is a reasonable choice. Blocking the search crawlers means you won't be cited."
        ]
      },
      {
        heading: "Check 3: does your firewall turn them away?",
        paragraphs: [
          "Bot protection on your CDN can refuse AI crawlers even when robots.txt allows them. Cloudflare, for example, has a setting that blocks AI bots on every plan. Check your security settings, or request a page with an AI crawler's user agent and see whether you get a 403.",
          "SEO Fix Kit runs all three checks on every audit, along with whether your pages state their facts plainly enough to be quoted."
        ]
      }
    ]
  },
  {
    slug: "soft-404-errors",
    date: "2026-12-04",
    title: "Soft 404s: why missing pages should say so",
    description:
      "When a page that doesn't exist returns 200 OK, search engines waste crawls on it and may drop your real pages. How to spot a soft 404 and fix it.",
    sections: [
      {
        heading: "What a soft 404 is",
        paragraphs: [
          "A soft 404 is a page that tells visitors it doesn't exist but tells search engines it does, by returning HTTP 200 instead of 404. Single-page apps are the usual cause: the host serves index.html for every path, and the app shows a not-found screen.",
          "Google detects many of these and reports them in Search Console, but every made-up URL still costs a crawl, and pages that look thin can be wrongly treated as soft 404s too."
        ]
      },
      {
        heading: "How to check",
        paragraphs: [
          "Request a path that can't exist, like /this-page-does-not-exist-12345, and look at the status code in your browser's network panel or with curl -I. Anything other than 404 or 410 is a problem.",
          "A redirect to the homepage is also treated as a soft 404. Redirect only when there's a true replacement page."
        ]
      },
      {
        heading: "How to fix it",
        paragraphs: [
          "Configure the host to return status 404 with your not-found page. On Cloudflare Pages and Workers static assets, set not_found_handling to 404-page. On Netlify, add a 404.html. On Vercel, add a not-found page in the app router.",
          "Keep the 404 page useful: your normal menu and links to your main sections keep visitors on the site."
        ]
      }
    ]
  },
  {
    slug: "robots-txt-mistakes",
    date: "2026-12-04",
    title: "Five robots.txt mistakes that quietly hurt rankings",
    description:
      "Blocked CSS, rules before User-agent, typos Google ignores and more: the robots.txt mistakes we see most in audits, and the one-line fix for each.",
    sections: [
      {
        heading: "1. Blocking CSS or JavaScript",
        paragraphs: [
          "Google renders pages like a browser. A Disallow: /assets/ or Disallow: /*.js$ stops it loading your scripts and styles, so it may see a broken page. Allow the files your pages need to render."
        ]
      },
      {
        heading: "2. Rules before any User-agent line",
        paragraphs: [
          "Every group of rules must start with User-agent. A Disallow line above the first User-agent belongs to no group and is ignored."
        ]
      },
      {
        heading: "3. Typos in field names",
        paragraphs: [
          "User-agnet, Dissallow and similar typos are skipped without warning. Copy field names from Google's documentation."
        ]
      },
      {
        heading: "4. Using robots.txt to remove pages from search",
        paragraphs: [
          "A blocked page can still be indexed from links, with no snippet. To keep a page out of search, allow crawling and add a noindex robots meta tag instead."
        ]
      },
      {
        heading: "5. Forgetting the sitemap line",
        paragraphs: [
          "Add Sitemap: https://yoursite.com/sitemap.xml so every crawler finds your sitemap, not just the ones you've submitted it to by hand.",
          "SEO Fix Kit checks all five on every audit and writes the corrected robots.txt for you."
        ]
      }
    ]
  }
];
