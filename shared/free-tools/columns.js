/** @typedef {{ label: string, names: RegExp[], ok: (value: string) => unknown, content?: boolean, loose?: boolean, optional?: boolean, blank?: boolean }} Role */
/** @typedef {{ roles: Role[], simple: (cells: string[], line: string) => unknown, compose: (picked: string[], notes: any[]) => string, prose?: boolean, skip?: (header: string[], cells: string[]) => unknown, skipped?: string }} Spec */
/** @typedef {{ sig: string, heading: boolean, picks: number[] }} Choice */
/** @typedef {Choice & { first: string, names: string[], samples: string[], roles: { label: string, optional: boolean }[] }} Table */

const CSV_CELL = /( *(?:"(?:[^"]|"")*"|“[^“”]*”) *|[^,]*)(?:,|$)/g;
const LINK_LIST = /^(anchor( text)?|alt( text)?|link (type|position|path|origin)|follow|rel)$/i;

const WRAPPED_IN_QUOTES =
  /^(?:"((?:[^"]|"")*)["”]|“([^“”]*)["”]|['‘]((?:[^'‘’]|(?<=\p{L})['’](?=\p{L}))*)['’]|`([^`]*)`)$/u;
const ADDRESS = /^(?:\/|\*[./]|https?:|\S*@|[a-z\d.-]+\.[a-z]{2})\S*$/;

const BRACKETED = /^(\(([^()]|\([^()]*\))*\)|\[[^[\]]*\]|<[^<>]*>)$/;

/** @param {string} text */
export const unbracket = (text) => text.replace(BRACKETED, (all) => all.slice(1, -1));

/** @param {string} cell */
export const unquote = (cell) => {
  const text = cell
    .trim()
    .replace(WRAPPED_IN_QUOTES, (_, straight, curly, single, tick) =>
      (straight?.replace(/""/g, '"') ?? curly ?? single ?? tick).trim()
    );
  const inner = unbracket(text);
  return ADDRESS.test(inner) ? inner : text;
};

/** @param {string} cell */
export const readCell = (cell) => unquote(unbracket(unquote(cell)));

/** @param {string} text */
export const clip = (text) => text.replace(/^(.{29})..+(.{30})$/u, "$1…$2");

/** @param {string[]} names @returns {string} */
export const listed = (names) =>
  names.length > 4 ? `${listed(names.slice(0, 3))} and ${names.length - 3} more` : names.map(clip).join(", ");

/** @param {number} count @param {string} word */
export const plural = (count, word) => `${count} ${word}${count === 1 ? "" : "s"}`;

/** @param {string} line */
export const csvCells = (line) => {
  const cells = [...line.matchAll(CSV_CELL)].map((match) => readCell(match[1]));
  if (cells.length > 1 && !line.endsWith(",")) cells.pop();
  return cells;
};

/** @param {string[]} lines @param {boolean | undefined} prose */
function split(lines, prose) {
  if (lines.length < 2) return null;
  const table = lines.every((line) => /^\s*\|.*\|\s*$/.test(line))
    ? lines.map((line) => line.trim().slice(1, -1).split("|").map(readCell))
    : lines.every((line) => line.includes("\t"))
      ? lines.map((line) => line.split("\t").map(readCell))
      : lines.every((line) => line.includes("|"))
        ? lines.map((line) => line.split("|").map(readCell))
        : prose && !/,(?! |$)/.test(lines[0])
          ? null
          : lines.map((line) => csvCells(line.trim()));
  return table && table[0].length > 1 && table.every((cells) => cells.length > 1) ? table : null;
}

/** @param {string[]} cells */
const trimmed = (cells) => cells.join("\t").replace(/\t+$/, "").split("\t");

/** @param {Role[]} roles @param {string} name */
export const isColumnName = (roles, name) => roles.some(({ names }) => names.some((tier) => tier.test(name)));

/** @param {Role[]} roles @param {string[]} header @param {string[][]} body */
function suggest(roles, header, body) {
  const linking = header.some((name) => LINK_LIST.test(name));
  const free = header.map((name) => !(linking && /^source/i.test(name)));
  const values = header.map((_, i) => body.map((cells) => cells[i] ?? "").filter(Boolean));
  const picks = roles.map(() => -1);
  const unclear = roles.map(() => false);
  /** @param {number} role @param {number[]} hits */
  const take = (role, hits) => {
    if (hits.length !== 1) return;
    picks[role] = hits[0];
    free[hits[0]] = false;
  };
  roles.forEach(({ names, ok, optional }, role) => {
    for (const tier of names) {
      const hits = header.flatMap((name, i) =>
        free[i] && tier.test(name) && (!optional || values[i].some((value) => ok(value))) ? [i] : []
      );
      take(role, hits);
      if (hits.length) {
        unclear[role] = hits.length > 1;
        break;
      }
    }
  });
  roles.forEach(({ ok, content }, role) => {
    if (!content || picks[role] >= 0 || unclear[role]) return;
    if (roles.some((other, i) => i !== role && picks[i] < 0 && other.ok === ok)) return;
    take(
      role,
      header.flatMap((_, i) => (free[i] && values[i].length && values[i].every((value) => ok(value)) ? [i] : []))
    );
  });
  return picks;
}

/** @param {string[]} top @param {string[][]} rest @param {Role[]} roles */
function looksHeaded(top, rest, roles) {
  if (top.some((name) => isColumnName(roles, name))) return true;
  const holds = (/** @type {string[]} */ cells) =>
    cells.some((cell) => cell && roles.some(({ ok, content, loose }) => content && !loose && ok(cell)));
  return !holds(top) && rest.some(holds);
}

/** @param {string[]} lines @param {Spec} spec @param {Choice | undefined} choice @param {(cell: string) => string} bare */
export function readTable(lines, spec, choice, bare) {
  const raw = split(lines, spec.prose);
  if (!raw) return null;
  const table = raw.map((cells) => cells.map((cell) => bare(cell)));
  const [top, ...rest] = table;
  const { roles } = spec;
  if (!top.some((name) => isColumnName(roles, name)) && spec.simple(trimmed(top), lines[0].trim())) return null;
  const sig = JSON.stringify(top);
  const chosen = choice?.sig === sig ? choice : undefined;
  const heading = chosen ? chosen.heading : looksHeaded(top, rest, roles);
  const names = top.map((name, i) => (heading && name) || `Column ${i + 1}`);
  const picks = chosen ? chosen.picks : suggest(roles, heading ? top : names, heading ? rest : table);
  const body = heading ? rest : table;
  return {
    /** @type {Table} */
    table: {
      sig,
      heading,
      picks,
      names,
      first: listed(top.filter(Boolean)),
      samples: names.map((_, i) => clip(body.map((cells) => cells[i]).find(Boolean) ?? "")),
      roles: roles.map(({ label, optional }) => ({ label, optional: Boolean(optional) }))
    },
    header: heading ? top : [],
    body,
    raw: heading ? raw.slice(1) : raw
  };
}
