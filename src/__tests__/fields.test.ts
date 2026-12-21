import { describe, expect, it } from "vite-plus/test";

import { componentFieldValues, type ComponentFieldShape } from "../fields";

const fields: Record<string, ComponentFieldShape> = {
  title: { type: "string", default: "Goals" },
  side: { type: "string", default: "left", options: [{ value: "left" }, { value: "right" }] },
  accent: { type: "color", default: "#112233" },
  opacity: { type: "number", default: 85, min: 0, max: 100 },
  goals: {
    type: "list",
    maxItems: 2,
    default: [{ name: "First" }],
    fields: {
      name: { type: "string", default: "Goal" },
      done: { type: "boolean", default: false },
      color: { type: "color" },
    },
  },
  play: { type: "button" },
};

describe("componentFieldValues", () => {
  it("gives every setting its default, and a button nothing", () => {
    expect(componentFieldValues(fields, {})).toEqual({
      title: "Goals",
      side: "left",
      accent: "#112233",
      opacity: 85,
      goals: [{ name: "First", done: false }],
    });
  });

  it("keeps the values that suit and replaces the others with the default", () => {
    const own = { title: "", side: "top", accent: "red", opacity: 101, play: true, old: 1 };

    expect(componentFieldValues(fields, own)).toMatchObject({
      title: "",
      side: "left",
      accent: "#112233",
      opacity: 85,
    });
    expect(componentFieldValues(fields, { accent: "#ABCDEF", opacity: 0 })).toMatchObject({
      accent: "#ABCDEF",
      opacity: 0,
    });
  });

  it("keeps a list's order, fills each record's gaps and cuts what is over the limit", () => {
    const goals = [{ name: "B", color: "#000000" }, "junk", { name: 5, done: true }, { name: "C" }];

    expect(componentFieldValues(fields, { goals }).goals).toEqual([
      { name: "B", done: false, color: "#000000" },
      { name: "Goal", done: true },
    ]);
    expect(componentFieldValues(fields, { goals: [] }).goals).toEqual([]);
  });
});

describe("a rich text field", () => {
  it("keeps the editor's JSON and falls back to the default for any other value", () => {
    const text: Record<string, ComponentFieldShape> = {
      text: { type: "richText", default: '{"root":{"children":[]}}' },
    };

    expect(componentFieldValues(text, { text: '{"root":{"children":[1]}}' })).toEqual({
      text: '{"root":{"children":[1]}}',
    });
    expect(componentFieldValues(text, { text: 5 })).toEqual({ text: '{"root":{"children":[]}}' });
  });
});
