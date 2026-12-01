export const EARLY_BIRD = {
  price: 99,
  regularPrice: 299,
  days: 30
};

const DAY_MS = 86_400_000;

/** @param {unknown} launchDate
 * @param {Date} [now]
 * @param {{ price: number, regularPrice: number, days: number }} [offer]
 * @returns {{ price: string, regularPrice: string, savePercent: number, endsLabel: string, endsAt: string } | null}
 */
export function earlyBirdOffer(launchDate, now = new Date(), offer = EARLY_BIRD) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(launchDate || ""))) return null;
  const launch = new Date(`${launchDate}T00:00:00Z`);
  if (Number.isNaN(launch.getTime()) || !(offer.regularPrice > offer.price)) return null;
  const ends = new Date(launch.getTime() + offer.days * DAY_MS);
  if (now < launch || !(now < ends)) return null;
  const lastDay = new Date(ends.getTime() - DAY_MS);
  return {
    price: `$${offer.price}`,
    regularPrice: `$${offer.regularPrice}`,
    savePercent: Math.round(((offer.regularPrice - offer.price) / offer.regularPrice) * 100),
    endsLabel: new Intl.DateTimeFormat("en-GB", {
      day: "numeric",
      month: "short",
      year: "numeric",
      timeZone: "UTC"
    }).format(lastDay),
    endsAt: ends.toISOString()
  };
}
