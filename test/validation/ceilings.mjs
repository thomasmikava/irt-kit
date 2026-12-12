import { estimate3PL, estimate4PL, probability } from "irt-kit";
import { normal, randomStream, shuffled } from "../fixtures/random.mjs";
import { correlation, mean } from "./metrics.mjs";

// Cross every ceiling with the same range of difficulties. This distinguishes
// learning each item's d from using one common upper bound for the entire bank.
const ceilings = [0.8, 0.85, 0.9, 0.95, 0.99];
const difficulties = [-1.5, -1, -0.5, 0, 0.5, 1];
const people = 5000;
const length = 20;

function generateExam() {
	const random = randomStream(7019);
	const items = ceilings.flatMap((d, index) =>
		difficulties.map((b, i) => ({
			id: index * difficulties.length + i,
			a: 1.1 + 1.2 * random(),
			b,
			c: 0.08 + 0.2 * random(),
			d,
		}))
	);
	const truth = Array.from({ length: people }, () => normal(random));
	const responses = truth.flatMap((theta, userId) =>
		shuffled(items, random)
			.slice(0, length)
			.map(({ id, a, b, c, d }) => {
				const knows = random() < 1 / (1 + Math.exp(a * (b - theta)));
				const score = Number(random() < (knows ? d : c));
				return { userId, questionId: id, score };
			})
	);
	return { items, truth, responses };
}

function recovery(truth, estimates) {
	const rmse = Math.sqrt(mean(truth.map((value, i) => (value - estimates[i]) ** 2)));
	return { rmse, correlation: correlation(truth, estimates) };
}

// At the known ability levels, compare each fitted response curve with the
// generating probabilities. This isolates item error from ability error.
function curveRMSE(items, fitted) {
	const errors = items.flatMap(({ id, a, b, c, d }) =>
		[-2, -1, 0, 1, 2].map((theta) => {
			const actual = c + (d - c) / (1 + Math.exp(a * (b - theta)));
			return (probability(theta, fitted[id]) - actual) ** 2;
		})
	);
	return Math.sqrt(mean(errors));
}

export function recoverCeilings() {
	const { items, truth, responses } = generateExam();
	const three = estimate3PL(responses);
	const four = estimate4PL(responses);
	if (!three.diagnostics.converged || !four.diagnostics.converged) {
		throw new Error("Item recovery study failed to converge");
	}
	const parameters = {};
	for (const key of ["a", "b", "c", "d"]) {
		parameters[key] = recovery(
			items.map((item) => item[key]),
			items.map(({ id }) => four.items[id][key])
		);
	}
	return {
		parameters,
		ability: recovery(
			truth,
			truth.map((_, id) => four.abilities.get(id))
		),
		curve3PL: curveRMSE(items, three.items),
		curve4PL: curveRMSE(items, four.items),
	};
}
