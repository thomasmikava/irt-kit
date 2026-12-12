# irt-kit

Fit three- or four-parameter logistic item response models (3PL or 4PL) to binary answers. Each fit returns question coefficients, user abilities and convergence diagnostics. Save the coefficients to score later users on the same scale.

The package ships ESM, CommonJS and TypeScript declarations. It has no runtime dependencies.

## Install

```sh
npm install irt-kit
```

## Fit a cohort

```js
import { estimate3PL, estimate4PL, estimateAbilities, probability } from "irt-kit";

const responses = [
	{ userId: "ada", questionId: 1, score: 1 },
	{ userId: "ada", questionId: 2, score: 1 },
	{ userId: "ben", questionId: 1, score: 1 },
	{ userId: "ben", questionId: 2, score: 0 },
	{ userId: "cy", questionId: 1, score: 0 },
	{ userId: "cy", questionId: 2, score: 0 },
];

const fit = estimate3PL(responses);
const theta = fit.abilities.get("ada");
const chance = probability(theta, fit.items[0]);
```

CommonJS exposes the same functions.

```js
const {
	estimate3PL, estimate4PL, estimateAbility, estimateAbilities,
	selectNextItem, probability, zScores,
} = require("irt-kit");
```

This small example shows the API. Use many overlapping responses across a range of abilities for calibration. Use a separate fit for each skill. With little evidence, especially on questions everyone got right or wrong, the priors strongly influence estimates.

### Choose a model

| Fit | TypeScript result | Item fields |
| --- | --- | --- |
| `estimate3PL(responses, options)` | `Calibration<Item3PL>` | `{ id, a, b, c }` |
| `estimate4PL(responses, options)` | `Calibration<Item4PL>` | `{ id, a, b, c, d }` |

Start with 3PL when data are sparse. It allows guessing and assumes the probability of success approaches 1 as ability increases. Choose 4PL to estimate a separate upper limit for each question. For example, a ceiling of 0.95 allows even very strong learners to miss the item about 5% of the time. Estimating this limit takes evidence from learners well above the item's difficulty. Compare the models on held-out responses before choosing one for your bank.

```js
const four = estimate4PL(responses);
const first = four.items[0];
const ceiling = first.d;
const atDifficulty = probability(first.b, first); // (first.c + first.d) / 2
```

Both fits accept the same answers and options. Scoring, question selection and `probability` read `d` from each item, defaulting to 1. A bank can mix the two shapes if its items share an ability scale. When saving a 4PL bank, keep every item's `d`. The shared `probability` function replaces the earlier `probability3PL` export.

### Response rules

- For calibration and batch scoring, each row identifies one user and one question. IDs are nonempty strings or finite numbers. The number `1` and the string `"1"` identify different records.
- Supply `score` as 0 or 1, or use `isCorrect` as a boolean, 0 or 1. Fractional credit is rejected.
- Omit questions the user never saw. If an assigned, unanswered question counts as wrong, send an explicit 0.
- Resolve repeated attempts before fitting. Duplicate user/question pairs throw. Calibration requires at least one row.

### What the fit returns

| Field | Meaning |
| --- | --- |
| `items` | Fitted items for observed questions, with the fields shown above. Persist this array to reuse the calibration. |
| `abilities` | Map from user ID to posterior mean ability θ. Higher means more proficient. |
| `diagnostics` | `converged`, `iterations`, largest final coefficient change `maxChange`, final marginal `logLikelihood` and `constantItems` IDs. |

Review `diagnostics.converged` and `diagnostics.constantItems` before saving a calibration. A fit that hits the iteration limit still returns internally consistent scores. Convergence alone gives no guarantee of reliable estimates or a global optimum.

## Score one new learner

Pass the saved coefficients and only the answers you observed. `estimateAbility` returns one number, θ, on the same scale as the bank. No other users or calibration data are needed.

```js
import { estimateAbility } from "irt-kit";

const skill = estimateAbility({
	items: [
		{ id: "q1", a: 1.4, b: 0.3, c: 0.2 },
		{ id: "q2", a: 0.9, b: -0.4, c: 0.1 },
	],
	responses: [
		{ questionId: "q1", score: 1 },
		{ questionId: "q2", score: 0 },
	],
});
```

This example gives θ ≈ −0.092. Use `items: fit.items` to reuse a previous fit. Supply at least one answer. Omit `userId` throughout or supply the same ID on every row. All-correct and all-wrong answers still produce finite estimates.

## Score a batch

```js
const abilities = estimateAbilities({
	items: fit.items,
	responses: [
		{ userId: "dee", questionId: 1, isCorrect: true },
		{ userId: "eve", questionId: 2, isCorrect: false },
	],
});
```

With a fixed bank, each user's θ depends only on their answers and the corresponding coefficients. Missing or duplicate item parameters throw. Unused items are allowed. Save the bank version and integration settings with each result.

## Choose the next question

Pass one learner's answers and the full calibrated item bank, including the items already answered. Use an empty response array to start with the standard normal prior.

```js
import { selectNextItem } from "irt-kit";

const next = selectNextItem({
	items: [
		{ id: "q1", a: 1.4, b: 0.3, c: 0.2 },
		{ id: "q2", a: 0.9, b: -0.4, c: 0.1 },
		{ id: "q3", a: 2.3, b: 0, c: 0.1 },
	],
	responses: [{ questionId: "q1", score: 1 }],
});
next?.questionId; // "q3"
```

