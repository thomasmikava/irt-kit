import { logRight, logWrong, validateItem } from "./model.js";
import { indexResponses, validateId } from "./data.js";
import type { User } from "./data.js";
import type {
	Coefficients,
	Id,
	ItemParameters,
	ResponseRecord,
	ScoringOptions,
} from "./types.js";

export interface Grid {
	theta: Float64Array;
	logWeights: Float64Array;
}

export interface Counts {
	correct: Float64Array;
	total: Float64Array;
}

interface ScoreInput {
	grid: Grid;
	items: readonly ItemParameters[];
	users: User[];
	counts?: Counts[];
}

interface Scores {
	abilities: Map<Id, number>;
	logLikelihood: number;
}

/** Equally spaced quadrature with normalized standard normal weights. */
export function normalGrid({ quadraturePoints: n = 81 }: ScoringOptions): Grid {
	if (!Number.isInteger(n) || n < 11 || n > 4097) {
		throw new RangeError("quadraturePoints must be an integer between 11 and 4097");
	}
	const theta = Float64Array.from({ length: n }, (_, i) => (6 * (2 * i - n + 1)) / (n - 1));
	const logWeights = theta.map((t) => -0.5 * t * t);
	const normalizer = Math.log(logWeights.reduce((sum, x) => sum + Math.exp(x), 0));
	return { theta, logWeights: logWeights.map((x) => x - normalizer) };
}

function logProbabilities({ a, b, c }: Coefficients, theta: Float64Array): Float64Array[] {
	return [
		theta.map((t) => logWrong(a * (t - b), c)),
		theta.map((t) => logRight(a * (t - b), c)),
	];
}

/** E-step. Reuse one posterior vector, accumulating item counts only when fitting. */
export function score({ grid, items, users, counts }: ScoreInput): Scores {
	const { theta, logWeights } = grid;
	const logs = items.map((item) => logProbabilities(item, theta));
	const posterior = new Float64Array(theta.length);
	const abilities = new Map<Id, number>();
	let logLikelihood = 0;

	for (const { id, indices, scores } of users) {
		posterior.set(logWeights);
		for (let r = 0; r < indices.length; r++) {
			const row = logs[indices[r]][scores[r]];
			for (let k = 0; k < theta.length; k++) posterior[k] += row[k];
		}
		let peak = -Infinity;
		for (let k = 0; k < theta.length; k++) peak = Math.max(peak, posterior[k]);
		if (!Number.isFinite(peak)) {
			throw new RangeError("Response likelihood is outside the numeric range");
		}
		let sum = 0;
		for (let k = 0; k < theta.length; k++) {
			posterior[k] = Math.exp(posterior[k] - peak);
			sum += posterior[k];
		}
		logLikelihood += peak + Math.log(sum);
		let mean = 0;
		for (let k = 0; k < theta.length; k++) {
			posterior[k] /= sum;
			mean += theta[k] * posterior[k];
		}
		abilities.set(id, mean);

		if (!counts) continue;
		for (let r = 0; r < indices.length; r++) {
			const { total, correct } = counts[indices[r]];
			for (let k = 0; k < theta.length; k++) {
				total[k] += posterior[k];
				correct[k] += scores[r] * posterior[k];
			}
		}
	}
	return { abilities, logLikelihood };
}

export interface AbilityInput extends ScoringOptions {
	items: readonly ItemParameters[];
	responses: readonly ResponseRecord[];
}

/** Score a batch without recalibrating the supplied item bank. */
export function estimateAbilities({
	responses,
	items,
	...options
}: AbilityInput): Map<Id, number> {
	const grid = normalGrid(options);
	const { questions, users } = indexResponses(responses);
	const bank = new Map<Id, ItemParameters>();
	for (const item of items) {
		validateId(item.id);
		validateItem(item);
		if (bank.has(item.id)) throw new RangeError(`Duplicate item ${item.id}`);
		bank.set(item.id, item);
	}
	const ordered = questions.map(({ id }) => {
		const item = bank.get(id);
		if (!item) throw new RangeError(`Missing item parameters for question ${id}`);
		return item;
	});
	return score({ grid, items: ordered, users }).abilities;
}
