# irt-kit

Fit a three-parameter logistic (3PL) model to binary answers. One call returns question coefficients, each user's estimated ability and population z-scores. Save the coefficients to score later users on the same scale.

The package ships ESM, CommonJS and TypeScript declarations. It has no runtime dependencies.

## Fit a cohort

```js
import { estimate3PL, estimateAbilities, probability3PL, zScores } from "irt-kit";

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
const z = fit.zScores.get("ada");
const probability = probability3PL(theta, fit.items[0]);
```

CommonJS exposes the same functions.

```js
const { estimate3PL, estimateAbilities, probability3PL, zScores } = require("irt-kit");
```

This small example shows the API. Use many overlapping responses across a range of abilities for calibration. Use a separate fit for each skill. With little evidence, especially on questions everyone got right or wrong, the priors strongly influence estimates.

### Response rules

- Each row identifies one user and one question. IDs are nonempty strings or finite numbers. The number `1` and the string `"1"` identify different records.
- Supply `score` as 0 or 1, or use `isCorrect` as a boolean, 0 or 1. Fractional credit is rejected.
- Omit questions the user never saw. If an assigned, unanswered question counts as wrong, send an explicit 0.
- Resolve repeated attempts before fitting. Duplicate user/question pairs throw. Calibration requires at least one row.

### What the fit returns

| Field | Meaning |
| --- | --- |
| `items` | Array of `{ id, a, b, c }` for observed questions. Persist this array to reuse the calibration. |
| `abilities` | Map from user ID to posterior mean ability θ. Higher means more proficient. |
| `zScores` | Map from user ID to standardized ability relative to these users. |
| `diagnostics` | `converged`, `iterations`, largest final coefficient change `maxChange`, final marginal `logLikelihood` and `constantItems` IDs. |

Review `diagnostics.converged` and `diagnostics.constantItems` before saving a calibration. A fit that hits the iteration limit still returns internally consistent scores. Convergence alone gives no guarantee of reliable estimates or a global optimum.

## Score later users

```js
const abilities = estimateAbilities({
	items: fit.items,
	responses: [
		{ userId: "dee", questionId: 1, isCorrect: true },
		{ userId: "eve", questionId: 2, isCorrect: false },
	],
});
const cohortZ = zScores(abilities);
```

With a fixed bank, each user's θ depends only on their answers and the corresponding coefficients. Missing or duplicate item parameters throw. Unused items are allowed. Save the bank version and integration settings with each result.

`zScores` accepts a number array or a map of numeric values and preserves order and keys. It divides by the population standard deviation (denominator N). Constant cohorts, including a single user, receive zeros. Changing the comparison cohort changes z-scores. To compare across batches, use the same reference population.

```js
zScores([10, 20]); // [-1, 1]
```

## Model and options

`probability3PL(theta, { a, b, c })` computes `c + (1 - c) / (1 + exp(-a * (theta - b)))`.

- `a > 0` controls discrimination. Larger values give steeper curves.
- `b` is difficulty on the θ scale. At θ = b the success probability is (1 + c) / 2.
- `0 ≤ c < 1` is the lower asymptote, often called pseudo-guessing.

`estimate3PL(responses, options)` fits one latent trait with a standard normal ability distribution. It uses marginal maximum a posteriori estimation with generalized EM and backtracked Fisher scoring. Independent item priors are Gamma(shape 5, rate 4) for a, Normal(mean 0, SD 2) for b and Beta(3, 9) for c. These choices regularize sparse observations and pull weakly supported guessing estimates toward 0.2. The reported log likelihood excludes the priors.

Both scoring paths use expected a posteriori (EAP) integration on an equally spaced grid over [−6, 6]. The final pass uses the returned item coefficients. Use more points for narrow posteriors, such as those from long tests or steep item curves.

| Option | Default | Meaning |
| --- | --- | --- |
| `maxIterations` | 200 | Positive integer limit on EM updates. |
| `tolerance` | 0.0001 | Stop when the maximum absolute change in any coefficient falls below this value. |
| `quadraturePoints` | 81 | Integer from 11 to 4097. Also accepted in the `estimateAbilities` input. |

For background, see [item parameter recovery and sensitivity to priors](https://pmc.ncbi.nlm.nih.gov/articles/PMC11268390/) and [EAP scoring in mirt](https://philchalmers.github.io/mirt/docs/reference/fscores.html).

## Local development

Use Node.js 20+ and npm. From this repository run

```sh
npm ci
npm test
npm pack
```

`npm test` builds both formats and runs the Node test runner. Tests cover simulated parameter recovery, independently integrated reference scores, numerical extremes and regressions. `npm pack` builds a local tarball. Install it in a consumer with `npm install /path/to/irt-kit-0.1.0.tgz`.
