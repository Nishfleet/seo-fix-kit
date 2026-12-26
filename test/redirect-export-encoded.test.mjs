import assert from "node:assert/strict";
import test from "node:test";
import { redirectExport } from "../shared/redirect-export.js";

const map = {
  sameSite: false,
  rows: [
    { from: "/caf%C3%A9", fromUrl: "https://old.example/caf%C3%A9", to: "/menu", toUrl: "https://new.example/menu" },
    {
      from: "/old%20page",
      fromUrl: "https://old.example/old%20page",
      to: "/stra%C3%9Fe",
      toUrl: "https://new.example/stra%C3%9Fe"
    },
    { from: "/about", fromUrl: "https://old.example/about", to: "/team", toUrl: "https://new.example/team" }
  ]
};

test("nginx redirects match pages whose old address has accented or encoded characters", () => {
  const nginx = redirectExport(map, "nginx");
  assert.match(nginx, /^location = \/café \{ return 301 https:\/\/new\.example\/menu; \}$/m);
  assert.match(nginx, /^location = "\/old page" \{ return 301 https:\/\/new\.example\/stra%C3%9Fe; \}$/m);
  assert.match(nginx, /^location = \/about \{ return 301 https:\/\/new\.example\/team; \}$/m);
});

test("Apache redirects match encoded old addresses and keep encoded targets intact", () => {
  const apache = redirectExport(map, "apache");
  assert.match(apache, /^RewriteRule \^café\$ https:\/\/new\.example\/menu \[R=301,L\]$/m);
  assert.match(apache, /^RewriteRule \^old\\x\{20\}page\$ https:\/\/new\.example\/stra\\%C3\\%9Fe \[R=301,L,NE\]$/m);
  assert.match(apache, /^RewriteRule \^about\$ https:\/\/new\.example\/team \[R=301,L\]$/m);
});

test("Apache rules stay one unquoted argument and keep a target's backslashes literal", () => {
  const apache = redirectExport({ sameSite: true, rows: [{ from: '/say "hi"', to: "/a\\$1" }] }, "apache");
  assert.equal(apache.split("\n")[1], "RewriteRule ^say\\x{20}\\x{22}hi\\x{22}$ /a\\\\\\$1 [R=301,L]");
});
