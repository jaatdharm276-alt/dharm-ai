import { isIP } from "node:net";

const MAX_TEXT_CHARS = 50_000;
const MAX_SEARCH_QUERY_CHARS = 500;
const MAX_SPECIALIST_TASK_CHARS = 5_000;
const SPECIALIST_ROLES = new Set(["planner", "research_analyst", "coder", "security_reviewer", "verifier"]);
const TOOL_FIELDS = {
  get_india_datetime: [],
  calculate: ["expression"],
  convert_units: ["value", "from", "to"],
  analyze_text: ["text"],
  search_web: ["query"],
  prepare_browser_command: ["url", "action", "selector", "text"],
  inspect_github_repository: ["repository", "action", "path", "start_line", "end_line"],
  delegate_specialist: ["role", "task"],
  coordinate_specialists: ["roles", "task"],
  run_code: ["language", "code", "stdin"],
  call_external_api: ["connector", "path", "query"],
};

function requireObject(args) {
  if (!args || typeof args !== "object" || Array.isArray(args)) {
    throw new TypeError("Tool arguments must be a JSON object.");
  }
  return args;
}

function requireString(value, name, maxLength, { trim = true } = {}) {
  if (typeof value !== "string") throw new TypeError(name + " must be a string.");
  const result = trim ? value.trim() : value;
  if (!result) throw new TypeError(name + " cannot be empty.");
  if (result.length > maxLength) throw new RangeError(name + " exceeds the " + maxLength + " character limit.");
  return result;
}

