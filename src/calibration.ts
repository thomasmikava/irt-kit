import { indexResponses } from "./data.js";
import { updateItem } from "./optimizer.js";
import { expectation, score } from "./scoring.js";
import type { Calibration, CalibrationOptions, ResponseRecord } from "./types.js";

/** Fit a unidimensional 3PL model, then score users with the final item bank. */
export function estimate3PL(
	responses: readonly ResponseRecord[],
	options: CalibrationOptions = {}
): Calibration {
	const { maxIterations = 200, tolerance = 1e-4, quadraturePoints } = options;
	if (!Number.isSafeInteger(maxIterations) || maxIterations < 1) {
		throw new RangeError("maxIterations must be a positive integer");
	}
	if (!Number.isFinite(tolerance) || tolerance <= 0) {
		throw new RangeError("tolerance must be finite and positive");
	}
	const { questions, users } = indexResponses(responses);
	if (users.length === 0) throw new RangeError("Calibration requires at least one response");

	const items = questions.map(({ id, correct, total }) => ({
		id,
		a: 1,
		b: Math.log((total - correct + 1) / (correct + 1)),
		c: 0.2,
	}));
	const constantItems = questions
		.filter(({ total, correct }) => correct === 0 || correct === total)
		.map(({ id }) => id);

	let iterations = 0;
	let maxChange = Infinity;
	while (iterations < maxIterations && maxChange >= tolerance) {
		const { counts, theta } = expectation({ items, users, quadraturePoints });
		maxChange = 0;
		for (let i = 0; i < items.length; i++) {
			const item = items[i];
			const next = updateItem(item, { ...counts[i], theta });
			maxChange = Math.max(
				maxChange,
				Math.abs(item.a - next.a),
				Math.abs(item.b - next.b),
				Math.abs(item.c - next.c)
			);
			items[i] = { id: item.id, a: next.a, b: next.b, c: next.c };
		}
		iterations++;
	}

	// The last E-step preceded the last M-step, even on an iteration limit.
	const { abilities, logLikelihood } = score({ quadraturePoints, users, items });
	return {
		items,
		abilities,
		diagnostics: {
			converged: maxChange < tolerance,
			iterations,
			maxChange,
			logLikelihood,
			constantItems,
		},
	};
}
