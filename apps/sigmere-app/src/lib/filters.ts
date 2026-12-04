import "server-only";
import { filterRange, parseFilters, rpcFilters, type DateRange, type Filters } from "@hntn/sigmere";

type SP = Record<string, string | string[] | undefined> | URLSearchParams;

/** The one server-side entry point: URL → filters, date window, and the p_f every report RPC takes. */
export function pageFilters(sp: SP): { f: Filters; range: DateRange; pf: Record<string, string> } {
  const f = parseFilters(sp);
  return { f, range: filterRange(f), pf: rpcFilters(f) };
}
