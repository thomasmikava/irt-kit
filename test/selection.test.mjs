import assert from "node:assert/strict";
import { test } from "node:test";
import { estimateAbility, selectNextItem } from "irt-kit";
import { cohort } from "./fixtures/cohort.mjs";
import { integrate } from "./fixtures/integration.mjs";

const items = [
	{ id: "a", a: 1.4, b: 0.3, c: 0.2 },
	{ id: "b", a: 0.9, b: -0.4, c: 0.1 },
	{ id: "c", a: 2.3, b: 0, c: 0.1 },
	{ id: "d", a: 1.6, b: 1.3, c: 0.2 },
	{ id: "e", a: 2.8, b: -1.5, c: 0 },
];
const history = [
	{ questionId: "a", score: 1 },
	{ questionId: "b", score: 0 },
];

function close(actual, expected) {
	assert.ok(Math.abs(actual - expected) < 2e-6, `${actual} vs ${expected}`);
}

// Independent look-ahead. Reintegrate every possible new history from scratch,
// including its variance, without using the library's variance decomposition.
function referenceSelections(items, responses) {
	const bank = new Map(items.map((item) => [item.id, item]));
	const current = integrate(responses, bank);
	const candidates = items.filter(
		(item) => !responses.some((row) => row.questionId === item.id)
	);
	return candidates.map(({ id }) => {
		const outcomes = [0, 1].map((score) =>
			integrate([...responses, { questionId: id, score }], bank)
		);
		const p = outcomes[1].likelihood / current.likelihood;
		const expectedVariance = (1 - p) * outcomes[0].variance + p * outcomes[1].variance;
		const probabilityOfReduction = outcomes.reduce(
			(sum, outcome) =>
				sum +
				(outcome.variance < current.variance
					? outcome.likelihood / current.likelihood
					: 0),
			0
		);
		return {
			questionId: id,
			probabilityCorrect: p,
			currentVariance: current.variance,
			expectedVariance,
			varianceReduction: current.variance - expectedVariance,
			probabilityOfReduction,
		};
	});
}

function checkRecommendation({ bank, responses, options, criterion }) {
	const expected = options.sort((a, b) => {
		const difference = b.probabilityOfReduction - a.probabilityOfReduction;
		if (criterion === "probabilityOfReduction" && Math.abs(difference) > 1e-10) {
			return difference;
		}
		return a.expectedVariance - b.expectedVariance;
	})[0];
	const actual = selectNextItem({ items: bank, responses, criterion });
	assert.equal(actual.questionId, expected.questionId);
	for (const key of [
		"currentVariance",
		"expectedVariance",
		"varianceReduction",
		"probabilityOfReduction",
		"probabilityCorrect",
	]) {
		close(actual[key], expected[key]);
	}
}

const mixed = items.map((item, i) => (i === 1 ? item : { ...item, d: 0.78 + 0.05 * i }));
for (const [name, bank] of [
	["3PL", items],
	["mixed 3PL and 4PL", mixed],
]) {
	test(`${name} expected variance and both selection criteria match direct integration`, () => {
		for (let length = 0; length <= 3; length++) {
			for (let bits = 0; bits < 2 ** length; bits++) {
				const responses = bank.slice(0, length).map(({ id }, i) => ({
					questionId: id,
					score: (bits >> i) & 1,
				}));
				const options = referenceSelections(bank, responses);
				for (const criterion of ["expectedReduction", "probabilityOfReduction"]) {
					checkRecommendation({ bank, responses, options, criterion });
				}
			}
		}
	});
}

test("the first item uses the prior, including the probability of guessing", () => {
	const bank = [{ id: 0, a: 1, b: 0, c: 0.2 }];
	const result = selectNextItem({ items: bank, responses: [] });
	close(result.currentVariance, 1);
	close(result.probabilityCorrect, 0.6);
	assert.ok(result.expectedVariance < result.currentVariance);
	assert.equal(result.questionId, 0);
});

test("the largest expected gain can differ from the greatest chance of any gain", () => {
	const bank = [
		{ id: "larger", a: 3, b: 1, c: 0.25 },
		{ id: "safer", a: 0.55, b: 0, c: 0 },
	];
	const larger = selectNextItem({ items: bank, responses: [] });
	const safer = selectNextItem({
		items: bank,
		responses: [],
		criterion: "probabilityOfReduction",
	});
	assert.equal(larger.questionId, "larger");
	assert.equal(safer.questionId, "safer");
	close(larger.probabilityOfReduction, 0.6042107);
	assert.equal(safer.probabilityOfReduction, 1);
	assert.ok(larger.varianceReduction > safer.varianceReduction);
});

test("when both outcomes improve precision, probability ties use expected reduction", () => {
	const bank = [
		{ id: 0, a: 0.55, b: 0, c: 0 },
		{ id: 1, a: 1.5, b: 0, c: 0 },
	];
	const best = selectNextItem({
		items: bank,
		responses: [],
		criterion: "probabilityOfReduction",
	});
	assert.equal(best.questionId, 1);
	assert.equal(best.probabilityOfReduction, 1);
});

test("different answers steer the learner toward different difficulties", () => {
	const bank = [-1, 0, 1].map((b) => ({ id: b, a: 2, b, c: 0 }));
	const next = (score) =>
		selectNextItem({ items: bank, responses: [{ questionId: 0, score }] });
	assert.equal(next(1).questionId, 1);
	assert.equal(next(0).questionId, -1);
	close(next(0).expectedVariance, next(1).expectedVariance);
});

test("high guessing can make a steep item less informative", () => {
	const bank = [
		{ id: "guess", a: 3, b: 0, c: 0.65 },
		{ id: "clean", a: 2, b: 0, c: 0 },
	];
	assert.equal(selectNextItem({ items: bank, responses: [] }).questionId, "clean");
});

