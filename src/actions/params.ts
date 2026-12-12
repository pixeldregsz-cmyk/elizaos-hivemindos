/**
 * Parameter extraction for the actions.
 *
 * Parameters may arrive as action `options` (directly, or nested under
 * `options.parameters`), or as a JSON object in the message text, e.g.
 * `{"serviceId":"hive-research","operationId":"analyses.create",...}`.
 * Nothing is guessed: a paid invoke without an explicit service,
 * operation, and estimated cost is refused by the handler.
 */
import type { Memory } from "@elizaos/core";

export type ActionParams = Record<string, unknown>;

export function extractParams(
  message: Memory,
  options: unknown,
): ActionParams {
  const fromOptions: ActionParams = {};
  if (options && typeof options === "object") {
    const record = options as ActionParams;
    Object.assign(fromOptions, record);
    if (record.parameters && typeof record.parameters === "object") {
      Object.assign(fromOptions, record.parameters as ActionParams);
    }
  }
  if (Object.keys(fromOptions).length > 0) {
    return fromOptions;
  }
  const text = message.content?.text?.trim() ?? "";
  if (text.startsWith("{")) {
    try {
      const parsed: unknown = JSON.parse(text);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        return parsed as ActionParams;
      }
    } catch {
      // Fall through: handler reports the missing parameters.
    }
  }
  return {};
}

export function stringParam(
  params: ActionParams,
  ...names: string[]
): string | undefined {
  for (const name of names) {
    const value = params[name];
    if (typeof value === "string" && value.trim() !== "") {
      return value.trim();
    }
  }
  return undefined;
}

export function numberParam(
  params: ActionParams,
  ...names: string[]
): number | undefined {
  for (const name of names) {
    const value = params[name];
    if (typeof value === "number" && Number.isFinite(value)) {
      return value;
    }
    if (typeof value === "string" && value.trim() !== "") {
      const parsed = Number(value.trim());
      if (Number.isFinite(parsed)) return parsed;
    }
  }
  return undefined;
}

export function objectParam(
  params: ActionParams,
  ...names: string[]
): Record<string, unknown> {
  for (const name of names) {
    const value = params[name];
    if (value && typeof value === "object" && !Array.isArray(value)) {
      return value as Record<string, unknown>;
    }
    if (typeof value === "string" && value.trim().startsWith("{")) {
      try {
        const parsed: unknown = JSON.parse(value);
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
          return parsed as Record<string, unknown>;
        }
      } catch {
        // Ignore malformed JSON input; handler validates the result.
      }
    }
  }
  return {};
}

/** Compact, bounded rendering of an API result for the chat reply. */
export function summarizeResult(result: Record<string, unknown>): string {
  const text = JSON.stringify(result, null, 2);
  return text.length > 4000 ? `${text.slice(0, 4000)}\n…(truncated)` : text;
}
