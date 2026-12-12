import { logistic, logRight, logWrong } from "./model.js";
import type { Counts } from "./scoring.js";
import type { Coefficients } from "./types.js";

interface ItemData extends Counts {
	theta: Float64Array;
}

// Independent Gamma(5, rate 4), Normal(0, 2²) and Beta(3, 9) log priors,
// up to additive constants. They keep sparse and constant items estimable.
function objective({ a, b, c }: Coefficients, data: ItemData): number {
	if (!(a > 0 && c > 0 && c < 1)) return -Infinity;
	let value = 4 * (Math.log(a) - a) - (b * b) / 8 + 2 * Math.log(c) + 8 * Math.log1p(-c);
	const { theta, total, correct } = data;
	for (let k = 0; k < theta.length; k++) {
		const x = a * (theta[k] - b);
		value += correct[k] * logRight(x, c) + (total[k] - correct[k]) * logWrong(x, c);
	}
	return value;
}

/** Solve (Fisher information - log-prior Hessian) * step = penalized score. */
function direction({ a, b, c }: Coefficients, data: ItemData): Coefficients {
	const { theta, total, correct } = data;
	let ga = 4 / a - 4;
	let gb = -b / 4;
	let gc = 2 / c - 8 / (1 - c);
	let aa = 4 / (a * a);
	let bb = 1 / 4;
	let cc = 2 / (c * c) + 8 / ((1 - c) * (1 - c));
	let ab = 0;
	let ac = 0;
	let bc = 0;

	for (let k = 0; k < theta.length; k++) {
		const distance = theta[k] - b;
		const link = logistic(a * distance);
		const p = c + (1 - c) * link;
		// Derivatives of log(p / (1 - p)), shared by the score and information.
		const da = (distance * link) / p;
		const db = (-a * link) / p;
		const dc = 1 / ((1 - c) * p);
		const residual = correct[k] - total[k] * p;
		const weight = total[k] * p * (1 - p);
		ga += residual * da;
		gb += residual * db;
		gc += residual * dc;
		aa += weight * da * da;
		ab += weight * da * db;
		ac += weight * da * dc;
		bb += weight * db * db;
		bc += weight * db * dc;
		cc += weight * dc * dc;
	}

	// Symmetric elimination. The prior contributes positive diagonal curvature.
	bb -= (ab * ab) / aa;
	bc -= (ab * ac) / aa;
	cc -= (ac * ac) / aa;
	gb -= (ab * ga) / aa;
	gc -= (ac * ga) / aa;
	const stepC = (gc - (bc * gb) / bb) / (cc - (bc * bc) / bb);
	const stepB = (gb - bc * stepC) / bb;
	const stepA = (ga - ab * stepB - ac * stepC) / aa;
	return { a: stepA, b: stepB, c: stepC };
}

/** Generalized M-step. Backtrack until the expected log posterior increases. */
export function updateItem(initial: Coefficients, data: ItemData): Coefficients {
	let current = initial;
	let value = objective(current, data);
	for (let iteration = 0; iteration < 10; iteration++) {
		const step = direction(current, data);
		const change = Math.max(Math.abs(step.a), Math.abs(step.b), Math.abs(step.c));
		if (!Number.isFinite(change)) throw new RangeError("Non-finite Fisher scoring step");
		if (change < 1e-9) break;
		let scale = 1;
		while (scale >= 1e-9 && scale * change >= 1e-9) {
			const candidate = {
				a: current.a + scale * step.a,
				b: current.b + scale * step.b,
				c: current.c + scale * step.c,
			};
			const next = objective(candidate, data);
			if (next > value) {
				current = candidate;
				value = next;
				break;
			}
			scale /= 2;
		}
		if (scale * change < 1e-9 || scale < 1e-9) break;
	}
	return current;
}
