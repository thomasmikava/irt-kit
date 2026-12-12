import type { Coefficients, ItemParameters } from "./types.js";

export function validateItem({ a, b, c, d = 1 }: Coefficients): void {
	if (!Number.isFinite(a) || a <= 0) throw new RangeError("a must be finite and positive");
	if (!Number.isFinite(b)) throw new RangeError("b must be finite");
	if (!Number.isFinite(c) || c < 0 || c >= 1) throw new RangeError("c must be in [0, 1)");
	if (!Number.isFinite(d) || d <= c || d > 1) throw new RangeError("d must be in (c, 1]");
}

export function logistic(x: number): number {
	return 1 / (1 + Math.exp(-x));
}

/** Probability of a correct response on the logistic scale. The 3PL ceiling is 1. */
export function probability(theta: number, item: Coefficients | ItemParameters): number {
	validateItem(item);
	if (!Number.isFinite(theta)) throw new RangeError("theta must be finite");
	const { a, b, c, d = 1 } = item;
	const link = logistic(a * (theta - b));
	return link === 1 ? d : c + (d - c) * link;
}

// log(1 + exp(x)) without overflow, even for very steep fixed items.
function softplus(x: number): number {
	return Math.max(0, x) + Math.log1p(Math.exp(-Math.abs(x)));
}

export function logRight(x: number, { c, d = 1 }: Coefficients): number {
	if (c === 0) return Math.log(d) - softplus(-x);
	return Math.log(c + (d - c) * logistic(x));
}

export function logWrong(x: number, { c, d = 1 }: Coefficients): number {
	// Compute the small tail directly even when the success probability rounds to one.
	if (d === 1) return Math.log1p(-c) - softplus(x);
	return Math.log(1 - d + (d - c) * logistic(-x));
}
