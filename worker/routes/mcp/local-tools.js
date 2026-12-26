import { localPath } from "./tool-kit.js";
import { READ_ONLY, READ_ONLY_WEB, auditId } from "./tool-kit.js";
import { applyReportGbpEdit, getReportGbpEdits, previewReportGbpEdit, undoReportGbpEdit } from "../gbp-edits.js";
import { createReportGbpPost } from "../gbp-posts.js";
import {
  draftReportReviewReplies,
  getReportReviewThemes,
  getReportReviewWatch,
  getReportReviews,
  postReportReviewReply,
  runReportReviewThemes
} from "../review-replies.js";
import { getGbpPerformance, getLocalGrid } from "../local-report.js";
import { getReportReviewRequests, sendReportReviewRequests } from "../review-requests.js";
import { getReportReviewSources, putReportReviewSource, replyReportSourceReview } from "../review-sources.js";
import { z } from "zod";

/** @param {import("./tool-kit.js").McpServer} server @param {{ call: import("./tool-kit.js").ToolCall }} forward */
export function registerLocalTools(server, { call }) {
  server.registerTool(
    "get_reviews",
    {
      title: "Reviews waiting for a reply, and ratings on other sites",
      annotations: { title: "Reviews waiting for a reply, and ratings on other sites", ...READ_ONLY_WEB },
      description:
        "Reads the unanswered Google reviews on the site's Business Profile (id, stars, reviewer, comment, date; replyState rejected with rejectedReason when Google turned down an earlier reply, and waiting: replies Google is still checking) and the review alert setting (watch: off, alerts, or auto_positive for alerts plus auto replies to 4 and 5 stars) with the auto replies sent so far, plus otherSites: the Facebook, Tripadvisor and Trustpilot pages added for the site with their rating, review count, reviews a month and latest low-star reviews. Use it before draft_review_replies. Returns connected, reviews, watch, otherSites and facebookPages (Pages the owner can add with set_review_source). Needs an API key, a connected Google account and a paid plan. Example: 'which reviews still need a reply?'.",
      inputSchema: z.object({ audit_id: auditId })
    },
    async ({ audit_id }) => {
      const reviews = await call(localPath(audit_id, "reviews"), getReportReviews, { method: "GET" });
      const google = JSON.parse(reviews.content[0].text);
      if (reviews.isError && !google.ok) return reviews;
      const watch = await call(localPath(audit_id, "review-watch"), getReportReviewWatch, { method: "GET" });
      const others = await call(localPath(audit_id, "review-sources"), getReportReviewSources, { method: "GET" });
      const merged = {
        ...google,
        watch: JSON.parse(watch.content[0].text),
        ...(others.isError
          ? {}
          : {
              otherSites: JSON.parse(others.content[0].text).sources || [],
              facebookPages: JSON.parse(others.content[0].text).facebookPages || []
            })
      };
      return { content: [{ type: "text", text: JSON.stringify(merged, null, 2) }], isError: false };
    }
  );

  server.registerTool(
    "get_review_topics",
    {
      title: "What reviewers praise and complain about, against map-pack rivals",
      annotations: { title: "What reviewers praise and complain about, against map-pack rivals", ...READ_ONLY_WEB },
      description:
        "Returns the last review-theme run for the site, or null: for each theme (staff, speed, price, quality, communication, reliability, expertise, cleanliness, booking, location) the share of your recent Google reviews that mention it, praise it or complain about it, an example quote, and the average praise and complaint share for up to 3 Google Maps rivals from the rank grid, plus findings for complaints that come up far more than at rivals. stale is true after 7 days; run_review_topics reads the reviews again. Needs an API key and a paid plan. Example: 'what do customers complain about compared with the competition?'.",
      inputSchema: z.object({ audit_id: auditId })
    },
    ({ audit_id }) => call(localPath(audit_id, "review-themes"), getReportReviewThemes, { method: "GET" })
  );

  server.registerTool(
    "run_review_topics",
    {
      title: "Read the reviews again and sort them into themes",
      annotations: {
        title: "Read the reviews again and sort them into themes",
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true
      },
      description:
        "Reads up to 150 of the site's latest Google reviews and up to 40 for each of the top 3 Maps rivals, sorts them into themes and returns the same result as get_review_topics. Uses part of the plan's monthly AI and data allowance, so call it only when the owner asks or the last run is stale. Needs an API key, a connected Business Profile and a paid plan.",
      inputSchema: z.object({ audit_id: auditId })
    },
    ({ audit_id }) => call(localPath(audit_id, "review-themes"), runReportReviewThemes, { method: "POST", body: {} })
  );

  server.registerTool(
    "draft_review_replies",
    {
      title: "Draft replies to Google reviews",
      annotations: {
        title: "Draft replies to Google reviews",
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true
      },
      description:
        "Writes a short, specific reply for each review from get_reviews, in the owner's voice, without posting anything. Send up to 10 reviews. Returns replies (id and text). Show them to the owner, and let them edit, before post_review_reply. Needs an API key and a paid plan. Example: 'draft replies to the new reviews'.",
      inputSchema: z.object({
        audit_id: auditId,
        reviews: z
          .array(
            z.object({
              id: z.string().max(200).describe("The review id from get_reviews"),
              stars: z.number().int().min(1).max(5).optional(),
              reviewer: z.string().max(120).optional(),
              comment: z.string().max(4000).optional()
            })
          )
          .min(1)
          .max(10)
          .describe("Reviews from get_reviews")
      })
    },
    ({ audit_id, reviews }) =>
      call(localPath(audit_id, "review-drafts"), draftReportReviewReplies, { method: "POST", body: { reviews } })
  );

  server.registerTool(
    "post_review_reply",
    {
      title: "Post a reply to a Google, Facebook or Trustpilot review",
      annotations: {
        title: "Post a reply to a Google, Facebook or Trustpilot review",
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true
      },
      description:
        "Posts the owner's reply under one review, publicly. Google replies replace any reply already there; Facebook replies post as the Page's comment on the recommendation; Trustpilot replies need the owner to have signed in with Trustpilot in the app. Tripadvisor takes replies only on its own site. Before calling, show the owner the exact text and get their explicit approval; then pass confirm: true. Returns ok. Needs an API key and a paid plan (Pro or Agency Workspace for Facebook and Trustpilot). Example: 'post the reply to Sam's review'.",
      inputSchema: z.object({
        audit_id: auditId,
        review_id: z.string().max(200).describe("The review id from get_reviews (or otherSites[].reviews[].id)"),
        source: z
          .enum(["google", "facebook", "trustpilot"])
          .optional()
          .describe("Where the review is; google if left out"),
        comment: z.string().min(1).max(4000).describe("The reply the owner approved"),
        confirm: z.literal(true).describe("true only after the owner approved this exact reply")
      })
    },
    ({ audit_id, review_id, source, comment }) =>
      source && source !== "google"
        ? call(localPath(audit_id, "review-sources/reply"), replyReportSourceReview, {
            method: "POST",
            body: { source, reviewId: review_id, comment }
          })
        : call(localPath(audit_id, `reviews/${encodeURIComponent(review_id)}/reply`), postReportReviewReply, {
            method: "PUT",
            body: { comment }
          })
  );

  server.registerTool(
    "schedule_gbp_post",
    {
      title: "Publish or schedule a Google Business Profile post",
      annotations: {
        title: "Publish or schedule a Google Business Profile post",
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true
      },
      description:
        "Publishes an update, offer or event post on the site's Business Profile now, or at publish_at (up to a year ahead). Offers and events need a title, start_at and end_at as local times (YYYY-MM-DDTHH:MM); offers can carry a coupon code, a redeem link and terms. repeat (weekly or monthly) posts it again on that cadence until repeat_until or until the queued copy is cancelled; offer and event dates move with each copy. Google rejects phone numbers in the text. Before calling, show the owner the post and get their approval; then pass confirm: true. Returns the post with its status. Needs an API key and a paid plan. Example: 'post our Saturday open day as an event'.",
      inputSchema: z.object({
        audit_id: auditId,
        summary: z.string().min(1).max(1500).describe("The post text"),
        type: z.enum(["STANDARD", "OFFER", "EVENT"]).optional().describe("Update (default), offer or event"),
        title: z.string().max(58).optional().describe("Offer or event title"),
        start_at: z.string().max(16).optional().describe("Offer or event start, YYYY-MM-DDTHH:MM local time"),
        end_at: z.string().max(16).optional().describe("Offer or event end, YYYY-MM-DDTHH:MM local time"),
        coupon_code: z.string().max(58).optional(),
        redeem_url: z.string().max(2048).optional(),
        terms: z.string().max(5000).optional(),
        action: z.enum(["LEARN_MORE", "BOOK", "ORDER", "SHOP", "SIGN_UP", "CALL"]).optional(),
        action_url: z.string().max(2048).optional().describe("https:// page the button opens"),
        image_url: z.string().max(2048).optional().describe("https:// photo for the post"),
        publish_at: z.string().max(40).optional().describe("ISO time to publish; leave out to publish now"),
        repeat: z.enum(["weekly", "monthly"]).optional().describe("Post it again every week or month"),
        repeat_until: z
          .string()
          .max(10)
          .optional()
          .describe("Last day of the repeats, YYYY-MM-DD; leave out to repeat until cancelled"),
        confirm: z.literal(true).describe("true only after the owner approved this post")
      })
    },
    ({
      audit_id,
      start_at,
      end_at,
      coupon_code,
      redeem_url,
      action_url,
      image_url,
      publish_at,
      repeat_until,
      ...rest
    }) =>
      call(localPath(audit_id, "gbp-posts"), createReportGbpPost, {
        method: "POST",
        body: {
          summary: rest.summary,
          type: rest.type,
          title: rest.title,
          terms: rest.terms,
          action: rest.action,
          startAt: start_at,
          endAt: end_at,
          couponCode: coupon_code,
          redeemUrl: redeem_url,
          actionUrl: action_url,
          imageUrl: image_url,
          publishAt: publish_at,
          repeat: rest.repeat,
          repeatUntil: repeat_until
        }
      })
  );

  server.registerTool(
    "get_review_requests",
    {
      title: "Review requests sent to customers",
      annotations: { title: "Review requests sent to customers", ...READ_ONLY },
      description:
        "Shows the review request setup and results for the site: destinations (the review sites a request can open: Google, and any linked Facebook, Trustpilot or Tripadvisor page), the email and text templates, the connected Gmail or Outlook mailbox and Twilio number, totals (sent, queued, reminded, clicked, failed, opted out) and the last 30 requests. Use it before send_review_requests, to check a channel is connected. Needs an API key and Pro or Agency Workspace. Example: 'how many customers clicked our review link?'.",
      inputSchema: z.object({ audit_id: auditId })
    },
    ({ audit_id }) => call(localPath(audit_id, "review-requests"), getReportReviewRequests, { method: "GET" })
  );

  server.registerTool(
    "send_review_requests",
    {
      title: "Ask customers for a review by email or text",
      annotations: {
        title: "Ask customers for a review by email or text",
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true
      },
      description:
        "Sends each customer a request to review the business on Google, or on a linked Facebook Page, Trustpilot or Tripadvisor listing (see get_review_requests destinations), by email from the owner's connected Gmail or Outlook or by text through the owner's own Twilio, with one optional reminder. People who opted out or were asked in the last 90 days are skipped; messages that gate reviews, offer rewards or ask for 5 stars are refused. Use it after a job or sale is finished. Before calling, tell the owner how many customers will get it and by which channel, and get their approval; then pass confirm: true. Returns queued counts and the new totals. Needs an API key and Pro or Agency Workspace. Example: 'text today's customers for a review'.",
      inputSchema: z.object({
        audit_id: auditId,
        channel: z.enum(["email", "sms"]).describe("email from the owner's mailbox, or sms through their Twilio"),
        destination: z
          .enum(["google", "facebook", "trustpilot", "tripadvisor"])
          .optional()
          .describe("Which review site the link opens; the first of get_review_requests destinations if left out"),
        customers: z
          .array(
            z.object({
              name: z.string().max(120).optional(),
              email: z.string().max(254).optional(),
              phone: z.string().max(40).optional().describe("Mobile number with country code, like +14155550100")
            })
          )
          .min(1)
          .max(500)
          .describe("Customers to ask, each with a name and an email or mobile number"),
        remind_days: z
          .union([z.literal(0), z.literal(3), z.literal(5), z.literal(7), z.literal(10)])
          .optional()
          .describe("Days before one reminder to anyone who didn't open the link; 0 for none"),
        confirm: z.literal(true).describe("true only after the owner approved sending")
      })
    },
    ({ audit_id, channel, destination, customers, remind_days }) =>
      call(localPath(audit_id, "review-requests"), sendReportReviewRequests, {
        method: "POST",
        body: {
          channel,
          customers,
          ...(destination ? { destination } : {}),
          ...(remind_days === undefined ? {} : { remindDays: remind_days })
        }
      })
  );

  server.registerTool(
    "set_review_source",
    {
      title: "Add a Facebook, Tripadvisor or Trustpilot review page",
      annotations: {
        title: "Add a Facebook, Tripadvisor or Trustpilot review page",
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true
      },
      description:
        "Adds a review page on another site so its rating and new low-star reviews are checked daily and alert like Google ones. Use it when the owner wants reviews from Tripadvisor (url: the listing address), Trustpilot (url: the Trustpilot page, or leave out for the site's domain) or Facebook (page_id, after the owner signed in with Facebook in the app). Returns the sources list. Needs an API key and Pro or Agency Workspace. Example: 'watch our Tripadvisor page too'.",
      inputSchema: z.object({
        audit_id: auditId,
        source: z.enum(["facebook", "tripadvisor", "trustpilot"]).describe("Which review site"),
        url: z.string().max(2048).optional().describe("The Tripadvisor listing or Trustpilot page address"),
        page_id: z.string().max(40).optional().describe("For Facebook: a Page id from get_reviews facebookPages")
      })
    },
    ({ audit_id, source, url, page_id }) =>
      call(localPath(audit_id, "review-sources"), putReportReviewSource, {
        method: "PUT",
        body: { source, ...(url ? { url } : {}), ...(page_id ? { pageId: page_id } : {}) }
      })
  );

  const gbpEdit = z.object({
    field: z
      .enum([
        "description",
        "websiteUri",
        "regularHours",
        "specialHours",
        "attributes",
        "primaryCategory",
        "additionalCategories",
        "services",
        "links",
        "bookingLink"
      ])
      .describe("The profile field to change"),
    value: z
      .unknown()
      .describe(
        'description: text up to 750 characters without links; websiteUri: full URL; regularHours: { MONDAY: { open: "09:00", close: "17:00" } or { closed: true }, one key per day }; specialHours: [{ date: YYYY-MM-DD, closed: true } or { date, open, close }]; attributes: { attributeName: true, false or null to clear }; primaryCategory: categories/gcid:plumber; additionalCategories: the full list of up to 9 categories/gcid:... names (replaces the current list; the primary stays); services: list of service names; links: { whatsapp: phone with country code, sms: phone, menu: URL } with "" to remove (WhatsApp or text adds the Maps Message button); bookingLink: { type: APPOINTMENT, ONLINE_APPOINTMENT, DINING_RESERVATION, FOOD_ORDERING, FOOD_DELIVERY, FOOD_TAKEOUT or SHOP_ONLINE, uri: https URL }, saved as the preferred link'
      )
  });

  server.registerTool(
    "get_gbp_edit_preview",
    {
      title: "Preview a Business Profile edit",
      annotations: {
        title: "Preview a Business Profile edit",
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true
      },
      description:
        "Reads the site's Business Profile locations and shows, for each, the current value of the field and what it would become, without changing anything. Leave locations out for every location on the site. Returns listings, the recent edit log (with undo ids and Google's status) and rows (location, title, before, after, changed). Use it before apply_gbp_edit, and show the rows to the owner. Needs an API key and a paid plan. Example: 'set our Christmas hours to closed'.",
      inputSchema: z.object({
        audit_id: auditId,
        edit: gbpEdit.describe("The field to change and its new value"),
        locations: z.array(z.string().max(200)).max(200).optional().describe("Location names from the listings")
      })
    },
    async ({ audit_id, edit, locations }) => {
      const state = await call(localPath(audit_id, "gbp-edits"), getReportGbpEdits, { method: "GET" });
      if (state.isError) return state;
      const preview = await call(localPath(audit_id, "gbp-edits/preview"), previewReportGbpEdit, {
        method: "POST",
        body: { edit, ...(locations ? { locations } : {}) }
      });
      if (preview.isError) return preview;
      const merged = { ...JSON.parse(state.content[0].text), ...JSON.parse(preview.content[0].text) };
      return { content: [{ type: "text", text: JSON.stringify(merged, null, 2) }], isError: false };
    }
  );

  server.registerTool(
    "apply_gbp_edit",
    {
      title: "Apply an approved Business Profile edit",
      annotations: {
        title: "Apply an approved Business Profile edit",
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: false,
        openWorldHint: true
      },
      description:
        "Sends the edit to Google for each location and logs the old value so undo_gbp_edit can put it back. Before calling, show the owner the get_gbp_edit_preview rows and get their explicit approval; pass each row's before text in expected_before (location name to before) so a location edited since is skipped with status changed, and confirm: true. Google may review the change before it shows. Returns results with an id per location. Needs an API key and a paid plan. Example: 'apply the new hours to all three locations'.",
      inputSchema: z.object({
        audit_id: auditId,
        edit: gbpEdit.describe("The field to change and its new value"),
        locations: z.array(z.string().max(200)).max(200).optional().describe("The locations the owner approved"),
        expected_before: z
          .record(z.string(), z.string())
          .optional()
          .describe("Location name to the before text seen in the preview"),
        confirm: z.literal(true).describe("true only after the owner approved this exact edit")
      })
    },
    ({ audit_id, edit, locations, expected_before }) =>
      call(localPath(audit_id, "gbp-edits/apply"), applyReportGbpEdit, {
        method: "POST",
        body: {
          edit,
          ...(locations ? { locations } : {}),
          ...(expected_before ? { expectedBefore: expected_before } : {})
        }
      })
  );

  server.registerTool(
    "undo_gbp_edit",
    {
      title: "Undo a Business Profile edit",
      annotations: {
        title: "Undo a Business Profile edit",
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: true
      },
      description:
        "Puts back the value saved before an applied Business Profile edit (a photo is deleted). Ask the owner first unless they asked for the undo. Returns undone. Needs an API key and a paid plan. Example: 'undo the description change'.",
      inputSchema: z.object({
        audit_id: auditId,
        edit_id: z.string().max(64).describe("The id from apply_gbp_edit or the edit log")
      })
    },
    ({ audit_id, edit_id }) =>
      call(localPath(audit_id, `gbp-edits/${encodeURIComponent(edit_id)}/undo`), undoReportGbpEdit, {
        method: "POST",
        body: {}
      })
  );

  server.registerTool(
    "get_local_grid",
    {
      title: "Google Maps rank grid and Business Profile performance",
      annotations: { title: "Google Maps rank grid and Business Profile performance", ...READ_ONLY },
      description:
        "From the audit: the Google Maps rank grid (per keyword, the rank at each point around the business, its summary and top rivals), share of local voice, the change since the last run, review velocity against rivals, and Business Profile performance (calls, direction requests, website clicks and views for 28 days against the 28 before, plus search terms). Returns grid, shareOfVoice, compare, reviewTrend and performance. Needs an API key and a paid plan. Example: 'where do we rank on the map?'.",
      inputSchema: z.object({ audit_id: auditId })
    },
    async ({ audit_id }) => {
      const grid = await call(localPath(audit_id, "local-grid"), getLocalGrid, { method: "GET" });
      if (grid.isError) return grid;
      const performance = await call(localPath(audit_id, "gbp-performance"), getGbpPerformance, { method: "GET" });
      const merged = {
        ...JSON.parse(grid.content[0].text),
        performance: JSON.parse(performance.content[0].text).performance || null
      };
      return { content: [{ type: "text", text: JSON.stringify(merged, null, 2) }], isError: false };
    }
  );
}
