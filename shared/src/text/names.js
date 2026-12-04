// The names of people (STU-BR-05, STU-BR-91). One place for the forms, the API, the CSV import and the
// seeders. The CHECKs `chk_<table>_full_name` in the database refuse what these two functions would
// change or refuse (compared character by character in STU-TC-098).

// \s has the Unicode spaces, tab, line breaks and U+FEFF. Added: next line, zero-width space and word
// joiner, which people paste from Word, Excel and web pages without seeing them.
const SPACES = /[\s\u0085\u200B\u2060]+/gu;

// Control characters, and the marks that turn the reading direction of the text after them. The
// zero-width joiner and non-joiner (U+200D, U+200C) are allowed: Indian scripts need them.
const REFUSED = /[\p{Cc}\u202A-\u202E\u2066-\u2069]/u;

const VISIBLE = /[^\p{Cc}\p{Cf}\p{Z}\p{Default_Ignorable_Code_Point}]/u;

/** Every run of white space becomes one normal space, and none is left at the ends. */
export const cleanName = (name) => name.replace(SPACES, ' ').trim();

/** Whether a cleaned name may be stored: something can be seen, and nothing in it is refused. */
export const isAcceptableName = (name) => VISIBLE.test(name) && !REFUSED.test(name);
