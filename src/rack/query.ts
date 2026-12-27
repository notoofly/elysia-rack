import type { JsonValue } from "./json.ts";
import type { Rack } from "./types/index.ts";

/**
 * Normalized list query produced by {@link parseListQuery}.
 */
export interface ParsedListQuery {
  search?: { value: string; fields: readonly string[] };
  filters: Record<string, JsonValue>;
  sort?: { field: string; direction: Rack.CrudSortDirection };
  page: number;
  limit: number;
  /** Include soft-deleted rows (only meaningful with `softDelete`). */
  includeDeleted?: boolean;
}

/**
 * Parse raw URL/body input into a normalized list query,
 * honoring `CrudQueryOptions` whitelists and pagination.
 */
export function parseListQuery(
  raw: Record<string, JsonValue>,
  queryOptions?: Rack.CrudQueryOptions,
): ParsedListQuery {
  const pagination = queryOptions?.pagination ?? {};
  const max = pagination.max ?? 100;
  const fallbackLimit = pagination.default ?? 20;

  const configuredMax = Number.isSafeInteger(max) && max > 0 ? max : 100;
  const limitInput = raw["limit"] ?? raw["perPage"] ?? fallbackLimit;
  const requestedLimit = typeof limitInput === "string" || typeof limitInput === "number"
    ? Number(limitInput)
    : NaN;
  const limit = Number.isSafeInteger(requestedLimit) && requestedLimit > 0
    ? Math.min(requestedLimit, configuredMax)
    : 1;
  const pageInput = raw["page"] ?? 1;
  const requestedPage = typeof pageInput === "string" || typeof pageInput === "number"
    ? Number(pageInput)
    : NaN;
  const page = Number.isSafeInteger(requestedPage) && requestedPage > 0 &&
      (requestedPage - 1) <= Math.floor(Number.MAX_SAFE_INTEGER / limit)
    ? requestedPage
    : 1;

  const search =
    typeof raw["search"] === "string" && raw["search"].length > 0
      ? {
          value: raw["search"],
          fields: queryOptions?.searchable ?? [],
        }
      : undefined;

  const requestedSort =
    typeof raw["sort"] === "string" && raw["sort"].length > 0
      ? raw["sort"]
      : undefined;
  const requestedDirection =
    raw["order"] === "asc" || raw["order"] === "desc"
      ? raw["order"]
      : raw["direction"] === "asc" || raw["direction"] === "desc"
        ? raw["direction"]
        : undefined;
  const sortField =
    requestedSort !== undefined &&
    (queryOptions?.sortable === undefined ||
      queryOptions.sortable.includes(requestedSort))
      ? requestedSort
      : queryOptions?.defaultSort?.field;
  const sort =
    sortField !== undefined
      ? {
          field: sortField,
          direction:
            requestedDirection ??
            queryOptions?.defaultSort?.direction ??
            ("asc" as const),
        }
      : undefined;

  const includeDeleted =
    raw["includeDeleted"] === true ||
    raw["includeDeleted"] === "true" ||
    raw["includeDeleted"] === 1 ||
    raw["includeDeleted"] === "1";

  const reserved = new Set([
    "search",
    "sort",
    "order",
    "direction",
    "page",
    "limit",
    "perPage",
    "includeDeleted",
  ]);
  const filters: Record<string, JsonValue> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (reserved.has(key)) continue;
    if (
      queryOptions?.filterable !== undefined &&
      !queryOptions.filterable.includes(key)
    )
      continue;
    filters[key] = value;
  }

  return includeDeleted
    ? { search, filters, sort, page, limit, includeDeleted }
    : { search, filters, sort, page, limit };
}
