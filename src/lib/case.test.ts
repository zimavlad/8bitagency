import { describe, expect, it } from 'vitest';
import { cardOf, caseOf } from './case';
import type { RunState } from './types';

const el = (id: string, text: string, details: string[] = []) => ({ id, text, details, reworks: 0 });
const elements = { positioning: el('positioning', 'Для тих, хто поспішає'), idea: el('idea', 'Банка за красиві слова', ['Стоїть біля каси']), name: el('name', 'По гривні'), slogan: el('slogan', 'Кажемо просто') } as unknown as RunState['elements'];

describe('кейс у портфоліо', () => {
	it('права колонка борду має ті самі рядки, що й ліва: разом із «як ідея живе»', () => {
		const first = cardOf(elements);
		const final = caseOf({ elements } as RunState);
		for (const k of ['positioning', 'idea', 'how', 'name', 'slogan'] as const) expect(final[k]).toBe(first[k]);
	});
});
