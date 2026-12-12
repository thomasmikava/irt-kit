import assert from "node:assert/strict";
import { test } from "node:test";
import { estimate3PL, estimateAbilities, probability3PL } from "irt-kit";
import { cohort } from "./fixtures/cohort.mjs";

function mean(values) {
	return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function recovery(truth, estimates) {
	const error = Math.sqrt(mean(truth.map((x, i) => (x - estimates[i]) ** 2)));
	const xMean = mean(truth);
	const yMean = mean(estimates);
	const covariance = mean(truth.map((x, i) => (x - xMean) * (estimates[i] - yMean)));
	const varianceX = mean(truth.map((x) => (x - xMean) ** 2));
	const varianceY = mean(estimates.map((y) => (y - yMean) ** 2));
	const correlation = covariance / Math.sqrt(varianceX * varianceY);
	return { error, correlation };
}

// Positive correlation checks orientation. RMSE also catches rescaling and bias.
function checkRecovery({ truth, estimates, maxError, minCorrelation, name }) {
	const { error, correlation } = recovery(truth, estimates);
	assert.ok(error < maxError, `${name} RMSE was ${error}`);
	assert.ok(correlation > minCorrelation, `${name} correlation was ${correlation}`);
}

const designs = [
	{
		name: "a complete 12-item test",
		options: { size: 2000, itemCount: 12, coverage: 1, seed: 54 },
	},
	{
		name: "a sparse bank with 75% missing responses",
		options: { size: 2500, itemCount: 48, coverage: 0.25, seed: 99 },
	},
	{
		name: "a 24-item test with 80% observed answers",
		options: { size: 2000, itemCount: 24, coverage: 0.8, seed: 2026 },
	},
];

for (const { name, options } of designs) {
	test(`recovers item parameters and user ability in ${name}`, () => {
		const { items, abilities, responses } = cohort(options);
		const fit = estimate3PL(responses);
		assert.equal(fit.diagnostics.converged, true);
		assert.deepEqual(fit.diagnostics.constantItems, []);
		assert.equal(fit.abilities.size, abilities.length);
		assert.equal(fit.items.length, items.length);
		const byId = new Map(fit.items.map((item) => [item.id, item]));
		// The longer test provides about 19 answers per user vs 12 for the other designs.
		const longerTest = options.itemCount * options.coverage > 15;
		for (const [parameter, maxError, minCorrelation] of [
			["a", longerTest ? 0.3 : 0.35, longerTest ? 0.8 : 0.75],
			["b", longerTest ? 0.35 : 0.4, longerTest ? 0.94 : 0.9],
			["c", longerTest ? 0.095 : 0.1, longerTest ? 0.5 : 0.45],
		]) {
			checkRecovery({
				name: parameter,
				truth: items.map((item) => item[parameter]),
				estimates: items.map((item) => byId.get(item.id)[parameter]),
				maxError,
				minCorrelation,
			});
		}
		checkRecovery({
			name: "theta",
			truth: abilities,
			estimates: abilities.map((_, id) => fit.abilities.get(id)),
			maxError: longerTest ? 0.55 : 0.65,
			minCorrelation: longerTest ? 0.83 : 0.75,
		});
	});
}

test("a saved bank predicts unseen users' withheld answers better than item pass rates alone", () => {
	const training = cohort({ size: 1000 });
	const fit = estimate3PL(training.responses);
	assert.ok(fit.diagnostics.converged);
	const items = JSON.parse(JSON.stringify(fit.items));
	const passRates = new Map(
		items.map(({ id }) => {
			const observed = training.responses.filter((row) => row.questionId === id);
			return [id, mean(observed.map((row) => row.score))];
		})
	);

	// Entirely new users. Withhold six of each user's 24 answers from ability scoring.
	const incoming = cohort({ size: 500, coverage: 1, seed: 23 });
	const known = [];
	const withheld = [];
	for (const record of incoming.responses) {
		const partition = (record.userId + record.questionId) % 4 === 0 ? withheld : known;
		partition.push({ ...record, userId: "new-" + record.userId });
	}
	const scored = estimateAbilities({ items, responses: known });
	const estimates = incoming.abilities.map((_, id) => scored.get("new-" + id));
	const theta = recovery(incoming.abilities, estimates);
	assert.ok(theta.correlation > 0.8);
	assert.ok(theta.error < 0.6);
	assert.equal(withheld.length, 3000);
	const bank = new Map(items.map((item) => [item.id, item]));
	const modelLoss = mean(
		withheld.map(({ questionId, userId, score }) => {
			const p = probability3PL(scored.get(userId), bank.get(questionId));
			return (score - p) ** 2;
		})
	);
	const baselineLoss = mean(
		withheld.map(({ questionId, score }) => (score - passRates.get(questionId)) ** 2)
	);
	assert.ok(modelLoss < 0.95 * baselineLoss, `Brier scores: ${modelLoss} vs ${baselineLoss}`);
});

test("more informative answers improve ability recovery for the same learners", () => {
	const { responses, items, abilities } = cohort({ size: 800, coverage: 1, seed: 144 });
	const errors = [3, 12, 24].map((length) => {
		const observed = responses.filter((row) => row.questionId < length);
		const scores = estimateAbilities({ items, responses: observed });
		return recovery(
			abilities,
			abilities.map((_, id) => scores.get(id))
		).error;
	});
	assert.ok(errors[0] > errors[1] && errors[1] > errors[2], `RMSE progression: ${errors}`);
	assert.ok(errors[2] < 0.55);
});
