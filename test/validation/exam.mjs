import { estimate3PL, estimateAbility, selectNextItem } from "irt-kit";

export function calibrate(records) {
	const { items, diagnostics } = estimate3PL(records);
	if (!diagnostics.converged) throw new Error("Calibration failed to converge");
	// Cross the persistence boundary. No fitted user scores travel with the bank.
	return JSON.parse(JSON.stringify(items));
}

// Look at an answer only after selecting its question. At each checkpoint the
// variance belongs to the observed history, before seeing the next answer.
export function administer({ items, answer, checkpoints }) {
	const responses = [];
	const scores = new Map();
	const last = checkpoints.at(-1);
	for (let step = 0; step <= last; step++) {
		const next = selectNextItem({ items, responses });
		if (!next) throw new Error("Bank exhausted before the last uncertainty measurement");
		if (checkpoints.includes(step)) {
			scores.set(step, {
				theta: estimateAbility({ items, responses }),
				variance: next.currentVariance,
			});
		}
		if (step < last) {
			const { questionId } = next;
			responses.push({ questionId, score: answer(questionId) });
		}
	}
	return scores;
}
