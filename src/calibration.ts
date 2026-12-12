import { indexResponses } from "./data.js";
import { initialUpper, updateItem } from "./optimizer.js";
import { expectation, score } from "./scoring.js";
import type {
	Calibration,
	CalibrationOptions,
	Item3PL,
	Item4PL,
	ResponseRecord,
} from "./types.js";

/** Calibrate a 3PL bank with the upper asymptote fixed at one. */
export function estimate3PL(
	responses: readonly ResponseRecord[],
	options: CalibrationOptions = {}
): Calibration<Item3PL> {
	const fit = calibrate({ responses, options, fitUpper: false });
	const items = fit.items.map(({ id, a, b, c }) => ({ id, a, b, c }));
	return { ...fit, items };
}

/** Calibrate a 4PL bank with an estimated upper asymptote for each item. */
export function estimate4PL(
	responses: readonly ResponseRecord[],
	options: CalibrationOptions = {}
): Calibration<Item4PL> {
	return calibrate({ responses, options, fitUpper: true });
}

interface CalibrationInput {
	responses: readonly ResponseRecord[];
	options: CalibrationOptions;
	fitUpper: boolean;
}

function calibrate({ responses, options, fitUpper }: CalibrationInput): Calibration<Item4PL> {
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
		d: fitUpper ? initialUpper : 1,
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
			const next = updateItem(item, { ...counts[i], theta, fitUpper });
			maxChange = Math.max(
				maxChange,
				Math.abs(item.a - next.a),
				Math.abs(item.b - next.b),
				Math.abs(item.c - next.c),
				Math.abs(item.d - next.d)
			);
			items[i] = { id: item.id, ...next };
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
