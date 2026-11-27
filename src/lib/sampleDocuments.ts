import type { AuditJurisdiction, AuditPerspectiveRole } from './firebaseHybrid';

export interface SampleDocument {
  id: string;
  title: string;
  category: string;
  description: string;
  recommendedRole: AuditPerspectiveRole;
  recommendedJurisdiction: AuditJurisdiction;
  content: string;
}

export const SAMPLE_DOCUMENTS: SampleDocument[] = [
  {
    id: 'freelance-contract',
    title: 'SaaS Freelance Services Agreement',
    category: 'Legal Contract',
    description: 'Contains uncapped indemnity, Net-90 payment, broad IP transfer, and client/contractor PII.',
    recommendedRole: 'contractor',
    recommendedJurisdiction: 'US',
    content: `INDEPENDENT CONTRACTOR SERVICES AGREEMENT

Effective Date: November 18, 2026
Client: Northstar FinTech Holdings LLC (Address: 1450 Market Street, Suite 900, San Francisco, CA 94102)
Contractor: Elena Rostova (Email: elena.rostova@designcraft.io, Phone: +1 (415) 555-0192, Tax ID: 123-45-6789)
Settlement Account IBAN: DE89 3704 0044 0532 0130 00

1. SCOPE & FEES
Contractor shall deliver the complete web dashboard redesign for a fixed fee of $18,500.00. Client will remit payment within ninety (90) days after Client's sole and subjective acceptance of final deliverables.

2. INTELLECTUAL PROPERTY
Contractor assigns all right, title, and interest worldwide to Client, including all pre-existing tools, code libraries, and templates used or created by Elena Rostova during or prior to this engagement, without additional compensation.

3. UNLIMITED INDEMNIFICATION
Contractor agrees to indemnify, defend, and hold harmless Northstar FinTech Holdings LLC from any and all claims, indirect damages, lost profits, and legal fees without any monetary cap, even where claims arise from Client-provided materials.

4. NON-COMPETE & AUTO-RENEWAL
For twenty-four (24) months following termination, Contractor shall not perform design or software services for any financial technology company globally. This agreement automatically renews for successive 12-month terms unless written notice is delivered at least 60 days prior to expiration.

5. TERMINATION
Client may terminate this agreement immediately for convenience without penalty and pay only for milestones explicitly approved in writing. Contractor may not terminate without 90 days advance notice.`,
  },
  {
    id: 'apartment-lease',
    title: 'Residential Apartment Lease',
    category: 'Real Estate Lease',
    description: 'Contains hidden late-fee escalation, non-refundable deposit clauses, and personal address/ID info.',
    recommendedRole: 'tenant',
    recommendedJurisdiction: 'US',
    content: `RESIDENTIAL LEASE AGREEMENT

Landlord: Harborview Residential Properties LLC (billing@harborview-prop.com, +1 (212) 555-0148)
Tenant: Marcus Chen (marcus.chen92@gmail.com, SSN: 451-88-2910)
Premises: 742 Evergreen Terrace, Apt 4B, Brooklyn, NY 11201

1. RENT & SECURITY DEPOSIT
Monthly rent is $3,400.00 due on the 1st of each month. Tenant pays a security deposit of $6,800.00. A flat $650.00 "cleaning and refurbishment fee" is automatically deducted from the security deposit regardless of apartment condition.

2. LATE FEES
If rent is received after the 2nd of the month, Tenant incurs a $250.00 late fee plus $45.00 per additional day unpaid.

3. LANDLORD ENTRY
Landlord or agents may enter the apartment at any time without prior notice for routine inspections, showings, or maintenance.

4. REPAIRS & LIABILITY
Tenant assumes full financial responsibility for all plumbing, HVAC, and appliance repairs exceeding $100.00, including normal wear and tear. Landlord is waived from all liability for water leaks or heating outages.`,
  },
  {
    id: 'medical-bill',
    title: 'Hospital Itemized Bill & EOB',
    category: 'Healthcare / Billing',
    description: 'Contains duplicate procedure billing, out-of-network surprise charge, and patient SSN/contact PII.',
    recommendedRole: 'patient',
    recommendedJurisdiction: 'US',
    content: `ITEMIZED PATIENT STATEMENT — CONFIDENTIAL MEDICAL RECORD

Provider: St. Jude Metropolitan Medical Center (claims@stjudemetro.org, +1 (312) 555-0177)
Patient: Sarah Jenkins (s.jenkins.home@outlook.com, SSN: 319-74-8821)
Patient Address: 218 Oakridge Avenue, Suite 12, Chicago, IL 60611
Payment Card on File: 4532-8910-4421-7790

Visit Date: October 29, 2026 — Outpatient Emergency Visit (In-Network Facility)

CHARGES SUMMARY:
- CPT 99284 Emergency Dept Visit Level 4: $2,850.00
- CPT 99284 Emergency Dept Visit Level 4 (Duplicate Entry): $2,850.00
- Radiology Consultation (Dr. K. Patel — Out-of-Network Contractor): $1,940.00
- Acetaminophen 500mg Oral Tablet (Qty 2): $185.00
- Facility Administrative Surcharge: $620.00

Total Billed: $8,445.00
Insurance Adjustment: $1,920.00
Balance Due Within 15 Days: $6,525.00 (Unpaid balances sent immediately to collections with 22% annual interest).`,
  },
{
    id: 'tr-konut-kira',
    title: 'Konut Kira Sözleşmesi (TR)',
    category: 'Kira Sözleşmesi',
    description: 'Tahliye taahhüdü, iade edilmeyen depozito, habersiz giriş ve TBK sınırını aşan kira artışı içerir.',
    recommendedRole: 'tenant',
    recommendedJurisdiction: 'TR',
    content: `KONUT KİRA SÖZLEŞMESİ

Kiraya Veren: Mehmet Kaya (T.C. Kimlik No: 10000000146, Tel: 0532 555 01 92)
Kiracı: Ayşe Nur Yılmaz (Doğum Tarihi: 14.03.1994, e-posta: aysenur.yilmaz@posta.com.tr)
Kiralanan: Caferağa Mah. Moda Cad. No: 12/4 D:3 Kadıköy/İstanbul
Yönetim: Yıldız Gayrimenkul Ltd. Şti.
Ödeme Hesabı: TR33 0006 1005 1978 6457 8413 26

1. KİRA BEDELİ VE ARTIŞ
Aylık kira bedeli 25.000 TL'dir. Kira bedeli her yıl kiraya verenin belirleyeceği oranda, en az %60 oranında artırılır.

2. DEPOZİTO
Kiracı 75.000 TL depozito öder. Depozito hiçbir koşulda iade edilmez ve temizlik bedeli olarak mahsup edilir.

3. KİRALANANA GİRİŞ
Kiraya veren veya yetkilendirdiği kişiler, kiralanana önceden haber vermeksizin her zaman girebilir.

4. TAHLİYE TAAHHÜDÜ VE CEZAİ ŞART
Kiracı, sözleşmenin imzası ile birlikte tarihsiz bir tahliye taahhüdü verir. Kiracının sözleşmeyi erken feshetmesi halinde 12 aylık kira bedeli tutarında cezai şart ödenir.

5. ONARIMLAR
Kullanımdan kaynaklanan olağan aşınmalar dahil tüm onarım ve tadilat masrafları kiracıya aittir.

6. SÜRE
Sözleşme süresi 1 yıl olup, taraflardan biri 3 ay önceden yazılı bildirimde bulunmadıkça kendiliğinden aynı şartlarla uzar.`,
  },
];
