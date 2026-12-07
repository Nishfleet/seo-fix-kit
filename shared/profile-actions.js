export const LINK_ATTRIBUTES = Object.freeze({
  whatsapp: "attributes/url_whatsapp",
  sms: "attributes/url_text_messaging",
  menu: "attributes/url_menu",
  appointment: "attributes/url_appointment",
  reservations: "attributes/url_reservations",
  order: "attributes/url_order_ahead"
});
export const EDITABLE_LINKS = Object.freeze({ whatsapp: "WhatsApp", sms: "Text message", menu: "Menu" });
export const PLACE_ACTION_TYPES = Object.freeze({
  APPOINTMENT: "Book an appointment",
  ONLINE_APPOINTMENT: "Book an online appointment",
  DINING_RESERVATION: "Reserve a table",
  FOOD_ORDERING: "Order food",
  FOOD_DELIVERY: "Order delivery",
  FOOD_TAKEOUT: "Order takeout",
  SHOP_ONLINE: "Shop online"
});
const BOOK_TYPES = ["APPOINTMENT", "ONLINE_APPOINTMENT", "DINING_RESERVATION"];
const ORDER_TYPES = ["FOOD_ORDERING", "FOOD_DELIVERY", "FOOD_TAKEOUT"];
const FOOD =
  /restaurant|caf[eé]|coffee|pizz|bakery|bistro|diner|takeaway|take ?out|deli\b|sushi|burger|grill|kebab|noodle|ramen|taco|brasserie|steak ?house|food|bar\b|pub\b|brewpub/i;
const BOOKED =
  /salon|spa\b|barber|beauty|nail|hair|massage|dentist|dental|doctor|clinic|physio|chiropract|optometr|optician|veterinar|vet\b|therap|counsel|psycholog|tattoo|gym|fitness|yoga|pilates|personal trainer|lash|brow|wax|tanning|aesthetic|dermatolog|orthodont|podiatr|acupunct|osteopath|hotel|lodging|bed & breakfast|inn\b|escape room|driving school|tutor|photograph|car wash|auto repair|mechanic|groom/i;

export function linkAttributeValues(attributes = []) {
  const out = {};
  for (const [key, name] of Object.entries(LINK_ATTRIBUTES)) {
    const row = (attributes || []).find((item) => item?.name === name);
    const uri = String(row?.uriValues?.[0]?.uri || "").trim();
    if (uri) out[key] = uri.slice(0, 500);
  }
  return out;
}

export function cleanPlaceActions(rows = []) {
  return (Array.isArray(rows) ? rows : [])
    .filter((row) => Object.hasOwn(PLACE_ACTION_TYPES, row?.placeActionType) && row?.uri)
    .map((row) => ({
      name: String(row.name || ""),
      type: String(row.placeActionType),
      uri: String(row.uri).slice(0, 500),
      preferred: Boolean(row.isPreferred),
      fromGoogle: row.providerType === "AGGREGATOR_3P",
      editable: row.isEditable !== false
    }))
    .slice(0, 50);
}

export function actionNeeds(categories = {}) {
  const names = [categories?.primaryCategory, ...(categories?.additionalCategories || [])]
    .map((row) => `${row?.displayName || ""} ${String(row?.name || "").replace(/^categories\/gcid:/, "")}`)
    .join(" ")
    .replace(/_/g, " ");
  const food = FOOD.test(names);
  return {
    book: BOOKED.test(names) || (food && /restaurant|bistro|brasserie|steak ?house/i.test(names)),
    order: food,
    menu: food
  };
}

export function profileActions(listing) {
  if (!listing || !listing.links) return null;
  const links = listing.links;
  const placeActions = Array.isArray(listing.placeActions) ? listing.placeActions : null;
  const ofTypes = (types) => (placeActions || []).filter((row) => types.includes(row.type));
  const chosen = (types) => {
    const rows = ofTypes(types);
    return rows.find((row) => row.preferred) || rows.find((row) => !row.fromGoogle) || rows[0] || null;
  };
  return {
    message: { whatsapp: links.whatsapp || "", sms: links.sms || "" },
    menu: links.menu || "",
    book:
      chosen(BOOK_TYPES) ||
      (links.appointment || links.reservations
        ? { uri: links.appointment || links.reservations, fromGoogle: false }
        : null),
    order: chosen(ORDER_TYPES) || (links.order ? { uri: links.order, fromGoogle: false } : null),
    placeActions,
    needs: actionNeeds(listing.categories)
  };
}

