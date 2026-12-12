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
  stringParam,
  summarizeResult,
} from "./params.js";

/**
 * Read-only discovery: list a service's capabilities
 * (`GET /capabilities/{serviceId}`), or fetch pricing (`GET /pricing`)
 * when no serviceId is given. These calls never spend credits and are
 * how an agent quotes `estimatedCostCredits` before a paid invoke.
 */
export const hivemindosCapabilitiesAction: Action = {
  name: "HIVEMINDOS_CAPABILITIES",
  similes: [
    "HIVEMINDOS_PRICING",
    "SUPERAGENT_CAPABILITIES",
    "HIVEMINDOS_SERVICES",
    "HIVEMINDOS_DISCOVER",
  ],
  description:
    "Read-only HivemindOS discovery: with a serviceId, list that " +
    "service's capabilities (GET /capabilities/{serviceId}); without " +
    "one, fetch pricing (GET /pricing). Never spends credits. Use this " +
    "to quote estimatedCostCredits before HIVEMINDOS_INVOKE.",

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
    const params = extractParams(message, options);
    let serviceId = stringParam(params, "serviceId", "service_id");
    if (!serviceId) {
      // Accept a bare service id as the whole message text.
      const text = message.content?.text?.trim() ?? "";
      if (/^[a-z0-9][a-z0-9._-]*$/i.test(text)) {
        serviceId = text;
      }
    }

    try {
      const client = getHivemindOSClient(runtime);
      const result = serviceId
        ? await client.listCapabilities(serviceId)
        : await client.pricing();
      const label = serviceId
        ? `HivemindOS capabilities for ${serviceId}:`
        : "HivemindOS pricing:";
      const text = `${label}\n${summarizeResult(result)}`;
      if (callback) {
        await callback({
          text,
          actions: ["HIVEMINDOS_CAPABILITIES"],
          source: message.content.source,
        });
      }
      return { success: true, text, data: result };
    } catch (error) {
      const messageText =
        error instanceof Error ? error.message : "Unknown error";
      const text = `HivemindOS capabilities refused/failed: ${messageText}`;
      if (callback) {
        await callback({
          text,
          actions: ["HIVEMINDOS_CAPABILITIES"],
          source: message.content.source,
        });
      }
      return { success: false, text, error: new Error(text) };
    }
  },

  examples: [
    [
      {
        name: "{{user1}}",
        content: {
          text: 'What can HivemindOS do? {"serviceId":"hive-research"}',
        },
      },
      {
        name: "{{agent}}",
        content: {
          text: "HivemindOS capabilities for hive-research: …",
          actions: ["HIVEMINDOS_CAPABILITIES"],
        },
      },
    ],
    [
      {
        name: "{{user1}}",
        content: { text: "Show me HivemindOS pricing" },
      },
      {
        name: "{{agent}}",
        content: {
          text: "HivemindOS pricing: …",
          actions: ["HIVEMINDOS_CAPABILITIES"],
        },
      },
    ],
  ],
};
