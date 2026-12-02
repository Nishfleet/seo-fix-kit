export const IPV4_NOT_GLOBAL = [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["240.0.0.0", 4],
  ["255.255.255.255", 32]
];

export const IPV6_NOT_GLOBAL = [
  ["::", 128],
  ["::1", 128],
  ["64:ff9b:1::", 48],
  ["100::", 64],
  ["100:0:0:1::", 64],
  ["2001::", 23],
  ["2001:db8::", 32],
  ["3fff::", 20],
  ["5f00::", 16],
  ["fc00::", 7],
  ["fe80::", 10],
  ["ff00::", 8]
];

export function ipv4ToNumber(text) {
  return text.split(".").reduce((value, part) => value * 256 + Number(part), 0);
}

export function ipv6ToWords(text) {
  const [head, tail = ""] = text.split("::");
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const words = [...left, ...Array(8 - left.length - right.length).fill("0"), ...right];
  return words.map((word) => Number.parseInt(word, 16));
}

export function concreteOps() {
  return {
    eq: (value, constant) => value === constant,
    ge: (value, constant) => value >= constant,
    le: (value, constant) => value <= constant,
    lt: (value, constant) => value < constant,
    gt: (value, constant) => value > constant,
    and: (...items) => items.every(Boolean),
    or: (...items) => items.some(Boolean),
    not: (item) => !item,
    ite: (condition, yes, no) => (condition ? yes : no),
    high: (word) => word >> 8,
    low: (word) => word & 255,
    v4: (high, low) => high * 65536 + low,
    v4bits: (value, prefix) => (prefix === 0 ? 0 : Math.floor(value / 2 ** (32 - prefix))),
    v6bits: (words, prefix) => {
      let bits = 0n;
      for (const word of words) bits = (bits << 16n) | BigInt(word);
      return bits >> BigInt(128 - prefix);
    },
    c6: (value) => value,
    lit6: (words, prefix) => {
      let bits = 0n;
      for (const word of words) bits = (bits << 16n) | BigInt(word);
      return bits >> BigInt(128 - prefix);
    },
    same: (left, right) => left === right,
    octet: (value, index) => Math.floor(value / 2 ** (24 - 8 * index)) & 255
  };
}

export function z3Ops(Z) {
  const bool = (value) => (typeof value === "boolean" ? Z.Bool.val(value) : value);
  const k = (value, constant) => Z.BitVec.val(constant, value.size());
  return {
    eq: (value, constant) => value.eq(k(value, constant)),
    ge: (value, constant) => value.uge(k(value, constant)),
    le: (value, constant) => value.ule(k(value, constant)),
    lt: (value, constant) => value.ult(k(value, constant)),
    gt: (value, constant) => value.ugt(k(value, constant)),
    and: (...items) => Z.And(...items.map(bool)),
    or: (...items) => Z.Or(...items.map(bool)),
    not: (item) => Z.Not(bool(item)),
    ite: (condition, yes, no) => Z.If(bool(condition), bool(yes), bool(no)),
    high: (word) => Z.Extract(15, 8, word),
    low: (word) => Z.Extract(7, 0, word),
    v4: (high, low) => Z.Concat(high, low),
    v4bits: (value, prefix) => (prefix === 0 ? Z.BitVec.val(0, 1) : Z.Extract(31, 32 - prefix, value)),
    v6bits: (words, prefix) => Z.Extract(127, 128 - prefix, Z.Concat(...words)),
    lit6: (words, prefix) => {
      let bits = 0n;
      for (const word of words) bits = (bits << 16n) | BigInt(word);
      return Z.BitVec.val(bits >> BigInt(128 - prefix), prefix);
    },
    same: (left, right) => left.eq(right),
    octet: (value, index) => Z.Extract(31 - 8 * index, 24 - 8 * index, value)
  };
}

export function inIpv4Ranges(ops, address, ranges = IPV4_NOT_GLOBAL) {
  return ops.or(
    ...ranges.map(([base, prefix]) => {
      if (prefix === 0) return true;
      const expected = Math.floor(ipv4ToNumber(base) / 2 ** (32 - prefix));
      return ops.eq(ops.v4bits(address, prefix), expected);
    })
  );
}

