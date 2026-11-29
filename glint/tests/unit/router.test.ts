import { describe, expect, it } from 'vitest';
import { parseRoute, routeToHash } from '../../src/app/router';

describe('router', () => {
  it('parses routes', () => {
    expect(parseRoute('#/')).toEqual({ name: 'home' });
    expect(parseRoute('')).toEqual({ name: 'home' });
    expect(parseRoute('#/record')).toEqual({ name: 'record' });
    expect(parseRoute('#/edit/p_1')).toEqual({ name: 'edit', id: 'p_1' });
    expect(parseRoute('#/edit/')).toEqual({ name: 'home' });
    expect(parseRoute(routeToHash({ name: 'edit', id: 'a b/ü' }))).toEqual({ name: 'edit', id: 'a b/ü' });
  });

  it('never throws on a garbled link', () => {
    expect(parseRoute('#/edit/%E0%A4%A')).toEqual({ name: 'edit', id: '%E0%A4%A' });
  });
});
