import { componentSdkModuleSource } from "../runtime";

/**
 * One of the functions the SDK serves inside the widget's frame, evaluated from the served text alone:
 * it fails if the function uses anything outside its body.
 */
export function servedExport<T>(name: string): T {
  const lines = componentSdkModuleSource().split("\n");
  const start = lines.findIndex((line) => line.startsWith(`export const ${name} = (`));
  const end = lines.findIndex((line, index) => index > start && line.startsWith("export "));
  const body = lines.slice(start, end).join("\n").replace(`export const ${name} = `, "return ");
  return new Function(body)() as T;
}
