import { normal, randomStream } from "./random.mjs";

// The data generator deliberately doesn't call the estimator or its probability function.
export function cohort({ seed = 2026, size = 2000, itemCount = 24, coverage = 0.8 } = {}) {
	const uniform = randomStream(seed);
	const items = Array.from({ length: itemCount }, (_, id) => ({
		id,
		a: 0.7 + ((id * 7) % 11) * 0.13,
		b: -1.5 + (3 * ((id * 5) % itemCount)) / (itemCount - 1),
		c: 0.05 + (id % 4) * 0.09,
	}));
	const abilities = [];
	const responses = [];
	for (let userId = 0; userId < size; userId++) {
		const theta = normal(uniform);
		abilities.push(theta);
		for (const { id, a, b, c } of items) {
			if (uniform() > coverage) continue;
			const p = 1 - (1 - c) / (1 + Math.exp(a * (theta - b)));
			responses.push({ userId, questionId: id, score: Number(uniform() < p) });
		}
	}
	return { items, abilities, responses };
}
