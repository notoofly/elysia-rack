import type { FieldDescriptor } from "./adapters/index.ts";
import type { RowData } from "./json.ts";
import type { RackTreeNode } from "./registry.ts";
import type { Rack } from "./types/index.ts";

/**
 * Registry key shared with `ReactRack.PAGE` (src/react/types.ts).
 * `Symbol.for` makes both sides resolve to the same symbol
 * without a runtime dependency from rack to react.
 * Must stay in sync.
 */
export const PANEL_PAGE_KEY = "@elysia-panel/react";

/** Only expose a relation if a table, form or explicit filter uses it. */
export function panelFieldConfig(
  fields: Rack.CrudMetadata["fields"],
  hiddenFields?: readonly string[],
  filterable?: readonly string[],
): Rack.CrudMetadata["fields"] {
  if (!fields) return fields;
  const result = { ...fields };
  for (const [name, field] of Object.entries(fields)) {
    if (!field?.relation || filterable?.includes(name)) continue;
    if (hiddenFields?.includes(name) || (field.hideInTable && (field.hideInForm || field.readOnly))) {
      const { relation, ...display } = field;
      result[name] = display;
    }
  }
  return result;
}

export interface PanelPageProps {
  racks?: RackTreeNode[];
  resource: string;
  metadata?: Rack.CrudMetadata;
  actions?: readonly Rack.CrudAction[];
  query?: Rack.CrudQueryOptions;
  operations?: Rack.CrudOperationsOptions;
  primaryKey?: string;
  params?: Record<string, string>;
  queryUrl?: string;
  fields?: FieldDescriptor[];
  softDelete?: boolean;
  deletedAtField?: string;
  load?: (input: Record<string, string>) => Promise<{
    data: RowData[];
    total: number;
  }>;
}

/**
 * Build a page descriptor for the React panel,
 * equivalent to `page(path, props)` from `elysia-rack/react`.
 */
export function panelPage(path: string, props: PanelPageProps) {
  return {
    [Symbol.for(PANEL_PAGE_KEY)]: true as const,
    path,
    props,
  };
}
