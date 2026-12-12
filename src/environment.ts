/**
 * Plugin configuration: read from `runtime.getSetting(...)` first, then
 * the process environment, and validated with zod.
 *
 * - `HIVEMINDOS_API_KEY` (required): never hardcoded, never logged.
 * - `HIVEMINDOS_MAX_SPEND_CREDITS` (optional, default 0): hard cap on
 *   cumulative estimated Agent Credit spend for this process. The default
 *   of 0 means every paid invoke is refused before any network traffic
 *   until the operator explicitly opts in with a number.
 */
import type { IAgentRuntime } from "@elizaos/core";
import { z } from "zod";
import { HivemindOSClient, MissingApiKey } from "./client.js";

const spendCapSchema = z
  .union([z.string(), z.number()])
  .optional()
  .transform((value, ctx) => {
    if (value === undefined || value === "") return 0;
    const parsed =
      typeof value === "number" ? value : Number(value.trim());
    if (!Number.isInteger(parsed) || parsed < 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message:
          "HIVEMINDOS_MAX_SPEND_CREDITS must be a whole number of credits >= 0",
      });
      return z.NEVER;
    }
    return parsed;
  });

export const hivemindosEnvSchema = z.object({
  HIVEMINDOS_API_KEY: z
    .string({ required_error: "HIVEMINDOS_API_KEY is required" })
    .min(1, "HIVEMINDOS_API_KEY is required"),
  HIVEMINDOS_MAX_SPEND_CREDITS: spendCapSchema,
});

export interface HivemindOSConfig {
  apiKey: string;
  maxSpendCredits: number;
}

function readSetting(
  runtime: IAgentRuntime,
  name: string,
): string | number | undefined {
  const fromRuntime = runtime.getSetting(name);
  if (
    typeof fromRuntime === "string" ||
    typeof fromRuntime === "number"
  ) {
    return fromRuntime;
  }
  return process.env[name];
}

/**
 * Validate configuration for this runtime.
 * Throws MissingApiKey / Error with a message that never contains the key.
 */
export function validateHivemindOSConfig(
  runtime: IAgentRuntime,
): HivemindOSConfig {
  const result = hivemindosEnvSchema.safeParse({
    HIVEMINDOS_API_KEY: readSetting(runtime, "HIVEMINDOS_API_KEY"),
    HIVEMINDOS_MAX_SPEND_CREDITS: readSetting(
      runtime,
      "HIVEMINDOS_MAX_SPEND_CREDITS",
    ),
  });
  if (!result.success) {
    const issues = result.error.issues
      .map((issue) => issue.message)
      .join("; ");
    if (issues.includes("HIVEMINDOS_API_KEY")) {
      throw new MissingApiKey(
        "Set HIVEMINDOS_API_KEY in the agent settings/environment. " +
          "Never hardcode it or commit it to a repository.",
      );
    }
    throw new Error(`Invalid HivemindOS plugin configuration: ${issues}`);
  }
  return {
    apiKey: result.data.HIVEMINDOS_API_KEY,
    maxSpendCredits: result.data.HIVEMINDOS_MAX_SPEND_CREDITS,
  };
}

/** True when a usable API key is configured (used by action `validate`). */
export function hasHivemindOSConfig(runtime: IAgentRuntime): boolean {
  try {
    validateHivemindOSConfig(runtime);
    return true;
  } catch {
    return false;
  }
}

interface CachedClient {
  apiKey: string;
  maxSpendCredits: number;
  client: HivemindOSClient;
}

/**
 * One client per runtime, so the spend ledger is cumulative across every
 * action in the process instead of resetting on each call. If the operator
 * changes the key or cap in settings, a fresh client (and ledger) is made;
 * restart the agent to reset the ledger without changing settings.
 */
const clientCache = new WeakMap<object, CachedClient>();

export function getHivemindOSClient(
  runtime: IAgentRuntime,
): HivemindOSClient {
  const config = validateHivemindOSConfig(runtime);
  const cached = clientCache.get(runtime);
  if (
    cached &&
    cached.apiKey === config.apiKey &&
    cached.maxSpendCredits === config.maxSpendCredits
  ) {
    return cached.client;
  }
  const client = new HivemindOSClient({
    apiKey: config.apiKey,
    maxSpendCredits: config.maxSpendCredits,
  });
  clientCache.set(runtime, { ...config, client });
  return client;
}
