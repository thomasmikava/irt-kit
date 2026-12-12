import { estimateAbilities } from "irt-kit";
import { normal, randomStream } from "../fixtures/random.mjs";
import { calibrate } from "./exam.mjs";
import { mean } from "./metrics.mjs";

// All learners start with the same eight questions. Each harder question is
// paired with an easier one with identical parameters except for difficulty.
function makeBank() {
	const shared = Array.from({ length: 8 }, (_, i) => ({
		id: "shared-" + i,
		a: 1.8,
		b: (i - 3.5) / 3.5,
		c: 0.15,
		d: 0.95,
	}));
	function form(name, shift) {
		return Array.from({ length: 12 }, (_, i) => ({
			id: name + "-" + i,
			a: 1.4 + ((i * 3) % 7) * 0.15,
			b: (i - 5.5) / 5 + shift,
			c: 0.1 + 0.03 * (i % 5),
			d: 0.9 + 0.02 * (i % 5),
		}));
	}
	return { shared, easy: form("easy", -0.45), hard: form("hard", 0.45) };
}

function generate({ bank, seed, size }) {
	const random = randomStream(seed);
	return Array.from({ length: size }, (_, index) => {
		const userId = seed + "-" + index;
		const theta = normal(random);
		function answer({ id, a, b, c, d }) {
			const knows = random() < 1 / (1 + Math.exp(a * (b - theta)));
			return { userId, questionId: id, score: Number(random() < (knows ? d : c)) };
		}
		const shared = bank.shared.map(answer);
		const hits = shared.reduce((sum, row) => sum + row.score, 0);
		// Only observed answers can influence the route. The fitter sees no
		// route, ability, or responses to questions the learner never saw.
		const route = hits >= 5 ? "hard" : "easy";
		const extra = bank[route].map(answer);
		const correct = extra.reduce((sum, row) => sum + row.score, 0);
		return {
			userId,
			theta,
			route,
			responses: [...shared, ...extra],
			total: hits + correct,
			passRate: correct / extra.length,
		};
	});
}

// Compare learners at the same total. Weight each total by the number of
// possible pairs so a rare score on either form has little influence.
function matchedGap(easy, hard) {
	let pairs = 0,
		truth = 0,
		estimated = 0;
	for (let total = 0; total <= 20; total++) {
		const lower = easy.filter((person) => person.total === total);
		const upper = hard.filter((person) => person.total === total);
		const weight = Math.min(lower.length, upper.length);
		if (!weight) continue;
		const gap = (key) => mean(upper.map((p) => p[key])) - mean(lower.map((p) => p[key]));
		pairs += weight;
		truth += weight * gap("theta");
		estimated += weight * gap("estimate");
	}
	return { pairs, truth: truth / pairs, estimated: estimated / pairs };
}

export function routedExam(fit) {
	const bank = makeBank();
	const training = generate({ bank, seed: 8429, size: 2400 });
	const items = calibrate(
		training.flatMap((p) => p.responses),
		fit
	);
	const byId = new Map(items.map((item) => [item.id, item]));
	const incoming = generate({ bank, seed: 2911, size: 1600 });
	const abilities = estimateAbilities({
		items,
		responses: incoming.flatMap((p) => p.responses),
	});
	function byRoute(route) {
		return incoming
			.filter((p) => p.route === route)
			.map((p) => ({
				total: p.total,
				theta: p.theta,
				estimate: abilities.get(p.userId),
			}));
	}
	const easy = byRoute("easy");
	const hard = byRoute("hard");
	function summarize(route, group) {
		const errors = group.map((p) => p.estimate - p.theta);
		return {
			passRate: mean(training.filter((p) => p.route === route).map((p) => p.passRate)),
			difficulty: mean(bank[route].map((item) => byId.get(item.id).b)),
			bias: mean(errors),
			rmse: Math.sqrt(mean(errors.map((e) => e * e))),
		};
	}
	return {
		easy: summarize("easy", easy),
		hard: summarize("hard", hard),
		matched: matchedGap(easy, hard),
	};
}
