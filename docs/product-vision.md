# Nogh — produktvision og roadmap

**Status:** levende referencedokument, ikke en godkendt spec. Hvert afsnit
herfra skal igennem sin egen `superpowers:brainstorming` →
`superpowers:writing-plans`-cyklus, før det bygges — se
`docs/superpowers/specs/` og `docs/superpowers/plans/` for allerede
godkendte/byggede delprojekter.

**Oprindelse:** indsat af ejeren 2026-12-24, som den samlede vision for
hvor Nogh (platformen der er vokset ud af Normann & Hansens værktøj) skal
hen — i stil med konkurrenten "Ordrestyring", men bygget specifikt til
tømrervirksomheder og videreudviklet fra det, der allerede findes.

**Beslutning truffet 2026-12-24:** næste konkrete delprojekt er
**grundlaget** — organisationer (multi-tenant) + kunder (CRM-datamodel).
Resten af dette dokument er bevidst *ikke* glemt, bare ikke i gang endnu.

## Fund fra at krydstjekke visionen mod den faktiske kode (2026-12-24)

- **"Fase 1 – Fundamentet" (nedenfor) er identisk med Phase 1 + Phase 5**
  i den allerede godkendte roadmap-plan
  (`/Users/magnus1970/.claude/plans/starry-growing-meteor-of-463f0f17-59f0-4f1c-8cf7-aa9c03f23ddc.md`):
  nyt repository + ny database = Phase 0 (færdig); flere virksomheder +
  roller + rettigheder = Phase 1; import af N&H = Phase 5. To uafhængigt
  formulerede planer konvergerer samme sted — godt tegn, ikke to
  konkurrerende grundlag.
- **Der findes intet kunde-begreb i skemaet i dag.** `projects` har intet
  `customerId`; `external_contacts` er kun navn/titel/telefon, ikke et
  kundekartotek. Bekræfter afsnit 4.1 fuldt ud — et `customers`-modul er
  lige så grundlæggende som `organizations`, og bør bygges i samme
  ombæring, da begge ændrer `projects` fundamentalt.
- **Bonus-eksemplet i afsnit 4.5 matcher `lib/time-balance.ts` præcist**
  (100 afsat − 90 faktisk = 10 potentielle bonustimer; ekstraarbejdets 12
  timer indgår kun i `totalActualMinutes`, aldrig i selve balancen).
- **`extra_work_cases` er i dag kun `title`/`description`/`status`** — alt
  det afsnit 5 efterspørger (timer, priser, kundegodkendelse,
  materialeforbrug, faktureringsstatus) er nyt. Bekræfter at ekstraarbejde
  er lavt-hængende frugt: stilladset findes, næsten ingen felter gør.
- **248 funktionspunkter er reelt 8–10 uafhængige delsystemer** (CRM,
  tilbud, fakturering/økonomi, materialer/lager, kvalitetssikring,
  kalender, AI, integrationer, tømrer-beregnere) — et flerårigt program,
  ikke én plan.

---

## 1. Hovedmenu til ejeren

Alle menupunkter skal kunne aktiveres/deaktiveres individuelt pr.
virksomhed (reelt et feature-flag/abonnements-system — se "Egne idéer"
nedenfor).

```
🏠 Overblik
   ├── Dashboard
   ├── Dagens aktiviteter
   ├── Afventende handlinger
   └── Økonomisk overblik

👥 Kunder
   ├── Kundekartotek
   ├── Henvendelser
   ├── Kontaktpersoner
   └── Kundehistorik

📋 Tilbud
   ├── Alle tilbud
   ├── Besigtigelser
   ├── Tilbudsberegner
   ├── Tilbudsskabeloner
   └── Opfølgning

🏗️ Projekter
   ├── Alle projekter
   ├── Etaper og blokke
   ├── Opgaver
   ├── Ekstraarbejde
   ├── Dokumentation
   ├── Kvalitetssikring
   └── Aflevering

📅 Planlægning
   ├── Kalender
   ├── Dagsoversigt
   ├── Kapacitet
   ├── Ferie og fravær
   └── Ressourceplanlægning

⏱️ Timer og løn
   ├── Tidsregistrering
   ├── Timegodkendelse
   ├── Tillæg
   ├── Bonus og akkord
   └── Løneksport

📦 Materialer
   ├── Materialeanmodninger
   ├── Varekatalog
   ├── Indkøb
   ├── Lager
   ├── Leverancer
   └── Returvarer

💰 Økonomi
   ├── Fakturaer
   ├── Leverandørfakturaer
   ├── Budgetter
   ├── Aconto
   ├── Kreditnotaer
   ├── Betalinger
   └── Igangværende arbejder

✅ Kvalitetssikring
   ├── Kontrolskemaer
   ├── Fotodokumentation
   ├── Mangellister
   ├── Tegninger
   └── Afleveringsrapporter

👷 Medarbejdere
🚐 Biler og værktøj
💬 Kommunikation
📈 Rapporter
🤖 AI-assistent
🔌 Integrationer
⚙️ Indstillinger
```

