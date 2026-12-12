export interface Grid {
	theta: Float64Array;
	logWeights: Float64Array;
}

const baseIntervals = 80;
const maxIntervals = 4096;

/**
 * The normal prior contributes 1 to the negative log posterior's curvature.
 * Each response adds at most a²/4. For a correct answer the log probability
 * is log(c + d exp(x)) - log(1 + exp(x)). For a wrong answer the numerator
 * is (1 - c) + (1 - d) exp(x). Both log numerators are convex.
 * Target four intervals per three local SDs over the 12-unit range. Double the count
 * so many histories can reuse the same probability tables in a batch.
 */
export function recommendedPoints(sumSquaredSlopes: number): number {
	const target = 16 * Math.sqrt(1 + sumSquaredSlopes / 4);
	let intervals = baseIntervals;
	while (intervals < target && intervals < maxIntervals) intervals *= 2;
	return Math.min(intervals, maxIntervals) + 1;
}

/** Equally spaced quadrature with normalized standard normal weights. */
function makeGrid(n: number): Grid {
	const theta = new Float64Array(n);
	const logWeights = new Float64Array(n);
	let sum = 0;
	for (let i = 0; i < n; i++) {
		theta[i] = (6 * (2 * i - n + 1)) / (n - 1);
		logWeights[i] = -0.5 * theta[i] * theta[i];
		sum += Math.exp(logWeights[i]);
	}
	const normalizer = Math.log(sum);
	for (let i = 0; i < n; i++) logWeights[i] -= normalizer;
	return { theta, logWeights };
}

const baseGrid = makeGrid(baseIntervals + 1);

// The prior is shared. Each learner gets a separate posterior buffer.
export function normalGrid(n: number): Grid {
	if (!Number.isInteger(n) || n < 11 || n > maxIntervals + 1) {
		throw new RangeError("quadraturePoints must be an integer between 11 and 4097");
	}
	return n === baseGrid.theta.length ? baseGrid : makeGrid(n);
}
