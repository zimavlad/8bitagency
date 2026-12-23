/**
 * Вміст вікна має бути видно весь: поки він не влазить, зменшуємо множник --k (кегль і картинки).
 * Лише на ноуті й більше; на телефоні текст лишається читабельним, а вікно прокручується.
 */
const MIN = 0.7;

export function fit(node: HTMLElement) {
	const box = node.closest<HTMLElement>('.body') ?? node.parentElement!;
	let raf = 0;
	const measure = () => {
		// З переходами (а в reduced-motion вони є на всьому, по 0,01 мс) висота після зміни кегля ще стара.
		node.classList.add('fitting');
		node.style.setProperty('--k', '1');
		if (innerWidth >= 860)
			for (let k = 1; box.scrollHeight > box.clientHeight + 1 && k > MIN; ) {
				k = Math.round((k - 0.04) * 100) / 100;
				node.style.setProperty('--k', String(k));
			}
		void node.offsetHeight;
		node.classList.remove('fitting');
	};
	const later = () => {
		cancelAnimationFrame(raf);
		raf = requestAnimationFrame(measure);
	};
	measure();
	// картинки й шрифти приходять пізніше й міняють висоту
	node.addEventListener('load', later, true);
	addEventListener('resize', later);
	document.fonts?.ready.then(later);
	return {
		update: later,
		destroy() {
			cancelAnimationFrame(raf);
			node.removeEventListener('load', later, true);
			removeEventListener('resize', later);
		}
	};
}
