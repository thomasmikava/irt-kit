// Use independent, reproducible random streams for the item bank, calibration,
// learner responses and nonadaptive forms. Selection never sees the stream.
export function randomStream(seed) {
	return () => {
		seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
		return (seed + 0.5) / 2 ** 32;
	};
}

export function shuffled(items, random) {
	const pool = [...items];
	for (let i = pool.length - 1; i > 0; i--) {
		const j = Math.floor(random() * (i + 1));
		[pool[i], pool[j]] = [pool[j], pool[i]];
	}
	return pool;
}

export function normal(random) {
	return Math.sqrt(-2 * Math.log(random())) * Math.cos(2 * Math.PI * random());
}
