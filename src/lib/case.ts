import type { CaseData, CoreCard, RunState } from './types';

/** Кейс-борд з підсумку брифу. */
export function caseOf(r: RunState): CaseData {
	const e = r.elements;
	return {
		positioning: e.positioning?.text ?? '',
		idea: e.idea?.text,
		how: e.idea?.details[0],
		name: e.name?.text ?? '—',
		slogan: e.slogan?.text ?? '',
		logo: e.logo?.logo,
		instagram: e.instagram ? { text: e.instagram.text, image: e.instagram.image } : undefined,
		youtube: e.youtube ? { text: e.youtube.text, image: e.youtube.image, scenes: e.youtube.details } : undefined,
		threads: e.threads ? [e.threads.text, ...e.threads.details] : undefined
	};
}

/** Знімок платформи просто зараз: «Принесли», а також «до» і «після» чергових правок. */
export function cardOf(elements: RunState['elements']): CoreCard {
	const e = elements;
	return {
		positioning: e.positioning?.text ?? '',
		idea: e.idea?.text ?? '',
		how: e.idea?.details[0] ?? '',
		name: e.name?.text ?? '',
		slogan: e.slogan?.text ?? '',
		...(e.logo?.logo ? { logo: structuredClone(e.logo.logo) } : {}),
		...(e.logo?.text ? { logoText: e.logo.text } : {})
	};
}
