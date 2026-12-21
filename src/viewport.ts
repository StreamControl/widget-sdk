/** Components are designed at 1920x1080: this is the short side of that design. */
export const DESIGN_SHORT_SIDE = 1080;

/**
 * The drawing area a component gets for the OBS visible area: its short side is always 1080 design
 * pixels, scaled to the real resolution. A horizontal overlay gives 1920x1080, a vertical one
 * 1080x1920, a 4K one 1920x1080 drawn at twice the size.
 */
export function componentViewport(box: { width: number; height: number }) {
  const shortSide = Math.min(box.width, box.height);
  const scale = shortSide > 0 ? shortSide / DESIGN_SHORT_SIDE : 1;
  return {
    scale,
    width: Math.round(box.width / scale),
    height: Math.round(box.height / scale),
  };
}
