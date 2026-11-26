// Fictional sample letters, generated on the device with dates relative to today so they never look
// expired, then drawn onto a "photographed page" image and read with the same OCR as a real photo.
import { iso } from './deadlineCheck.js';

const fmt = (isoDate) => {
  const [y, m, d] = isoDate.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
};
const addDays = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return iso(d); };

// The 3-day notice deliberately states a deadline counted in calendar days, a common real-world mistake;
// the on-device double-check recounts it with the letter's own "excluding weekends and holidays" rule.
export const SAMPLES = [
  {
    id: 'three-day-notice',
    build() {
      const served = addDays(0);
      const calendarCount = addDays(3);
      return `THREE-DAY NOTICE TO PAY RENT OR QUIT
(California Code of Civil Procedure Section 1161(2))

To: Maria Delgado-Reyes, and all other tenants in possession
Premises: 4821 Alder Creek Rd, Apt 3B, Fresno, CA 93726

Date of notice: ${fmt(served)}

PLEASE TAKE NOTICE that the rent on the above premises is now due and unpaid in the amount of $2,150.00 for the current month.

WITHIN THREE (3) DAYS after service of this notice, excluding Saturdays, Sundays and judicial holidays, you are required to pay the amount due in full or deliver up possession of the premises. Payment must be received no later than ${fmt(calendarCount)}.

If you fail to do so, legal proceedings will be instituted against you to recover possession of the premises.

Payment may be made to Harborview Property Group LLC, attention Daniel Whitcomb, by calling (559) 555-0142. Reference: Unit Ledger #HV-20931.`;
    },
  },
  {
    id: 'court-summons',
    // Like a real summons, it prints a counting rule but no due date: the deadline depends on when the
    // papers were served, so Plainsight asks the person and counts court days on the device.
    build() {
      return `SUMMONS (CITACION JUDICIAL)
UNLAWFUL DETAINER - EVICTION

NOTICE TO DEFENDANT: JORDAN ELLIS
YOU ARE BEING SUED BY PLAINTIFF: SUNBELT RENTALS HOLDINGS INC.

Superior Court of California, County of Los Angeles
Case Number: 26UDBK04417

You have 10 COURT DAYS after this summons and legal papers are served on you to file a written response at this court and have a copy served on the plaintiff. A letter or phone call will not protect you. Your written response must be in proper legal form if you want the court to hear your case.

If you do not file your response on time, you may lose the case by default, and your wages, money and property may be taken without further warning from the court. If you cannot pay the filing fee, ask the court clerk for a fee waiver form.

Premises: 902 W. Olive Ave, Unit 12, Burbank, CA 91506
Plaintiff's attorney phone: (818) 555-0177`;
    },
  },
  {
    id: 'benefits-renewal',
    build() {
      const sent = addDays(-3);
      return `CALFRESH RENEWAL NOTICE

Date: ${fmt(sent)}
Rosa Martinez
88 Oak Hill Ave, Fresno, CA 93704
Case No. 004417-CF-2291

Your CalFresh food benefits must be renewed. Return the enclosed renewal packet and proof of income by ${fmt(addDays(18))}, or your benefits may stop.

You will also need to complete a phone interview. Call (559) 555-0187 to schedule it.`;
    },
  },
];

/** Draws the letter onto a slightly rotated page on a desk, like a phone photo, and returns a PNG File. */
export async function sampleFile(sample) {
  const text = sample.build();
  const W = 1240, H = 1560, page = { x: 90, y: 70, w: 1060, h: 1420 };
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d');
  g.fillStyle = '#8b7d6b'; g.fillRect(0, 0, W, H); // desk
  g.save();
  g.translate(W / 2, H / 2); g.rotate((-0.6 * Math.PI) / 180); g.translate(-W / 2, -H / 2);
  g.shadowColor = 'rgba(0,0,0,.35)'; g.shadowBlur = 24; g.shadowOffsetY = 8;
  g.fillStyle = '#fbfaf6'; g.fillRect(page.x, page.y, page.w, page.h);
  g.shadowColor = 'transparent';
  g.fillStyle = '#141414'; g.font = '25px "Times New Roman", Times, serif'; g.textBaseline = 'top';
  const maxW = page.w - 140; let y = page.y + 90; const lh = 37;
  for (const para of text.split('\n')) {
    if (!para.trim()) { y += lh * 0.6; continue; }
    let line = '';
    for (const word of para.split(' ')) {
      const test = line ? `${line} ${word}` : word;
      if (g.measureText(test).width > maxW && line) { g.fillText(line, page.x + 70, y); y += lh; line = word; } else line = test;
    }
    g.fillText(line, page.x + 70, y); y += lh;
  }
  g.restore();
  const shade = g.createLinearGradient(0, 0, W, H); // soft uneven light
  shade.addColorStop(0, 'rgba(255,255,255,0.06)'); shade.addColorStop(1, 'rgba(0,0,0,0.10)');
  g.fillStyle = shade; g.fillRect(0, 0, W, H);
  const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
  return new File([blob], `${sample.id}.png`, { type: 'image/png' });
}
