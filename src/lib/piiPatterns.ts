/**
 * Extended deterministic PII detectors for the VeilAudit Privacy Vault.
 *
 * These run 100% locally in the browser and complement Gemini Nano's semantic
 * extraction, so the zero-leakage guarantee does not collapse on browsers or
 * devices where Nano is unavailable.
 */

const UPPER = 'A-ZÇĞİÖŞÜÂÎÛ';
const LOWER = 'a-zçğıöşüâîû';
const NAME_TOKEN = `[${UPPER}\\p{Lu}][\\p{Ll}'’-]+`;
const NOT_LETTER_BEFORE = '(?<![\\p{L}\\p{N}_])';
const NOT_LETTER_AFTER = '(?![\\p{L}\\p{N}_])';

/** Common given names (EN + TR). Used to detect "Firstname Lastname" pairs anywhere in a document. */
export const FIRST_NAMES: readonly string[] = [
  // English / international
  'Aaron', 'Adam', 'Adrian', 'Alan', 'Albert', 'Alex', 'Alexander', 'Alice', 'Alicia', 'Amanda', 'Amy', 'Andrew',
  'Angela', 'Anna', 'Anne', 'Anthony', 'Ashley', 'Barbara', 'Benjamin', 'Betty', 'Brandon', 'Brian', 'Carlos',
  'Carol', 'Catherine', 'Charles', 'Chloe', 'Chris', 'Christopher', 'Claire', 'Daniel', 'David', 'Deborah',
  'Diana', 'Donald', 'Dorothy', 'Edward', 'Elena', 'Elizabeth', 'Emily', 'Emma', 'Eric', 'Ethan', 'Frank',
  'Gabriel', 'George', 'Grace', 'Hannah', 'Helen', 'Henry', 'Isabella', 'Jack', 'Jacob', 'James', 'Jane',
  'Jason', 'Jennifer', 'Jessica', 'John', 'Jonathan', 'Joseph', 'Joshua', 'Julia', 'Justin', 'Karen', 'Kate',
  'Katherine', 'Kevin', 'Kimberly', 'Laura', 'Liam', 'Linda', 'Lisa', 'Lucas', 'Lucy', 'Maria', 'Mark',
  'Marcus', 'Margaret', 'Mary', 'Matthew', 'Megan', 'Melissa', 'Michael', 'Michelle', 'Mohammed', 'Nancy',
  'Natalie', 'Nathan', 'Nicholas', 'Nicole', 'Noah', 'Oliver', 'Olivia', 'Patricia', 'Patrick', 'Paul',
  'Peter', 'Rachel', 'Rebecca', 'Richard', 'Robert', 'Ryan', 'Samantha', 'Samuel', 'Sandra', 'Sarah', 'Scott',
  'Sophia', 'Stephanie', 'Stephen', 'Steven', 'Susan', 'Thomas', 'Timothy', 'Victoria', 'William', 'Zoe',
  'Priya', 'Raj', 'Wei', 'Li', 'Yuki', 'Hiroshi', 'Ahmed', 'Fatima', 'Omar', 'Ivan', 'Olga', 'Sofia', 'Luca',
  'Marco', 'Giulia', 'Pierre', 'Camille', 'Hans', 'Lena', 'Javier', 'Lucia', 'Diego', 'Ana', 'Jose', 'Juan',
  // Turkish
  'Ahmet', 'Mehmet', 'Mustafa', 'Ali', 'Hüseyin', 'Hasan', 'İbrahim', 'Ibrahim', 'İsmail', 'Ismail', 'Osman',
  'Yusuf', 'Murat', 'Ömer', 'Omer', 'Ramazan', 'Halil', 'Süleyman', 'Abdullah', 'Mahmut', 'Recep', 'Salih',
  'Fatih', 'Kemal', 'Emre', 'Burak', 'Serkan', 'Kerem', 'Can', 'Cem', 'Deniz', 'Emir', 'Eren', 'Efe', 'Arda',
  'Baran', 'Berk', 'Onur', 'Oğuz', 'Oguz', 'Tolga', 'Volkan', 'Uğur', 'Ugur', 'Selim', 'Serdar', 'Sinan',
  'Tuncay', 'Hakan', 'Gökhan', 'Gokhan', 'Barış', 'Baris', 'Kaan', 'Alper', 'Erdem', 'Orhan', 'Levent',
  'Fatma', 'Ayşe', 'Ayse', 'Emine', 'Hatice', 'Zeynep', 'Elif', 'Meryem', 'Şerife', 'Zehra', 'Sultan',
  'Hanife', 'Merve', 'Esra', 'Büşra', 'Busra', 'Özlem', 'Ozlem', 'Ebru', 'Gül', 'Derya', 'Seda', 'Selin',
  'Ceren', 'Ece', 'Defne', 'Eylül', 'Ela', 'Ecrin', 'Azra', 'Nehir', 'Buse', 'Gizem', 'Tuğba', 'Tugba',
  'Pınar', 'Pinar', 'Sevgi', 'Yasemin', 'Hülya', 'Hulya', 'Melek', 'Aslı', 'Asli', 'Dilek', 'Nur', 'İrem',
  'Irem', 'Damla', 'Sibel', 'Canan', 'Gamze', 'Kübra', 'Kubra', 'Sena', 'Sude', 'Beyza', 'Rabia', 'Duygu',
];

