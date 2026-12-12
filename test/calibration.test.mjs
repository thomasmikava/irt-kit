import assert from "node:assert/strict";
import { test } from "node:test";
import { createRequire } from "node:module";
import * as irt from "irt-kit";
import { cohort } from "./fixtures/cohort.mjs";

const { estimate3PL, estimateAbilities, zScores } = irt;
const records = [
	{ userId: "a", questionId: 1, score: 0 },
	{ userId: "a", questionId: "1", score: 0 },
	{ userId: "b", questionId: 1, score: 1 },
	{ userId: "b", questionId: "1", score: 0 },
	{ userId: "c", questionId: 1, score: 1 },
	{ userId: "c", questionId: "1", score: 1 },
];

test("a one-step fit returns abilities from the final coefficients even without convergence", () => {
	const quadraturePoints = 51;
	const fit = estimate3PL(records, { maxIterations: 1, quadraturePoints });
	assert.equal(fit.diagnostics.iterations, 1);
	assert.equal(fit.diagnostics.converged, false);
	assert.ok(fit.diagnostics.maxChange > 0.0001);
	const rescored = estimateAbilities({
		responses: records,
		items: fit.items,
		quadraturePoints,
	});
	assert.deepEqual(fit.abilities, rescored);
	assert.deepEqual(fit.zScores, zScores(rescored));
});

test("question IDs retain their types and fitting is independent of order and encoding", () => {
	const original = estimate3PL(records);
	const converted = records.map(({ score, ...ids }, index) =>
		Object.freeze({ ...ids, isCorrect: index % 2 ? Boolean(score) : score })
	);
	assert.deepEqual(estimate3PL(Object.freeze(converted.reverse())), original);
	assert.deepEqual(
		original.items.map((item) => item.id),
		[1, "1"]
	);
	assert.ok(original.items[0].b < original.items[1].b);
	assert.ok(original.abilities.get("a") < original.abilities.get("b"));
	assert.ok(original.abilities.get("b") < original.abilities.get("c"));
});

test("constant items are flagged and a cohort of identical patterns has zero z-scores", () => {
	const responses = [1, 2, 3].flatMap((userId) => [
		{ userId, questionId: "easy", score: 1 },
		{ userId, questionId: "hard", score: 0 },
	]);
	const { items, diagnostics, zScores } = estimate3PL(responses);
	assert.deepEqual(diagnostics.constantItems, ["easy", "hard"]);
	assert.equal(diagnostics.converged, true);
	assert.ok(items[0].b < 0 && items[1].b > 0);
	for (const { a, b, c } of items) {
		assert.ok(Number.isFinite(a) && a > 0);
		assert.ok(Number.isFinite(b));
		assert.ok(c > 0 && c < 1);
	}
	assert.deepEqual([...zScores.values()], [0, 0, 0]);
});

test("duplicate records fail consistently instead of changing initialization or overwriting an answer", () => {
	const items = [{ id: 1, a: 1, b: 0, c: 0 }];
	for (const score of [0, 1]) {
		const responses = [records[0], { ...records[0], score }];
		assert.throws(() => estimate3PL(responses), /Duplicate response/);
		assert.throws(() => estimateAbilities({ responses, items }), /Duplicate response/);
	}
});

test("rejects invalid IDs, partial credit and ambiguous or missing scores", () => {
	assert.throws(() => estimate3PL([]), /at least one/);
	for (const fields of [
		{ userId: NaN },
		{ questionId: {} },
		{ userId: " " },
		{ questionId: null },
	]) {
		assert.throws(() => estimate3PL([{ ...records[0], ...fields }]), /ID/);
	}
	for (const fields of [
		{},
		{ score: 0.5 },
		{ score: true },
		{ isCorrect: "false" },
		{ score: 1, isCorrect: true },
		{ isCorrect: 2 },
	]) {
		assert.throws(() => estimate3PL([{ userId: 1, questionId: 1, ...fields }]), /score/);
	}
});

test("invalid fit controls cannot silently produce initial estimates", () => {
	for (const options of [
		{ maxIterations: 0 },
		{ maxIterations: 1.5 },
		{ tolerance: NaN },
		{ tolerance: -1 },
		{ quadraturePoints: 1 },
		{ quadraturePoints: 21.5 },
		{ quadraturePoints: Infinity },
	]) {
		assert.throws(() => estimate3PL(records, options), RangeError);
	}
});

test("the reported final log likelihood matches independent integration of the fitted model", () => {
	const { items, diagnostics } = estimate3PL(records);
	let expected = 0;
	for (const id of ["a", "b", "c"]) {
		const answers = records.filter((record) => record.userId === id);
		let integral = 0;
		for (let i = -1000; i <= 1000; i++) {
			const theta = i / 100;
			let mass = Math.exp(-(theta ** 2) / 2) / (100 * Math.sqrt(2 * Math.PI));
			for (const { questionId, score } of answers) {
				const { a, b, c } = items.find((item) => item.id === questionId);
				const p = 1 - (1 - c) / (1 + Math.exp(a * (theta - b)));
				mass *= score ? p : 1 - p;
			}
			integral += mass;
		}
		expected += Math.log(integral);
	}
	assert.ok(Math.abs(expected - diagnostics.logLikelihood) < 1e-6);
});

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

test("recovers a, b, c and theta separately from a seeded, incomplete cohort", () => {
	const { items, abilities, responses } = cohort();
	const fit = estimate3PL(responses);
	assert.equal(fit.diagnostics.converged, true);
	assert.deepEqual(fit.diagnostics.constantItems, []);
	assert.equal(fit.abilities.size, abilities.length);
	assert.equal(fit.items.length, items.length);

	// Positive correlation checks orientation. RMSE also catches rescaling or a constant bias.
	for (const [key, maxError, minCorrelation] of [
		["a", 0.3, 0.8],
		["b", 0.35, 0.94],
		["c", 0.095, 0.5],
	]) {
		const estimated = new Map(fit.items.map((item) => [item.id, item[key]]));
		const { error, correlation } = recovery(
			items.map((item) => item[key]),
			items.map((item) => estimated.get(item.id))
		);
		assert.ok(error < maxError, `${key} RMSE was ${error}`);
		assert.ok(correlation > minCorrelation, `${key} correlation was ${correlation}`);
	}
	const result = recovery(
		abilities,
		abilities.map((_, id) => fit.abilities.get(id))
	);
	assert.ok(result.error < 0.55, `theta RMSE was ${result.error}`);
	assert.ok(result.correlation > 0.83, `theta correlation was ${result.correlation}`);
});

test("package exports expose the same API and fit through require and import", () => {
	const commonjs = createRequire(import.meta.url)("irt-kit");
	assert.deepEqual(Object.keys(commonjs).sort(), Object.keys(irt).sort());
	assert.deepEqual(commonjs.estimate3PL(records), estimate3PL(records));
});

test("successive EM updates improve the penalized marginal likelihood", () => {
	const { responses } = cohort({ size: 100, itemCount: 8 });
	let previous = -Infinity;
	for (const maxIterations of [1, 2, 3, 5, 10]) {
		const { items, diagnostics } = estimate3PL(responses, { maxIterations });
		let objective = diagnostics.logLikelihood;
		for (const { a, b, c } of items) {
			objective += 4 * Math.log(a) - 4 * a - b ** 2 / 8 + Math.log(c ** 2 * (1 - c) ** 8);
		}
		assert.ok(
			objective >= previous - 1e-9,
			`Objective fell from ${previous} to ${objective}`
		);
		previous = objective;
	}
});
