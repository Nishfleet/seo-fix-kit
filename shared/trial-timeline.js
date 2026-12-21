export const TRIAL_REMINDER_DAYS_BEFORE = 2;

export const CANCEL_CLICKS = 2;

/** @param {number} days */
export function trialReminderDay(days) {
  return Math.max(1, Math.floor(Number(days) || 0) - TRIAL_REMINDER_DAYS_BEFORE);
}

/** @param {string} cadence */
function perPeriod(cadence) {
  const value = String(cadence || "").toLowerCase();
  if (value.includes("year")) return " a year";
  if (value.includes("month")) return " a month";
  return "";
}

/** @param {{ days: number, price?: string, cadence?: string, plan?: string }} options */
export function trialTimeline({ days, price = "", cadence = "", plan = "Pro" }) {
  const length = Math.floor(Number(days) || 0);
  if (length <= 0) return [];
  return [
    { when: "Today", what: `Full ${plan} access. Nothing is charged.` },
    { when: `Day ${trialReminderDay(length)}`, what: "We email you a reminder." },
    {
      when: `Day ${length}`,
      what: price
        ? `${price}${perPeriod(cadence)}, unless you cancel.`
        : `${plan} continues at the price shown at checkout, unless you cancel.`
    },
    { when: "Any time", what: `Cancel in ${CANCEL_CLICKS} clicks under Billing.` }
  ];
}