test("unasked questions cannot change current uncertainty or ability", () => {
	const full = selectNextItem({ items, responses: history });
	const subset = items.filter((item) => item.id !== full.questionId);
	const next = selectNextItem({ items: subset, responses: history });
	assert.equal(full.currentVariance, next.currentVariance);
	assert.equal(
		estimateAbility({ items, responses: history }),
		estimateAbility({ items: subset, responses: history })
	);
	assert.deepEqual(
		selectNextItem({ items: [...items].reverse(), responses: [...history].reverse() }),
		full
	);
});

test("steep candidates are ranked by integrated gain even between grid points", () => {
	const center = { id: "center", a: 50, b: 0, c: 0 };
	const offset = { ...center, id: "offset", b: 0.075 };
	const regular = { id: "regular", a: 1.4, b: 0.3, c: 0.2 };
	const input = { items: [offset, regular, center], responses: [] };
	const next = selectNextItem(input);
	const fine = selectNextItem({ ...input, quadraturePoints: 4097 });
	assert.equal(next.questionId, "center");
	assert.equal(next.questionId, fine.questionId);
	close(next.varianceReduction, fine.varianceReduction);
	close(next.probabilityCorrect, 0.5);
	const prior = selectNextItem({ items: [regular], responses: [] });
	assert.equal(next.currentVariance, prior.currentVariance);
	assert.equal(selectNextItem({ ...input, quadraturePoints: 81 }).questionId, "offset");
});

test("a full adaptive run visits each item once and returns null at exhaustion", () => {
	const responses = [];
	const seen = new Set();
	for (let i = 0; i < items.length; i++) {
		const result = selectNextItem({ items, responses });
		assert.ok(!seen.has(result.questionId));
		assert.ok(
			result.expectedVariance >= 0 && result.expectedVariance <= result.currentVariance
		);
		seen.add(result.questionId);
		responses.push({ questionId: result.questionId, isCorrect: i % 2 === 1 });
	}
	assert.deepEqual(seen, new Set(items.map((item) => item.id)));
	assert.equal(selectNextItem({ items, responses }), null);
	assert.equal(selectNextItem({ items: [], responses: [] }), null);
});

test("a zero marks an item as administered and numeric and string IDs remain distinct", () => {
	const bank = [
		{ id: 1, a: 3, b: 0, c: 0 },
		{ id: "1", a: 0.5, b: 0, c: 0 },
	];
	const next = selectNextItem({ items: bank, responses: [{ questionId: 1, score: 0 }] });
	assert.equal(next.questionId, "1");
});

test("exact ties honor caller order without mutating the bank", () => {
	const bank = Object.freeze(
		["second", "first"].map((id) => Object.freeze({ id, a: 1, b: 0, c: 0 }))
	);
	assert.equal(selectNextItem({ items: bank, responses: [] }).questionId, "second");
	assert.equal(
		selectNextItem({ items: [...bank].reverse(), responses: [] }).questionId,
		"first"
	);
});

test("numerically certain answers offer no spurious variance reduction", () => {
	for (const b of [-1000, 1000]) {
		const bank = [{ id: 0, a: 4, b, c: 0 }];
		const result = selectNextItem({ items: bank, responses: [] });
		assert.equal(result.probabilityCorrect, Number(b < 0));
		assert.equal(result.varianceReduction, 0);
		assert.equal(result.probabilityOfReduction, 0);
		assert.equal(result.expectedVariance, result.currentVariance);
	}
});

test("invalid histories and item banks are rejected even when no questions remain", () => {
	assert.throws(
		() => selectNextItem({ items, responses: [], criterion: "typo" }),
		/criterion/
	);
	assert.throws(() => selectNextItem({ items: [], responses: history }), /Missing/);
	assert.throws(
		() => selectNextItem({ items, responses: [...history, ...history] }),
		/Duplicate response/
	);
	assert.throws(
		() => selectNextItem({ items: [...items, items[0]], responses: [] }),
		/Duplicate item/
	);
	assert.throws(
		() =>
			selectNextItem({
				items,
				responses: history.map((x, userId) => ({ ...x, userId })),
			}),
		/single user/
	);
	assert.throws(
		() => selectNextItem({ items, responses: [], quadraturePoints: 0 }),
		/quadraturePoints/
	);
});

test("eight adaptive items improve ability recovery over eight balanced fixed items in a simulation", () => {
	const simulation = cohort({ size: 512, itemCount: 32, coverage: 1, seed: 1132 });
	const { items, responses, abilities } = simulation;
	let adaptiveError = 0;
	let fixedError = 0;
	for (const [userId, theta] of abilities.entries()) {
		const start = userId * items.length;
		const observed = responses.slice(start, start + items.length);
		const adaptive = [];
		const fixed = [];
		for (let i = 0; i < 8; i++) {
			const next = selectNextItem({ items, responses: adaptive });
			adaptive.push(observed[next.questionId]);
			// Rotate the starting point so each fixed item has equal exposure.
			fixed.push(observed[(userId + 7 * i) % items.length]);
		}
		adaptiveError += (theta - estimateAbility({ items, responses: adaptive })) ** 2;
		fixedError += (theta - estimateAbility({ items, responses: fixed })) ** 2;
	}
	const adaptiveRMSE = Math.sqrt(adaptiveError / abilities.length);
	const fixedRMSE = Math.sqrt(fixedError / abilities.length);
	assert.ok(adaptiveRMSE < 0.95 * fixedRMSE, `RMSE: ${adaptiveRMSE} vs ${fixedRMSE}`);
});