## 2. Kundestyring og CRM

Dagens app har kontaktpersoner, men intet rigtigt kundekartotek (bekræftet
ovenfor). Skal tilføjes:

- Automatisk CVR-opslag
- Privatkunder og erhvervskunder
- Flere kontaktpersoner pr. virksomhed
- Flere byggeadresser pr. kunde
- Separate faktureringsadresser
- EAN-numre
- Betalingsbetingelser
- Individuelle priser og rabataftaler
- Kundens tidligere projekter / tilbud / fakturaer
- Mail- og SMS-historik
- Interne kundenoter
- Import fra Excel
- Automatisk opfølgning på henvendelser

**Egen idé (ejeren):** et digitalt ejendomskort — alle tidligere arbejder
på en given adresse, inkl. materialer, billeder, tegninger og garantier.

## 3. Tilbud og tilbudsberegning

Første store nye modul. Skal indeholde: tilbudsnummer + versionshistorik,
skabeloner, automatisk beregning af arbejdstimer og materialer, kostpris
vs. salgspris, avance/dækningsgrad, underentreprenører, transport,
rabatter, moms, tilvalg/alternativer, PDF-generering, digital
kundeaccept, automatisk opfølgning, konvertering til projekt, statistik
over vundne/tabte tilbud.

Eksempel på beregning:

| Post | Kostpris | Salgspris |
|---|---|---|
| 120 arbejdstimer | 36.000 kr. | 66.000 kr. |
| Materialer | 40.000 kr. | 52.000 kr. |
| Stillads | 8.000 kr. | 10.000 kr. |
| Transport | 2.000 kr. | 3.000 kr. |
| **Total** | **86.000 kr.** | **131.000 kr.** |

→ Dækningsbidrag 45.000 kr. (34,35 % dækningsgrad), kundepris inkl. moms
163.750 kr. (forudsat de viste omkostninger er de relevante variable
omkostninger).

## 4. Projektstyring

Behold eksisterende Projekt → Etape → Blok-struktur (allerede bygget,
Phase 4). Udvid hvert projekt med disse faner:

| Fane | Funktion |
|---|---|
| Overblik | Samlet status |
| Kunde | Kontaktpersoner og aftaler |
| Økonomi | Budget, omkostninger og indtjening |
| Kalender | Planlagt arbejde |
| Medarbejdere | Tilknyttede medarbejdere |
| Opgaver | Arbejdsopgaver og status |
| Timer | Produktion, pauser og ekstraarbejde |
| Materialer | Bestilt, leveret og forbrugt |
| Ekstraarbejde | Ændringer og kundegodkendelse |
| Tegninger | Tegninger og revisioner |
| Kvalitetssikring | Kontroller og dokumentation |
| Mangler | Fejl og udbedringer |
| Dokumenter | Aftaler, filer og rapporter |
| Kommunikation | Kundedialog |
| Fakturering | Fakturaer og aconto |
| Historik | Alle væsentlige ændringer |
| Aflevering | Afsluttende dokumentation |

## 5. Kalender og planlægning

Udvid den eksisterende ugekalender (kapacitet + træk-og-slip) med:
dagsvisning, tredagesvisning (mobil), uge-/månedsvisning, gentagne
opgaver, masseplanlægning, planlægning af hele sjak, ferie/sygdom,
personlige aftaler, besigtigelser uden oprettet ordre, afdelinger/teams,
advarsler ved dobbeltbooking, reservation af biler/maskiner,
ikke-planlagte opgaver, kompetencebaseret planlægning, afhængigheder
mellem opgaver, sammenligning planlagt vs. faktisk tid.

