import assert from "node:assert/strict";
import { test } from "node:test";
import { zScores } from "irt-kit";

test("uses population variance and preserves input order and user IDs", () => {
	const values = [2, 4, 4, 4, 5, 5, 7, 9]; // mean 5, population SD 2
	const expected = [-1.5, -0.5, -0.5, -0.5, 0, 0, 1, 2];
	zScores(Object.freeze(values)).forEach((z, i) =>
		assert.ok(Math.abs(z - expected[i]) < 1e-12)
	);
	const input = new Map([
		[1, 4],
		["1", 2],
	]);
	assert.deepEqual(
		zScores(input),
		new Map([
			[1, 1],
			["1", -1],
		])
	);
});

test("empty and zero-variance populations have well-defined results", () => {
	assert.deepEqual(zScores([]), []);
	assert.deepEqual(zScores(new Map()), new Map());
	assert.deepEqual(zScores([9]), [0]);
	assert.deepEqual(zScores([0.1, 0.1, 0.1]), [0, 0, 0]);
});

test("standardization handles large offsets and avoids underflow and overflow", () => {
	assert.deepEqual(zScores([1e16, 1e16 + 2]), [-1, 1]);
	assert.deepEqual(zScores([0, Number.MIN_VALUE]), [-1, 1]);
	assert.deepEqual(zScores([-Number.MAX_VALUE, Number.MAX_VALUE]), [-1, 1]);
});

test("nonfinite scores are never included in a cohort", () => {
	for (const value of [NaN, Infinity, -Infinity, null, "2"]) {
		assert.throws(() => zScores([0, value]), TypeError);
	}
});
