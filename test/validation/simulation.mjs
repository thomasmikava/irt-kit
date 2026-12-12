import { estimateAbility } from "irt-kit";
import { normal, randomStream, shuffled } from "../fixtures/random.mjs";
import { administer, calibrate } from "./exam.mjs";
import { correlation, mean } from "./metrics.mjs";

const seeds = [1649, 8321, 27347];
export const lengths = [4, 12, 24];

// Generate answers in two stages, independently of irt-kit's probability code.
// Draw all four events in both scenarios so a given seed keeps the same learners.
function simulateAnswer({ item, theta, random, noisy }) {
	const knows = random() < 1 / (1 + Math.exp(item.a * (item.b - theta)));
	const guess = random() < item.c;
	const slip = random() < 0.05;
	const omitted = random() < 0.03;
	if (noisy && omitted) return 0;
	return Number(knows ? !(noisy && slip) : guess);
}

function simulateBank({ seed, noisy, fit }) {
	const parameters = randomStream(seed);
	const truth = Array.from({ length: 48 }, (_, id) => ({
		id,
		a: 0.65 + 1.55 * parameters(),
		b: (id + parameters()) / 10 - 2.4,
		c: 0.1 + 0.17 * parameters(),
	}));
	const training = randomStream(seed + 1);
	const records = [];
	for (let userId = 0; userId < 2000; userId++) {
		const theta = normal(training);
		for (const item of shuffled(truth, training).slice(0, 12)) {
			const score = simulateAnswer({ item, theta, random: training, noisy });
			records.push({ userId, questionId: item.id, score });
		}
	}
	const items = calibrate(records, fit);
	const incoming = randomStream(seed + 2);
	const forms = randomStream(seed + 3);
	const retest = randomStream(seed + 4);
	return Array.from({ length: 512 }, () => {
		const theta = normal(incoming);
		// Both policies see the same potential answers for this learner.
		const outcomes = truth.map((item) =>
			simulateAnswer({ item, theta, random: incoming, noisy })
		);
		const scores = administer({
			items,
			answer: (id) => outcomes[id],
			// Also measure uncertainty immediately after the forecasted answer.
			checkpoints: [4, 12, 13, 24],
		});
		const responses = shuffled(items, forms)
			.slice(0, 12)
			.map(({ id }) => ({ questionId: id, score: outcomes[id] }));
		const fixed = estimateAbility({ items, responses });
		// Repeat with unchanged skill and bank but fresh responses. There is
		// no learning or recall between administrations in this simulation.
		const repeat = administer({
			items,
			answer: (id) => simulateAnswer({ item: truth[id], theta, random: retest, noisy }),
			checkpoints: [12],
		}).get(12).theta;
		// Match the prediction made after 12 answers with the learner's next
		// actual response. No extra draw or look-ahead during administration.
		const checkpoint = scores.get(12);
		const forecast = {
			...checkpoint.next,
			error: checkpoint.theta - theta,
			answer: outcomes[checkpoint.next.questionId],
			gain: checkpoint.next.currentVariance - scores.get(13).next.currentVariance,
		};
		return { theta, scores, fixed, repeat, forecast };
	});
}

function summarize(learners, length) {
	const actual = learners.map((person) => person.theta);
	const estimated = learners.map((person) => person.scores.get(length).theta);
	const errors = estimated.map((theta, i) => theta - actual[i]);
	const absolute = errors.map(Math.abs).sort((a, b) => a - b);
	return {
		count: learners.length,
		truth: mean(actual),
		estimate: mean(estimated),
		bias: mean(errors),
		mae: mean(absolute),
		rmse: Math.sqrt(mean(errors.map((error) => error ** 2))),
		p90: absolute[Math.ceil(0.9 * absolute.length) - 1],
		withinHalf: mean(absolute.map((value) => Number(value <= 0.5))),
		withinOne: mean(absolute.map((value) => Number(value <= 1))),
		correlation: correlation(actual, estimated),
		predictedRMSE: Math.sqrt(
			mean(learners.map((person) => person.scores.get(length).next.currentVariance))
		),
	};
}

// Form separate quartiles for each forecast. Outcomes never affect group assignment.
function quartiles(forecasts, key) {
	const sorted = [...forecasts].sort((a, b) => a[key] - b[key]);
	const size = sorted.length / 4;
	return Array.from({ length: 4 }, (_, i) => sorted.slice(i * size, (i + 1) * size));
}

function summarizeForecasts(forecasts) {
	const uncertainty = quartiles(forecasts, "currentVariance").map((group) => ({
		predicted: Math.sqrt(mean(group.map((p) => p.currentVariance))),
		observed: Math.sqrt(mean(group.map((p) => p.error ** 2))),
	}));
	const nextAnswer = quartiles(forecasts, "probabilityCorrect").map((group) => ({
		predicted: mean(group.map((p) => p.probabilityCorrect)),
		observed: mean(group.map((p) => p.answer)),
	}));
	// Cases where either answer helps would mask poor estimates of the
	// probability of improvement when one answer increases uncertainty.
	const certain = forecasts.filter((p) => p.probabilityOfReduction === 1);
	const uncertain = forecasts.filter((p) => p.probabilityOfReduction < 1);
	return {
		uncertainty,
		nextAnswer,
		gain: {
			predicted: mean(forecasts.map((p) => p.varianceReduction)),
			observed: mean(forecasts.map((p) => p.gain)),
		},
		certain: { count: certain.length, improved: certain.filter((p) => p.gain > 0).length },
		uncertain: {
			count: uncertain.length,
			predicted: mean(uncertain.map((p) => p.probabilityOfReduction)),
			observed: mean(uncertain.map((p) => Number(p.gain > 0))),
		},
	};
}

export function simulate({ noisy, fit }) {
	const runs = seeds.map((seed) => simulateBank({ seed, noisy, fit }));
	const learners = runs.flat();
	const bands = [-Infinity, -1.5, -0.5, 0.5, 1.5, Infinity];
	const initial = learners.map((person) => person.scores.get(12).theta);
	const repeated = learners.map((person) => person.repeat);
	const gaps = initial.map((theta, i) => Math.abs(theta - repeated[i]));
	return {
		forecasts: summarizeForecasts(learners.map((p) => p.forecast)),
		retest: {
			correlation: correlation(initial, repeated),
			meanGap: mean(gaps),
			largeGap: mean(gaps.map((gap) => Number(gap >= 1))),
		},
		at: Object.fromEntries(lengths.map((length) => [length, summarize(learners, length)])),
		fixedRMSE: Math.sqrt(mean(learners.map(({ theta, fixed }) => (fixed - theta) ** 2))),
		runs: runs.map((run) => summarize(run, 12)),
		bands: bands.slice(1).map((upper, index) => {
			const group = learners.filter(
				({ theta }) => theta >= bands[index] && theta < upper
			);
			return { ...summarize(group, 12), estimate24: summarize(group, 24).estimate };
		}),
	};
}
