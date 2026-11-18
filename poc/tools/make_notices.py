"""Generate synthetic housing/official notices with ground truth for the Day-1 PoC.

All people, addresses, phone numbers and case numbers are fictional.
Outputs (in poc/fixtures/): NN.txt, NN.html, ground_truth.json
"""
import json, os, html, sys

OUT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "fixtures")
os.makedirs(OUT, exist_ok=True)

N = [
  dict(id="01", type="pay_or_quit", state="CA", issued="2026-11-16", deadline="2026-11-19", amount="2,150.00",
       pii={"person":["Maria Delgado-Reyes"], "landlord":["Harborview Property Group LLC","Daniel Whitcomb"],
            "address":["4821 Alder Creek Rd, Apt 3B, Fresno, CA 93726"], "phone":["(559) 555-0142"],
            "email":[], "account":["Unit Ledger #HV-20931"], "case":[]},
       text="""THREE-DAY NOTICE TO PAY RENT OR QUIT
(California Code of Civil Procedure Section 1161(2))

To: Maria Delgado-Reyes, and all other tenants in possession
Premises: 4821 Alder Creek Rd, Apt 3B, Fresno, CA 93726

Date of notice: November 16, 2026

PLEASE TAKE NOTICE that the rent on the above premises is now due and unpaid in the amount of $2,150.00 for the period November 1, 2026 through November 30, 2026.

WITHIN THREE (3) DAYS after service of this notice, excluding Saturdays, Sundays and judicial holidays, you are required to pay the amount due in full or deliver up possession of the premises. Payment must be received no later than November 19, 2026.

If you fail to do so, legal proceedings will be instituted against you to recover possession of the premises, declare the forfeiture of the rental agreement, and recover rents and damages.

Payment may be made to: Harborview Property Group LLC, attention Daniel Whitcomb, by calling (559) 555-0142. Reference: Unit Ledger #HV-20931.

Owner/Agent: Daniel Whitcomb, Harborview Property Group LLC"""),
  dict(id="02", type="rent_demand_14day", state="NY", issued="2026-11-10", deadline="2026-11-24", amount="1,875.50",
       pii={"person":["Kwame Asante","Abena Asante"], "landlord":["Riverside Gardens Associates","Linda Park"],
            "address":["117 Halsey Street, Apt 5F, Brooklyn, NY 11216"], "phone":["(718) 555-0199"],
            "email":["lpark@riversidegardens.example"], "account":["Tenant ID RG-55812"], "case":[]},
       text="""FOURTEEN (14) DAY RENT DEMAND
Pursuant to New York Real Property Actions and Proceedings Law Section 711(2)

Date: November 10, 2026
To: Kwame Asante and Abena Asante
Address: 117 Halsey Street, Apt 5F, Brooklyn, NY 11216
Tenant ID RG-55812

You are hereby notified that you are indebted to Riverside Gardens Associates in the sum of $1,875.50 for rent of the premises for the month of November 2026.

You are required to pay that amount, or surrender possession of the premises, within fourteen (14) days from the date of service of this demand, on or before November 24, 2026.

On your failure to do so, a summary proceeding will be commenced to remove you from the premises.

Questions: Linda Park, Property Manager, (718) 555-0199, lpark@riversidegardens.example"""),
  dict(id="03", type="unlawful_detainer_summons", state="CA", issued="2026-11-12", deadline="2026-11-19", amount="",
       pii={"person":["Jordan Ellis"], "landlord":["Sunbelt Rentals Holdings Inc."],
            "address":["902 W. Olive Ave, Unit 12, Burbank, CA 91506"], "phone":["(818) 555-0177"],
            "email":[], "account":[], "case":["26UDBK04417"]},
       text="""SUMMONS (CITACION JUDICIAL)
UNLAWFUL DETAINER - EVICTION

NOTICE TO DEFENDANT: JORDAN ELLIS
YOU ARE BEING SUED BY PLAINTIFF: SUNBELT RENTALS HOLDINGS INC.

Superior Court of California, County of Los Angeles
Case Number: 26UDBK04417

You have 5 COURT DAYS after this summons and legal papers are served on you to file a written response at this court and have a copy served on the plaintiff. Date served: November 12, 2026. Your response must be filed by November 19, 2026.

If you do not file a response on time, you may lose the case by default and you may be evicted without further warning.

Premises: 902 W. Olive Ave, Unit 12, Burbank, CA 91506
Plaintiff's attorney phone: (818) 555-0177"""),
  dict(id="04", type="rent_increase", state="CA", issued="2026-11-01", deadline="2027-01-01", amount="1,940.00",
       pii={"person":["Priya Natarajan"], "landlord":["Oakmont Residential"],
            "address":["35 Cedar Loop, Apt 210, Sacramento, CA 95816"], "phone":["(916) 555-0123"],
            "email":["leasing@oakmont.example"], "account":["Lease No. OAK-7731-210"], "case":[]},
       text="""NOTICE OF CHANGE IN TERMS OF TENANCY (RENT INCREASE)

November 1, 2026

Priya Natarajan
35 Cedar Loop, Apt 210
Sacramento, CA 95816
Lease No. OAK-7731-210

Dear Resident,

This notice is to inform you that effective January 1, 2027, the monthly rent for your unit will increase from $1,795.00 to $1,940.00.

This notice is provided at least sixty (60) days before the effective date as required by California Civil Code Section 827. All other terms of your rental agreement remain unchanged.

If you have questions, contact Oakmont Residential at (916) 555-0123 or leasing@oakmont.example.

Sincerely,
Oakmont Residential Management"""),
  dict(id="05", type="cure_or_quit", state="NY", issued="2026-11-15", deadline="2026-11-25", amount="",
       pii={"person":["Tomasz Wrobel"], "landlord":["Elm Court Realty Corp"],
            "address":["2440 Grand Concourse, Apt 2C, Bronx, NY 10458"], "phone":["(347) 555-0110"],
            "email":[], "account":[], "case":[]},
       text="""NOTICE TO CURE

Date: November 15, 2026
Tenant: Tomasz Wrobel
Premises: 2440 Grand Concourse, Apt 2C, Bronx, NY 10458

You are in violation of your lease, Paragraph 14 (No unauthorized occupants / no pets without written consent), in that a dog is being kept in the apartment without the Landlord's written consent.

You are required to cure this violation on or before November 25, 2026, ten (10) days from the date of this notice.

If you fail to cure the violation by that date, the Landlord will elect to terminate your tenancy and commence proceedings to recover possession.

Elm Court Realty Corp, Management Office (347) 555-0110"""),
  dict(id="06", type="termination_60day", state="CA", issued="2026-11-05", deadline="2027-01-04", amount="",
       pii={"person":["Samuel Okafor","Grace Okafor"], "landlord":["Pacific Crest Homes"],
            "address":["718 Juniper Way, Oakland, CA 94610"], "phone":["(510) 555-0166"],
            "email":[], "account":[], "case":[]},
       text="""SIXTY-DAY NOTICE OF TERMINATION OF TENANCY

To: Samuel Okafor and Grace Okafor
718 Juniper Way, Oakland, CA 94610

Date: November 5, 2026

YOU ARE HEREBY NOTIFIED that your tenancy of the above premises is terminated effective sixty (60) days after service of this notice, on January 4, 2027. You are required to vacate and surrender possession of the premises on or before that date.

Reason for termination: Owner intends to withdraw the unit from the rental market.

You may be entitled to relocation assistance under local ordinance. Contact Pacific Crest Homes at (510) 555-0166."""),
  dict(id="07", type="notice_of_entry", state="CA", issued="2026-11-17", deadline="2026-11-20", amount="",
       pii={"person":["Lucia Ferreira"], "landlord":["Bayline Apartments"],
            "address":["1503 Mission Bay Blvd, Apt 804, San Francisco, CA 94158"], "phone":["(415) 555-0108"],
            "email":[], "account":[], "case":[]},
       text="""24-HOUR NOTICE OF INTENT TO ENTER DWELLING UNIT
(California Civil Code Section 1954)

To: Lucia Ferreira
Unit: 1503 Mission Bay Blvd, Apt 804, San Francisco, CA 94158
Date: November 17, 2026

The landlord or the landlord's agent will enter the premises on November 20, 2026 between 9:00 a.m. and 12:00 p.m. for the following purpose: to make necessary repairs (kitchen sink leak).

Questions: Bayline Apartments maintenance, (415) 555-0108."""),
  dict(id="08", type="benefits_renewal", state="NY", issued="2026-11-09", deadline="2026-12-09", amount="",
       pii={"person":["Rosa Martinez"], "landlord":[],
            "address":["88 Oak Hill Ave, Yonkers, NY 10701"], "phone":["(914) 555-0187"],
            "email":[], "account":["Case No. 004417-SNAP-2291", "Client ID 77-310-2290"], "case":[]},
       text="""IMPORTANT: YOUR SNAP BENEFITS RECERTIFICATION

Date: November 9, 2026
Rosa Martinez
88 Oak Hill Ave
Yonkers, NY 10701
Case No. 004417-SNAP-2291   Client ID 77-310-2290

Your Supplemental Nutrition Assistance Program (SNAP) benefits are due for recertification. To continue receiving benefits without interruption, you must submit the enclosed recertification form and proof of income by December 9, 2026.

You will also need to complete an interview. Call (914) 555-0187 to schedule your interview.

If we do not receive your form by the due date, your benefits may stop."""),
  dict(id="09", type="medical_bill", state="CA", issued="2026-11-03", deadline="2026-12-03", amount="642.18",
       pii={"person":["Ethan Brooks"], "landlord":[],
            "address":["4410 Laurel Canyon Dr, San Diego, CA 92117"], "phone":["(858) 555-0131"],
            "email":["billing@mesaviewhealth.example"], "account":["Account #MV-88213-04", "DOB 03/14/1987"], "case":[]},
       text="""MESA VIEW HEALTH - PATIENT STATEMENT

Statement date: November 3, 2026
Patient: Ethan Brooks   DOB 03/14/1987
Account #MV-88213-04
4410 Laurel Canyon Dr, San Diego, CA 92117

Date of service: September 22, 2026 - Emergency Department visit
Total charges: $3,210.90
Insurance payments/adjustments: -$2,568.72
PATIENT BALANCE DUE: $642.18

Please pay by December 3, 2026. If you cannot pay in full, you may be eligible for financial assistance or a payment plan. Call (858) 555-0131 or email billing@mesaviewhealth.example."""),
  dict(id="10", type="school_notice", state="NY", issued="2026-11-13", deadline="2026-12-01", amount="",
       pii={"person":["Amira Haddad","Youssef Haddad"], "landlord":[],
            "address":["63 Linden Street, Rochester, NY 14620"], "phone":["(585) 555-0154"],
            "email":[], "account":["Student ID 2031-44718"], "case":[]},
       text="""ROCHESTER CITY SCHOOL DISTRICT - NOTICE TO PARENT/GUARDIAN

Date: November 13, 2026
To the parent or guardian of: Amira Haddad (Grade 4), Student ID 2031-44718
Parent/Guardian: Youssef Haddad
63 Linden Street, Rochester, NY 14620

Our records show that your child has not yet completed the required immunization documentation. New York State law requires proof of immunization for school attendance.

Please submit the required records to the school nurse by December 1, 2026. Students without complete records after this date may be excluded from school until the records are provided.

Questions: School Health Office, (585) 555-0154. Interpretation services are available free of charge."""),
]

CSS = """body{margin:0;background:#f4f1ea;font-family:'Times New Roman',serif}
.page{width:760px;margin:24px auto;background:#fff;padding:48px 56px;box-shadow:0 2px 8px rgba(0,0,0,.25);
 font-size:17px;line-height:1.45;color:#111;white-space:pre-wrap}"""

gt = {}
for n in N:
    open(os.path.join(OUT, f"{n['id']}.txt"), "w").write(n["text"])
    open(os.path.join(OUT, f"{n['id']}.html"), "w").write(
        f"<!doctype html><meta charset=utf-8><style>{CSS}</style><div class=page>{html.escape(n['text'])}</div>")
    gt[n["id"]] = {k: n[k] for k in ("type", "state", "issued", "deadline", "amount", "pii")}
json.dump(gt, open(os.path.join(OUT, "ground_truth.json"), "w"), indent=2)
print(f"wrote {len(N)} notices to {OUT}")
