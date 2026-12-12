export type Id = string | number;

/** A binary answer. A single learner can be scored without a user ID. */
export type Answer = { questionId: Id; userId?: Id } & (
	| { score: 0 | 1; isCorrect?: never }
	| { isCorrect: boolean | 0 | 1; score?: never }
);

/** Calibration and batch scoring require one observation per user and question. */
export type ResponseRecord = Answer & { userId: Id };

export interface Coefficients {
	/** Discrimination (slope), a > 0. */
	a: number;
	/** Difficulty, expressed on the ability scale. */
	b: number;
	/** Lower asymptote (pseudo-guessing), 0 <= c < 1. */
	c: number;
	/** Upper asymptote, c < d <= 1. Omit for a 3PL item. */
	d?: number;
}

export interface ItemParameters extends Coefficients {
	id: Id;
}

export type Item3PL = Omit<ItemParameters, "d">;

export interface Item4PL extends Item3PL {
	d: number;
}

export interface ScoringOptions {
	/** Fix the number of integration points on [-6, 6]. By default, adapt from 81 to 4097. */
	quadraturePoints?: number;
}

export interface CalibrationOptions extends ScoringOptions {
	/** Maximum number of EM updates. Default 200. */
	maxIterations?: number;
	/** Stop when the largest absolute change in fitted coefficients is below this value. Default 0.0001. */
	tolerance?: number;
}

export interface Diagnostics {
	converged: boolean;
	iterations: number;
	maxChange: number;
	/** Marginal log likelihood at the returned coefficients, excluding item priors. */
	logLikelihood: number;
	/** Items with only correct or only incorrect responses. */
	constantItems: Id[];
}

export interface Calibration<Item extends ItemParameters = ItemParameters> {
	items: Item[];
	/** Posterior mean ability (theta) for each user. */
	abilities: Map<Id, number>;
	diagnostics: Diagnostics;
}