export function inIpv6Ranges(ops, words, ranges = IPV6_NOT_GLOBAL) {
  return ops.or(
    ...ranges.map(([base, prefix]) => ops.same(ops.v6bits(words, prefix), ops.lit6(ipv6ToWords(base), prefix)))
  );
}

export function specIpv4MustBlock(ops, address) {
  return inIpv4Ranges(ops, address);
}

export function specIpv6MustBlock(ops, words) {
  const [a, b, c, d, e, f, g, h] = words;
  const zeroPrefix = (...items) => ops.and(...items.map((item) => ops.eq(item, 0)));
  const embedded = ops.v4(g, h);
  const sixToFour = ops.v4(b, c);
  return ops.or(
    inIpv6Ranges(ops, words),
    ops.and(zeroPrefix(a, b, c, d, e, f), specIpv4MustBlock(ops, embedded)),
    ops.and(zeroPrefix(a, b, c, d, e), ops.eq(f, 0xffff), specIpv4MustBlock(ops, embedded)),
    ops.and(zeroPrefix(a, b, c, d), ops.eq(e, 0xffff), ops.eq(f, 0), specIpv4MustBlock(ops, embedded)),
    ops.and(ops.eq(a, 0x64), ops.eq(b, 0xff9b), zeroPrefix(c, d, e, f), specIpv4MustBlock(ops, embedded)),
    ops.and(ops.eq(a, 0x2002), specIpv4MustBlock(ops, sixToFour))
  );
}

export function codeIpv4(ops, address) {
  const first = ops.octet(address, 0);
  const second = ops.octet(address, 1);
  const third = ops.octet(address, 2);
  return ops.or(
    ops.eq(first, 0),
    ops.eq(first, 10),
    ops.eq(first, 127),
    ops.and(ops.eq(first, 169), ops.eq(second, 254)),
    ops.and(ops.eq(first, 172), ops.ge(second, 16), ops.le(second, 31)),
    ops.and(ops.eq(first, 192), ops.eq(second, 168)),
    ops.and(ops.eq(first, 100), ops.ge(second, 64), ops.le(second, 127)),
    ops.and(ops.eq(first, 192), ops.eq(second, 0), ops.eq(third, 0)),
    ops.and(ops.eq(first, 198), ops.or(ops.eq(second, 18), ops.eq(second, 19))),
    ops.and(ops.eq(first, 192), ops.eq(second, 0), ops.eq(third, 2)),
    ops.and(ops.eq(first, 198), ops.eq(second, 51), ops.eq(third, 100)),
    ops.and(ops.eq(first, 203), ops.eq(second, 0), ops.eq(third, 113)),
    ops.ge(first, 224)
  );
}

export function codeIpv6(ops, words) {
  const [a, b, c, d, e, f, g, h] = words;
  const zero = (...items) => ops.and(...items.map((item) => ops.eq(item, 0)));
  const embedded = codeIpv4(ops, ops.v4(g, h));
  return ops.ite(
    zero(a, b, c, d),
    ops.ite(
      ops.and(ops.eq(e, 0), ops.or(ops.eq(f, 0), ops.eq(f, 0xffff))),
      embedded,
      ops.ite(ops.and(ops.eq(e, 0xffff), ops.eq(f, 0)), embedded, true)
    ),
    ops.ite(
      ops.and(ops.eq(a, 0x64), ops.eq(b, 0xff9b)),
      ops.ite(zero(c, d, e, f), embedded, true),
      ops.ite(
        ops.eq(a, 0x2002),
        codeIpv4(ops, ops.v4(b, c)),
        ops.ite(
          ops.and(ops.eq(a, 0x2001), ops.or(ops.lt(b, 0x200), ops.eq(b, 0xdb8))),
          true,
          ops.ite(ops.and(ops.eq(a, 0x3fff), ops.lt(b, 0x1000)), true, ops.or(ops.lt(a, 0x2000), ops.gt(a, 0x3fff)))
        )
      )
    )
  );
}
