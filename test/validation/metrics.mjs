export function mean(values) {
	return values.reduce((sum, x) => sum + x, 0) / values.length;
}

export function correlation(xs, ys) {
	const xMean = mean(xs);
	const yMean = mean(ys);
	const covariance = mean(xs.map((x, i) => (x - xMean) * (ys[i] - yMean)));
	const varianceX = mean(xs.map((x) => (x - xMean) ** 2));
	const varianceY = mean(ys.map((y) => (y - yMean) ** 2));
	return covariance / Math.sqrt(varianceX * varianceY);
}
