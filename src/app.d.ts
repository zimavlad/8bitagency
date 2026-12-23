declare global {
	namespace App {
		interface Locals {
			/** Гравець (cookie pid): у кожного своя гра. */
			pid: string;
			/** Увійшов ключем на /owner: міняє баланс API, денного ліміту брифів нема. */
			owner: boolean;
		}
	}
}
export {};
