import { GENUI_COMPONENT_SCHEMAS, type GenUiComponentName, type GenUiNode } from "./schemas";

export interface ParsedGenUi {
  nodes: GenUiNode[];
  errors: string[];
  streaming: boolean;
  hasFence: boolean;
  prose: string;
  rawBlock: string;
  usedFallback: boolean;
}

const CALL_RE = /^([A-Za-z][A-Za-z0-9_]*)\((.*)\)$/;

/**
 * Progressive OpenUI-Lang-inspired parser with strict Zod validation.
 * - Handles complete `:::kaelox-ui ... :::` blocks and in-flight streaming blocks.
 * - Validates every component call with Zod; unknown/malformed lines are recorded
 *   without crashing, and zero valid nodes triggers graceful plain-text fallback.
 */
export function parseGenUiMessage(input: string, forceStreaming = false): ParsedGenUi {
  const startIdx = input.indexOf(":::kaelox-ui");
  if (startIdx === -1) {
    return {
      nodes: [],
      errors: [],
      streaming: forceStreaming,
      hasFence: false,
      prose: input,
      rawBlock: "",
      usedFallback: false,
    };
  }

  const proseBefore = input.slice(0, startIdx).trim();
  const afterStart = input.slice(startIdx + ":::kaelox-ui".length);
  const endIdx = afterStart.indexOf(":::");
  const isStreaming = forceStreaming || endIdx === -1;
  const blockBody = (endIdx === -1 ? afterStart : afterStart.slice(0, endIdx)).trim();
  const proseAfter = endIdx === -1 ? "" : afterStart.slice(endIdx + 3).trim();
  const prose = [proseBefore, proseAfter].filter(Boolean).join("\n\n");

  const nodes: GenUiNode[] = [];
  const errors: string[] = [];
  const lines = blockBody.split("\n");

  lines.forEach((rawLine, idx) => {
    const line = rawLine.trim();
    if (!line || line.startsWith("//")) return;

    // Ignore trailing partial line while actively streaming
    const isLastLine = idx === lines.length - 1;
    const match = line.match(CALL_RE);
    if (!match) {
      if (!(isStreaming && isLastLine)) {
        errors.push(`Line ${idx + 1}: invalid OpenUI statement`);
      }
      return;
    }

    const compName = match[1] as GenUiComponentName;
    const argsStr = match[2].trim();
    const schema = GENUI_COMPONENT_SCHEMAS[compName];
    if (!schema) {
      errors.push(`Line ${idx + 1}: unregistered component "${match[1]}"`);
      return;
    }

    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(argsStr);
    } catch {
      if (!(isStreaming && isLastLine)) {
        errors.push(`Line ${idx + 1}: malformed props JSON for ${compName}`);
      }
      return;
    }

    const checked = schema.safeParse(parsedJson);
    if (!checked.success) {
      const firstIssue = checked.error.issues[0]?.message ?? "schema mismatch";
      errors.push(`Line ${idx + 1}: ${compName} failed validation (${firstIssue})`);
      return;
    }

    nodes.push({ component: compName, props: checked.data } as GenUiNode);
  });

  const usedFallback = nodes.length === 0 && !isStreaming;

  return {
    nodes,
    errors,
    streaming: isStreaming,
    hasFence: true,
    prose,
    rawBlock: blockBody,
    usedFallback,
  };
}

/** Helper to serialize a typed GenUI block matching the Python OpenUI-Lang dialect. */
export function buildGenUiBlock(items: { component: GenUiComponentName; props: Record<string, unknown> }[]): string {
  const lines = items.map((it) => `${it.component}(${JSON.stringify(it.props)})`);
  return `:::kaelox-ui\n${lines.join("\n")}\n:::`;
}

export const CLIENT_GENUI_SYSTEM_PROMPT = `Emit structured UI inside :::kaelox-ui ... ::: using one JSON-encoded call per line:
- TelemetryCard({"label","value","unit?","sub?","status":"ok"|"warn"|"alert"|"idle","percent?"})
- SparklineChart({"title","values":[...],"unit?","caption?"})
- DataTable({"title","columns":[...],"rows":[[...]],"badge?"})
- ActionForm({"title","description","action_command","confirm_label","severity":"info"|"confirm"|"high"})
- BriefingCard({"title","summary","source?","score?","tag?","url?"})
- Notice({"tone":"info"|"ok"|"warn"|"error","text"})`;