/** Validate model-produced arguments again at the execution boundary. */
export function validateAgentToolArgs(name, rawArgs) {
  const args = requireObject(rawArgs);
  const allowed = TOOL_FIELDS[name];
  if (!allowed) throw new Error("Tool is not available.");
  const unknown = Object.keys(args).filter((key) => !allowed.includes(key));
  if (unknown.length) throw new TypeError("Unexpected tool argument: " + unknown[0] + ".");

  switch (name) {
    case "get_india_datetime":
      return {};
    case "calculate":
      return { expression: requireString(args.expression, "expression", 160) };
    case "convert_units":
      if (typeof args.value !== "number" || !Number.isFinite(args.value)) throw new TypeError("value must be a finite number.");
      return {
        value: args.value,
        from: requireString(args.from, "from unit", 24),
        to: requireString(args.to, "to unit", 24),
      };
    case "analyze_text":
      return { text: requireString(args.text, "text", MAX_TEXT_CHARS, { trim: false }) };
    case "search_web":
      return { query: requireString(args.query, "search query", MAX_SEARCH_QUERY_CHARS) };
    case "inspect_github_repository": {
      const repository = requireString(args.repository, "repository", 200);
      if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repository)) throw new TypeError("repository must use owner/name format.");
      const action = requireString(args.action, "repository action", 20);
      if (!["list_files", "read_file"].includes(action)) throw new TypeError("Unsupported repository inspection action.");
      if (action === "read_file") {
        const startLine = args.start_line === undefined ? 1 : args.start_line;
        const endLine = args.end_line === undefined ? null : args.end_line;
        if (!Number.isInteger(startLine) || startLine < 1) throw new TypeError("start_line must be a positive integer.");
        if (endLine !== null && (!Number.isInteger(endLine) || endLine < startLine || endLine - startLine + 1 > 120)) {
          throw new TypeError("end_line must be within 120 lines of start_line.");
        }
        return { repository, action, path: requireString(args.path, "file path", 240), start_line: startLine, end_line: endLine };
      }
      if (args.path !== undefined || args.start_line !== undefined || args.end_line !== undefined) throw new TypeError("path and line ranges are only allowed with read_file.");
      return { repository, action };
    }
    case "prepare_browser_command": {
      const url = requireString(args.url, "browser URL", 2048);
      let parsed;
      try { parsed = new URL(url); } catch { throw new TypeError("browser URL must be a valid HTTPS address."); }
      if (parsed.protocol !== "https:" || parsed.username || parsed.password || parsed.port && parsed.port !== "443") throw new TypeError("Only public HTTPS URLs on the default port are allowed.");
      const host = parsed.hostname.toLowerCase();
      if (!host || host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal") || host.endsWith(".test") || host.endsWith(".example") || host.endsWith(".invalid") || host.endsWith(".onion") || isIP(host.replace(/^\[|\]$/g, ""))) throw new TypeError("Private, literal-IP and local browser destinations are blocked.");
      const action = requireString(args.action, "browser action", 12);
      if (!["open", "click", "type", "read"].includes(action)) throw new TypeError("Unsupported browser action.");
      const result = { url: parsed.toString(), action };
      if (action === "click" || action === "type") {
        result.selector = requireString(args.selector, "CSS selector", 300);
      } else if (args.selector !== undefined) throw new TypeError("selector is only valid for click or type.");
      if (action === "type") result.text = requireString(args.text, "text to type", 1000, { trim: false });
      else if (args.text !== undefined) throw new TypeError("text is only valid for type.");
      return result;
    }
    case "delegate_specialist": {
      const role = requireString(args.role, "specialist role", 40);
      if (!SPECIALIST_ROLES.has(role)) throw new TypeError("Unsupported specialist role.");
      return { role, task: requireString(args.task, "specialist task", MAX_SPECIALIST_TASK_CHARS) };
    }
    case "coordinate_specialists": {
      const roles = args.roles;
      if (!Array.isArray(roles) || roles.length < 2 || roles.length > 3 || new Set(roles).size !== roles.length || roles.some((role) => typeof role !== "string" || !SPECIALIST_ROLES.has(role))) {
        throw new TypeError("Choose two or three distinct supported specialist roles.");
      }
      return { roles: [...roles], task: requireString(args.task, "specialist task", MAX_SPECIALIST_TASK_CHARS) };
    }
    case "run_code": {
      const language = requireString(args.language, "language", 20);
      if (!["python", "javascript"].includes(language)) throw new TypeError("Only Python and JavaScript are supported.");
      if (typeof args.code !== "string" || !args.code.trim() || args.code.length > 8_000) throw new TypeError("code must contain 1–8,000 characters.");
      const stdin = args.stdin === undefined ? "" : args.stdin;
      if (typeof stdin !== "string" || stdin.length > 2_000) throw new TypeError("stdin must be a string of at most 2,000 characters.");
      return { language, code: args.code, stdin };
    }
    case "call_external_api": {
      const connector = requireString(args.connector, "connector", 40);
      if (!/^[a-z0-9][a-z0-9-]{0,39}$/.test(connector)) throw new TypeError("connector name is invalid.");
      const path = requireString(args.path, "connector path", 300);
      if (!/^\/[A-Za-z0-9._~/-]{1,299}$/.test(path) || path.startsWith("//") || path.includes("//") || path.split("/").some((segment) => segment === "." || segment === "..")) throw new TypeError("connector path is invalid.");
      const query = args.query === undefined ? {} : args.query;
      if (!query || typeof query !== "object" || Array.isArray(query) || Object.keys(query).length > 20) throw new TypeError("query must be an object with at most 20 parameters.");
      const normalizedQuery = {};
      for (const [key, value] of Object.entries(query)) {
        if (!/^[A-Za-z0-9_.-]{1,60}$/.test(key) || typeof value !== "string" || value.length > 300) throw new TypeError("connector query parameters must be short strings.");
        normalizedQuery[key] = value;
      }
      return { connector, path, query: normalizedQuery };
    }
    default:
      throw new Error("Tool is not available.");
  }
}

export function summarizeToolResult(result, maxChars = 9000) {
  if (!Number.isInteger(maxChars) || maxChars < 100) throw new TypeError("maxChars must be an integer of at least 100.");
  let serialized;
  try {
    serialized = JSON.stringify(result);
  } catch {
    serialized = JSON.stringify({ error: "Tool returned a non-serializable result." });
  }
  if (typeof serialized !== "string") serialized = "null";
  if (serialized.length <= maxChars) return serialized;
  const envelope = (preview) => JSON.stringify({
    truncated: true,
    originalCharacters: serialized.length,
    preview,
    note: "Output truncated.",
  });
  // JSON escaping can expand quotes, backslashes, and control characters.
  // Find the longest preview whose final serialized envelope stays in budget.
  let low = 0;
  let high = Math.min(serialized.length, maxChars);
  let best = envelope("");
  while (low <= high) {
    const middle = Math.floor((low + high) / 2);
    const candidate = envelope(serialized.slice(0, middle));
    if (candidate.length <= maxChars) {
      best = candidate;
      low = middle + 1;
    } else {
      high = middle - 1;
    }
  }
  return best;
}
