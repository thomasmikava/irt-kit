/** Population z-scores in input order. A constant cohort receives zeros. */
export function zScores(values: readonly number[]): number[];
export function zScores<K>(values: ReadonlyMap<K, number>): Map<K, number>;
export function zScores<K>(
	values: readonly number[] | ReadonlyMap<K, number>
): number[] | Map<K, number> {
	if (isMap(values)) {
		const scores = zScores([...values.values()]);
		return new Map([...values.keys()].map((key, i) => [key, scores[i]]));
	}

	if (values.length === 0) return [];
	let min = Infinity;
	let max = -Infinity;
	for (const value of values) {
		if (!Number.isFinite(value)) throw new TypeError("Scores must be finite numbers");
		min = Math.min(min, value);
		max = Math.max(max, value);
	}
	if (min === max) return values.map(() => 0);

	// Shift and scale before squaring to preserve small spreads and avoid overflow.
	const range = max - min;
	const scaled = Number.isFinite(range)
		? values.map((value) => (value - min) / range)
		: values.map((value) => value / Math.max(-min, max));
	const mean = scaled.reduce((sum, value) => sum + value, 0) / values.length;
	const variance =
		scaled.reduce((sum, value) => sum + (value - mean) ** 2, 0) / values.length;
	const sd = Math.sqrt(variance);
	return scaled.map((value) => (value - mean) / sd);
}

function isMap<K>(
	values: readonly number[] | ReadonlyMap<K, number>
): values is ReadonlyMap<K, number> {
	return !Array.isArray(values);
}
