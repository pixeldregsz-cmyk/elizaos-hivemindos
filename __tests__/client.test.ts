/**
 * Offline unit tests: no network, no real key, no @elizaos/core import.
 * Run: npm test   (node --test __tests__/client.test.ts)
 * Requires Node >= 23 (native TypeScript type stripping) or >= 22.6
 * with --experimental-strip-types.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  APP_HEADER_VALUE,
  BlockedOperation,
  HivemindOSClient,
  MissingApiKey,
  SpendCapExceeded,
  spendCapFromEnv,
  type Transport,
} from "../src/client.ts";

interface RecordedCall {
  method: string;
  url: string;
  headers: Record<string, string>;
  body: string | null;
}

function fakeTransport(calls: RecordedCall[]): Transport {
  return async (method, url, headers, body) => {
    calls.push({ method, url, headers, body });
    return { status: 200, payload: { ok: true, result: "stub" } };
  };
}

function makeClient(calls: RecordedCall[], cap = 100): HivemindOSClient {
  return new HivemindOSClient({
    apiKey: "test-key-not-real",
    maxSpendCredits: cap,
    transport: fakeTransport(calls),
    env: {},
  });
}

describe("spend cap", () => {
  it("defaults to zero: paid calls blocked pre-network", async () => {
    assert.equal(spendCapFromEnv({}), 0);
    const calls: RecordedCall[] = [];
    const client = makeClient(calls, 0);
    await assert.rejects(
      client.invoke("hive-research", "analyses.create", {}, {
        estimatedCostCredits: 1,
      }),
      SpendCapExceeded,
    );
    assert.equal(calls.length, 0); // refused before any network call
  });

  it("zero-cost invoke is allowed at cap 0", async () => {
    const calls: RecordedCall[] = [];
    const client = makeClient(calls, 0);
    const out = await client.invoke("hive-research", "analyses.create", {}, {
      estimatedCostCredits: 0,
    });
    assert.equal(out.ok, true);
    assert.equal(calls.length, 1);
  });

  it("call within cap goes through and reserves", async () => {
    const calls: RecordedCall[] = [];
    const client = makeClient(calls, 100);
    const out = await client.invoke(
      "hive-research",
      "analyses.create",
      { question: "hi" },
      { estimatedCostCredits: 40 },
    );
    assert.equal(out.ok, true);
    assert.equal(client.ledger.spentCredits, 40);
    assert.equal(client.ledger.remainingCredits, 60);
  });

  it("cumulative calls cannot exceed cap", async () => {
    const calls: RecordedCall[] = [];
    const client = makeClient(calls, 100);
    await client.invoke("hive-research", "analyses.create", {}, {
      estimatedCostCredits: 70,
    });
    await assert.rejects(
      client.invoke("hive-research", "analyses.create", {}, {
        estimatedCostCredits: 31,
      }),
      SpendCapExceeded,
    );
    assert.equal(calls.length, 1); // second call never sent
  });

  it("negative, fractional, or missing estimate is rejected", async () => {
    const calls: RecordedCall[] = [];
    const client = makeClient(calls, 100);
    await assert.rejects(
      client.invoke("hive-research", "analyses.create", {}, {
        estimatedCostCredits: -5,
      }),
      /estimatedCostCredits is required/,
    );
    await assert.rejects(
      client.invoke("hive-research", "analyses.create", {}, {
        estimatedCostCredits: 1.5,
      }),
      /estimatedCostCredits is required/,
    );
    await assert.rejects(
      // @ts-expect-error estimatedCostCredits is required
      client.invoke("hive-research", "analyses.create", {}, {}),
      /estimatedCostCredits is required/,
    );
    assert.equal(calls.length, 0);
  });

  it("bad env cap is rejected", () => {
    assert.throws(
      () => spendCapFromEnv({ HIVEMINDOS_MAX_SPEND_CREDITS: "lots" }),
      /whole number/,
    );
    assert.throws(
      () => spendCapFromEnv({ HIVEMINDOS_MAX_SPEND_CREDITS: "-1" }),
      /whole number/,
    );
    assert.equal(
      spendCapFromEnv({ HIVEMINDOS_MAX_SPEND_CREDITS: "25" }),
      25,
    );
  });
});

describe("headers and key handling", () => {
  it("app header and bearer on every call; idempotency on mutation", async () => {
    const calls: RecordedCall[] = [];
    const client = makeClient(calls);
    await client.listCapabilities("hive-research");
    await client.invoke("hive-research", "analyses.create", {}, {
      estimatedCostCredits: 1,
    });
    assert.equal(calls.length, 2);
    for (const call of calls) {
      assert.equal(call.headers["x-hivemindos-app"], APP_HEADER_VALUE);
      assert.equal(call.headers.Authorization, "Bearer test-key-not-real");
    }
    assert.ok(calls[1].headers["Idempotency-Key"]);
  });

  it("invoke URL and body shape", async () => {
    const calls: RecordedCall[] = [];
    const client = makeClient(calls);
    await client.invoke("hive-research", "analyses.create", { q: 1 }, {
      estimatedCostCredits: 1,
    });
    assert.equal(calls[0].method, "POST");
    assert.equal(
      calls[0].url,
      "https://api.hivemindos.app/v1/services/hive-research/invoke",
    );
    assert.deepEqual(JSON.parse(calls[0].body ?? "{}"), {
      operationId: "analyses.create",
      input: { q: 1 },
      maxCredits: 1,
    });
  });

  it("capabilities and pricing are read-only GETs", async () => {
    const calls: RecordedCall[] = [];
    const client = makeClient(calls, 0); // allowed even at cap 0
    await client.listCapabilities("hive-research");
    await client.pricing();
    assert.equal(calls[0].method, "GET");
    assert.equal(
      calls[0].url,
      "https://api.hivemindos.app/v1/capabilities/hive-research",
    );
    assert.equal(calls[1].method, "GET");
    assert.equal(calls[1].url, "https://api.hivemindos.app/v1/pricing");
    assert.equal(client.ledger.spentCredits, 0);
  });

  it("missing key raises", () => {
    assert.throws(() => new HivemindOSClient({ env: {} }), MissingApiKey);
  });

  it("key and cap come from env when not injected", () => {
    const client = new HivemindOSClient({
      env: {
        HIVEMINDOS_API_KEY: "env-key",
        HIVEMINDOS_MAX_SPEND_CREDITS: "5",
      },
    });
    assert.equal(client.buildHeaders().Authorization, "Bearer env-key");
    assert.equal(client.ledger.capCredits, 5);
  });

  it("server errors never echo the API key", async () => {
    const client = new HivemindOSClient({
      apiKey: "test-key-not-real",
      maxSpendCredits: 100,
      env: {},
      transport: async () => ({
        status: 402,
        payload: { ok: false, error: "insufficient credits" },
      }),
    });
    await assert.rejects(client.pricing(), (error: unknown) => {
      assert.ok(error instanceof Error);
      assert.match(error.message, /HTTP 402.*insufficient credits/);
      assert.ok(!error.message.includes("test-key-not-real"));
      return true;
    });
  });
});

describe("blocked operations", () => {
  it("wallet/trading/swap/top-up refused pre-network", async () => {
    const cases: Array<[string, string]> = [
      ["managed-wallets", "wallets.create"],
      ["trading", "trades.execute"],
      ["swaps", "swap.execute"],
      ["credits", "credits.x402.top-up"],
      ["hive-research", "wallet.transfer"],
      ["hive-research", "payments.create"],
    ];
    for (const [service, operation] of cases) {
      const calls: RecordedCall[] = [];
      const client = makeClient(calls, 10_000);
      await assert.rejects(
        client.invoke(service, operation, {}, { estimatedCostCredits: 1 }),
        BlockedOperation,
        `${service}/${operation}`,
      );
      assert.equal(calls.length, 0, `${service}/${operation} sent nothing`);
      assert.equal(client.ledger.spentCredits, 0);
    }
  });

  it("blocked service refused even for capability listing", async () => {
    const calls: RecordedCall[] = [];
    const client = makeClient(calls, 10_000);
    await assert.rejects(
      client.listCapabilities("managed-wallets"),
      BlockedOperation,
    );
    assert.equal(calls.length, 0);
  });
});
