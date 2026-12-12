# How accurate is one learner's score?

In these simulations, 12 adaptive answers recovered broad differences in skill. They left enough uncertainty that **two scores half a point apart could easily come from the same learner**. With simulated mistakes and omissions, the mean absolute change on a repeat test was 0.48 even though true skill stayed fixed.

All skill values below are θ. One unit is one standard deviation of the simulated ability population. The scores are estimates from `estimateAbility`, with no z-score or grade transformation.

## How close were scores to the simulated truth?

Each run started with a different 48-question bank. Each of 2,000 learners answered a random 12 questions. The test fit the bank with `estimate3PL`, saved and reloaded the coefficients through JSON, then gave 512 new learners an adaptive test using `selectNextItem`. The selector saw only the fitted coefficients and answers already given. Three runs yielded 1,536 new learners per scenario.

| Answer model | Adaptive answers | Mean absolute error | 90th percentile absolute error | Within 0.5 of truth | Within 1 of truth |
| --- | ---: | ---: | ---: | ---: | ---: |
| 3PL | 4 | 0.512 | 1.085 | 58.3% | 87.2% |
| 3PL | 12 | 0.346 | 0.730 | 75.3% | 97.1% |
| 3PL | 24 | 0.300 | 0.613 | 81.4% | 99.2% |
| Mistakes and omissions | 4 | 0.563 | 1.177 | 53.6% | 84.2% |
| Mistakes and omissions | 12 | 0.401 | 0.845 | 68.6% | 93.8% |
| Mistakes and omissions | 24 | 0.339 | 0.739 | 76.1% | 97.3% |

The simulation drew skills from a standard normal distribution. Each item had a discrimination between 0.65 and 2.2, a difficulty in the range −2.4 to 2.4, and a guessing probability between 0.10 and 0.27. Learners could know an answer or guess correctly. In the second scenario, they also made a mistake on 5% of known answers and independently omitted 3% of items. Omissions counted as wrong. I chose those rates for the stress test. Edufy's actual rates are unknown. Both scenarios used the same underlying learners, items and random draws, with separate fits.

### Where do estimates miss?

The average bias after 12 questions in the second scenario was only −0.027. That average concealed errors in opposite directions. The estimates pulled both extremes toward the middle.

| True skill range | Learners | Mean true skill | Mean after 12 | Mean after 24 | Within 0.5 after 12 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Below −1.5 | 98 | −1.97 | −1.34 | −1.57 | 38.8% |
| −1.5 to −0.5 | 386 | −0.93 | −0.76 | −0.83 | 75.1% |
| −0.5 to 0.5 | 578 | 0.00 | −0.05 | −0.03 | 74.7% |
| 0.5 to 1.5 | 370 | 0.89 | 0.67 | 0.73 | 66.8% |
| At least 1.5 | 104 | 1.93 | 1.38 | 1.49 | 44.2% |

### Does adaptive selection help? Do scores repeat?

Each learner also took a random 12-item form using the same potential answers. An independent adaptive retest drew fresh answers with skill held fixed. The retest allowed repeated items and assumed no learning or memory.

| Scenario | Adaptive RMSE | Random RMSE | Mean absolute retest change | Changed by at least 1 |
| --- | ---: | ---: | ---: | ---: |
| 3PL | 0.443 | 0.574 | 0.442 | 8.1% |
| Mistakes and omissions | 0.518 | 0.650 | 0.484 | 10.5% |

Root mean squared error (RMSE) gives extra weight to large misses. The square root of mean posterior variance was 0.463 and 0.531 respectively. Its agreement with overall RMSE does not establish precision for individual learners or for the extremes.

## Do scores predict real answers?

The [Open InfoSecCAT dataset](https://www.cp.eng.chula.ac.th/~krerk/open-data/open-infoseccat/) contains 276 anonymized students' answers to a 50-question exam. The original mean was 40.75 correct. The [scored fixture and attribution](test/fixtures/infoseccat/README.md) are for offline tests only.

We split students into five folds. No answer from a student contributed to the coefficients or pass rates used to evaluate that student. In each replay, we withheld ten questions, chose twelve from the other forty, and predicted the ten withheld responses. Rotating the five question blocks produced one prediction per student and question, or 13,800 predictions. The same students appear across blocks.

| Method | Mean correlation with withheld score | Mean squared probability error |
| --- | ---: | ---: |
| Training cohort's pass rate per question | — | 0.125 |
| Raw total on 12 random questions | 0.556 | — |
| IRT ability from 12 random questions | 0.547 | 0.116 |
| IRT ability from 12 adaptive questions | 0.593 | 0.114 |

For each withheld block, we correlated scores with the observed number correct. We used `probability3PL` at each estimated θ for probability predictions. Lower squared error is better. Random-form metrics average 20 allocations of twelve questions per student. The top quarter by adaptive ability answered 88.9% of withheld questions correctly and the bottom quarter answered 70.1% correctly.

The adaptive advantage was modest on this exam. For random forms the raw total was slightly more correlated with withheld scores than the IRT estimate. This replay tests predictive value on one small, relatively easy, fixed exam. It cannot establish true individual ability, account for changes in behavior under live adaptive testing, or establish accuracy for Edufy.

## Reproduce

Run `npm ci` and `npm run validate:scores` in the repository. The same checks run under `npm test`. The [simulator](test/validation/simulation.mjs) fixes seeds 1649, 8321 and 27347. The [exam replay](test/validation/replay.mjs) uses seed 8531 for random forms. The [test thresholds](test/validation.test.mjs) flag regressions on these examples. They apply only to these fixtures.
