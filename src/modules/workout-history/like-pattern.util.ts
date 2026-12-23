export function escapeLikeWildcards(value: string): string {
  return value
    .replaceAll('\\', '\\\\')
    .replaceAll('%', '\\%')
    .replaceAll('_', '\\_');
}

export function toContainsLikePattern(value: string): string {
  return `%${escapeLikeWildcards(value)}%`;
}
