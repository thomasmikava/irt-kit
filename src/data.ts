import type { Answer, Id, ResponseRecord } from "./types.js";

export interface Question {
	id: Id;
	total: number;
	correct: number;
}

export interface User {
	id: Id;
	indices: number[];
	scores: number[];
}

export interface Dataset {
	questions: Question[];
	users: User[];
}

export function validateId(id: Id): void {
	if (typeof id === "string" ? !id.trim() : !Number.isFinite(id)) {
		throw new TypeError("Expected a nonempty string or finite number for each ID");
	}
}

export function compareIds(left: Id, right: Id): number {
	if (typeof left !== typeof right) return typeof left === "number" ? -1 : 1;
	return left < right ? -1 : left > right ? 1 : 0;
}

function readScore(record: Answer): number {
	if ("score" in record && "isCorrect" in record) {
		throw new TypeError("Supply only one of score or isCorrect");
	}
	if (typeof record.isCorrect === "boolean") return Number(record.isCorrect);
	const value = "score" in record ? record.score : record.isCorrect;
	if (value === 0 || value === 1) return value;
	throw new TypeError("3PL requires score 0 or 1, or isCorrect as a boolean, 0 or 1");
}

export function addAnswer(answers: Map<Id, number>, record: Answer): void {
	const { questionId, userId } = record;
	validateId(questionId);
	if (answers.has(questionId)) {
		const who = userId === undefined ? "" : `user ${userId}, `;
		throw new RangeError(`Duplicate response for ${who}question ${questionId}`);
	}
	answers.set(questionId, readScore(record));
}

/** Canonical ordering makes accumulation independent of row order. */
export function indexResponses(records: readonly ResponseRecord[]): Dataset {
	const byUser = new Map<Id, Map<Id, number>>();
	const ids = new Set<Id>();
	for (const record of records) {
		const { userId, questionId } = record;
		validateId(userId);
		let answers = byUser.get(userId);
		if (!answers) {
			answers = new Map();
			byUser.set(userId, answers);
		}
		addAnswer(answers, record);
		ids.add(questionId);
	}

	const questions = [...ids].sort(compareIds).map((id) => ({ id, total: 0, correct: 0 }));
	const index = new Map(questions.map(({ id }, i) => [id, i]));
	const users = [...byUser.keys()].sort(compareIds).map((id) => {
		const answers = byUser.get(id)!;
		const indices: number[] = [];
		const scores: number[] = [];
		for (const key of [...answers.keys()].sort(compareIds)) {
			const i = index.get(key)!;
			const score = answers.get(key)!;
			indices.push(i);
			scores.push(score);
			questions[i].total++;
			questions[i].correct += score;
		}
		return { id, indices, scores };
	});

	return { questions, users };
}
