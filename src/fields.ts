import type { ComponentFieldValue, ComponentListItem } from "./protocol";

/** The most records a list may hold when its manifest sets no `maxItems`; the API's limit too. */
export const MAX_LIST_ITEMS = 100;

/** What {@link componentFieldValues} reads of a manifest's field. */
export interface ComponentFieldShape {
  type: string;
  default?: ComponentFieldValue;
  options?: readonly { value: string }[];
  min?: number;
  max?: number;
  fields?: Record<string, ComponentFieldShape>;
  maxItems?: number;
}

/** True if a stored value suits a field other than a list; a new version may have changed the field since. */
function suits(field: ComponentFieldShape, value: unknown): value is string | number | boolean {
  if (field.type === "color") return typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value);
  // The rich text editor's JSON, as the API checked it.
  if (field.type === "richText") return typeof value === "string";
  if (typeof value !== field.type) return false;
  if (typeof value === "number" && field.min !== undefined && field.max !== undefined)
    return value >= field.min && value <= field.max;
  return !field.options || field.options.some((option) => option.value === value);
}

/** The records of a list, each with the defaults of the fields it leaves out. */
function listItems(field: ComponentFieldShape, value: unknown): ComponentListItem[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((item) => typeof item === "object" && item !== null && !Array.isArray(item))
    .slice(0, field.maxItems ?? MAX_LIST_ITEMS)
    .map((item) => componentFieldValues(field.fields, item) as ComponentListItem);
}

/**
 * The values a component receives: the streamer's own where they suit the manifest's fields, the
 * defaults elsewhere. A list is always there, empty at least; a button has no value.
 */
export function componentFieldValues(
  fields: Record<string, ComponentFieldShape> | undefined,
  own: Record<string, unknown>,
): Record<string, ComponentFieldValue> {
  const values: Record<string, ComponentFieldValue> = {};
  for (const [name, field] of Object.entries(fields ?? {})) {
    if (field.type === "button") continue;
    const value = own[name];
    if (field.type === "list")
      values[name] = listItems(field, Array.isArray(value) ? value : field.default);
    else if (suits(field, value)) values[name] = value;
    else if (field.default !== undefined) values[name] = field.default;
  }

  return values;
}
