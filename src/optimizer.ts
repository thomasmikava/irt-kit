import { logistic, logRight, logWrong } from "./model.js";
import type { Counts } from "./scoring.js";
import type { Coefficients } from "./types.js";

interface ItemData extends Counts {
	theta: Float64Array;
	fitUpper: boolean;
}

type Parameters = Required<Coefficients>;

// Beta(20, 2) has mode 0.95. The 3PL fixes d at 1 and omits this prior.
const upperPower = 19;
export const initialUpper = upperPower / (upperPower + 1);

// Gamma(5, rate 4) on a, Normal(0, 2²) on b, Beta(3, 9) on c.
// Reject moves outside the valid region before evaluating the likelihood.
function objective(item: Parameters, data: ItemData): number {
	const { a, b, c, d } = item;
	if (!(a > 0 && c > 0 && c < d && (data.fitUpper ? d < 1 : d === 1))) return -Infinity;
	let value = 4 * (Math.log(a) - a) - (b * b) / 8 + 2 * Math.log(c) + 8 * Math.log1p(-c);
	if (data.fitUpper) value += upperPower * Math.log(d) + Math.log1p(-d);
	const { theta, total, correct } = data;
	for (let k = 0; k < theta.length; k++) {
		const x = a * (theta[k] - b);
		value += correct[k] * logRight(x, item) + (total[k] - correct[k]) * logWrong(x, item);
	}
	return value;
}

/** Solve (Fisher information - log-prior Hessian) * step = penalized score. */
function direction({ a, b, c, d }: Parameters, data: ItemData): Parameters {
	const { theta, total, correct, fitUpper } = data;
	let ga = 4 / a - 4;
	let gb = -b / 4;
	let gc = 2 / c - 8 / (1 - c);
	let gd = fitUpper ? upperPower / d - 1 / (1 - d) : 0;
	let aa = 4 / (a * a);
	let bb = 1 / 4;
	let cc = 2 / (c * c) + 8 / ((1 - c) * (1 - c));
	let dd = fitUpper ? upperPower / (d * d) + 1 / ((1 - d) * (1 - d)) : 0;
	let ab = 0;
	let ac = 0;
	let bc = 0;
	let ad = 0;
	let bd = 0;
	let cd = 0;

	for (let k = 0; k < theta.length; k++) {
		const distance = theta[k] - b;
		const link = logistic(a * distance);
		const p = c + (d - c) * link;
		const residual = correct[k] - total[k] * p;
		const weight = total[k] * p * (1 - p);
		// Derivatives of log(p / (1 - p)). For 3PL cancel the factor
		// (1 - link) analytically, including where link rounds to one.
		let da: number, db: number, dc: number;
		if (fitUpper) {
			const pq = p * (1 - d + (d - c) * (1 - link));
			const slope = ((d - c) * link * (1 - link)) / pq;
			da = distance * slope;
			db = -a * slope;
			dc = (1 - link) / pq;
			const derivativeD = link / pq;
			gd += residual * derivativeD;
			ad += weight * da * derivativeD;
			bd += weight * db * derivativeD;
			cd += weight * dc * derivativeD;
			dd += weight * derivativeD * derivativeD;
		} else {
			da = (distance * link) / p;
			db = (-a * link) / p;
			dc = 1 / ((1 - c) * p);
		}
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
	cc -= (bc * bc) / bb;
	gc -= (bc * gb) / bb;
	let stepD = 0;
	if (fitUpper) {
		bd -= (ab * ad) / aa;
		cd -= (ac * ad) / aa;
		dd -= (ad * ad) / aa;
		gd -= (ad * ga) / aa;
		cd -= (bc * bd) / bb;
		dd -= (bd * bd) / bb;
		gd -= (bd * gb) / bb;
		stepD = (gd - (cd * gc) / cc) / (dd - (cd * cd) / cc);
	}
	const stepC = (gc - cd * stepD) / cc;
	const stepB = (gb - bc * stepC - bd * stepD) / bb;
	const stepA = (ga - ab * stepB - ac * stepC - ad * stepD) / aa;
	return { a: stepA, b: stepB, c: stepC, d: stepD };
}

/** Generalized M-step. Backtrack until the expected log posterior increases. */
export function updateItem(initial: Parameters, data: ItemData): Parameters {
	let current = initial;
	let value = objective(current, data);
	for (let iteration = 0; iteration < 10; iteration++) {
		const step = direction(current, data);
		const change = Math.max(
			Math.abs(step.a),
			Math.abs(step.b),
			Math.abs(step.c),
			Math.abs(step.d)
		);
		if (!Number.isFinite(change)) throw new RangeError("Non-finite Fisher scoring step");
		if (change < 1e-9) break;
		let scale = 1;
		while (scale >= 1e-9 && scale * change >= 1e-9) {
			const candidate = {
				a: current.a + scale * step.a,
				b: current.b + scale * step.b,
				c: current.c + scale * step.c,
				d: current.d + scale * step.d,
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