**Egen idé (ejeren):** forsinket vinduesleverance (3 dage) → systemet
viser hvilke medarbejdere/opgaver der rammes, og foreslår ny plan.

## 6. Tidsregistrering, løn og bonus

**Bevar eksisterende bonusberegning** (`lib/time-balance.ts`, verificeret
korrekt ovenfor — ekstraarbejde må fortsat holdes udenfor
produktionsbonussen). Tilføj: start/stopur, overarbejde, køretid,
kilometergodtgørelse, løntillæg, forskellige timelønninger/
faktureringssatser, sygdom/ferie, skoleophold for lærlinge, afvisning af
timer m. begrundelse, automatisk låsning af godkendte perioder,
lønintegration, akkordberegning, fordeling af bonus mellem medarbejdere,
individuelle arbejdstidsmål.

## 7. Ekstraarbejde — høj prioritet

Eksisterende struktur (timer, billeder, placeringer, status) er kun
skelettet (bekræftet: `extra_work_cases` har kun title/description/
status i dag). Videreudvikl til:

```
Tømreren opdager ekstraarbejde
  → Tager billeder og skriver beskrivelse
  → Mester modtager notifikation
  → Mester beregner pris og ekstra tid
  → Kunden modtager digital aftaleseddel
  → Kunden accepterer eller afviser
  → Arbejdet udføres og dokumenteres
  → Godkendt arbejde kommer på fakturakladden
  → Betaling registreres
```

Hver ekstraopgave skal have: eget nummer, projekt/placering, årsag,
beskrivelse, dokumentation før/efter, estimerede/faktiske timer,
materialeforbrug, tilbudt pris, tidsmæssig konsekvens, kundens svar,
accepteret dokumentversion, faktureringsstatus.

Dashboard-eksempel:

| Status | Eksempel |
|---|---|
| Afventer prisberegning | 4 opgaver |
| Afventer kundegodkendelse | 28.500 kr. |
| Godkendt og ikke udført | 42.000 kr. |
| Udført og ikke faktureret | 67.000 kr. |
| Faktureret | 145.000 kr. |

## 8. Materialer, grossister og lagerstyring

Udvid fra ren anmodnings-/godkendelsesflow til: varekatalog,
grossistpriser, rabatfiler, favoritter, stregkodescanner, indkøbskurv,
leveringsstatus, materialeforbrug, returvarer, spild, lager (på lager +
i biler), EDI (elektroniske leverandørfakturaer), prisovervågning.

Relevante grossister (fra "Ordrestyring"s oversigt): STARK, Bygma,
Davidsen, Carl Ras, XL-BYG, Johannes Fog, Würth, Ahlsell, Lemvigh-Müller
(29 identificeret i alt — konkret prisadgang/integration aftales med
hver enkelt leverandør separat).

**Egen idé (ejeren):** automatisk kontrol af hele materialeforbruget —
100 bestilt, 100 modtaget, 85 brugt, 10 returneret, 5 kasseret, alt skal
kunne redegøres for.

## 9. Kvalitetssikring

Skemadesigner (felttyper, billeder, tabeller, påkrævede besvarelser,
underskrifter) + branchespecifikke skabeloner: tagkonstruktion,
tagbeklædning, dampspærre, isolering, vinduesmontage, dørmontage,
gulvlægning, trækonstruktioner, indvendige vægge, gipsarbejde,
terrasser, facadebeklædning, køkkenmontage, fugtmåling, afleveringskontrol.

Kontrolpunkter godkendes af ansvarlig fagperson. Eksempel ved lukning af
væg: foto af isolering, foto af dampspærre, dokumentation af samlinger,
målinger, godkendelse af kontrolpunkter, registrering af afvigelser. Et
ikke-godkendt kontrolpunkt opretter automatisk en mangel med ansvarlig +
deadline. Ved projektafslutning genereres en samlet afleveringsrapport.

## 10. Økonomi og fakturering

Det største nye udviklingsområde i forhold til i dag.

