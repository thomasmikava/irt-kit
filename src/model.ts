import type { Coefficients } from "./types.js";

export function validateItem({ a, b, c }: Coefficients): void {
	if (!Number.isFinite(a) || a <= 0) throw new RangeError("a must be finite and positive");
	if (!Number.isFinite(b)) throw new RangeError("b must be finite");
	if (!Number.isFinite(c) || c < 0 || c >= 1) throw new RangeError("c must be in [0, 1)");
}

export function logistic(x: number): number {
	return 1 / (1 + Math.exp(-x));
}

/** Probability of a correct response on the logistic scale (D = 1). */
export function probability3PL(theta: number, item: Coefficients): number {
	validateItem(item);
	if (!Number.isFinite(theta)) throw new RangeError("theta must be finite");
	const { a, b, c } = item;
	return c + (1 - c) * logistic(a * (theta - b));
}

// log(1 + exp(x)) without overflow, even for very steep fixed items.
function softplus(x: number): number {
	return Math.max(0, x) + Math.log1p(Math.exp(-Math.abs(x)));
}

export function logRight(x: number, c: number): number {
	return c === 0 ? -softplus(-x) : Math.log(c + (1 - c) * logistic(x));
}

export function logWrong(x: number, c: number): number {
	return Math.log1p(-c) - softplus(x);
}