const FIRST_NAME_ALTERNATION = [...FIRST_NAMES]
  .sort((a, b) => b.length - a.length)
  .map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  .join('|');

const ORG_SUFFIX =
  "Ltd\\.\\s*Şti\\.|Tic\\.\\s*(?:Ltd|A)\\.?\\s*Ş(?:ti)?\\.?|Limited Şirketi|Anonim Şirketi|A\\.Ş\\.|LLC|L\\.L\\.C\\.|Inc\\.?|Incorporated|Ltd\\.?|Limited|Corp\\.?|Corporation|GmbH|AG|S\\.A\\.|SAS|SARL|B\\.V\\.|N\\.V\\.|PLC|LLP|Co\\.|Holdings?|Group|Partners|Medical Center|Hospital|Clinic|Bank|AŞ|Hastanesi|Kliniği|Bankası|Holding";

export type ExtendedCategory = 'PARTY' | 'ADDRESS' | 'DOB' | 'ID_NUMBER' | 'IP';

export interface ExtendedPatternSpec {
  category: ExtendedCategory;
  regex: RegExp;
}

export const EXTENDED_PATTERNS: ExtendedPatternSpec[] = [
  // Organisations ending in a legal/institutional suffix: "Northstar FinTech Holdings LLC", "Yıldız Teknoloji A.Ş."
  {
    category: 'PARTY',
    regex: new RegExp(
      `${NOT_LETTER_BEFORE}(?:[${UPPER}0-9][\\p{L}\\p{N}&'’.-]*\\s+){1,5}(?:${ORG_SUFFIX})${NOT_LETTER_AFTER}`,
      'gu'
    ),
  },
  // Honorific + name: "Dr. K. Patel", "Sayın Ayşe Yılmaz", "Av. Mehmet Kaya" (the title itself stays readable)
  {
    category: 'PARTY',
    regex: new RegExp(
      `(?<=(?:Mr|Mrs|Ms|Miss|Mx|Dr|Prof|Sayın|Bay|Bayan|Av|Uzm\\.\\s*Dr|Op\\.\\s*Dr|Doç\\.\\s*Dr)\\.?\\s+)(?:[${UPPER}]\\.\\s*)?${NAME_TOKEN}(?:\\s+${NAME_TOKEN}){0,2}`,
      'gu'
    ),
  },
  // Dictionary given name + capitalised surname(s): "Elena Rostova", "Ayşe Nur Yılmaz", "John A. Smith"
  {
    category: 'PARTY',
    regex: new RegExp(
      `${NOT_LETTER_BEFORE}(?:${FIRST_NAME_ALTERNATION})(?:\\s+(?:[${UPPER}]\\.|${NAME_TOKEN}))?\\s+${NAME_TOKEN}${NOT_LETTER_AFTER}`,
      'gu'
    ),
  },
  // Labelled people/parties on their own line: "Kiracı: ...", "Guarantor: ...", "Ad Soyad: ..."
  {
    category: 'PARTY',
    regex: new RegExp(
      `(?<=(?:Name|Full Name|Signed|Signature|Attn|Attention|Lessor|Lessee|Borrower|Lender|Guarantor|Insurer|Physician|Doctor|Ad Soyad|Adı Soyadı|Kiraya Veren|Kiralayan|Kefil|Alıcı|Satıcı|Hekim|Sigortalı)\\s*:\\s*)[${UPPER}][\\p{L}\\p{N}&.,'’ -]{2,60}?(?=\\s*(?:\\(|,|;|\\n|$))`,
      'gmu'
    ),
  },
  // Turkish street addresses: "Moda Mah. Bahariye Cad. No: 12/4 D:3"
  {
    category: 'ADDRESS',
    regex: new RegExp(
      `${NOT_LETTER_BEFORE}[${UPPER}][\\p{L}]+(?:\\s+[${UPPER}][\\p{L}]+){0,3}\\s+(?:Mah\\.|Mahallesi|Mh\\.)[^\\n;]{0,80}?No\\s*[:.]?\\s*\\d+[A-Za-z]?(?:\\s*\\/\\s*\\d+)?(?:\\s*(?:D|Daire)\\s*[:.]?\\s*\\d+)?`,
      'gu'
    ),
  },
  {
    category: 'ADDRESS',
    regex: new RegExp(
      `${NOT_LETTER_BEFORE}[${UPPER}][\\p{L}]+(?:\\s+[${UPPER}][\\p{L}]+){0,3}\\s+(?:Sokak|Sokağı|Sok\\.|Sk\\.|Caddesi|Cad\\.|Cd\\.|Bulvarı|Blv\\.)\\s*No\\s*[:.]?\\s*\\d+[A-Za-z]?(?:\\s*\\/\\s*\\d+)?`,
      'gu'
    ),
  },
  // District/City pairs: "Kadıköy/İstanbul"
  {
    category: 'ADDRESS',
    regex: new RegExp(`${NOT_LETTER_BEFORE}[${UPPER}][${LOWER}]+\\s*\\/\\s*[${UPPER}][${LOWER}]+${NOT_LETTER_AFTER}`, 'gu'),
  },
  // Dates of birth (labelled)
  {
    category: 'DOB',
    regex: new RegExp(
      `(?<=(?:DOB|D\\.O\\.B\\.|Date of Birth|Birth Date|Birthdate|Born(?: on)?|Doğum Tarihi|D\\. ?Tarihi)\\s*[:#-]?\\s*)(?:\\d{1,2}[./-]\\d{1,2}[./-]\\d{2,4}|\\d{4}-\\d{2}-\\d{2}|[A-Z][a-z]+\\.? \\d{1,2},? \\d{4}|\\d{1,2} [${UPPER}][${LOWER}]+ \\d{4})`,
      'giu'
    ),
  },
  // Labelled account / policy / record identifiers
  {
    category: 'ID_NUMBER',
    regex: new RegExp(
      `(?<=(?:Policy|Member|Group|Claim|Account|Acct|Patient|Medical Record|MRN|Customer|Invoice|Contract|Employee|Passport|Driver'?s License|License|Licence|Poliçe|Sigorta|Hasta|Protokol|Müşteri|Abone|Sözleşme|Sicil|Pasaport|Ehliyet|Plaka|Fatura)\\s*(?:No\\.?|Number|Num\\.?|ID|#|Numarası|Kodu)?\\s*[:#-]\\s*)(?=[A-Z0-9-]*\\d)[A-Z0-9][A-Z0-9-]{3,24}[A-Z0-9]`,
      'giu'
    ),
  },
  // IPv4 addresses
  {
    category: 'IP',
    regex: /(?<![\d.])(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)(?!\.?\d)/g,
  },
];

