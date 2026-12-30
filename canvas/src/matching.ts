// Whether what a person looks for is in some words.

/** Words as they are compared: without capitals, accents or the breaks between lines. */
export const folded = (words: string): string =>
  words
    .normalize('NFKD')
    .replace(/\p{Mn}/gu, '')
    .toLowerCase()
    .replace(/\s+/g, ' ');

/** Whether `text` has what was typed in it. Nothing typed is in nothing. */
export const hasWords = (text: string, typed: string): boolean => {
  const sought = folded(typed).trim();
  return sought !== '' && folded(text).includes(sought);
};
