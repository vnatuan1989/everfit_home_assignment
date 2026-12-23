import {
  escapeLikeWildcards,
  toContainsLikePattern,
} from './like-pattern.util';

describe('like-pattern.util', () => {
  it('escapes backslash, percent, and underscore wildcards', () => {
    expect(escapeLikeWildcards('100%')).toBe('100\\%');
    expect(escapeLikeWildcards('press_a')).toBe('press\\_a');
    expect(escapeLikeWildcards('path\\name')).toBe('path\\\\name');
    expect(escapeLikeWildcards('100%_\\')).toBe('100\\%\\_\\\\');
  });

  it('wraps the escaped value for a contains ILIKE pattern', () => {
    expect(toContainsLikePattern('bench')).toBe('%bench%');
    expect(toContainsLikePattern('100%')).toBe('%100\\%%');
  });
});
