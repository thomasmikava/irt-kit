import assert from "node:assert/strict";
import { test } from "node:test";
import { estimateAbilities, probability3PL } from "irt-kit";

const items = [
	{ id: "first", a: 1.6, b: -0.7, c: 0.12 },
	{ id: "second", a: 0.8, b: 0.3, c: 0.25 },
	{ id: "third", a: 2.1, b: 1.3, c: 0.18 },
];

test("3PL probability has the expected asymptotes, midpoint and slope", () => {
	const item = { a: 2, b: 0.5, c: 0.2 };
	assert.equal(probability3PL(-1000, item), item.c);
	assert.equal(probability3PL(1000, item), 1);
	assert.equal(probability3PL(item.b, item), item.c + (1 - item.c) / 2);
	const h = 1e-5;
	const slope = (probability3PL(0.5 + h, item) - probability3PL(0.5 - h, item)) / (2 * h);
	assert.ok(Math.abs(slope - 0.4) < 1e-9);
});

test("EAP agrees with independent high-resolution integration for different answer patterns", () => {
	// Standard normal density times the product of response probabilities.
	// Reference integrals computed separately on [-12, 12] with spacing 0.0001.
	const patterns = [
		[0, 1, 1],
		[1, 0, 0],
	];
	const responses = patterns.flatMap((pattern, userId) =>
		pattern.map((score, index) => ({ userId, questionId: items[index].id, score }))
	);
	const abilities = estimateAbilities({ responses, items: [...items].reverse() });
	assert.ok(Math.abs(abilities.get(0) - -0.3830248062) < 1e-7);
	assert.ok(Math.abs(abilities.get(1) - -0.143328601) < 1e-7);
});

test("unobserved questions contribute nothing and explicit zeros count against ability", () => {
	const responses = [{ userId: 1, questionId: "first", score: 1 }];
	const original = estimateAbilities({ responses, items });
	assert.deepEqual(original, estimateAbilities({ responses, items: items.slice(0, 1) }));
	const withWrong = estimateAbilities({
		responses: [...responses, { userId: 1, questionId: "second", score: 0 }],
		items,
	});
	assert.ok(withWrong.get(1) < original.get(1));
});

test("fixed-bank ability is independent of the rest of the cohort", () => {
	const responses = [{ userId: "1", questionId: "first", isCorrect: true }];
	const first = estimateAbilities({ responses, items });
	const both = estimateAbilities({
		responses: [...responses, { userId: 1, questionId: "first", isCorrect: false }],
		items,
	});
	assert.equal(both.get("1"), first.get("1"));
	assert.ok(both.get(1) < both.get("1"));
});

test("a high-discrimination correct answer carries more information at equal raw totals", () => {
	const bank = [
		{ id: 0, a: 2, b: 0, c: 0 },
		{ id: 1, a: 0.5, b: 0, c: 0 },
	];
	const responses = [
		{ userId: "a", questionId: 0, score: 1 },
		{ userId: "a", questionId: 1, score: 0 },
		{ userId: "b", questionId: 0, score: 0 },
		{ userId: "b", questionId: 1, score: 1 },
	];
	const result = estimateAbilities({ responses, items: bank });
	assert.ok(result.get("a") > 0);
	assert.ok(Math.abs(result.get("a") + result.get("b")) < 1e-12);
});

test("log-space scoring handles a long test where all joint probabilities underflow", () => {
	const bank = Array.from({ length: 2000 }, (_, id) => ({ id, a: 1, b: 0, c: 0 }));
	const responses = bank.map(({ id }) => ({ userId: "u", questionId: id, score: id % 2 }));
	const ability = estimateAbilities({ responses, items: bank }).get("u");
	assert.ok(Math.abs(ability) < 1e-10);
});

test("extreme logits still distinguish highly unlikely responses", () => {
	const bank = [{ id: 1, a: 2, b: -400, c: 0.2 }];
	const responses = [{ userId: 0, questionId: 1, score: 0 }];
	// For this item, P(wrong | theta) is proportional to exp(-2 theta)
	// over the entire grid. Tilting N(0,1) this way gives N(-2,1).
	const ability = estimateAbilities({ responses, items: bank }).get(0);
	assert.ok(Math.abs(ability + 2) < 0.001);
});

test("missing or ambiguous item parameters are errors, including for unanswered items scored zero", () => {
	const responses = [{ userId: "u", questionId: "first", score: 0 }];
	assert.throws(() => estimateAbilities({ responses, items: [] }), /Missing.*first/);
	assert.throws(
		() => estimateAbilities({ responses, items: [...items, items[0]] }),
		/Duplicate item/
	);
	for (const bad of [{ a: 0 }, { a: Infinity }, { b: NaN }, { c: -0.1 }, { c: 1 }]) {
		const item = { ...items[0], ...bad };
		assert.throws(() => estimateAbilities({ responses, items: [item] }), RangeError);
		assert.throws(() => probability3PL(0, item), RangeError);
	}
	assert.throws(() => probability3PL(NaN, items[0]), /theta/);
});

test("all-right and all-wrong patterns have finite, opposite EAPs for a symmetric item", () => {
	const responses = [
		{ userId: "right", questionId: 1, score: 1 },
		{ userId: "wrong", questionId: 1, score: 0 },
	];
	const bank = [{ id: 1, a: 1, b: 0, c: 0 }];
	const abilities = estimateAbilities({ responses, items: bank });
	assert.ok(Math.abs(abilities.get("right") - 0.4132419283) < 1e-7);
	assert.ok(Math.abs(abilities.get("wrong") + 0.4132419283) < 1e-7);
});
