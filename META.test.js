const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const repoRoot = __dirname;

function loadMetaModule() {
  const content = fs.readFileSync(path.join(repoRoot, "META.js"), "utf8");
  const wrapped = `${content}

module.exports = {
  buildLocationFilter,
  locations,
  generalConfig,
  tun,
  main,
  validateOriginalConfig,
};`;

  const context = {
    module: { exports: {} },
    console: {
      log() {},
      warn() {},
      error() {},
    },
  };

  vm.runInNewContext(wrapped, context, { filename: "META.js" });
  return context.module.exports;
}

function mihomoRegex(source) {
  return new RegExp(source.replace(/^\(\?i\)/, ""), "i");
}

test("validateOriginalConfig accepts mihomo dns outbound proxies", () => {
  const { validateOriginalConfig } = loadMetaModule();

  assert.doesNotThrow(() =>
    validateOriginalConfig({
      proxies: [{ name: "dns-out", type: "dns" }],
    })
  );
});

test("generated config does not force deprecated global fingerprinting", () => {
  const { main } = loadMetaModule();

  const config = main({
    proxies: [
      {
        name: "sample",
        type: "socks5",
        server: "127.0.0.1",
        port: 1080,
      },
    ],
  });

  assert.equal(config["global-client-fingerprint"], undefined);
});

test("main can skip source validation for publish-time generation", () => {
  const { main } = loadMetaModule();

  const config = main({}, { skipValidation: true });

  assert.equal(config.error, undefined);
  assert.ok(Array.isArray(config.rules));
  assert.ok(Array.isArray(config["proxy-groups"]));
});

test("generated tun config fully replaces the source tun settings", () => {
  const { main } = loadMetaModule();

  const config = main({
    proxies: [
      {
        name: "sample",
        type: "socks5",
        server: "127.0.0.1",
        port: 1080,
      },
    ],
    tun: {
      enable: false,
      "auto-route": false,
      "auto-redirect": true,
      mtu: 9000,
    },
  });

  assert.deepEqual(JSON.parse(JSON.stringify(config.tun)), {
    enable: true,
    stack: "mixed",
    "auto-route": true,
    "auto-detect-interface": true,
    "strict-route": true,
    "dns-hijack": ["any:53", "tcp://any:53"],
  });
});

test("location filters avoid matching unrelated country names", () => {
  const { buildLocationFilter, locations } = loadMetaModule();

  const indiaFilter = mihomoRegex(
    buildLocationFilter({
      keywords: ["印度", "India"],
      codes: ["IND", "IN"],
      emoji: ["🇮🇳"],
    }),
  );
  const canadaFilter = mihomoRegex(
    buildLocationFilter({
      keywords: ["加拿大", "Canada"],
      codes: ["CAN", "CA"],
      emoji: ["🇨🇦"],
    }),
  );
  const australiaFilter = mihomoRegex(
    buildLocationFilter({
      keywords: ["澳大利亚", "澳洲", "Australia"],
      codes: ["AUS", "AU"],
      emoji: ["🇦🇺"],
    }),
  );
  const usFilter = mihomoRegex(
    buildLocationFilter({
      keywords: ["美国", "United States of America", "United States"],
      codes: ["USA", "US"],
      emoji: ["🇺🇸"],
    }),
  );

  assert.equal(indiaFilter.test("Argentina 01"), false);
  assert.equal(indiaFilter.test("Finland-IEPL"), false);
  assert.equal(indiaFilter.test("IN-01"), true);

  assert.equal(canadaFilter.test("Singapore-Anycast"), false);
  assert.equal(canadaFilter.test("CA-01"), true);

  assert.equal(australiaFilter.test("Austria 01"), false);
  assert.equal(australiaFilter.test("Auto"), false);
  assert.equal(australiaFilter.test("AU-01"), true);
  assert.equal(australiaFilter.test("澳洲 01"), true);

  assert.equal(usFilter.test("Australia 01"), false);
  assert.equal(usFilter.test("Russia 01"), false);
  assert.equal(usFilter.test("US-01"), true);

  assert.ok(locations.length > 0, "at least one location should be configured");
  for (const location of locations) {
    assert.equal(typeof location.filter, "string");
    const regex = mihomoRegex(location.filter);
    for (const code of location.codes || []) {
      assert.equal(
        regex.test(`${code}-01`),
        true,
        `${location.name} filter should match code ${code}`,
      );
    }
  }
});
