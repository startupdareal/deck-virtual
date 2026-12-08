// Registro central de funções (RF-39/RF-40).
import type { KeyConfig } from '../shared/types';
import type { DeckFunction } from './types';

export const NONE_ID = 'none';

const registry = new Map<string, DeckFunction<any>>();

export function registerFunction<O extends object>(fn: DeckFunction<O>): void {
  if (!fn || typeof fn.id !== 'string' || !/^[A-Za-z][\w-]*$/.test(fn.id)) {
    throw new Error('Função inválida: o id está ausente ou mal formado.');
  }
  if (fn.id === NONE_ID) throw new Error(`O id "${NONE_ID}" é reservado para teclas vazias.`);
  if (registry.has(fn.id)) throw new Error(`Já existe uma função registrada com o id "${fn.id}".`);
  if (typeof fn.name !== 'string' || !fn.name) throw new Error(`A função "${fn.id}" precisa de um nome.`);
  if (typeof fn.icon !== 'string' || !fn.icon) throw new Error(`A função "${fn.id}" precisa de um ícone.`);
  if (typeof fn.validate !== 'function') throw new Error(`A função "${fn.id}" precisa de validate().`);
  if (typeof fn.run !== 'function') throw new Error(`A função "${fn.id}" precisa de run().`);
  if (typeof fn.defaultOptions !== 'object' || fn.defaultOptions === null) {
    throw new Error(`A função "${fn.id}" precisa de defaultOptions.`);
  }
  if (!Array.isArray(fn.fields)) throw new Error(`A função "${fn.id}" precisa de uma lista de campos.`);
  registry.set(fn.id, fn);
}

export function getFunction(id: string): DeckFunction<any> | undefined {
  return registry.get(id);
}

/** Funções na ordem em que foram registradas. */
export function listFunctions(): DeckFunction<any>[] {
  return [...registry.values()];
}

export function unregisterFunction(id: string): boolean {
  return registry.delete(id);
}

/** Só para testes. */
export function resetRegistry(): void {
  registry.clear();
}

/** Opções completas da tecla: padrões da função + o que foi salvo. */
export function optionsFor<O extends object>(fn: DeckFunction<O>, key: KeyConfig): O {
  const defaults = JSON.parse(JSON.stringify(fn.defaultOptions)) as O;
  return { ...defaults, ...((key.options ?? {}) as Partial<O>) };
}
