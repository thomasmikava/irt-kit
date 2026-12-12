import assert from "node:assert/strict";
import { test } from "node:test";
import { estimate3PL, estimateAbilities, zScores } from "irt-kit";

function rows(patterns) {
	return Object.entries(patterns).flatMap(([userId, pattern]) =>
		pattern.map((score, questionId) => ({ userId, questionId, score }))
	);
}

const sample = rows({ ada: [1, 1], ben: [1, 0], cy: [0, 0] });
const otherSample = rows({ ada: [0, 0], ben: [1, 1], dee: [1, 1], eve: [1, 1] });

test("calibration returns just the item bank, abilities and diagnostics", () => {
	const fit = estimate3PL(sample);
	assert.deepEqual(Object.keys(fit).sort(), ["abilities", "diagnostics", "items"]);
	const original = new Map(fit.abilities);
	const standardized = zScores(fit.abilities);
	assert.deepEqual(fit.abilities, original);
	assert.notDeepEqual(standardized, original);
	standardized.clear();
	assert.deepEqual(fit.abilities, original);
});

test("independent fits with overlapping IDs retain their own estimates", () => {
	const first = estimate3PL(sample);
	const second = estimate3PL(otherSample);
	assert.deepEqual(
		first.items.map((item) => item.id),
		second.items.map((item) => item.id)
	);
	assert.notDeepEqual(first.items, second.items);
	assert.ok(first.abilities.get("ada") > first.abilities.get("ben"));
	assert.ok(second.abilities.get("ada") < second.abilities.get("ben"));
	assert.deepEqual(
		estimateAbilities({ items: first.items, responses: sample }),
		first.abilities
	);
	assert.deepEqual(estimate3PL(sample), first);
});

test("independently scored batches can be standardized as a single cohort", () => {
	const fit = estimate3PL(sample);
	const firstBatch = estimateAbilities({ items: fit.items, responses: sample.slice(0, 2) });
	const rest = estimateAbilities({ items: fit.items, responses: sample.slice(2) });
	const all = new Map([...firstBatch, ...rest]);
	assert.deepEqual(all, fit.abilities);
	assert.deepEqual(zScores(all), zScores(fit.abilities));
	assert.equal(zScores(firstBatch).get("ada"), 0);
	assert.ok(zScores(all).get("ada") > 0);
});

test("changing the reference group can reverse a z-score without changing theta", () => {
	const items = estimate3PL(sample).items;
	const highGroup = estimateAbilities({ items, responses: sample.slice(0, 4) });
	const lowGroup = estimateAbilities({ items, responses: sample.slice(2) });
	assert.equal(highGroup.get("ben"), lowGroup.get("ben"));
	assert.equal(zScores(highGroup).get("ben"), -1);
	assert.equal(zScores(lowGroup).get("ben"), 1);
});
