import { Parser } from "expr-eval-fork";
import { randomInt } from "node:crypto";
import { Dict } from "./model";
const reserved = ["__proto__", "prototype", "constructor"];
export function tpl(s: string, c: Dict) {
  return s
    .replace(/\{\{([a-zA-Z0-9_.-]{1,120})\}\}/g, (_, p: string) => {
      if (/^random\.\d{1,8}\.\d{1,8}$/.test(p)) {
        const [, a, b] = p.split(".").map(Number);
        return a <= b ? String(randomInt(a, b + 1)) : "";
      }
      let v: any = c;
      for (const k of p.split(".")) {
        if (!v || reserved.includes(k) || !Object.hasOwn(v, k)) return "";
        v = v[k];
      }
      return typeof v === "object" ? JSON.stringify(v) : String(v ?? "");
    })
    .slice(0, 32000);
}
export function render(x: any, c: Dict): any {
  return typeof x === "string"
    ? tpl(x, c)
    : Array.isArray(x)
      ? x.map((v) => render(v, c))
      : x && typeof x === "object"
        ? Object.fromEntries(
            Object.entries(x)
              .filter(([k]) => !reserved.includes(k))
              .map(([k, v]) => [k, render(v, c)]),
          )
        : x;
}
export function math(x: unknown) {
  const s = String(x);
  if (
    s.length > 256 ||
    !/^(?:(?:min|max|round)(?=\s*\()|[0-9\s.,()+*/%-])+$/.test(s) ||
    s.includes("**") ||
    s.includes("/*") ||
    s.includes("//")
  )
    throw Error("Invalid arithmetic expression");
  const n = new Parser({ allowMemberAccess: false }).evaluate(s);
  if (typeof n !== "number" || !Number.isFinite(n) || Math.abs(n) > 1e12)
    throw Error("Invalid arithmetic result");
  return n;
}
export function condition(d: Dict, c: Dict) {
  const a = String(d.left ?? ""),
    b = String(d.right ?? "");
  switch (d.operator) {
    case "HAS_ROLE":
      return (c.roleIds || []).includes(b);
    case "NOT_HAS_ROLE":
      return !(c.roleIds || []).includes(b);
    case "IN_CHANNEL":
      return c.channel?.id === b;
    case "NOT_IN_CHANNEL":
      return c.channel?.id !== b;
    case "EQUALS":
      return a === b;
    case "NOT_EQUALS":
      return a !== b;
    case "CONTAINS":
      return a.includes(b);
    case "STARTS_WITH":
      return a.startsWith(b);
    case "GREATER_THAN":
      return math(a) > math(b);
    case "LESS_THAN":
      return math(a) < math(b);
    case "GREATER_OR_EQUAL":
      return math(a) >= math(b);
    case "LESS_OR_EQUAL":
      return math(a) <= math(b);
    default:
      throw Error("Invalid comparison");
  }
}
