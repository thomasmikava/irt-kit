import assert from "node:assert/strict";
import { test } from "node:test";
import {
	estimate3PL,
	estimate4PL,
	estimateAbility,
	estimateAbilities,
	probability,
	selectNextItem,
} from "irt-kit";
import { cohort } from "./fixtures/cohort.mjs";
import { integrate } from "./fixtures/integration.mjs";

const item = { id: "q", a: 1.8, b: 0.6, c: 0.12, d: 0.93 };
const answers = [{ userId: 7, questionId: item.id, score: 0 }];

test("4PL probability has the specified asymptotes, midpoint and slope", () => {
	const { a, b, c, d } = item;
	assert.equal(probability(-1000, item), c);
	assert.equal(probability(1000, item), d);
	assert.ok(Math.abs(probability(b, item) - (c + d) / 2) < 1e-14);
	const h = 1e-5;
	const slope = (probability(b + h, item) - probability(b - h, item)) / (2 * h);
	assert.ok(Math.abs(slope - (a * (d - c)) / 4) < 1e-9);
});

test("a ceiling of one is equivalent to 3PL across all fixed-bank operations", () => {
	const { items, responses } = cohort({ size: 1, itemCount: 18, coverage: 1, seed: 450 });
	const implicit = { items, responses: responses.slice(0, 12) };
	const explicit = { ...implicit, items: items.map((row) => ({ ...row, d: 1 })) };
	for (const [i, row] of items.entries()) {
		assert.equal(probability(0.25, row), probability(0.25, explicit.items[i]));
	}
	assert.equal(estimateAbility(implicit), estimateAbility(explicit));
	assert.deepEqual(estimateAbilities(implicit), estimateAbilities(explicit));
	for (const criterion of ["expectedReduction", "probabilityOfReduction"]) {
		assert.deepEqual(
			selectNextItem({ ...implicit, criterion }),
			selectNextItem({ ...explicit, criterion })
		);
	}
});

test("all operations reject invalid ceilings, including on unanswered questions", () => {
	for (const d of [0, -1, 0.1, item.c, 1.01, Infinity, NaN, null, "0.9"]) {
		const bad = { ...item, id: "unused", d };
		const input = { items: [item, bad], responses: answers };
		assert.throws(() => probability(0, bad), /d must/);
		for (const operation of [estimateAbility, estimateAbilities, selectNextItem]) {
			assert.throws(() => operation(input), /d must/);
		}
	}
});

test("a slip on a very easy question carries little evidence against high ability", () => {
	const easy = { ...item, a: 2, b: -400 };
	const score = (d) => estimateAbility({ items: [{ ...easy, d }], responses: answers });
	assert.ok(Math.abs(score(1) + 2) < 0.001);
	assert.ok(Math.abs(score(0.95)) < 1e-12);
	// A correct answer on a near-impossible zero-guessing item must also stay finite.
	const hard = { ...easy, b: 400, c: 0 };
	const correct = [{ questionId: hard.id, score: 1 }];
	assert.ok(Math.abs(estimateAbility({ items: [hard], responses: correct }) - 2) < 0.001);
});

test("mixed bank scores match direct integration for every answer pattern", () => {
	const items = [
		item,
		{ id: 2, a: 1.3, b: -1.5, c: 0.15 },
		{ id: 3, a: 2, b: -0.3, c: 0, d: 0.85 },
		{ id: 4, a: 0.7, b: 0, c: 0.45, d: 0.5 },
	];
	const bank = new Map(items.map((row) => [row.id, row]));
	const patterns = Array.from({ length: 2 ** items.length }, (_, userId) =>
		items.map(({ id }, i) => ({ userId, questionId: id, score: (userId >> i) & 1 }))
	);
	const batch = estimateAbilities({ items, responses: patterns.flat() });
	for (const [userId, responses] of patterns.entries()) {
		const theta = estimateAbility({ items, responses });
		assert.equal(theta, batch.get(userId));
		assert.ok(Math.abs(theta - integrate(responses, bank).ability) < 1e-6);
	}
});

test("a lower ceiling can reverse the next-question recommendation", () => {
	const steep = { id: "steep", a: 2, b: 0, c: 0.2 };
	const other = { id: "other", a: 1.6, b: 0, c: 0.2 };
	const pick = (d) => selectNextItem({ items: [{ ...steep, d }, other], responses: [] });
	assert.equal(pick(1).questionId, steep.id);
	assert.equal(pick(0.8).questionId, other.id);
});

test("models return distinct item shapes and 4PL rescores from its final stored bank", () => {
	const { responses } = cohort({ size: 80, itemCount: 15, coverage: 0.6, seed: 1279 });
	const options = { maxIterations: 1, quadraturePoints: 39 };
	const three = estimate3PL(responses, options);
	const four = estimate4PL(responses, options);
	assert.equal(four.diagnostics.converged, false);
	assert.equal(four.diagnostics.iterations, 1);
	for (const row of three.items)
		assert.deepEqual(Object.keys(row).sort(), ["a", "b", "c", "id"]);
	for (const row of four.items) {
		assert.deepEqual(Object.keys(row).sort(), ["a", "b", "c", "d", "id"]);
		assert.ok(0 < row.c && row.c < row.d && row.d < 1);
	}
	const items = JSON.parse(JSON.stringify(four.items));
	const input = { items, responses, quadraturePoints: options.quadraturePoints };
	assert.deepEqual(four.abilities, estimateAbilities(input));
	for (const [id, theta] of four.abilities) {
		const observed = responses.filter((row) => row.userId === id);
		assert.equal(theta, estimateAbility({ ...input, responses: observed }));
	}
	assert.deepEqual(four, estimate4PL([...responses].reverse(), options));
});

test("4PL regularizes constant and very sparse questions without crossing the bounds", () => {
	const responses = Array.from({ length: 50 }, (_, userId) => [
		{ userId, questionId: "easy", score: 1 },
		{ userId, questionId: "hard", score: 0 },
	]).flat();
	const fit = estimate4PL([...responses, ...answers]);
	assert.ok(fit.diagnostics.converged);
	assert.deepEqual(fit.diagnostics.constantItems, ["easy", "hard", "q"]);
	for (const { a, b, c, d } of fit.items) {
		assert.ok(Number.isFinite(a) && a > 0 && Number.isFinite(b));
		assert.ok(0 < c && c < d && d < 1);
	}
	assert.ok(Number.isFinite(fit.diagnostics.logLikelihood));
	assert.deepEqual(
		fit.abilities,
		estimateAbilities({ items: fit.items, responses: [...responses, ...answers] })
	);
});
