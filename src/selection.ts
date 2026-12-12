import { logistic } from "./model.js";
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

function evaluate({ id, a, b, c }: ItemParameters, state: SelectionState): ItemSelection {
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
		const d = theta[k] - mean;
		const yes = weights[k] * (c + (1 - c) * logistic(x));
		const no = weights[k] * (1 - c) * logistic(-x);
		right += yes;
		rightFirst += yes * d;
		rightSecond += yes * d * d;
		wrong += no;
		wrongFirst += no * d;
		wrongSecond += no * d * d;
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
		// Treat differences at floating-point precision as no improvement.
		const threshold = variance * (1 - 64 * Number.EPSILON);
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
	let best: ItemSelection | null = null;
	for (const item of input.items) {
		if (answers.has(item.id)) continue;
		const candidate = evaluate(item, state);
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
