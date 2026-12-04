// Nationalities (STU-BR-56: all countries, Indian first). [ISO 3166 code, label]: the code is stored in
// students.nationality, the label is shown. The 193 members and 2 observers of the United Nations, and
// Kosovo (XK, the code in common use) and Taiwan. More can be added without a migration.
const NATIONALITIES_BY_NAME = `
AF Afghan|AL Albanian|DZ Algerian|US American|AD Andorran|AO Angolan|AG Antiguan and Barbudan
AR Argentine|AM Armenian|AU Australian|AT Austrian|AZ Azerbaijani|BS Bahamian|BH Bahraini
BD Bangladeshi|BB Barbadian|LS Basotho|BY Belarusian|BE Belgian|BZ Belizean|BJ Beninese|BT Bhutanese
BO Bolivian|BA Bosnian and Herzegovinian|BR Brazilian|GB British|BN Bruneian|BG Bulgarian
BF Burkinabe|MM Burmese|BI Burundian|KH Cambodian|CM Cameroonian|CA Canadian|CV Cape Verdean
CF Central African|TD Chadian|CL Chilean|CN Chinese|CO Colombian|KM Comorian|CG Congolese (Congo)
CD Congolese (DR Congo)|CR Costa Rican|HR Croatian|CU Cuban|CY Cypriot|CZ Czech|DK Danish
DJ Djiboutian|DO Dominican (Dominican Republic)|DM Dominican (Dominica)|NL Dutch|EC Ecuadorian
EG Egyptian|AE Emirati|GQ Equatorial Guinean|ER Eritrean|EE Estonian|SZ Eswatini|ET Ethiopian
FJ Fijian|PH Filipino|FI Finnish|FR French|GA Gabonese|GM Gambian|GE Georgian|DE German|GH Ghanaian
GR Greek|GD Grenadian|GT Guatemalan|GN Guinean|GW Guinea-Bissauan|GY Guyanese|HT Haitian
HN Honduran|HU Hungarian|IS Icelandic|ID Indonesian|IR Iranian|IQ Iraqi|IE Irish|IL Israeli
IT Italian|CI Ivorian|JM Jamaican|JP Japanese|JO Jordanian|KZ Kazakh|KE Kenyan|KI I-Kiribati
XK Kosovar|KW Kuwaiti|KG Kyrgyz|LA Lao|LV Latvian|LB Lebanese|LR Liberian|LY Libyan
LI Liechtensteiner|LT Lithuanian|LU Luxembourger|MG Malagasy|MW Malawian|MY Malaysian|MV Maldivian
ML Malian|MT Maltese|MH Marshallese|MR Mauritanian|MU Mauritian|MX Mexican|FM Micronesian
MD Moldovan|MC Monegasque|MN Mongolian|ME Montenegrin|MA Moroccan|MZ Mozambican|BW Motswana
NA Namibian|NR Nauruan|NP Nepali|NZ New Zealander|VU Ni-Vanuatu|NI Nicaraguan|NG Nigerian
NE Nigerien|KP North Korean|MK North Macedonian|NO Norwegian|OM Omani|PK Pakistani|PW Palauan
PS Palestinian|PA Panamanian|PG Papua New Guinean|PY Paraguayan|PE Peruvian|PL Polish|PT Portuguese
QA Qatari|RO Romanian|RU Russian|RW Rwandan|KN Saint Kitts and Nevis|LC Saint Lucian
VC Saint Vincentian|SV Salvadoran|SM Sammarinese|WS Samoan|ST Sao Tomean|SA Saudi|SN Senegalese
RS Serbian|SC Seychellois|SL Sierra Leonean|SG Singaporean|SK Slovak|SI Slovenian
SB Solomon Islander|SO Somali|ZA South African|KR South Korean|SS South Sudanese|ES Spanish
LK Sri Lankan|SD Sudanese|SR Surinamese|SE Swedish|CH Swiss|SY Syrian|TW Taiwanese|TJ Tajik
TZ Tanzanian|TH Thai|TL Timorese|TG Togolese|TO Tongan|TT Trinidadian and Tobagonian|TN Tunisian
TR Turkish|TM Turkmen|TV Tuvaluan|UG Ugandan|UA Ukrainian|UY Uruguayan|UZ Uzbek|VA Vatican
VE Venezuelan|VN Vietnamese|YE Yemeni|ZM Zambian|ZW Zimbabwean
`
  .trim()
  .split(/[|\n]/)
  .map((entry) => Object.freeze([entry.slice(0, 2), entry.slice(3)]))
  .sort(([, a], [, b]) => a.localeCompare(b, 'en'));

export const NATIONALITIES = Object.freeze([
  Object.freeze(['IN', 'Indian']),
  ...NATIONALITIES_BY_NAME,
]);
export const NATIONALITY_CODES = Object.freeze(NATIONALITIES.map(([code]) => code));
export const NATIONALITY_LABELS = Object.freeze(Object.fromEntries(NATIONALITIES));