const badMessageLink = ({ whatsapp, sms }) => {
  if (whatsapp && !/^https:\/\/(?:wa\.me|api\.whatsapp\.com|whatsapp\.com)\//i.test(whatsapp)) return whatsapp;
  if (sms && !/^sms:\+?[\d\s()-]{6,20}$/i.test(sms)) return sms;
  return "";
};

export function profileActionChecks(actions) {
  if (!actions) return [];
  const { message, needs } = actions;
  const chat = message.whatsapp || message.sms;
  const checks = [
    {
      key: "message",
      label: "Message button",
      ok: Boolean(chat) && !badMessageLink(message),
      detail: chat
        ? `${[message.whatsapp && "WhatsApp", message.sms && "text"].filter(Boolean).join(" and ")} link set${badMessageLink(message) ? ", but it won't open a chat" : ""}.`
        : "No WhatsApp or text link, so Maps shows no Message button."
    }
  ];
  if (needs.book || needs.order) {
    const missing = [needs.book && !actions.book && "Book", needs.order && !actions.order && "Order"].filter(Boolean);
    const google = [actions.book, actions.order].some((row) => row?.fromGoogle && row?.preferred);
    checks.push({
      key: "actions",
      label: "Book and order buttons",
      ok: actions.placeActions === null && !missing.length ? null : !missing.length && !google,
      detail: missing.length
        ? `No ${missing.join(" or ")} link of your own.`
        : google
          ? "Google picked a third-party site for your button."
          : "Your own links are set."
    });
  }
  return checks;
}

export function profileActionFindings(actions, { siteHost = "", title = "Your listing" } = {}) {
  if (!actions) return [];
  const findings = [];
  const source = "https://support.google.com/business/answer/15013580";
  const { message, needs } = actions;
  if (!message.whatsapp && !message.sms) {
    findings.push({
      type: "issue",
      severity: "warning",
      title: "Your Business Profile has no Message button",
      why: "Since November 2026 Google Maps shows a Message button next to Call when a profile has a WhatsApp or text link. Without one, customers who'd rather text can't reach you from Maps.",
      evidence: `${title} has no WhatsApp or text message link.`,
      fix: "Add a WhatsApp link (https://wa.me/ followed by your number in international format) or a text link (sms: followed by your number) in the Business Profile editor, under Message and menu links. Only add a number someone answers.",
      acceptance: "The listing shows a Message button on Google Maps.",
      source,
      workType: "listing",
      effort: "5 min"
    });
  } else if (badMessageLink(message)) {
    findings.push({
      type: "issue",
      severity: "warning",
      title: "Your Business Profile's message link won't open a chat",
      why: "Google expects a WhatsApp link to be a wa.me address and a text link to be sms: plus a phone number. Anything else sends customers who tap Message to the wrong place or nowhere.",
      evidence: `${title}: ${badMessageLink(message)}`,
      fix: "Set the WhatsApp link to https://wa.me/ and your number with the country code, or the text link to sms: and your number.",
      acceptance: "Tapping Message on Maps opens a chat with you.",
      source,
      workType: "listing",
      effort: "5 min"
    });
  }
  const missing = [
    needs.book && !actions.book && ["Book", "an appointment or reservation page"],
    needs.order && !actions.order && ["Order", "your online ordering page"]
  ].filter(Boolean);
  if (missing.length) {
    findings.push({
      type: "issue",
      severity: "warning",
      title: `Your Business Profile has no ${missing.map(([label]) => label).join(" or ")} link of your own`,
      why: "For your kind of business Google shows Book and Order buttons on the profile. With no link of your own the button is missing, or Google fills it with a third-party site that may charge you a fee per booking or order.",
      evidence: `${title} has no ${missing.map(([, page]) => page).join(" or ")} set.`,
      fix: `Add ${missing.map(([, page]) => page).join(" and ")} as a ${missing.map(([label]) => label).join(" and ")} link in the Business Profile editor, and mark it preferred.`,
      acceptance: `The ${missing.map(([label]) => label).join(" and ")} button on Maps opens your own page.`,
      source: "https://support.google.com/business/answer/7475773",
      workType: "listing",
      effort: "10 min"
    });
  }
  const google = [actions.book, actions.order].filter((row) => row?.fromGoogle && row?.preferred);
  if (google.length) {
    findings.push({
      type: "issue",
      severity: "warning",
      title: "Google points your Book or Order button at a third-party site",
      why: "Google adds booking and ordering links from partner sites on its own, and the one it prefers is what customers tap first. Those sites can charge per booking or order, and the customer may never reach your own site.",
      evidence: google.map((row) => `${PLACE_ACTION_TYPES[row.type] || "Button"}: ${row.uri}`).join("; "),
      fix: "Add your own booking or ordering link in the Business Profile editor and mark it preferred, so Maps uses it first.",
      acceptance: "The preferred Book and Order links are your own.",
      source: "https://support.google.com/business/answer/7475773",
      workType: "listing",
      effort: "10 min"
    });
  }
  if (needs.menu && !actions.menu) {
    findings.push({
      type: "issue",
      severity: "notice",
      title: "Your Business Profile has no menu link",
      why: "Restaurants and cafes get a Menu link on the profile, and customers check it before they visit or order.",
      evidence: `${title} has no menu link.`,
      fix: `Add your menu page${siteHost ? ` on ${siteHost}` : ""} as the menu link in the Business Profile editor.`,
      acceptance: "The profile shows a Menu link that opens your current menu.",
      source,
      workType: "listing",
      effort: "5 min"
    });
  }
  return findings;
}
