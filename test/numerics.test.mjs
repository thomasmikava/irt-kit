import assert from "node:assert/strict";
import { test } from "node:test";
import {
	estimate3PL,
	estimate4PL,
	estimateAbilities,
	estimateAbility,
	selectNextItem,
} from "irt-kit";
import { cohort } from "./fixtures/cohort.mjs";
import { randomStream } from "./fixtures/random.mjs";
import { integrate } from "./fixtures/integration.mjs";

const items = [
	{ id: 0, a: 0.4, b: -1, c: 0 },
	{ id: 1, a: 1.7, b: 0.2, c: 0.3 },
	{ id: 2, a: 2.3, b: 1, c: 0.12 },
	{ id: 3, a: 1.1, b: -0.6, c: 0.05 },
	{ id: 4, a: 2.9, b: 1.4, c: 0.22 },
];

const patterns = Array.from({ length: 2 ** items.length }, (_, userId) =>
	items.map(({ id }) => ({ userId, questionId: id, score: (userId >> id) & 1 }))
);

test("all 32 answer patterns match independent posterior means", () => {
	const bank = new Map(items.map((item) => [item.id, item]));
	const actual = estimateAbilities({ items, responses: patterns.flat() });
	let probability = 0;
	let mean = 0;
	for (const [id, answers] of patterns.entries()) {
		const reference = integrate(answers, bank);
		assert.ok(Math.abs(reference.ability - actual.get(id)) < 1e-6, `pattern ${id}`);
		probability += reference.likelihood;
		mean += reference.likelihood * actual.get(id);
	}
	assert.ok(Math.abs(probability - 1) < 1e-12);
	assert.ok(Math.abs(mean) < 1e-7);
});

test("changing just one wrong answer to correct raises fixed-bank ability for every pattern", () => {
	const abilities = estimateAbilities({ items, responses: patterns.flat() });
	for (const id of patterns.keys()) {
		for (const item of items) {
			const corrected = id | (1 << item.id);
			if (corrected !== id) assert.ok(abilities.get(corrected) > abilities.get(id));
		}
	}
});

const smallSample = cohort({ size: 25, itemCount: 4, coverage: 0.75, seed: 971 }).responses;
const byUser = new Map();
for (const record of smallSample) {
	if (!byUser.has(record.userId)) byUser.set(record.userId, []);
	byUser.get(record.userId).push(record);
}

function independentLikelihood(parameters) {
	const bank = new Map(parameters.map((item) => [item.id, item]));
	let sum = 0;
	for (const answers of byUser.values()) {
		sum += Math.log(integrate(answers, bank).likelihood);
	}
	return sum;
}

for (const [model, calibrate, keys] of [
	["3PL", estimate3PL, ["a", "b", "c"]],
	["4PL", estimate4PL, ["a", "b", "c", "d"]],
]) {
	test(`${model} final marginal likelihood accounts for sparse response patterns`, () => {
		const fit = calibrate(smallSample);
		const expected = independentLikelihood(fit.items);
		assert.ok(Math.abs(expected - fit.diagnostics.logLikelihood) < 1e-6);
	});

	test(`${model} independently evaluated log posterior is stationary in every fitted coefficient`, () => {
		const fit = calibrate(smallSample, { tolerance: 1e-7 });
		assert.ok(fit.diagnostics.converged);
		const step = 1e-5;
		for (const item of fit.items) {
			for (const key of keys) {
				function perturb(offset) {
					const modified = { ...item, [key]: item[key] + offset };
					const { a, b, c } = modified;
					const bank = fit.items.map((row) => (row.id === item.id ? modified : row));
					// The remaining items' prior terms cancel in the difference.
					let prior = Math.log(a ** 4 * c ** 2 * (1 - c) ** 8) - 4 * a - b ** 2 / 8;
					if (model === "4PL") prior += Math.log(modified.d ** 19 * (1 - modified.d));
					return independentLikelihood(bank) + prior;
				}
				const gradient = (perturb(step) - perturb(-step)) / (2 * step);
				assert.ok(
					Math.abs(gradient) < 1e-4,
					`Item ${item.id}, ${key} derivative = ${gradient}`
				);
			}
		}
	});
}

test("the default integration grid is stable against a much finer grid for a typical cohort", () => {
	const { responses } = cohort({ size: 150, itemCount: 12, seed: 61 });
	const fit = estimate3PL(responses);
	const fine = estimate3PL(responses, { quadraturePoints: 321 });
	assert.ok(fit.diagnostics.converged && fine.diagnostics.converged);
	for (const [i, item] of fit.items.entries()) {
		for (const key of ["a", "b", "c"]) {
			assert.ok(Math.abs(fine.items[i][key] - item[key]) < 1e-5);
		}
	}
	for (const [id, theta] of fit.abilities) {
		assert.ok(Math.abs(fine.abilities.get(id) - theta) < 1e-5);
	}
});

