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

test("a positive change of units leaves z-scores unchanged and reversal flips the sign", () => {
	const input = [-22, -10, -4, -4, 0, 1, 17];
	const original = zScores(input);
	const translated = zScores(input.map((x) => 8 * x + 17));
	const reversed = zScores(input.map((x) => -x));
	for (const [i, z] of original.entries()) {
		assert.ok(Math.abs(translated[i] - z) < 1e-12);
		assert.ok(Math.abs(reversed[i] + z) < 1e-12);
	}
});

test("ties and outliers are retained without clipping the z-score to a grading range", () => {
	const values = new Map(Array.from({ length: 16 }, (_, id) => [id, 2]));
	values.set(16, 9);
	const result = zScores(values);
	assert.deepEqual([...result.keys()], [...values.keys()]);
	assert.equal(result.get(16), 4);
	for (let id = 0; id < 16; id++) assert.equal(result.get(id), -0.25);
});

test("standardizing a skewed population gives zero mean and unit population variance", () => {
	const scores = zScores(Array.from({ length: 10000 }, (_, i) => Math.exp(i / 300)));
	const mean = scores.reduce((sum, z) => sum + z, 0) / scores.length;
	const variance = scores.reduce((sum, z) => sum + (z - mean) ** 2, 0) / scores.length;
	assert.ok(Math.abs(mean) < 1e-12);
	assert.ok(Math.abs(variance - 1) < 1e-12);
});