**Fakturering:** kladder, fakturering fra tilbud/timer/materialeforbrug,
fastpris, regningsarbejde, aconto, stadefakturering, faktureringsplaner,
kreditnotaer, elektroniske fakturaer, betalingslinks, betalingsstatus,
regnskabsintegration, kontrol for dobbeltfakturering.

**Leverandørfakturaer:** digital bilagsindbakke, automatisk
dokumentaflæsning, fordeling mellem projekter, godkendelse (inkl.
delgodkendelse), automatisk match med ordrenummer, kontrol af
indkøbspriser, dubletkontrol, kontrol af manglende kreditnotaer.

**Projektøkonomi** — eget dashboard pr. projekt, helt ned på
etape/blok-niveau:

| Nøgletal | Budget | Faktisk | Afvigelse |
|---|---|---|---|
| Arbejdsløn | 200.000 | 220.000 | −20.000 |
| Materialer | 300.000 | 285.000 | +15.000 |
| Underentreprise | 100.000 | 110.000 | −10.000 |
| **Samlede omkostninger** | **600.000** | **615.000** | **−15.000** |

Ved salgspris 850.000 kr. ekskl. moms → dækningsbidrag 235.000 kr.
(27,65 % dækningsgrad), forudsat de viste omkostninger er de samlede
variable omkostninger.

## 11. Tømrer-specifikke idéer (ejerens egne)

| Funktion | Beskrivelse |
|---|---|
| Vinduesberegner | Hulmål, bestillingsmål, farve, åbningsretning |
| Træberegner | Nødvendige længder, dimensioner, mængder |
| Skæreliste | Optimér udnyttelse af indkøbte trælængder |
| Resttræregister | Genbrug overskydende træ fra andre projekter |
| Pladeberegner | Gips, krydsfiner, andre pladematerialer |
| Terrasseberegner | Brædder, strøer, befæstelse |
| Tagberegner | Areal og materialebehov |
| Digital plantegning | Mangler/opgaver direkte på tegningen |
| Tegningsrevisioner | Sikrer arbejde efter nyeste tegning |
| Fugtmålinger | Dokumentation pr. bygningsdel |
| Vejrvarsling | Advarsel ved vejr der påvirker planlagt arbejde |
| Byggedagbog | Automatisk kladde: dagens aktivitet + billeder |
| Lærlingemodul | Kompetencer, oplæring, feedback |
| Garantioversigt | Garantiperioder og reklamationer |
| Værktøjsregister | QR-koder, ansvarlig medarbejder |
| Produktdokumentation | Datablade, garantier, miljøvaredeklarationer |
| Leverancer pr. bolig | Materialestyring ned på husnummer |
| Spildtidsregistrering | Ventetid: materialer, vejrlig, andre fag |

**Favorit til større byggeprojekter** — automatisk fremdriftsoversigt for
f.eks. 50 rækkehuse, med et grid (bolig × fase: skelet/tag/vinduer/
isolering/gips/aflevering) farvekodet 🟢 Færdig / 🟡 I gang / 🔴 Blokeret /
⚪ Ikke startet — klik på rødt felt viser årsag. Systemet beregner også:
gennemsnitlige timer pr. bolig, forventet færdiggørelsesdato,
materialeforbrug pr. bolig, afvigelse fra timebudget, potentiel bonus,
forventet økonomisk resultat. Passer godt med den eksisterende
Etape/Blok-struktur.

## 12. AI-funktioner

**AI for mester** (spørgsmål i fritekst): "Hvilke projekter er ved at
overskride deres budget?", "Hvor mange penge mangler vi at fakturere?",
"Hvilket projekt har vi tjent mest på i år?", "Hvem har ledig kapacitet
næste uge?", "Hvor mange timer brugte vi i gennemsnit på de sidste ti
rækkehuse?"

**AI for tømreren** (tale → struktureret registrering): fx "Jeg har
arbejdet syv timer på blok A, hus 14. To af timerne var ekstraarbejde på
grund af en beskadiget konstruktion. Jeg brugte seks reglar og to
gipsplader." → forslag med 5 produktionstimer, 2 ekstraarbejdstimer, 6
reglar, 2 gipsplader, projektnote, forslag til ekstraarbejdssag — som
medarbejderen gennemgår og godkender.

