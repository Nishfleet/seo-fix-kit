import assert from "node:assert/strict";
import { test } from "node:test";
import fc from "fast-check";
import { init } from "z3-solver";
import { isPrivateHostname, isPrivateIpv4, isPrivateIpv6 } from "../../shared/url-safety.js";
import {
  IPV4_NOT_GLOBAL,
  codeIpv4,
  codeIpv6,
  concreteOps,
  inIpv6Ranges,
  ipv4ToNumber,
  specIpv6MustBlock,
  z3Ops
} from "./ip-model.mjs";

const concrete = concreteOps();

function specBlocks() {
  const blocks = new Uint8Array(1 << 24);
  for (const [base, prefix] of IPV4_NOT_GLOBAL) {
    const start = ipv4ToNumber(base);
    const first = Math.floor(start / 256);
    const count = prefix >= 24 ? 1 : 2 ** (24 - prefix);
    blocks.fill(1, first, first + count);
  }
  return blocks;
}

test("IPv4 proof: every /24 the guard lets through is globally reachable (all 2^24 blocks)", () => {
  const spec = specBlocks();
  const leaks = [];
  const extra = new Set();
  for (let block = 0; block < 1 << 24; block += 1) {
    const octets = [block >>> 16, (block >>> 8) & 255, block & 255, 0];
    const blocked = isPrivateIpv4(octets);
    if (spec[block] && !blocked) leaks.push(octets.join("."));
    if (blocked && !spec[block]) extra.add(octets[0]);
  }
  assert.deepEqual(leaks, []);
  assert.deepEqual(
    [...extra].sort((left, right) => left - right),
    Array.from({ length: 16 }, (_item, index) => 224 + index)
  );
});

test("IPv4 proof: the guard's verdict never depends on the last octet", () => {
  fc.assert(
    fc.property(
      fc.array(fc.integer({ min: 0, max: 255 }), { minLength: 4, maxLength: 4 }),
      fc.integer({ min: 0, max: 255 }),
      (octets, last) => {
        assert.equal(isPrivateIpv4(octets), isPrivateIpv4([octets[0], octets[1], octets[2], last]));
      }
    ),
    { numRuns: 5000 }
  );
});

test("IPv4 model used by the IPv6 proof matches the code on every first and second octet", () => {
  const thirds = [0, 1, 2, 3, 99, 100, 101, 112, 113, 114, 254, 255];
  for (let first = 0; first < 256; first += 1) {
    for (let second = 0; second < 256; second += 1) {
      for (const third of thirds) {
        const address = first * 16777216 + second * 65536 + third * 256;
        assert.equal(
          codeIpv4(concrete, address),
          isPrivateIpv4([first, second, third, 0]),
          `${first}.${second}.${third}.0`
        );
      }
    }
  }
});

const special = [
  0, 1, 0x63, 0x64, 0x65, 0xff, 0x100, 0x1ff, 0x200, 0x201, 0xdb8, 0xfff, 0x1000, 0x1fff, 0x2000, 0x2001, 0x2002,
  0x2003, 0x3ffe, 0x3fff, 0x4000, 0x5f00, 0xc000, 0xff9b, 0xfc00, 0xfe80, 0xfffe, 0xffff
];
const word = fc.oneof(fc.constantFrom(...special), fc.integer({ min: 0, max: 0xffff }));

test("IPv6 model used by the proof matches the code", () => {
  fc.assert(
    fc.property(fc.array(word, { minLength: 8, maxLength: 8 }), (words) => {
      assert.equal(codeIpv6(concrete, words), isPrivateIpv6(words), words.map((item) => item.toString(16)).join(":"));
    }),
    { numRuns: 50000 }
  );
});

async function solver() {
  const { Context } = await init();
  const Z = Context("proofs");
  const words = Array.from({ length: 8 }, (_item, index) => Z.BitVec.const(`w${index}`, 16));
  return { Z, ops: z3Ops(Z), words, solver: new Z.Solver() };
}

function describe(Z, model, words) {
  return words.map((item) => Number(model.eval(item).value()).toString(16)).join(":");
}

test("IPv6 proof: no address that is not globally reachable passes the guard (all 2^128, Z3)", async () => {
  const { Z, ops, words, solver: s } = await solver();
  s.add(specIpv6MustBlock(ops, words), Z.Not(codeIpv6(ops, words)));
  const verdict = await s.check();
  assert.equal(verdict, "unsat", verdict === "sat" ? `counterexample ${describe(Z, s.model(), words)}` : verdict);
});

test("IPv6 proof: the guard never blocks an ordinary global unicast address (all 2^128, Z3)", async () => {
  const { Z, ops, words, solver: s } = await solver();
  const [first] = words;
  s.add(
    first.uge(Z.BitVec.val(0x2000, 16)),
    first.ule(Z.BitVec.val(0x3fff, 16)),
    Z.Not(first.eq(Z.BitVec.val(0x2002, 16))),
    Z.Not(inIpv6Ranges(ops, words)),
    codeIpv6(ops, words)
  );
  const verdict = await s.check();
  assert.equal(verdict, "unsat", verdict === "sat" ? `over-blocked ${describe(Z, s.model(), words)}` : verdict);
});

test("counterexamples the proofs found stay fixed", () => {
  for (const host of [
    "192.0.2.10",
    "198.51.100.7",
    "203.0.113.200",
    "[3fff::1]",
    "[2002:c000:201::]",
    "[::ffff:203.0.113.5]"
  ]) {
    assert.equal(isPrivateHostname(host), true, host);
  }
  for (const host of ["192.0.3.1", "203.0.114.1", "[3fff:1000::1]", "[2606:4700::1111]"]) {
    assert.equal(isPrivateHostname(host), false, host);
  }
});
