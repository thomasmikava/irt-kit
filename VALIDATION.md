# How accurate is one learner's score?

On short adaptive tests, 3PL and 4PL gave similar estimates of ability. With simulated mistakes and omissions, both had a mean absolute change of 0.48 on a 12-question retest even though true skill stayed fixed. **Two scores half a point apart could easily come from the same learner.**

The clearest 4PL advantage was in estimating the probability of a correct answer when ceilings differed substantially between questions. On the real exam, both models predicted held-out answers about equally well.

All skill values below are θ. One unit is one standard deviation of the simulated ability population. The scores come from `estimateAbility`, with no z-score or grade transformation.

## How close were scores to the simulated truth?

Each run started with a different 48-question bank. Each of 2,000 learners answered 12 randomly chosen questions. We fit both models to the same records, saved and reloaded each bank through JSON, then gave 512 new learners adaptive tests using `selectNextItem`. The selector saw only the fitted coefficients and answers already given. Three runs yielded 1,536 new learners per scenario. Both models used the same learners and potential answers, though they could select different questions.

| Answer model | Fit | Adaptive answers | Mean absolute error | 90th percentile absolute error | Within 0.5 of truth | Within 1 of truth |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| 3PL | 3PL | 4 | 0.512 | 1.085 | 58.3% | 87.2% |
| 3PL | 4PL | 4 | 0.499 | 1.084 | 60.0% | 87.7% |
| 3PL | 3PL | 12 | 0.346 | 0.730 | 75.3% | 97.1% |
| 3PL | 4PL | 12 | 0.354 | 0.751 | 74.5% | 96.6% |
| 3PL | 3PL | 24 | 0.300 | 0.613 | 81.4% | 99.2% |
| 3PL | 4PL | 24 | 0.301 | 0.614 | 82.3% | 99.3% |
| Mistakes and omissions | 3PL | 4 | 0.563 | 1.177 | 53.6% | 84.2% |
| Mistakes and omissions | 4PL | 4 | 0.563 | 1.192 | 53.7% | 83.7% |
| Mistakes and omissions | 3PL | 12 | 0.401 | 0.845 | 68.6% | 93.8% |
| Mistakes and omissions | 4PL | 12 | 0.395 | 0.828 | 69.9% | 93.7% |
| Mistakes and omissions | 3PL | 24 | 0.339 | 0.739 | 76.1% | 97.3% |
| Mistakes and omissions | 4PL | 24 | 0.338 | 0.706 | 77.0% | 97.0% |

The simulation drew skills from a standard normal distribution. Each item had discrimination between 0.65 and 2.2, difficulty between −2.4 and 2.4, and a guessing probability between 0.10 and 0.27. Learners could know an answer or guess correctly. In the second scenario, they also made a mistake on 5% of known answers and independently omitted 3% of items. Omissions counted as wrong. This gives every item a ceiling of 0.95 × 0.97 = 0.9215 and multiplies the guessing floor by 0.97. These rates are assumptions for the stress test. Edufy's actual rates are unknown.

### Where do estimates miss?

With mistakes and omissions, average bias after 12 questions was −0.027 for 3PL and −0.031 for 4PL. Both models pulled the extremes toward the middle.

| True skill range | Learners | Mean true skill | 3PL mean after 12 / 24 | 4PL mean after 12 / 24 | Within 0.5 after 12, 3PL / 4PL |
| --- | ---: | ---: | ---: | ---: | ---: |
| Below −1.5 | 98 | −1.967 | −1.338 / −1.569 | −1.355 / −1.578 | 38.8% / 41.8% |
| −1.5 to −0.5 | 386 | −0.929 | −0.759 / −0.833 | −0.753 / −0.836 | 75.1% / 75.6% |
| −0.5 to 0.5 | 578 | −0.004 | −0.050 / −0.030 | −0.052 / −0.037 | 74.7% / 76.6% |
| 0.5 to 1.5 | 370 | 0.892 | 0.665 / 0.730 | 0.647 / 0.722 | 66.8% / 67.8% |
| At least 1.5 | 104 | 1.929 | 1.375 / 1.492 | 1.373 / 1.531 | 44.2% / 45.2% |

### Does adaptive selection help? Do scores repeat?

Each learner also took a random 12-item form using the same potential answers. An independent adaptive retest drew fresh answers with skill held fixed. The retest allowed repeated items and assumed no learning or memory.

| Answer model | Fit | Adaptive RMSE | Random RMSE | Predicted RMSE | Mean absolute retest change | Changed by at least 1 |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| 3PL | 3PL | 0.443 | 0.574 | 0.463 | 0.442 | 8.1% |
| 3PL | 4PL | 0.452 | 0.576 | 0.467 | 0.453 | 7.6% |
| Mistakes and omissions | 3PL | 0.518 | 0.650 | 0.531 | 0.484 | 10.5% |
| Mistakes and omissions | 4PL | 0.516 | 0.647 | 0.522 | 0.484 | 10.5% |

Root mean squared error (RMSE) gives extra weight to large misses. Predicted RMSE is the square root of mean posterior variance on the adaptive form. Agreement with overall RMSE does not establish precision for individual learners or for the extremes.

## Does the reported uncertainty predict actual error?

After 12 answers, we ranked the 1,536 learners in each simulation by their reported ability variance. Each quarter contained 384 learners. In all four runs below, the most certain quarter had lower actual error than the least certain quarter. The middle quarters sometimes overlapped.

