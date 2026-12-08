import { beforeEach, describe, expect, it } from 'vitest';
import {
  getFunction, listFunctions, optionsFor, registerFunction, resetRegistry, unregisterFunction,
} from '../src/functions/registry';
import { BUILTIN_FUNCTIONS, registerBuiltins } from '../src/functions';
import type { DeckFunction } from '../src/functions/types';

function fakeFn(id: string, extra: Partial<DeckFunction<any>> = {}): DeckFunction<any> {
  return {
    id,
    name: 'Teste',
    icon: 'dot',
    description: 'Função de teste',
    defaultOptions: { a: 1, list: [] as string[] },
    fields: [],
    validate: () => null,
    run: async () => {},
    ...extra,
  };
}

describe('registro de funções', () => {
  beforeEach(() => resetRegistry());

  it('registra as 6 funções iniciais na ordem', () => {
    registerBuiltins();
    expect(listFunctions().map((f) => f.id)).toEqual(['audio', 'playlist', 'openUrl', 'openPath', 'sendKeys', 'stopAll']);
    expect(listFunctions()).toHaveLength(BUILTIN_FUNCTIONS.length);
  });

  it('registerBuiltins pode ser chamado duas vezes sem erro', () => {
    registerBuiltins();
    expect(() => registerBuiltins()).not.toThrow();
    expect(listFunctions()).toHaveLength(6);
  });

  it('cada função inicial tem nome, ícone, campos e opções padrão válidos', () => {
    for (const fn of BUILTIN_FUNCTIONS) {
      expect(fn.name.length).toBeGreaterThan(0);
      expect(fn.icon.length).toBeGreaterThan(0);
      expect(Array.isArray(fn.fields)).toBe(true);
      for (const field of fn.fields) expect(field.key in fn.defaultOptions).toBe(true);
    }
  });

  it('uma função nova entra sem mexer no deck', () => {
    registerBuiltins();
    registerFunction(fakeFn('minhaFuncao'));
    expect(getFunction('minhaFuncao')?.name).toBe('Teste');
    expect(listFunctions().at(-1)?.id).toBe('minhaFuncao');
    expect(unregisterFunction('minhaFuncao')).toBe(true);
    expect(getFunction('minhaFuncao')).toBeUndefined();
  });

  it('recusa id duplicado', () => {
    registerFunction(fakeFn('x'));
    expect(() => registerFunction(fakeFn('x'))).toThrow(/já existe/i);
  });

  it('recusa o id reservado "none" e ids mal formados', () => {
    expect(() => registerFunction(fakeFn('none'))).toThrow(/reservado/);
    expect(() => registerFunction(fakeFn(''))).toThrow();
    expect(() => registerFunction(fakeFn('1abc'))).toThrow();
    expect(() => registerFunction(fakeFn('com espaço'))).toThrow();
  });

  it('recusa módulos incompletos', () => {
    expect(() => registerFunction(fakeFn('a', { name: '' }))).toThrow(/nome/);
    expect(() => registerFunction(fakeFn('b', { icon: '' }))).toThrow(/ícone/);
    expect(() => registerFunction(fakeFn('c', { run: undefined as any }))).toThrow(/run/);
    expect(() => registerFunction(fakeFn('d', { validate: undefined as any }))).toThrow(/validate/);
    expect(() => registerFunction(fakeFn('e', { fields: undefined as any }))).toThrow(/campos/);
  });

  it('getFunction devolve undefined para ids desconhecidos', () => {
    expect(getFunction('naoExiste')).toBeUndefined();
  });

  it('optionsFor junta padrões e opções salvas sem alterar os padrões', () => {
    const fn = fakeFn('o');
    const opts = optionsFor(fn, { fn: 'o', options: { b: 2 } }) as any;
    expect(opts).toEqual({ a: 1, list: [], b: 2 });
    opts.list.push('x');
    expect(fn.defaultOptions.list).toEqual([]);
  });
});
