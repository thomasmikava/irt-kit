import assert from "node:assert/strict";
import { test } from "node:test";
import { mean } from "./validation/metrics.mjs";
import { simulate, lengths } from "./validation/simulation.mjs";
import { replay } from "./validation/replay.mjs";

const number = (x) => x.toFixed(3);
const percent = (x) => (100 * x).toFixed(1) + "%";

// These bounds flag regressions in the seeded scenarios, not universal promises
// of individual precision. Keep the same thresholds across all three banks.
for (const noisy of [false, true]) {
	const scenario = noisy ? "5% slips and 3% omissions" : "matched 3PL model";
	test(`calibrate, persist and adaptively score unseen learners with ${scenario}`, (t) => {
		const { at, fixedRMSE, runs, bands, retest } = simulate({ noisy });
		for (const length of lengths) {
			const x = at[length];
			t.diagnostic(
				`${length} items: MAE ${number(x.mae)}, RMSE ${number(x.rmse)}, predicted RMSE ${number(x.predictedRMSE)}, bias ${number(x.bias)}, r ${number(x.correlation)}, 90th percentile error ${number(x.p90)}, within 0.5 / 1: ${percent(x.withinHalf)} / ${percent(x.withinOne)}`
			);
			assert.equal(x.count, 1536);
			assert.ok(Math.abs(x.bias) < 0.1, `overall bias ${x.bias}`);
			assert.ok(
				Math.abs(x.predictedRMSE - x.rmse) < 0.1,
				"uncertainty disagrees with observed errors"
			);
		}

		t.diagnostic(
			`12-item retest: r ${number(retest.correlation)}, mean absolute change ${number(retest.meanGap)}, change of at least 1: ${percent(retest.largeGap)}`
		);
		assert.ok(retest.correlation > (noisy ? 0.6 : 0.7));
		assert.ok(retest.largeGap < (noisy ? 0.25 : 0.2));
		const score = at[12];
		t.diagnostic(`12 random items: RMSE ${number(fixedRMSE)}`);
		assert.ok(at[4].rmse > score.rmse && score.rmse > at[24].rmse);
		assert.ok(score.rmse < 0.9 * fixedRMSE, "adaptive test lost its advantage");
		assert.ok(score.withinHalf > (noisy ? 0.6 : 0.7));
		assert.ok(score.withinOne > (noisy ? 0.9 : 0.95));
		assert.ok(score.p90 < (noisy ? 1 : 0.85));
		for (const run of runs) {
			assert.ok(run.rmse < (noisy ? 0.65 : 0.55), `bank RMSE ${run.rmse}`);
			assert.ok(
				run.correlation > (noisy ? 0.75 : 0.8),
				`bank correlation ${run.correlation}`
			);
		}
		// Check the scale by true ability band. An overall mean near zero can hide
		// opposing biases for stronger and weaker learners.
		for (const [i, band] of bands.entries()) {
			t.diagnostic(
				`n=${band.count}, true mean ${number(band.truth)}, estimated after 12 / 24: ${number(band.estimate)} / ${number(band.estimate24)}, within 0.5 at 12: ${percent(band.withinHalf)}`
			);
			assert.ok(band.count >= 75);
			assert.ok(Math.abs(band.bias) < (noisy ? 0.75 : 0.5), `band bias ${band.bias}`);
			if (i > 0) assert.ok(band.estimate > bands[i - 1].estimate);
		}
	});
}

test("real exam replay predicts answers held out from both selection and scoring", (t) => {
	const { students, predictions, brier, adaptive, fixed, raw, low, high } = replay();
	t.diagnostic(`${students} learners, ${predictions} held-out predictions`);
	t.diagnostic(
		`Brier loss: item pass rates ${number(brier.passRate)}, random 12 ${number(brier.fixed)}, adaptive 12 ${number(brier.adaptive)}`
	);
	t.diagnostic(
		`Mean correlations with unseen scores: raw random 12 ${number(mean(raw))}, fitted random 12 ${number(mean(fixed))}, adaptive 12 ${number(mean(adaptive))}`
	);
	t.diagnostic(
		`Held-out accuracy by estimated ability: bottom quarter ${percent(low)}, top quarter ${percent(high)}`
	);
	assert.equal(students, 276);
	assert.equal(predictions, students * 50);
	assert.ok(brier.adaptive < 0.95 * brier.passRate);
	assert.ok(brier.fixed < brier.passRate);
	assert.ok(high - low > 0.1);
	assert.ok(
		adaptive.every((r) => r > 0.4),
		"weak prediction on a held-out block"
	);
});
