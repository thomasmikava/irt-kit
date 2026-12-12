import { readFileSync } from "node:fs";
import { estimateAbility, probability3PL } from "irt-kit";
import { randomStream, shuffled } from "../fixtures/random.mjs";
import { administer, calibrate } from "./exam.mjs";
import { correlation, mean } from "./metrics.mjs";

function loadExam() {
	const path = new URL("../fixtures/infoseccat/scores.txt", import.meta.url);
	const rows = readFileSync(path, "utf8").trim().split(/\r?\n/);
	if (rows.length !== 276 || rows.some((row) => !/^[01]{50}$/.test(row))) {
		throw new Error("Invalid Open InfoSecCAT response matrix");
	}
	return rows.map((row) => [...row].map(Number));
}

const formCount = 20;

// For every student, reserve one block of ten unseen questions. Repeat with
// each of the five blocks. Neither selection nor scoring gets the reserved items.
function replayStudent({ row, items, block, random }) {
	const pool = items.filter((item) => item.id % 5 !== block);
	const answer = (id) => row[id];
	const adaptive = administer({ items: pool, answer, checkpoints: [12] }).get(12).theta;
	// Average accuracy metrics over different assignments of random forms.
	// Each replicate scores each student on just twelve questions.
	const forms = Array.from({ length: formCount }, () => {
		const responses = shuffled(pool, random)
			.slice(0, 12)
			.map(({ id }) => ({ questionId: id, score: answer(id) }));
		return {
			fixed: estimateAbility({ items: pool, responses }),
			raw: mean(responses.map((response) => response.score)),
		};
	});
	return { adaptive, forms };
}

export function replay() {
	const rows = loadExam();
	const random = randomStream(8531);
	const blocks = Array.from({ length: 5 }, () => []);
	const losses = { passRate: [], adaptive: [], fixed: [] };
	for (let fold = 0; fold < 5; fold++) {
		// The source shuffled student rows. Never let the evaluation student
		// contribute to any question coefficient or baseline used for that student.
		const training = rows.filter((_, i) => i % 5 !== fold);
		const evaluation = rows.filter((_, i) => i % 5 === fold);
		const items = calibrate(
			training.flatMap((row, userId) =>
				row.map((score, questionId) => ({ userId, questionId, score }))
			)
		);
		const passRates = rows[0].map((_, id) => mean(training.map((row) => row[id])));
		for (const [block, results] of blocks.entries()) {
			const reserved = items.filter((item) => item.id % 5 === block);
			for (const row of evaluation) {
				const scores = replayStudent({ row, items, block, random });
				const observed = mean(reserved.map((item) => row[item.id]));
				results.push({ ...scores, observed });
				for (const item of reserved) {
					const y = row[item.id];
					losses.passRate.push((passRates[item.id] - y) ** 2);
					losses.adaptive.push((probability3PL(scores.adaptive, item) - y) ** 2);
					losses.fixed.push(
						mean(
							scores.forms.map(
								(form) => (probability3PL(form.fixed, item) - y) ** 2
							)
						)
					);
				}
			}
		}
	}
	function correlations(method) {
		return blocks.map((block) => {
			const observed = block.map((row) => row.observed);
			if (method === "adaptive")
				return correlation(
					block.map((row) => row.adaptive),
					observed
				);
			return mean(
				Array.from({ length: formCount }, (_, i) =>
					correlation(
						block.map((row) => row.forms[i][method]),
						observed
					)
				)
			);
		});
	}
	// Compare the highest and lowest quarters within each reserved block so
	// differences in block difficulty cannot drive the observed gap.
	const quartiles = blocks.map((block) => {
		const ranked = [...block].sort((a, b) => a.adaptive - b.adaptive);
		const size = ranked.length / 4;
		return {
			low: mean(ranked.slice(0, size).map((row) => row.observed)),
			high: mean(ranked.slice(-size).map((row) => row.observed)),
		};
	});
	return {
		students: rows.length,
		predictions: losses.adaptive.length,
		brier: {
			passRate: mean(losses.passRate),
			adaptive: mean(losses.adaptive),
			fixed: mean(losses.fixed),
		},
		adaptive: correlations("adaptive"),
		fixed: correlations("fixed"),
		raw: correlations("raw"),
		low: mean(quartiles.map((row) => row.low)),
		high: mean(quartiles.map((row) => row.high)),
	};
}
