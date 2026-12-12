import type {
  Action,
  ActionResult,
  HandlerCallback,
  IAgentRuntime,
  Memory,
  State,
} from "@elizaos/core";
import { getHivemindOSClient, hasHivemindOSConfig } from "../environment.js";
import {
  extractParams,
  numberParam,
  objectParam,
  stringParam,
  summarizeResult,
} from "./params.js";

/**
 * Invoke a HivemindOS SuperAgent service operation.
 *
 * Required parameters (action options, or a JSON object in the message):
 *   serviceId             e.g. "hive-research"
 *   operationId           e.g. "analyses.create"
 *   input                 object passed to the operation
 *   estimatedCostCredits  quoted cost; refused pre-network if it would
 *                         exceed HIVEMINDOS_MAX_SPEND_CREDITS (default 0,
 *                         so paid calls are off until the operator opts in)
 *
 * Wallet/trading/swap/signing/top-up operations are always refused.
 */
export const hivemindosInvokeAction: Action = {
  name: "HIVEMINDOS_INVOKE",
  similes: [
    "HIVEMINDOS_CALL",
    "SUPERAGENT_INVOKE",
    "HIVEMINDOS_RESEARCH",
    "USE_HIVEMINDOS",
  ],
  description:
    "Invoke a HivemindOS SuperAgent API service operation (research, " +
    "memory, web data, models) under a hard, operator-set spend cap " +
    "(HIVEMINDOS_MAX_SPEND_CREDITS, default 0 = paid calls blocked). " +
    "Requires serviceId, operationId, input, and estimatedCostCredits. " +
    "Never performs wallet, trading, swap, signing, or top-up actions.",

  validate: async (runtime: IAgentRuntime): Promise<boolean> => {
    return hasHivemindOSConfig(runtime);
  },

  handler: async (
    runtime: IAgentRuntime,
    message: Memory,
    _state: State | undefined,
    options: unknown,
    callback?: HandlerCallback,
  ): Promise<ActionResult> => {
    const fail = async (text: string): Promise<ActionResult> => {
      if (callback) {
        await callback({
          text,
          actions: ["HIVEMINDOS_INVOKE"],
          source: message.content.source,
        });
      }
      return { success: false, text, error: new Error(text) };
    };

    const params = extractParams(message, options);
    const serviceId = stringParam(params, "serviceId", "service_id");
    const operationId = stringParam(params, "operationId", "operation_id");
    const estimatedCostCredits = numberParam(
      params,
      "estimatedCostCredits",
      "estimated_cost_credits",
    );
    const input = objectParam(params, "input", "inputJson", "input_json");

    if (!serviceId || !operationId || estimatedCostCredits === undefined) {
      return fail(
        "HIVEMINDOS_INVOKE needs explicit serviceId, operationId, and " +
          "estimatedCostCredits (check HIVEMINDOS_CAPABILITIES / pricing " +
          "first). Nothing was sent and nothing was spent.",
      );
    }

    try {
      const client = getHivemindOSClient(runtime);
      // Blocked-operation and spend-cap checks run inside invoke(),
      // before any network traffic.
      const result = await client.invoke(serviceId, operationId, input, {
        estimatedCostCredits,
      });
      const text =
        `HivemindOS ${serviceId}/${operationId} result:\n` +
        summarizeResult(result);
      if (callback) {
        await callback({
          text,
          actions: ["HIVEMINDOS_INVOKE"],
          source: message.content.source,
        });
      }
      return { success: true, text, data: result };
    } catch (error) {
      const messageText =
        error instanceof Error ? error.message : "Unknown error";
      return fail(`HivemindOS invoke refused/failed: ${messageText}`);
    }
  },

  examples: [
    [
      {
        name: "{{user1}}",
        content: {
          text:
            'Use HivemindOS: {"serviceId":"hive-research",' +
            '"operationId":"analyses.create",' +
            '"input":{"question":"Summarize the strongest evidence for this thesis."},' +
            '"estimatedCostCredits":12}',
        },
      },
      {
        name: "{{agent}}",
        content: {
          text: "HivemindOS hive-research/analyses.create result: …",
          actions: ["HIVEMINDOS_INVOKE"],
        },
      },
    ],
  ],
};
