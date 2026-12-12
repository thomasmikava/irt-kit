import assert from "node:assert/strict";
import { test } from "node:test";
import { estimate3PL, estimateAbility, estimateAbilities } from "irt-kit";
import { cohort } from "./fixtures/cohort.mjs";

const items = [
	{ id: "a", a: 1.6, b: -0.7, c: 0.12 },
	{ id: "b", a: 0.8, b: 0.3, c: 0.25 },
	{ id: "c", a: 2.1, b: 1.3, c: 0.18 },
];

const responses = [
	{ questionId: "c", score: 1 },
	{ questionId: "a", isCorrect: false },
	{ questionId: "b", isCorrect: 1 },
];

test("one anonymous learner needs only coefficients and answers to get numeric theta", () => {
	const theta = estimateAbility({ items, responses });
	assert.equal(typeof theta, "number");
	// Direct integration of the posterior over [-12, 12] with spacing 0.0001.
	assert.ok(Math.abs(theta + 0.3830248062) < 1e-7);
});

test("a previously unseen learner can be scored from a stored bank without the training users", () => {
	const training = cohort({ size: 200, itemCount: 12 });
	const fit = estimate3PL(training.responses);
	const saved = JSON.parse(JSON.stringify(fit.items));
	const answers = [
		{ questionId: 0, score: 1 },
		{ questionId: 7, score: 0 },
		{ questionId: 8, score: 1 },
	];
	const theta = estimateAbility({ items: saved, responses: answers });
	const batch = estimateAbilities({
		items: fit.items,
		responses: answers.map((row) => ({ ...row, userId: "new" })),
	});
	assert.equal(theta, batch.get("new"));
	assert.deepEqual(saved, fit.items);
});

test("scoring users individually reproduces the fit with its chosen integration settings", () => {
	const { responses } = cohort({ size: 30, itemCount: 12, coverage: 0.6 });
	const quadraturePoints = 29;
	const fit = estimate3PL(responses, { quadraturePoints });
	for (const [userId, expected] of fit.abilities) {
		const observed = responses.filter((row) => row.userId === userId);
		const single = estimateAbility({
			items: fit.items,
			responses: observed,
			quadraturePoints,
		});
		assert.equal(single, expected);
	}
});

test("all-right, mixed and all-wrong histories produce ordered finite estimates", () => {
	function score(correctCount) {
		return estimateAbility({
			items,
			responses: items.map(({ id }, i) => ({
				questionId: id,
				score: Number(i < correctCount),
			})),
		});
	}
	const abilities = [0, 1, 2, 3].map(score);
	assert.ok(abilities.every(Number.isFinite));
	for (let i = 1; i < abilities.length; i++) assert.ok(abilities[i] > abilities[i - 1]);
});

test("one missing question is ignored while a submitted zero lowers the estimate", () => {
	const partial = responses.slice(1);
	const subset = estimateAbility({ items: items.slice(0, 2), responses: partial });
	assert.equal(estimateAbility({ items, responses: partial }), subset);
	const missed = estimateAbility({
		items,
		responses: [...partial, { questionId: "c", score: 0 }],
	});
	assert.ok(missed < subset);
});

test("single scoring rejects empty answers, duplicates, partial credit and unknown questions", () => {
	assert.throws(() => estimateAbility({ items, responses: [] }), /at least one answer/);
	assert.throws(
		() => estimateAbility({ items, responses: [...responses, responses[0]] }),
		/Duplicate/
	);
	assert.throws(
		() => estimateAbility({ items, responses: [{ questionId: "b", score: 0.5 }] }),
		/score/
	);
	assert.throws(() => estimateAbility({ items: items.slice(1), responses }), /Missing.*a/);
});

test("single scoring refuses to merge multiple or inconsistently labeled users", () => {
	const first = { userId: 0, questionId: "a", score: 1 };
	for (const second of [{ userId: "0" }, { userId: 1 }, {}]) {
		const mixed = [first, { ...second, questionId: "b", score: 0 }];
		assert.throws(() => estimateAbility({ items, responses: mixed }), /single user/);
	}
});
