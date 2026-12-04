// How the fixed values of the students module are written for people (STU-BR-01, 29, 49, 56). Used by
// the screens, the API's messages and the exported list. The values are in constants/students.js.

export const GRADE_LABELS = Object.freeze({
  nursery: 'Nursery',
  kg1: 'KG1',
  kg2: 'KG2',
  ...Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`grade_${i + 1}`, `Grade ${i + 1}`])),
});

export const GENDER_LABELS = Object.freeze({ male: 'Male', female: 'Female', other: 'Other' });

export const RELATIONSHIP_LABELS = Object.freeze({
  mother: 'Mother',
  father: 'Father',
  guardian: 'Guardian',
  grandmother: 'Grandmother',
  grandfather: 'Grandfather',
});

export const MOTHER_TONGUE_LABELS = Object.freeze({
  assamese: 'Assamese',
  bengali: 'Bengali',
  bodo: 'Bodo',
  dogri: 'Dogri',
  gujarati: 'Gujarati',
  hindi: 'Hindi',
  kannada: 'Kannada',
  kashmiri: 'Kashmiri',
  konkani: 'Konkani',
  maithili: 'Maithili',
  malayalam: 'Malayalam',
  manipuri: 'Manipuri',
  marathi: 'Marathi',
  nepali: 'Nepali',
  odia: 'Odia',
  punjabi: 'Punjabi',
  sanskrit: 'Sanskrit',
  santali: 'Santali',
  sindhi: 'Sindhi',
  tamil: 'Tamil',
  telugu: 'Telugu',
  urdu: 'Urdu',
  english: 'English',
  other: 'Other',
});

export const RELIGION_LABELS = Object.freeze({
  hindu: 'Hindu',
  muslim: 'Muslim',
  christian: 'Christian',
  sikh: 'Sikh',
  buddhist: 'Buddhist',
  jain: 'Jain',
  other: 'Other',
});

export const DOCUMENT_LABELS = Object.freeze({
  birth_certificate: 'Birth certificate',
  transfer_certificate: 'Transfer certificate',
  photo: 'Passport-size photo',
  report_card: 'Report card',
  medical_fitness_certificate: 'Medical fitness certificate',
});

/** ('grade_7', 'B') -> 'Grade 7 B' */
export const className = (gradeLevel, sectionName) => `${GRADE_LABELS[gradeLevel]} ${sectionName}`;

/** Stored with a hyphen, shown with a minus sign: 'A-' -> 'A−' */
export const bloodGroupLabel = (bloodGroup) => bloodGroup.replace('-', '−');

/** ('report_card', 2025) -> 'Report card 2025–2026' */
export const documentLabel = (documentType, reportCardYear) =>
  reportCardYear
    ? `${DOCUMENT_LABELS[documentType]} ${reportCardYear}–${reportCardYear + 1}`
    : DOCUMENT_LABELS[documentType];

/** '+919986022417' -> '+91 99860 22417' */
export const formatMobile = (mobile) => mobile.replace(/^(\+91)(\d{5})(\d{5})$/, '$1 $2 $3');
