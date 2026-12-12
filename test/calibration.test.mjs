import assert from "node:assert/strict";
import { test } from "node:test";
import { createRequire } from "node:module";
import * as irt from "irt-kit";
import { integrate } from "./fixtures/integration.mjs";
import { cohort } from "./fixtures/cohort.mjs";

const { estimate3PL, estimateAbilities } = irt;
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

test("constant items are flagged and identical answer patterns receive identical abilities", () => {
	const responses = [1, 2, 3].flatMap((userId) => [
		{ userId, questionId: "easy", score: 1 },
		{ userId, questionId: "hard", score: 0 },
	]);
	const { items, diagnostics, abilities } = estimate3PL(responses);
	assert.deepEqual(diagnostics.constantItems, ["easy", "hard"]);
	assert.equal(diagnostics.converged, true);
	assert.ok(items[0].b < 0 && items[1].b > 0);
	for (const { a, b, c } of items) {
		assert.ok(Number.isFinite(a) && a > 0);
		assert.ok(Number.isFinite(b));
		assert.ok(c > 0 && c < 1);
	}
	assert.equal(new Set(abilities.values()).size, 1);
	assert.equal(abilities.size, 3);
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
	const bank = new Map(items.map((item) => [item.id, item]));
	let expected = 0;
	for (const id of ["a", "b", "c"]) {
		const answers = records.filter((record) => record.userId === id);
		expected += Math.log(integrate(answers, bank).likelihood);
	}
	assert.ok(Math.abs(expected - diagnostics.logLikelihood) < 1e-6);
});

test("package exports expose the same API and fit through require and import", () => {
	const commonjs = createRequire(import.meta.url)("irt-kit");
	assert.deepEqual(Object.keys(irt).sort(), [
		"estimate3PL",
		"estimate4PL",
		"estimateAbilities",
		"estimateAbility",
		"probability",
		"selectNextItem",
		"zScores",
	]);
	assert.deepEqual(Object.keys(commonjs).sort(), Object.keys(irt).sort());
	assert.deepEqual(commonjs.estimate4PL(records), irt.estimate4PL(records));
	assert.deepEqual(commonjs.estimate3PL(records), estimate3PL(records));
});

for (const [model, fit, keys] of [
	["3PL", estimate3PL, ["a", "b", "c"]],
	["4PL", irt.estimate4PL, ["a", "b", "c", "d"]],
]) {
	test(`${model} successive EM updates improve the penalized marginal likelihood`, () => {
		const { responses } = cohort({ size: 100, itemCount: 8 });
		let previous = -Infinity;
		for (const maxIterations of [1, 2, 3, 5, 10]) {
			const { items, diagnostics } = fit(responses, { maxIterations });
			let objective = diagnostics.logLikelihood;
			for (const { a, b, c, d } of items) {
				objective +=
					4 * Math.log(a) - 4 * a - b ** 2 / 8 + Math.log(c ** 2 * (1 - c) ** 8);
				if (model === "4PL") objective += Math.log(d ** 19 * (1 - d));
			}
			assert.ok(
				objective >= previous - 1e-9,
				`Objective fell from ${previous} to ${objective}`
			);
			previous = objective;
		}
	});

	test(`${model} maxChange equals the largest coefficient change between EM steps`, () => {
		const { responses } = cohort({ size: 50, itemCount: 8 });
		const first = fit(responses, { maxIterations: 2 });
		const second = fit(responses, { maxIterations: 3 });
		assert.equal(second.diagnostics.iterations, 3);
		const changes = second.items.flatMap((item, i) =>
			keys.map((key) => Math.abs(item[key] - first.items[i][key]))
		);
		assert.equal(second.diagnostics.maxChange, Math.max(...changes));
	});
}

test("tolerance controls stopping and convergence is reported even on the final allowed step", () => {
	const { responses } = cohort({ size: 80, itemCount: 7 });
	const loose = estimate3PL(responses, { tolerance: 0.01 });
	const strict = estimate3PL(responses, { tolerance: 1e-6 });
	assert.ok(loose.diagnostics.converged && strict.diagnostics.converged);
	assert.ok(loose.diagnostics.iterations < strict.diagnostics.iterations);
	assert.ok(strict.diagnostics.maxChange < 1e-6);
	const limit = strict.diagnostics.iterations;
	assert.deepEqual(estimate3PL(responses, { tolerance: 1e-6, maxIterations: limit }), strict);
	const early = estimate3PL(responses, { tolerance: 1e-6, maxIterations: limit - 1 });
	assert.equal(early.diagnostics.converged, false);
	assert.ok(early.diagnostics.maxChange >= 1e-6);
});

test("items with identical response columns receive identical coefficients regardless of ID", () => {
	const { responses } = cohort({ size: 80, itemCount: 8 });
	const replicated = responses
		.filter((row) => row.questionId === 2)
		.map((row) => ({ ...row, questionId: "replica" }));
	const { items } = estimate3PL([...responses, ...replicated]);
	const original = items.find((item) => item.id === 2);
	const copy = items.find((item) => item.id === "replica");
	assert.deepEqual(copy, { ...original, id: "replica" });
});

test("a single observation yields a finite, flagged estimate with the correct direction", () => {
	for (const score of [0, 1]) {
		const fit = estimate3PL([{ userId: 0, questionId: 0, score }]);
		const theta = fit.abilities.get(0);
		assert.ok(Number.isFinite(theta));
		assert.ok(score === 1 ? theta > 0 : theta < 0);
		assert.deepEqual(fit.diagnostics.constantItems, [0]);
		assert.ok(Number.isFinite(fit.diagnostics.logLikelihood));
	}
});

test("a bank with no observed user overlap does not propagate answers across items", () => {
	const separate = records.filter((row) => row.questionId === 1);
	const isolated = [{ userId: "new", questionId: "orphan", score: 0 }];
	const combined = estimate3PL([...separate, ...isolated], { tolerance: 1e-7 });
	const alone = estimate3PL(separate, { tolerance: 1e-7 });
	for (const [id, theta] of alone.abilities) {
		assert.ok(Math.abs(combined.abilities.get(id) - theta) < 1e-6);
	}
	assert.deepEqual(combined.diagnostics.constantItems, ["orphan"]);
});