| Answer model | Fit | Observed RMSE, most certain quarter | Observed RMSE, least certain quarter | Mean variance drop on question 13, predicted / observed |
| --- | --- | ---: | ---: | ---: |
| 3PL | 3PL | 0.394 | 0.472 | 0.00997 / 0.01029 |
| 3PL | 4PL | 0.411 | 0.485 | 0.01031 / 0.00999 |
| Mistakes and omissions | 3PL | 0.470 | 0.540 | 0.01143 / 0.01176 |
| Mistakes and omissions | 4PL | 0.455 | 0.581 | 0.01153 / 0.01162 |

The last column uses all learners. We recorded the default selector's forecast before the thirteenth answer and compared it with the change in posterior variance after that answer. A reduction in variance can still accompany a less accurate individual score.

We also grouped learners separately by the predicted probability of answering question 13 correctly. Across all 16 groups, predicted and observed success rates differed by less than 4.5 percentage points. In the 4PL fit with mistakes and omissions, the lowest quarter had a predicted success rate of 35.8% and an observed rate of 37.8%. The highest quarter had rates of 76.6% and 77.6%.

For 578 of those 1,536 learners, only one of the two possible answers would reduce variance. The model predicted a 71.0% chance of improvement on average. Variance actually fell for 72.0% of this group. We check this group separately because both outcomes reduce variance for the remaining learners.

## Can the models compare scores when earlier answers determine the questions?

In the [routed exam simulation](test/validation/routing.mjs), everyone answered the same eight initial questions. Learners with five or more correct answers received twelve harder questions. Everyone else received twelve easier ones. Each harder question had a difficulty 0.9 units above its easier counterpart, with identical discrimination, guessing floor and ceiling.

We calibrated both models on the same 2,400 learners and scored another 1,600 from the saved coefficients. **The harder questions had a higher observed success rate** because stronger learners were more likely to see them. Ranking questions by success rate alone would reverse their difficulty.

| Follow-up questions | Training success rate | True mean difficulty | Fitted mean difficulty, 3PL / 4PL | New learner RMSE, 3PL / 4PL |
| --- | ---: | ---: | ---: | ---: |
| Easier | 49.4% | −0.450 | −0.285 / −0.358 | 0.404 / 0.403 |
| Harder | 59.8% | 0.450 | 0.423 / 0.373 | 0.407 / 0.404 |

Among learners with the same total out of 20, the harder group averaged **0.446 θ units higher** in true ability. The estimated differences were 0.430 for 3PL and 0.432 for 4PL. We calculated the difference in group means at each total, weighting it by the smaller group size at that total. Both fits understated the 0.9-unit difference in question difficulty.

The shared initial questions link the forms. This exercise does not establish comparability for disconnected banks or for routing based on information unavailable in the response records.

## Can 4PL recover a different ceiling for each item?

A separate [simulation](test/validation/ceilings.mjs) crossed five ceilings (0.80, 0.85, 0.90, 0.95, 0.99) with six difficulties from −1.5 to 1. Each of 5,000 learners answered a random 20 of the 30 questions. We compared the fitted 4PL coefficients and learner scores with the known generating values.

| Estimate | RMSE | Correlation with truth |
| --- | ---: | ---: |
| Discrimination a | 0.287 | 0.800 |
| Difficulty b | 0.131 | 0.990 |
| Guessing floor c | 0.043 | 0.789 |
| Success ceiling d | 0.051 | 0.755 |
| Ability θ | 0.510 | 0.866 |

We also compared each fitted probability curve to the true curve at θ values of −2, −1, 0, 1 and 2. RMSE across those 150 probabilities was **0.036 for 3PL and 0.019 for 4PL**. This comparison uses known θ to isolate item estimation error. Even with about 3,333 responses per item, individual ceiling estimates still had about five percentage points of root mean squared error.

## Do scores predict real answers?

The [Open InfoSecCAT dataset](https://www.cp.eng.chula.ac.th/~krerk/open-data/open-infoseccat/) contains 276 anonymized students' answers to a 50-question exam. The original mean was 40.75 correct. The [scored fixture and attribution](test/fixtures/infoseccat/README.md) are for offline tests only.

We split students into five folds. No answer from a student contributed to the coefficients or pass rates used to evaluate that student. In each replay, we withheld ten questions, chose twelve from the other forty, and predicted the ten withheld responses. Rotating the five question blocks produced one prediction per student and question, or 13,800 predictions per model. The same students appear across blocks.

| Method | Mean correlation with withheld score | Mean squared probability error |
| --- | ---: | ---: |
| Training cohort's pass rate per question | — | 0.125 |
| Raw total on 12 random questions | 0.556 | — |
| 3PL ability from 12 random questions | 0.547 | 0.116 |
| 4PL ability from 12 random questions | 0.556 | 0.116 |
| 3PL ability from 12 adaptive questions | 0.593 | 0.114 |
| 4PL ability from 12 adaptive questions | 0.591 | 0.114 |

For each withheld block, we correlated scores with the observed number correct. We used `probability` at each estimated θ for probability predictions. Lower squared error is better. Random-form metrics average 20 allocations of twelve questions per student. The top quarter by adaptive ability answered 88.9% of withheld questions correctly with either model. The bottom quarter answered 70.1% correctly with 3PL and 70.6% with 4PL.

The adaptive advantage was modest on this exam. This replay tests predictive value on one small, relatively easy, fixed exam. It cannot establish true individual ability, account for changes in behavior under live adaptive testing, or establish accuracy for Edufy.

## Reproduce

Run `npm ci` and `npm run validate:scores` in the repository. The same checks run under `npm test`. The [adaptive simulator](test/validation/simulation.mjs) fixes seeds 1649, 8321 and 27347. The routed exam uses seeds 8429 for calibration and 2911 for new learners. The ceiling study uses seed 7019 and the [exam replay](test/validation/replay.mjs) uses seed 8531 for random forms. The [test thresholds](test/validation.test.mjs) flag regressions on these examples. They apply only to these fixtures.
