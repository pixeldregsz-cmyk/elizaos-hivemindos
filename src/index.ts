/**
 * @elizaos/plugin-hivemindos
 *
 * ElizaOS plugin for the HivemindOS SuperAgent API — research, memory,
 * web data, and models behind one API key — with a hard spend cap
 * enforced in code, not just documented.
 *
 * Safety defaults:
 * - `HIVEMINDOS_MAX_SPEND_CREDITS` defaults to 0: every paid invoke is
 *   refused before any network traffic until the operator opts in.
 * - Wallet / trading / swap / signing / top-up operations are always
 *   refused, before sending.
 * - The API key comes from `runtime.getSetting('HIVEMINDOS_API_KEY')`
 *   or the environment only; it is never hardcoded or logged.
 * - Every request carries `x-hivemindos-app: app_7d7e5aafd321`.
 */
import { logger, type IAgentRuntime, type Plugin } from "@elizaos/core";
import { hivemindosCapabilitiesAction } from "./actions/capabilities.js";
import { hivemindosInvokeAction } from "./actions/invoke.js";
import { validateHivemindOSConfig } from "./environment.js";
import { hivemindosStatusProvider } from "./providers/status.js";

export const hivemindosPlugin: Plugin = {
  name: "hivemindos",
  description:
    "HivemindOS SuperAgent API (research, memory, web data, models) " +
    "with a code-enforced spend cap (default 0 credits: paid calls " +
    "blocked) and wallet/trading/swap/signing/top-up operations " +
    "always refused.",
  // No defaults are injected here on purpose: the API key and spend cap
  // must come from operator settings/environment, and a plugin-level
  // default must never shadow an operator's explicit cap.
  config: {},
  actions: [hivemindosInvokeAction, hivemindosCapabilitiesAction],
  providers: [hivemindosStatusProvider],
  init: async (
    _config: Record<string, unknown>,
    runtime: IAgentRuntime,
  ): Promise<void> => {
    try {
      const config = validateHivemindOSConfig(runtime);
      logger.info(
        `HivemindOS plugin ready (spend cap: ${config.maxSpendCredits} ` +
          "credits" +
          (config.maxSpendCredits === 0
            ? "; paid invokes blocked until HIVEMINDOS_MAX_SPEND_CREDITS is set"
            : "") +
          ").",
      );
    } catch (error) {
      // Do not crash the agent and never log the key: actions validate
      // configuration themselves and stay unavailable until it is set.
      logger.warn(
        "HivemindOS plugin loaded without valid configuration: " +
          (error instanceof Error ? error.message : "unknown error"),
      );
    }
  },
};

export default hivemindosPlugin;

export {
  APP_HEADER_NAME,
  APP_HEADER_VALUE,
  BLOCKED_MARKERS,
  BlockedOperation,
  DEFAULT_BASE_URL,
  HivemindOSClient,
  MissingApiKey,
  SpendCapExceeded,
  SpendLedger,
  checkNotBlocked,
  spendCapFromEnv,
  type EnvLike,
  type HivemindOSClientOptions,
  type InvokeOptions,
  type Transport,
  type TransportResponse,
} from "./client.js";
export {
  getHivemindOSClient,
  hasHivemindOSConfig,
  hivemindosEnvSchema,
  validateHivemindOSConfig,
  type HivemindOSConfig,
} from "./environment.js";
export { hivemindosInvokeAction } from "./actions/invoke.js";
export { hivemindosCapabilitiesAction } from "./actions/capabilities.js";
export { hivemindosStatusProvider } from "./providers/status.js";
