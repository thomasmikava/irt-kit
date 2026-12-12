// A small independent reference calculation in probability space. Integrate
// on a much finer, wider grid than the production log-space implementation.
export function integrate(answers, bank) {
	let likelihood = 0;
	let moment = 0;
	let secondMoment = 0;
	const rows = answers.map(({ questionId, score }) => ({ ...bank.get(questionId), score }));
	for (let i = -1000; i <= 1000; i++) {
		const theta = i / 100;
		let mass = Math.exp(-(theta ** 2) / 2) / (100 * Math.sqrt(2 * Math.PI));
		for (const { a, b, c, d = 1, score } of rows) {
			const wrong = 1 - d + (d - c) / (1 + Math.exp(a * (theta - b)));
			mass *= score ? 1 - wrong : wrong;
		}
		likelihood += mass;
		moment += theta * mass;
		secondMoment += theta * theta * mass;
	}
	const ability = moment / likelihood;
	return { likelihood, ability, variance: secondMoment / likelihood - ability ** 2 };
}
