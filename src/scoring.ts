import { logRight, logWrong, validateItem } from "./model.js";
import { addAnswer, compareIds, indexResponses, validateId } from "./data.js";
import type { User } from "./data.js";
import type {
	Answer,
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

interface PosteriorSummary {
	mean: number;
	logLikelihood: number;
}

/** Normalize the log weights in place and return their EAP and log evidence. */
function normalize(posterior: Float64Array, theta: Float64Array): PosteriorSummary {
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
	let mean = 0;
	for (let k = 0; k < theta.length; k++) {
		posterior[k] /= sum;
		mean += theta[k] * posterior[k];
	}
	return { mean, logLikelihood: peak + Math.log(sum) };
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
		const result = normalize(posterior, theta);
		logLikelihood += result.logLikelihood;
		abilities.set(id, result.mean);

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

export interface SingleAbilityInput extends ScoringOptions {
	items: readonly ItemParameters[];
	responses: readonly Answer[];
}

export interface AbilityInput extends SingleAbilityInput {
	responses: readonly ResponseRecord[];
}

function indexBank(items: readonly ItemParameters[]): Map<Id, ItemParameters> {
	const bank = new Map<Id, ItemParameters>();
	for (const item of items) {
		validateId(item.id);
		validateItem(item);
		if (bank.has(item.id)) throw new RangeError(`Duplicate item ${item.id}`);
		bank.set(item.id, item);
	}
	return bank;
}

function getItem(bank: Map<Id, ItemParameters>, id: Id): ItemParameters {
	const item = bank.get(id);
	if (!item) throw new RangeError(`Missing item parameters for question ${id}`);
	return item;
}

export interface LearnerPosterior {
	theta: Float64Array;
	weights: Float64Array;
	mean: number;
	answers: Map<Id, number>;
}

/** Keep the full posterior for adaptive selection. An empty history gives the prior. */
export function learnerPosterior(input: SingleAbilityInput): LearnerPosterior {
	const { responses, items } = input;
	const { theta, logWeights } = normalGrid(input);
	const bank = indexBank(items);
	const answers = new Map<Id, number>();
	const userId = responses[0]?.userId;
	if (userId !== undefined) validateId(userId);
	for (const answer of responses) {
		if (answer.userId !== userId)
			throw new RangeError("Expected answers from a single user");
		addAnswer(answers, answer);
	}

	for (const id of [...answers.keys()].sort(compareIds)) {
		const { a, b, c } = getItem(bank, id);
		const logResponse = answers.get(id) ? logRight : logWrong;
		for (let k = 0; k < theta.length; k++) {
			logWeights[k] += logResponse(a * (theta[k] - b), c);
		}
	}
	const { mean } = normalize(logWeights, theta);
	return { theta, weights: logWeights, mean, answers };
}

/** Return one learner's posterior mean ability using a fixed bank. */
export function estimateAbility(input: SingleAbilityInput): number {
	if (input.responses.length === 0)
		throw new RangeError("Scoring requires at least one answer");
	return learnerPosterior(input).mean;
}

/** Score a batch without recalibrating the supplied item bank. */
export function estimateAbilities({
	responses,
	items,
	...options
}: AbilityInput): Map<Id, number> {
	const grid = normalGrid(options);
	const { questions, users } = indexResponses(responses);
	const bank = indexBank(items);
	const ordered = questions.map(({ id }) => getItem(bank, id));
	return score({ grid, items: ordered, users }).abilities;
}