test("default scoring resolves an off-grid peak and the next item's gain on a long exam", () => {
	const items = Array.from({ length: 400 }, (_, id) => ({ id, a: 4, b: 0.22, c: 0 }));
	const responses = items.map(({ id }) => ({ userId: 1, questionId: id, score: id % 2 }));
	items.push({ id: "next", a: 3, b: 0.1, c: 0.2 });
	const bank = new Map(items.map((item) => [item.id, item]));
	const reference = integrate(responses, bank);
	const expectedVariance = [0, 1].reduce((sum, score) => {
		const outcome = integrate([...responses, { questionId: "next", score }], bank);
		return sum + outcome.variance * (outcome.likelihood / reference.likelihood);
	}, 0);

	const theta = estimateAbility({ items, responses });
	const next = selectNextItem({ items, responses });
	assert.ok(Math.abs(theta - reference.ability) < 1e-9);
	assert.equal(theta, estimateAbilities({ items, responses }).get(1));
	assert.ok(Math.abs(next.currentVariance - reference.variance) < 1e-10);
	assert.ok(Math.abs(next.expectedVariance - expectedVariance) < 1e-10);
	assert.ok(
		Math.abs(next.varianceReduction - (reference.variance - expectedVariance)) < 1e-10
	);

	// Explicit settings must still reproduce a stored fixed-grid score.
	const fixed = { items, responses, quadraturePoints: 81 };
	assert.ok(Math.abs(estimateAbility(fixed) - 0.184064151616) < 1e-9);
	assert.equal(estimateAbilities(fixed).get(1), estimateAbility(fixed));
	assert.ok(Math.abs(selectNextItem(fixed).currentVariance - 0.003949256317) < 1e-10);
});

test("mixed-length 3PL forms agree with independent integration and individual rescoring", () => {
	const random = randomStream(4423);
	const items = Array.from({ length: 161 }, (_, id) => ({
		id,
		a: 2 + 1.5 * random(),
		b: 3 * random() - 1.5,
		c: 0.1 + 0.15 * random(),
	}));
	const bank = new Map(items.map((item) => [item.id, item]));
	const forms = [5, 12, 55, 100, 160].map((length, userId) => {
		const theta = (userId - 2) / 2;
		return items.slice(0, length).map(({ id, a, b, c }) => {
			const wrong = (1 - c) / (1 + Math.exp(a * (theta - b)));
			return { userId, questionId: id, score: Number(random() > wrong) };
		});
	});
	const batch = estimateAbilities({ items, responses: forms.flat().reverse() });
	for (const [userId, responses] of forms.entries()) {
		const single = estimateAbility({ items, responses });
		const next = selectNextItem({ items, responses });
		const reference = integrate(responses, bank);
		assert.equal(batch.get(userId), single);
		assert.ok(Math.abs(single - reference.ability) < 1e-7, "mean for user " + userId);
		assert.ok(
			Math.abs(next.currentVariance - reference.variance) < 1e-7,
			"variance for user " + userId
		);
	}
});

test("a long-form calibration agrees with finer integration and rescoring across form lengths", () => {
	const { responses } = cohort({ size: 70, itemCount: 110, coverage: 1, seed: 112 });
	const records = responses.filter(
		({ userId, questionId }) => userId >= 10 || questionId < 8
	);
	const fit = estimate3PL(records, { maxIterations: 3 });
	const fine = estimate3PL(records, { maxIterations: 3, quadraturePoints: 481 });
	assert.deepEqual(
		fit.abilities,
		estimateAbilities({ items: fit.items, responses: records })
	);
	for (const [id, theta] of fit.abilities) {
		assert.ok(Math.abs(theta - fine.abilities.get(id)) < 1e-5);
		assert.equal(
			theta,
			estimateAbility({
				items: fit.items,
				responses: records.filter((row) => row.userId === id),
			})
		);
	}
	for (const [i, item] of fit.items.entries()) {
		for (const key of ["a", "b", "c"]) {
			assert.ok(Math.abs(item[key] - fine.items[i][key]) < 1e-5);
		}
	}
});

test("unrepresentable fixed-bank likelihoods throw instead of returning NaN", () => {
	const bank = [{ id: "q", a: Number.MAX_VALUE, b: Number.MAX_VALUE, c: 0 }];
	const responses = [{ userId: 0, questionId: "q", score: 1 }];
	assert.throws(() => estimateAbilities({ items: bank, responses }), /numeric range/);
});
