import { recommendedPoints } from "./quadrature.js";
import { learnerPosterior } from "./scoring.js";
import type { LearnerPosterior, SingleAbilityInput } from "./scoring.js";
import type { Id, ItemParameters } from "./types.js";

export interface SelectionInput extends SingleAbilityInput {
	/** Default: maximize the expected decrease in posterior variance. */
	criterion?: "expectedReduction" | "probabilityOfReduction";
}

export interface ItemSelection {
	questionId: Id;
	/** Predictive probability, integrated over the learner's current posterior. */
	probabilityCorrect: number;
	currentVariance: number;
	expectedVariance: number;
	/** Expected decrease in variance, in squared ability units. */
	varianceReduction: number;
	/** Probability that the next posterior variance will be strictly lower. */
	probabilityOfReduction: number;
}

interface SelectionState extends LearnerPosterior {
	variance: number;
}

function evaluate(
	{ id, a, b, c, d = 1 }: ItemParameters,
	state: SelectionState
): ItemSelection {
	const { theta, weights, mean, variance } = state;
	// Accumulate the mass and first two moments of theta - mean for each
	// possible answer. Compute the small tail directly when p rounds to 1.
	let right = 0,
		rightFirst = 0,
		rightSecond = 0;
	let wrong = 0,
		wrongFirst = 0,
		wrongSecond = 0;
	for (let k = 0; k < theta.length; k++) {
		const x = a * (theta[k] - b);
		const offset = theta[k] - mean;
		const tail = Math.exp(-Math.abs(x));
		const large = 1 / (1 + tail);
		const small = tail * large;
		const yes = weights[k] * (c + (d - c) * (x < 0 ? small : large));
		const no = weights[k] * (1 - d + (d - c) * (x < 0 ? large : small));
		right += yes;
		rightFirst += yes * offset;
		rightSecond += yes * offset * offset;
		wrong += no;
		wrongFirst += no * offset;
		wrongSecond += no * offset * offset;
	}

	const p = right / (right + wrong);
	const q = wrong / (right + wrong);
	let varianceReduction = 0;
	let probabilityOfReduction = 0;
	if (right > 0 && wrong > 0) {
		const rightShift = rightFirst / right;
		const wrongShift = wrongFirst / wrong;
		// Total variance: the expected drop equals the variance of the two
		// conditional means. This avoids subtracting nearly equal variances.
		varianceReduction = Math.min(variance, p * q * (rightShift - wrongShift) ** 2);
		const varianceRight = rightSecond / right - rightShift ** 2;
		const varianceWrong = wrongSecond / wrong - wrongShift ** 2;
		// Compare both outcomes with the prior variance on this same grid.
		// A change within floating-point precision counts as no improvement.
		const threshold =
			((rightSecond + wrongSecond) / (right + wrong)) * (1 - 64 * Number.EPSILON);
		if (varianceRight < threshold && varianceWrong < threshold) probabilityOfReduction = 1;
		else if (varianceRight < threshold) probabilityOfReduction = p;
		else if (varianceWrong < threshold) probabilityOfReduction = q;
	}

	return {
		questionId: id,
		probabilityCorrect: p,
		currentVariance: variance,
		expectedVariance: variance - varianceReduction,
		varianceReduction,
		probabilityOfReduction,
	};
}

/** Choose one unanswered item. An empty history uses the standard normal prior. */
export function selectNextItem(input: SelectionInput): ItemSelection | null {
	const { criterion = "expectedReduction" } = input;
	if (criterion !== "expectedReduction" && criterion !== "probabilityOfReduction") {
		throw new RangeError("Unknown selection criterion");
	}

	const posterior = learnerPosterior(input);
	const { weights, mean, theta, answers } = posterior;
	const variance = weights.reduce((sum, w, k) => sum + w * (theta[k] - mean) ** 2, 0);
	const state = { ...posterior, variance };
	// A steep candidate can have a narrower transition than the current grid
	// resolves. Refine its integration without changing the learner's reported
	// uncertainty or the scores of other candidates.
	const refined = new Map<number, SelectionState>();
	let best: ItemSelection | null = null;
	for (const item of input.items) {
		if (answers.has(item.id)) continue;
		const points = input.quadraturePoints ?? recommendedPoints(item.a ** 2);
		let current = state;
		if (points > theta.length) {
			let finer = refined.get(points);
			if (!finer) {
				finer = {
					...learnerPosterior({ ...input, quadraturePoints: points }),
					variance,
				};
				refined.set(points, finer);
			}
			current = finer;
		}
		const candidate = evaluate(item, current);
		if (
			best &&
			criterion === "probabilityOfReduction" &&
			candidate.probabilityOfReduction !== best.probabilityOfReduction
		) {
			if (candidate.probabilityOfReduction > best.probabilityOfReduction)
				best = candidate;
		} else if (!best || candidate.varianceReduction > best.varianceReduction) {
			best = candidate;
		}
	}
	return best;
}
