import { normalGrid, recommendedPoints } from "./quadrature.js";
import type { Grid } from "./quadrature.js";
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

export interface Counts {
	correct: Float64Array;
	total: Float64Array;
}

interface ScoreInput extends ScoringOptions {
	items: readonly ItemParameters[];
	users: User[];
}

interface Scores {
	abilities: Map<Id, number>;
	logLikelihood: number;
}

function logProbabilities(item: Coefficients, theta: Float64Array): Float64Array[] {
	const { a, b } = item;
	return [
		theta.map((t) => logWrong(a * (t - b), item)),
		theta.map((t) => logRight(a * (t - b), item)),
	];
}

/** Normalize the log weights in place and return log evidence. */
function normalize(posterior: Float64Array): number {
	let peak = -Infinity;
	for (let k = 0; k < posterior.length; k++) peak = Math.max(peak, posterior[k]);
	if (!Number.isFinite(peak)) {
		throw new RangeError("Response likelihood is outside the numeric range");
	}
	let sum = 0;
	for (let k = 0; k < posterior.length; k++) {
		posterior[k] = Math.exp(posterior[k] - peak);
		sum += posterior[k];
	}
	for (let k = 0; k < posterior.length; k++) posterior[k] /= sum;
	return peak + Math.log(sum);
}

function weightedMean(weights: Float64Array, theta: Float64Array): number {
	let mean = 0;
	for (let k = 0; k < theta.length; k++) mean += theta[k] * weights[k];
	return mean;
}

function userPoints({ indices }: User, items: readonly ItemParameters[]): number {
	let sum = 0;
	for (const index of indices) sum += items[index].a ** 2;
	return recommendedPoints(sum);
}

interface BatchPosterior {
	theta: Float64Array;
	weights: Float64Array;
	update: (user: User) => number;
}

/** Reuse a single posterior buffer and compute item tables only as needed. */
function batchPosterior(items: readonly ItemParameters[], grid: Grid): BatchPosterior {
	const { theta, logWeights } = grid;
	const logs: Float64Array[][] = [];
	const weights = new Float64Array(theta.length);
	function update({ indices, scores }: User): number {
		weights.set(logWeights);
		for (let r = 0; r < indices.length; r++) {
			const i = indices[r];
			const table = (logs[i] ??= logProbabilities(items[i], theta));
			const row = table[scores[r]];
			for (let k = 0; k < theta.length; k++) weights[k] += row[k];
		}
		return normalize(weights);
	}
	return { theta, weights, update };
}

interface Expectation {
	theta: Float64Array;
	counts: Counts[];
}

/** EM counts must share one grid. Choose it from the most demanding history. */
export function expectation({ items, users, quadraturePoints }: ScoreInput): Expectation {
	let points = quadraturePoints;
	if (points === undefined) {
		points = 0;
		for (const user of users) points = Math.max(points, userPoints(user, items));
	}
	const { theta, weights, update } = batchPosterior(items, normalGrid(points));
	const counts = items.map(() => ({
		total: new Float64Array(theta.length),
		correct: new Float64Array(theta.length),
	}));
	for (const user of users) {
		update(user);
		const { indices, scores } = user;
		for (let r = 0; r < indices.length; r++) {
			const { total, correct } = counts[indices[r]];
			for (let k = 0; k < theta.length; k++) {
				total[k] += weights[k];
				correct[k] += scores[r] * weights[k];
			}
		}
	}
	return { theta, counts };
}

/** Use the same resolution for each learner as if they were scored alone. */
export function score({ items, users, quadraturePoints }: ScoreInput): Scores {
	const batches = new Map<number, BatchPosterior>();
	if (quadraturePoints !== undefined) {
		batches.set(quadraturePoints, batchPosterior(items, normalGrid(quadraturePoints)));
	}
	const abilities = new Map<Id, number>();
	let logLikelihood = 0;
	for (const user of users) {
		const points = quadraturePoints ?? userPoints(user, items);
		let batch = batches.get(points);
		if (!batch) {
			batch = batchPosterior(items, normalGrid(points));
			batches.set(points, batch);
		}
		logLikelihood += batch.update(user);
		abilities.set(user.id, weightedMean(batch.weights, batch.theta));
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
	const { responses, items, quadraturePoints } = input;
	const bank = indexBank(items);
	const answers = new Map<Id, number>();
	const userId = responses[0]?.userId;
	if (userId !== undefined) validateId(userId);
	for (const answer of responses) {
		if (answer.userId !== userId)
			throw new RangeError("Expected answers from a single user");
		addAnswer(answers, answer);
	}

	const observed = [...answers.keys()].sort(compareIds).map((id) => getItem(bank, id));
	const points =
		quadraturePoints === undefined
			? recommendedPoints(observed.reduce((sum, item) => sum + item.a ** 2, 0))
			: quadraturePoints;
	const { theta, logWeights } = normalGrid(points);
	const weights = logWeights.slice();
	for (const item of observed) {
		const { id, a, b } = item;
		const logResponse = answers.get(id) ? logRight : logWrong;
		for (let k = 0; k < theta.length; k++) {
			weights[k] += logResponse(a * (theta[k] - b), item);
		}
	}
	normalize(weights);
	return { theta, weights, mean: weightedMean(weights, theta), answers };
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
	quadraturePoints,
}: AbilityInput): Map<Id, number> {
	const { questions, users } = indexResponses(responses);
	const bank = indexBank(items);
	const ordered = questions.map(({ id }) => getItem(bank, id));
	return score({ quadraturePoints, items: ordered, users }).abilities;
}