**Andre AI-idéer:** automatisk tilbudskladde, aflæsning af
leverandørfakturaer, opsummering af byggemøder, automatisk byggedagbog,
forslag til tidsplan, identifikation af budgetoverskridelser,
sammenligning af tidligere projekter, søgning i projektdokumenter,
oversættelse til udenlandske medarbejdere, identifikation af manglende
dokumentation.

## 13. Integrationer (prioriteret)

| Prioritet | Integration | Formål |
|---|---|---|
| 1 | e-conomic eller Dinero | Regnskab |
| 1 | DataLøn, Danløn eller Zenegy | Løn |
| 1 | Virksomhedens primære trælast | Materialer og priser |
| 2 | KlarPris | Indkøb |
| 2 | Rackbeat | Lagerstyring |
| 2 | KlarCalc | Tilbudsberegning |
| 2 | Betalingsudbyder | Kort og MobilePay |
| 2 | Google Maps | Navigation |
| 3 | Microsoft 365 | Dokumenter og kalender |
| 3 | GPS-leverandører | Flådestyring |
| 3 | PARKPARK | Parkering |
| 3 | Anmeld Håndværker | Kundeanmeldelser |

(22 integrationssider identificeret hos "Ordrestyring" i alt — konkret
API-adgang/kommercielle vilkår undersøges separat pr. leverandør.)

## 14. Prioritering og faseplan (ejerens egen)

248 funktionspunkter i alt, opdelt:

| Prioritet | Antal | Formål |
|---|---|---|
| P0 | 40 | Bevar eksisterende funktioner, etabler sikker flytning |
| P1 | 101 | Nye centrale forretningsfunktioner |
| P2 | 98 | Udvidelser og effektivisering |
| P3 | 9 | Valgfrie specialmoduler |

**Fase 1 – Fundamentet** (= Phase 1 + Phase 5 i den godkendte
infrastruktur-roadmap, se status-afsnit øverst): nyt repository ✅, ny
database ✅, flere virksomheder, nye brugerroller, rettighedsstyring,
privat filopbevaring, genbrug af eksisterende funktioner ✅,
sikkerhedskopiering, importværktøj til Normann & Hansen.

**Fase 2 – Den første komplette byggesag** (22 udvalgte pilotfunktioner):

```
Kunde → Besigtigelse og opmåling → Tilbudsberegning → Kundegodkendelse
→ Projektoprettelse → Planlægning → Timer og materialer → Ekstraarbejde
→ Kvalitetssikring → Aflevering → Fakturakladde → Regnskab
```

---

## 15. Idéer tilføjet undervejs (Claude, 2026-12-24)

Ikke fra ejerens oprindelige liste — rejst som supplement, endnu ikke
prioriteret:

- **Modul-tilvalg som rigtigt feature-flag-/abonnementssystem.**
  "Aktiver/deaktiver pr. virksomhed" er reelt en plan-/billing-mekanisme,
  hvis Nogh nogensinde sælges til andre end N&H — bør designes sådan fra
  start, ikke som efterrationalisering.
- **Arkitekturvalg: kundegodkendelse via rigtig login eller
  engangslink?** Tilbud, ekstraarbejde og afleveringsrapport skal alle
  kunne godkendes digitalt af kunden — men skal kunden have en konto,
  eller et sikkert engangslink pr. dokument? Påvirker auth-designet
  fundamentalt, bør afklares inden CRM/tilbud bygges.
- **Digital underskrift** (Penneo/Criipto, eller en simpel indbygget
  løsning) til de samme godkendelsesmomenter.
- **Underentreprenør som rigtig brugerrolle** med begrænset adgang til
  udvalgte projekter — ikke kun en tekstlinje i et tilbud.
- **Service/syn/kalibrering** under "Biler og værktøj" — nævnt som
  menupunkt, ikke udfoldet: service-påmindelser, synsdatoer, kalibrering.
- **Systembred ændringslog**, udover projektets egen Historik-fane —
  vigtigt når rigtige penge/fakturering kommer ind i billedet.
- **Offline-understøttelse (PWA)** til tømrere på byggepladser uden god
  dækning — allerede nævnt som fremtidigt arbejde i `CLAUDE.md`s
  "Not built yet"-afsnit (før denne vision fandtes).
