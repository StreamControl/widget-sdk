// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import { ComponentFrameHost } from "../host";
import { COMPONENT_PROTOCOL } from "../protocol";
import { installComponentSdk, type ComponentHostWindow } from "../runtime";

/** Lays the page out: jsdom has no layout, so each element's rectangle comes from its `data-rect`. */
function measure(html: string) {
  document.body.innerHTML = html;
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    const [x, y, width, height] = (this.getAttribute("data-rect") ?? "0 0 0 0")
      .split(" ")
      .map(Number);
    return new DOMRect(x, y, width, height);
  });
  const onBounds = vi.fn();
  const frame = new ComponentFrameHost({ onBounds });
  let listener: ((event: { source: unknown; data: unknown }) => void) | null = null;
  const parent = { postMessage: (message: unknown) => frame.receive(message) };
  frame.attach({ postMessage: (data) => listener?.({ source: parent, data }) });
  const host: ComponentHostWindow = {
    parent,
    document,
    addEventListener: (_type, handler) => {
      listener = handler;
    },
  };
  const sdk = installComponentSdk(host);
  frame.measure();
  expect(onBounds).not.toHaveBeenCalled();
  sdk.defineComponent({});
  frame.measure();
  return onBounds.mock.calls[0][0] as unknown;
}

class FakeRect {
  constructor(
    readonly left: number,
    readonly top: number,
    readonly width: number,
    readonly height: number,
  ) {}
  get right() {
    return this.left + this.width;
  }
  get bottom() {
    return this.top + this.height;
  }
}
vi.stubGlobal("DOMRect", FakeRect);

afterEach(() => vi.restoreAllMocks());

describe("measure", () => {
  it("answers with the rectangle around what is drawn, not around empty containers", () => {
    const bounds = measure(
      `<div data-rect="0 0 1024 768">
         <div style="background-color: #252a34" data-rect="700 300 300 100"></div>
         <img data-rect="690 320 40 40">
       </div>`,
    );

    expect(bounds).toEqual({ x: 690, y: 300, width: 310, height: 100 });
  });

  it("cuts the part outside the page and skips hidden elements", () => {
    const bounds = measure(
      `<img data-rect="1000 10 100 20">
       <div style="opacity: 0"><img data-rect="0 0 10 10"></div>
       <img style="display: none" data-rect="0 0 10 10">
       <img style="visibility: hidden" data-rect="0 0 10 10">`,
    );

    expect(bounds).toEqual({ x: 1000, y: 10, width: 24, height: 20 });
  });

  it("answers null while nothing is drawn", () => {
    expect(measure(`<div data-rect="0 0 1024 768"></div>`)).toBeNull();
  });

  it("drops a reply that is not a rectangle", () => {
    const onBounds = vi.fn();
    new ComponentFrameHost({ onBounds }).receive({
      protocol: COMPONENT_PROTOCOL,
      type: "bounds",
      bounds: { x: "0", y: 0, width: 1, height: 1 },
    });

    expect(onBounds).toHaveBeenCalledWith(null);
  });
});
