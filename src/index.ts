import { installComponentSdk } from "./runtime";
import type { ComponentDefinition, ComponentOptions, ComponentSdk } from "./types";

export * from "./fields";
export * from "./frame";
export * from "./host";
export * from "./protocol";
export * from "./rich-text";
export * from "./timer";
export * from "./sdk-types";
export {
  COMPONENT_TEST_PAGE_NAME,
  WIDGET_TEST_PAGE_NAME,
  componentTestPageSource,
  type ComponentTest,
} from "./test-page";
export * from "./viewport";
export * from "./types";
export { componentSdkModuleSource, installComponentSdk } from "./runtime";
export type { ComponentHostWindow } from "./runtime";

let installed: ComponentSdk | null = null;

/**
 * Declares a widget's methods. Inside the OBS page's iframe the import map points this package at
 * the served module; a component that bundles the package gets the same runtime from here.
 */
export function defineWidget(definition: ComponentDefinition, options?: ComponentOptions): void {
  installed ??= installComponentSdk(window);
  installed.defineComponent(definition, options);
}

/** {@link defineWidget} under its name from before the rename; widgets that call it keep working. */
export const defineComponent = defineWidget;
