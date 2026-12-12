import assert from "node:assert/strict";
import { test } from "node:test";
import { estimate3PL, estimateAbilities } from "irt-kit";
import { cohort } from "./fixtures/cohort.mjs";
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

test("final marginal likelihood accounts for sparse response patterns", () => {
	const fit = estimate3PL(smallSample);
	const expected = independentLikelihood(fit.items);
	assert.ok(Math.abs(expected - fit.diagnostics.logLikelihood) < 1e-6);
});

test("the independently evaluated log posterior is stationary in every fitted coefficient", () => {
	const fit = estimate3PL(smallSample, { tolerance: 1e-7 });
	assert.ok(fit.diagnostics.converged);
	const step = 1e-5;
	for (const item of fit.items) {
		for (const key of ["a", "b", "c"]) {
			function perturb(offset) {
				const modified = { ...item, [key]: item[key] + offset };
				const { a, b, c } = modified;
				const bank = fit.items.map((row) => (row.id === item.id ? modified : row));
				// The remaining items' prior terms cancel in the difference.
				const prior = Math.log(a ** 4 * c ** 2 * (1 - c) ** 8) - 4 * a - b ** 2 / 8;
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

test("denser quadrature resolves a narrow posterior on a long, steep exam", () => {
	const bank = Array.from({ length: 400 }, (_, id) => ({ id, a: 4, b: 0.22, c: 0 }));
	const responses = bank.map(({ id }) => ({ userId: 1, questionId: id, score: id % 2 }));
	const reference = integrate(responses, new Map(bank.map((item) => [item.id, item])));
	const estimate = (quadraturePoints) =>
		estimateAbilities({ items: bank, responses, quadraturePoints }).get(1);
	const fine = estimate(801);
	assert.ok(Math.abs(fine - reference.ability) < 1e-8);
	assert.ok(Math.abs(fine - reference.ability) < Math.abs(estimate(41) - reference.ability));
});

test("unrepresentable fixed-bank likelihoods throw instead of returning NaN", () => {
	const bank = [{ id: "q", a: Number.MAX_VALUE, b: Number.MAX_VALUE, c: 0 }];
	const responses = [{ userId: 0, questionId: "q", score: 1 }];
	assert.throws(() => estimateAbilities({ items: bank, responses }), /numeric range/);
});
