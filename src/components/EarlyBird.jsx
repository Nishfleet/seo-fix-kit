export function EarlyBird({ offer }) {
  if (!offer) return null;
  return (
    <p className="early-bird">
      <span className="early-bird-badge">Early bird: save {offer.savePercent}%</span> Regular price{" "}
      <s>{offer.regularPrice}</s>. Offer ends {offer.endsLabel}.
    </p>
  );
}
