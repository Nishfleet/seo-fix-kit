const EVERYDAY_WORDS = new Set(
  `a about ace action active ad ads advice agency air all app apps art auto baby bag bags bank bar bargain base bath
  beauty bed best big bike bikes blog blue body book books box brand build business buy cafe camera car care cars cash
  cat chat city clean clinic cloud club coach code coffee college cool craft cream credit daily data deal deals dental
  design dev diet digital direct doctor dog dogs drive easy eco energy eye fair family farm fashion fast file finance
  first fit fitness flight flights floor flower flowers food fresh fun game games garden gear gift gifts global gold
  golf good green group guide hair hand happy health help hire home homes hotel hotels house hub ideas insurance jobs
  kids kitchen lab land law legal life light link local love loans mail make map market marketing media medical mind
  mobile money moto music my net network new news now office one online open organic page paint park parts pay pet
  pets phone photo pixel plan play plus pro prime print quick ready real red rent repair review reviews ride run safe
  sale sales school search secure seo shoe shoes shop smart smile social soft solar solutions sound space sport sports
  star store studio style sun super supply swift tax taxi team tech the tile time tools top tour tours toy toys trade
  travel tree true trust tv up urban van video view vision wash watch water way web wedding well wine wood work world
  yoga you your zen`.split(/\s+/)
);

/** @param {{ name?: string, aliases?: string[] } | null | undefined} brand @returns {string} a warning when the brand
 * name is short or made only of everyday words, so answers that merely use the word would count as mentions */
export function brandNameRisk(brand) {
  const name = String(brand?.name || "").trim();
  if (!name) return "";
  const words = name
    .toLowerCase()
    .split(/[\s._-]+/)
    .filter(Boolean);
  const letters = name.replace(/[^\p{L}\p{N}]/gu, "").length;
  const short = words.length === 1 && letters <= 3;
  const everyday = words.every((word) => EVERYDAY_WORDS.has(word));
  if (!short && !everyday) return "";
  const aliases = (brand?.aliases || []).filter((alias) => String(alias).trim());
  const why = everyday
    ? `"${name}" is also an everyday word, so an answer that only uses the word can count as a mention.`
    : `"${name}" is short enough to stand for other things too, so an answer about something else can count as a mention.`;
  return aliases.length
    ? `${why} Your other names help, but a brand name that only you use counts most reliably.`
    : `${why} Use your full brand name, and add the other names people call you.`;
}
