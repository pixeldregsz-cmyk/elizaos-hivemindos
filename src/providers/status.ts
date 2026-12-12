import type {
  IAgentRuntime,
  Memory,
  Provider,
  ProviderResult,
  State,
} from "@elizaos/core";
import { validateHivemindOSConfig } from "../environment.js";

/**
 * Context provider: tells the agent whether HivemindOS is configured and
 * what the operator's spend cap is, so it never assumes it may spend.
 * Never includes the API key. Makes no network calls.
 */
export const hivemindosStatusProvider: Provider = {
  name: "hivemindosStatus",
  description:
    "HivemindOS SuperAgent API configuration status and spend cap " +
    "(default 0 credits: paid invokes are blocked until the operator " +
    "sets HIVEMINDOS_MAX_SPEND_CREDITS).",

  get: async (
    runtime: IAgentRuntime,
    _message: Memory,
    _state?: State,
  ): Promise<ProviderResult> => {
    try {
      const config = validateHivemindOSConfig(runtime);
      const paidCalls =
        config.maxSpendCredits > 0
          ? `paid invokes allowed up to a cumulative cap of ` +
            `${config.maxSpendCredits} Agent Credits for this process`
          : "paid invokes are BLOCKED (spend cap is 0); read-only " +
            "capabilities/pricing calls still work";
      return {
        text:
          `HivemindOS is configured. Spend cap: ` +
          `${config.maxSpendCredits} credits — ${paidCalls}. ` +
          "Wallet/trading/swap/signing/top-up operations are always " +
          "refused. Quote estimatedCostCredits from pricing before " +
          "any HIVEMINDOS_INVOKE.",
        values: {
          hivemindosConfigured: true,
          hivemindosMaxSpendCredits: config.maxSpendCredits,
        },
        data: {
          configured: true,
          maxSpendCredits: config.maxSpendCredits,
        },
      };
    } catch {
      return {
        text:
          "HivemindOS is not configured (HIVEMINDOS_API_KEY missing or " +
          "invalid). HivemindOS actions are unavailable; do not claim " +
          "to call the SuperAgent API.",
        values: {
          hivemindosConfigured: false,
          hivemindosMaxSpendCredits: 0,
        },
        data: { configured: false, maxSpendCredits: 0 },
      };
    }
  },
};
