import { EVENT_CHANCE, EVENT_FROM_DAY, type OfficeEvent } from '$lib/types';
import { chance } from './chance';

/** Подія за бриф: котра і на якому кроці роботи. */
export interface EventPlan {
	kind: OfficeEvent;
	at: number;
}

/**
 * Тривога чи відключення світла: рідко, не раніше третього дня, щонайбільше одна за бриф.
 * Вирішуємо на старті, а не кидаємо кубик дорогою: після перезапуску сервера бриф має повторитись точно.
 */
export function planFor(id: string, day: number, calm = false): EventPlan | null {
	if (calm || day < EVENT_FROM_DAY) return null;
	const r = chance(`${id}:event`);
	const kind = r < EVENT_CHANCE.alert ? 'alert' : r < EVENT_CHANCE.alert + EVENT_CHANCE.blackout ? 'blackout' : null;
	return kind && { kind, at: 2 + Math.floor(chance(`${id}:eventAt`) * 6) };
}
