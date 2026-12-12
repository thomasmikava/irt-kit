import * as esm from "irt-kit";
import cjs = require("irt-kit");

const rows: esm.ResponseRecord[] = [{ userId: "u", questionId: 1, score: 1 }];
const answers: cjs.Answer[] = [{ questionId: 1, isCorrect: true }];
const bank: esm.ItemParameters[] = [{ id: 1, a: 1.5, b: 0, c: 0.2 }];

const esmFit = esm.estimate3PL(rows);
const cjsFit = cjs.estimate3PL(rows);
const theta: number = esm.estimateAbility({ items: cjsFit.items, responses: answers });
const other: number = cjs.estimateAbility({ items: esmFit.items, responses: rows });
const batch: Map<esm.Id, number> = esm.estimateAbilities({ items: bank, responses: rows });
const z: Map<esm.Id, number> = cjs.zScores(batch);
const values: number[] = esm.zScores([theta, other]);

// @ts-expect-error Standardization must be requested separately.
esmFit.zScores;
// @ts-expect-error The CommonJS declarations must expose the same fit.
cjsFit.zScores;
// @ts-expect-error Batch scoring requires user IDs.
esm.estimateAbilities({ items: bank, responses: answers });
// @ts-expect-error Fractional credit is unsupported.
cjs.estimateAbility({ items: bank, responses: [{ questionId: 1, score: 0.5 }] });

const next: esm.ItemSelection | null = cjs.selectNextItem({ items: bank, responses: [] });
const selected: cjs.ItemSelection | null = esm.selectNextItem({
	items: bank,
	responses: answers,
	criterion: "probabilityOfReduction",
});
// @ts-expect-error An exhausted bank has no next question.
next.questionId;
// @ts-expect-error Only the documented criteria are allowed.
cjs.selectNextItem({ items: bank, responses: [], criterion: "unknown" });
