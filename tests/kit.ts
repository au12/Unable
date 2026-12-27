/** The smallest test kit that does the job. */
interface T {
  name: string;
  fn: () => void | Promise<void>;
}
export const all: T[] = [];
export const test = (name: string, fn: T["fn"]) => void all.push({ name, fn });
export function ok(v: unknown, msg = "expected something true"): asserts v {
  if (!v) throw new Error(msg);
}
export const near = (a: number, b: number, tol: number, what = "") => ok(Math.abs(a - b) <= tol, `${what} ${a.toFixed(2)} is not within ${tol} of ${b}`);
