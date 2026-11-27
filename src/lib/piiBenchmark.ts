/**
 * Synthetic, hand-annotated PII benchmark (EN + TR). Every listed `secrets`
 * value is a span that must NEVER reach the cloud. `nanoOnly` spans are names
 * with no label, title, suffix, or dictionary hit — only on-device Gemini Nano
 * (or the user) can catch them, so they are reported separately for honesty.
 */
export interface BenchmarkCase {
  id: string;
  text: string;
  secrets: string[];
  nanoOnly?: string[];
}

export const PII_BENCHMARK: BenchmarkCase[] = [
  {
    id: 'en-freelance',
    text: `Client: Apex Nova LLC, 88 Harbor Road, Boston, MA 02110
Contractor: Daniel Brooks (daniel.brooks@studio.dev, +1 (617) 555-0134, SSN 512-44-9087)
Payout IBAN: GB29 NWBK 6016 1331 9268 19. Fee: $12,400.00 net 60.
Signed by Mr. Daniel Brooks for himself and by Dr. Priya Raman for Apex Nova LLC.`,
    secrets: ['Apex Nova LLC', '88 Harbor Road', 'Daniel Brooks', 'daniel.brooks@studio.dev', '+1 (617) 555-0134',
      '512-44-9087', 'GB29 NWBK 6016 1331 9268 19', '$12,400.00', 'Priya Raman'],
  },
  {
    id: 'en-medical',
    text: `Patient: Laura Mitchell  DOB: 07/22/1988  MRN: 00927714
Insurance Policy Number: BCX-4471-2209  Member ID: W88412093
Card on file 5500 0000 0000 0004. Billing contact: laura.m@inbox.com
Attending: Dr. Samuel Okafor, Riverside Medical Center.`,
    secrets: ['Laura Mitchell', '07/22/1988', '00927714', 'BCX-4471-2209', 'W88412093', '5500 0000 0000 0004',
      'laura.m@inbox.com', 'Samuel Okafor', 'Riverside Medical Center'],
  },
  {
    id: 'en-lease',
    text: `Landlord: Cobalt Ridge Properties Inc. (leasing@cobaltridge.com)
Tenant: Michael Torres, Driver's License: D4417-2290-1185
Premises: 19 Willow Lane, Apt 2C, Austin, TX 78701. Rent $2,150.00; deposit $4,300.00.
Tenant's guarantor Rebecca Torres agrees to pay any shortfall.`,
    secrets: ['Cobalt Ridge Properties Inc', 'leasing@cobaltridge.com', 'Michael Torres', 'D4417-2290-1185',
      '19 Willow Lane', '$2,150.00', '$4,300.00', 'Rebecca Torres'],
  },
  {
    id: 'en-employment',
    text: `Employer: Lumen Analytics Ltd, Employee: Olivia Grant (Employee ID: EMP-20931)
Annual salary GBP 84,000. Remote login allowed from 10.20.4.17 only.
Reports to Thomas Whitfield. Non-compete: 18 months.`,
    secrets: ['Lumen Analytics Ltd', 'Olivia Grant', 'EMP-20931', 'GBP 84,000', '10.20.4.17', 'Thomas Whitfield'],
  },
  {
    id: 'tr-kira',
    text: `KONUT KİRA SÖZLEŞMESİ
Kiraya Veren: Mehmet Kaya (T.C. Kimlik No: 10000000146, Tel: 0532 555 01 92)
Kiracı: Ayşe Nur Yılmaz, Doğum Tarihi: 14.03.1994
Adres: Caferağa Mah. Moda Cad. No: 12/4 D:3 Kadıköy/İstanbul
Aylık kira 25.000 TL olup TR33 0006 1005 1978 6457 8413 26 IBAN'ına ödenir.
Yönetim: Yıldız Gayrimenkul Ltd. Şti.`,
    secrets: ['Mehmet Kaya', '10000000146', '0532 555 01 92', 'Ayşe Nur Yılmaz', '14.03.1994',
      'Caferağa Mah. Moda Cad. No: 12/4 D:3', 'Kadıköy/İstanbul', '25.000 TL', 'TR33 0006 1005 1978 6457 8413 26',
      'Yıldız Gayrimenkul Ltd. Şti'],
  },
  {
    id: 'tr-hizmet',
    text: `HİZMET SÖZLEŞMESİ
Müşteri: Atlas Yazılım A.Ş. (VKN: 4810293746)
Yüklenici: Elif Demir, e-posta elif.demir@posta.com.tr, telefon +90 541 222 33 44
Hizmet bedeli 180.000 TL'dir. Sözleşme No: HZM-2026-0042.
Yazışmalar Sayın Burak Şahin'e yapılır.`,
    secrets: ['Atlas Yazılım A.Ş.', '4810293746', 'Elif Demir', 'elif.demir@posta.com.tr', '+90 541 222 33 44',
      '180.000 TL', 'HZM-2026-0042', 'Burak Şahin'],
  },
  {
    id: 'tr-hastane',
    text: `Hasta: Zeynep Arslan  Hasta No: 7712093  Protokol No: P-55120
Hekim: Uzm. Dr. Kemal Öztürk — Bahar Hastanesi
Kart: 4111 1111 1111 1111  Toplam: 14.750,00 TL`,
    secrets: ['Zeynep Arslan', '7712093', 'P-55120', 'Kemal Öztürk', 'Bahar Hastanesi', '4111 1111 1111 1111',
      '14.750,00 TL'],
  },
  {
    id: 'hard-unlabeled',
    text: `This letter confirms that Zygmunt Wójcik and Thandiwe Nkosi met on 3 March to discuss the
settlement. Wójcik agreed to pay €9,500 into account DE44 5001 0517 5407 3249 31.`,
    secrets: ['€9,500', 'DE44 5001 0517 5407 3249 31'],
    nanoOnly: ['Zygmunt Wójcik', 'Thandiwe Nkosi', 'Wójcik'],
  },
];

export interface BenchmarkScore {
  totalSpans: number;
  caughtSpans: number;
  recall: number;
  missed: Array<{ caseId: string; value: string; nanoOnly: boolean }>;
}

/** Scores a redaction function: a span counts as caught if it no longer appears in the payload. */
export function scoreBenchmark(redact: (text: string) => string, includeNanoOnly: boolean): BenchmarkScore {
  let total = 0;
  let caught = 0;
  const missed: BenchmarkScore['missed'] = [];
  for (const c of PII_BENCHMARK) {
    const out = redact(c.text).toLowerCase();
    const spans = [
      ...c.secrets.map((v) => ({ v, nano: false })),
      ...(includeNanoOnly ? (c.nanoOnly ?? []).map((v) => ({ v, nano: true })) : []),
    ];
    for (const { v, nano } of spans) {
      total += 1;
      if (out.includes(v.toLowerCase())) missed.push({ caseId: c.id, value: v, nanoOnly: nano });
      else caught += 1;
    }
  }
  return { totalSpans: total, caughtSpans: caught, recall: total ? caught / total : 1, missed };
}
