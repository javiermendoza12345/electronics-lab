import { describe, expect, it } from 'vitest';
import { formNavigation, isHtml, parseRefresh } from './web-page';

describe('páginas de las placas', () => {
  it('entiende la recarga automática', () => {
    expect(parseRefresh('5')).toEqual({ seconds: 5, url: '' });
    expect(parseRefresh("2; URL='/estado?a=1;b'")).toEqual({ seconds: 2, url: '/estado?a=1;b' });
    expect(parseRefresh('nunca')).toBeNull();
  });

  it('un formulario va en la dirección o en el cuerpo', () => {
    const fields = new URLSearchParams([['led', 'on'], ['texto', 'a b']]);
    expect(formNavigation('/led?viejo=1', 'get', fields)).toEqual({ url: '/led?led=on&texto=a+b', method: 'GET' });
    expect(formNavigation('/led', 'POST', fields)).toEqual({ url: '/led', method: 'POST', body: 'led=on&texto=a+b' });
  });

  it('distingue una página de otros datos', () => {
    expect(isHtml('text/html; charset=utf-8', '')).toBe(true);
    expect(isHtml('application/json', '<')).toBe(false);
    expect(isHtml('', ' <h1>')).toBe(true);
  });
});
