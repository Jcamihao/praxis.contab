import { CacheClassificacao } from './cache';

describe('CacheClassificacao', () => {
  it('guarda e devolve; expirado volta undefined', () => {
    let agora = 0;
    const c = new CacheClassificacao(1000, () => agora);
    c.gravar('a', 'v1', false);
    expect(c.ler('a', 'v1')).toBe(false);
    agora = 1000;
    expect(c.ler('a', 'v1')).toBeUndefined();
  });

  it('versão diferente zera o cache', () => {
    const c = new CacheClassificacao(1000, () => 0);
    c.gravar('a', 'v1', true);
    expect(c.ler('a', 'v2')).toBeUndefined();
    expect(c.ler('a', 'v1')).toBeUndefined();
  });

  it('respeita o teto de entradas descartando a mais antiga', () => {
    const c = new CacheClassificacao(1000, () => 0, 3);
    for (const k of ['a', 'b', 'c', 'd']) c.gravar(k, 'v1', true);
    expect(c.ler('a', 'v1')).toBeUndefined();
    expect(c.ler('b', 'v1')).toBe(true);
    expect(c.ler('d', 'v1')).toBe(true);
  });

  it('regravar a mesma chave não descarta outra', () => {
    const c = new CacheClassificacao(1000, () => 0, 2);
    c.gravar('a', 'v1', true);
    c.gravar('b', 'v1', true);
    c.gravar('b', 'v1', false);
    expect(c.ler('a', 'v1')).toBe(true);
    expect(c.ler('b', 'v1')).toBe(false);
  });
});