After each response, append the answer and call again. Answered IDs are excluded. The result is `null` when no candidates remain.

Uncertainty is the posterior variance of ability given the answers so far. The selector considers both possible outcomes for each remaining item, integrating over the full ability distribution. Choose a `criterion` depending on the goal.

- `"expectedReduction"` (default) chooses the largest expected drop in variance. This is [minimum expected posterior variance](https://journal.r-project.org/articles/RJ-2021-091/), also called MEPV.
- `"probabilityOfReduction"` chooses the highest probability that variance decreases at all. A very small improvement counts. Expected reduction breaks ties.

Exact ties use input order. The result contains `questionId`, `probabilityCorrect`, `currentVariance`, `expectedVariance`, `varianceReduction` and `probabilityOfReduction`. An individual answer can increase uncertainty. For the example above, the expected variance falls from about 0.91 to 0.62.

Use coefficients calibrated on the same ability scale. If a verified conversion from a legacy scale is s = μ + σθ with σ > 0, convert difficulty to (b − μ) / σ and discrimination to σa. Keep c and d unchanged. The endpoints of a legacy score range alone do not determine μ and σ.

## Optional z-scores

Only `zScores` standardizes values. Choose the comparison group by passing the desired set of abilities, or any other numeric scores.

```js
import { zScores } from "irt-kit";

const standardized = zScores(fit.abilities);
const adaZ = standardized.get("ada");
zScores([10, 20]); // [-1, 1]
```

For each value x, the result is (x − mean) / population standard deviation. A result of +1 means one standard deviation above the group mean. Arrays keep their order and maps keep their keys. Constant groups, including a single user, receive zeros.

The input defines the comparison group. For a fixed item bank, scoring users in separate batches gives the same abilities as scoring them together. Standardize the combined abilities once if you want the entire group as the reference.

## Model and options

`probability(theta, { a, b, c, d })` computes `c + (d - c) / (1 + exp(-a * (theta - b)))`.

- `a > 0` controls discrimination. Larger values give steeper curves.
- `b` is difficulty on the θ scale. At θ = b the success probability is (c + d) / 2.
- `0 ≤ c < d` is the lower asymptote, often called pseudo-guessing.
- `c < d ≤ 1` is the upper asymptote. The limiting error probability is `1 - d`.

Both functions fit one latent trait with a standard normal ability distribution. They use marginal maximum a posteriori estimation with generalized EM and backtracked Fisher scoring. The reported log likelihood excludes item priors.

Both fits use Gamma(shape 5, rate 4) for a, Normal(mean 0, SD 2) for b and Beta(3, 9) for c. The 4PL fit adds a Beta(20, 2) prior on d, initializes it at the prior mode of 0.95, and enforces `0 < c < d < 1` at every update. With little evidence the priors pull c toward 0.2 and d toward 0.95. The 3PL fit fixes d at 1 and omits it from the result.

All scoring paths compute the expected a posteriori (EAP) ability on an equally spaced grid over [−6, 6]. The default starts at 81 points. As answers accumulate or item curves get steeper, the library can increase the resolution up to 4097 points. These limits still apply to extreme inputs.

Calibration uses a shared grid for each EM update. The final pass scores each learner with the returned coefficients and the same resolution they would receive alone. Selection can use a finer grid for a steep candidate without changing the reported current variance. Set `quadraturePoints` explicitly to reproduce a particular fixed grid. A coarse grid can distort both ability and uncertainty.

| Option | Default | Meaning |
| --- | --- | --- |
| `maxIterations` | 200 | Positive integer limit on EM updates. |
| `tolerance` | 0.0001 | Stop when the maximum absolute change in any coefficient falls below this value. |
| `quadraturePoints` | Automatic | Optional fixed integer from 11 to 4097. Also accepted by `estimateAbility`, `estimateAbilities` and `selectNextItem`. |

For background, see [item parameter recovery and sensitivity to priors](https://pmc.ncbi.nlm.nih.gov/articles/PMC11268390/), [4PL parameter recovery](https://doi.org/10.1080/15366367.2021.1934805) and [EAP scoring in mirt](https://philchalmers.github.io/mirt/docs/reference/fscores.html).

## Local development

Use Node.js 20+ and npm. From this repository run

```sh
npm ci
npm test
npm run validate:scores
npm pack
```

Run `npm run validate:scores` from the source checkout to compare both models on estimated coefficients, individual errors, repeat attempts and predictions for unseen answers on a real exam. See the [validation report](https://github.com/thomasmikava/irt-kit/blob/main/VALIDATION.md) for the results and limitations.

`npm test` builds both formats, checks the TypeScript declarations and runs the Node test runner. Tests cover simulated parameter recovery, predictions for withheld answers, independent posterior integration, adaptive selection and numerical extremes. `npm pack` builds a local tarball. Install it in a consumer with `npm install /path/to/irt-kit-0.1.0.tgz`.

## License

[MIT](https://github.com/thomasmikava/irt-kit/blob/main/LICENSE). The Open InfoSecCAT test data have their [own MIT copyright notice](https://github.com/thomasmikava/irt-kit/blob/main/test/fixtures/infoseccat/LICENSE) and stay outside the npm package.