/** Capitalised words that commonly start legal/billing phrases and are not personal names. */
const NON_NAME_WORDS = new Set(
  (
    'The This That These Those Agreement Contract Lease Section Article Clause Client Contractor Landlord Tenant ' +
    'Patient Provider Employer Employee Company Party Parties Services Service Effective Date Scope Fees Fee Payment ' +
    'Intellectual Property Unlimited Indemnification Termination Renewal Auto Non Compete Monthly Rent Security ' +
    'Deposit Late Entry Repairs Liability Charges Summary Total Balance Due Insurance Adjustment Emergency Dept Visit ' +
    'Level Radiology Consultation Facility Administrative Surcharge Outpatient Network In Out Of United States ' +
    'Kingdom European Union Global General Independent Residential Itemized Statement Confidential Medical Record ' +
    'Premises Settlement Account Card File Tax Email Phone Address Suite Street Avenue Apt Unit Floor Main Office ' +
    'Notice Written Governing Law Court State County City Annex Schedule Exhibit Appendix Recitals Whereas Now ' +
    'Therefore Witness Signature Signed Name Title Page Madde Taraflar Kiracı Kiraya Veren Sözleşme Kira Bedeli ' +
    'Depozito Tahliye Fesih Genel Hükümler Özel Şartlar Türkiye Cumhuriyeti İstanbul Ankara İzmir Mahkemesi ' +
    'Number Kimlik Doğum Tarihi Poliçe Contact Oral Tablet Tel Adres Telefon Hesap Numarası Plaka Fatura ' +
    'Konut İşyeri Kira Sözleşmesi Hizmet Policy Member Claim Invoice Customer Department Visit ' +
    'Sayın Yazışmalar Dear Regards Sincerely Mr Mrs Ms Dr Prof'
  ).split(/\s+/)
);

/**
 * Heuristic residual-leak scanner. Runs on the ALREADY-REDACTED payload and
 * reports anything that still looks personal, so the user can mask it with one
 * click (and so the cloud call can require explicit consent).
 */
export function scanResidualPii(redactedText: string): string[] {
  const findings = new Set<string>();
  const text = redactedText.replace(/\[[A-Z_]+_\d+(?:\s*\([^)]*\))?\]/g, ' ');

  // Long digit runs (account numbers, IDs, phone fragments)
  for (const m of text.matchAll(/(?<![\d.,])\d(?:[ -]?\d){6,}(?![\d.,])/g)) {
    findings.add(m[0].trim());
  }

  // Capitalised 2–3 word sequences that are not known legal vocabulary
  const seq = new RegExp(`${NOT_LETTER_BEFORE}${NAME_TOKEN}(?:\\s+${NAME_TOKEN}){1,2}${NOT_LETTER_AFTER}`, 'gu');
  for (const m of text.matchAll(seq)) {
    const words = m[0].split(/\s+/);
    if (words.some((w) => NON_NAME_WORDS.has(w) || w.length <= 2)) continue;
    // Field labels ("Poliçe No:", "Account Holder:") are not names
    const after = text.slice((m.index ?? 0) + m[0].length, (m.index ?? 0) + m[0].length + 2);
    if (after.trimStart().startsWith(':')) continue;
    findings.add(m[0]);
  }

  return Array.from(findings).slice(0, 12);
}
