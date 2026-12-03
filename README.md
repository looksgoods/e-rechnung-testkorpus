# e-rechnung-testkorpus

Testrechnungen für XRechnung und ZUGFeRD/Factur-X: **8 gültige Beispiele und 18 absichtlich fehlerhafte**, jeweils mit der Regel, gegen die sie verstoßen. Gedacht für alle, die einen Rechnungs-Import, einen Viewer oder einen Validator bauen und testen wollen, wie ihr Programm mit typischen Fehlern aus der Praxis umgeht.

*English summary below.*

Alle Firmen, Adressen, Steuernummern und Beträge sind erfunden. Die IBANs sind bekannte Beispiel-IBANs.

## Inhalt

| Datei | Gültig | Was drinsteckt | Erwarteter Verstoß |
|---|---|---|---|
| `positiv/p01-xrechnung-cii-rechnung.xml` | ja | XRechnung 3.0 CII, 7 % und 19 %, Leitweg-ID | – |
| `positiv/p02-xrechnung-ubl-rechnung.xml` | ja | dieselbe Rechnung in UBL | – |
| `positiv/p03-xrechnung-ubl-gutschrift.xml` | ja | UBL CreditNote (381) mit Bezug auf die Vorrechnung | – |
| `positiv/p04-xrechnung-cii-nachlass-zuschlag.xml` | ja | Nachlass und Versandzuschlag auf Belegebene | – |
| `positiv/p05-en16931-cii-reverse-charge.xml` | ja | Lieferung nach Österreich, Kategorie AE | – |
| `positiv/p06-xrechnung-cii-kleinunternehmer.xml` | ja | § 19 UStG, Kategorie E, Steuernummer + Verkäuferkennung | – |
| `positiv/p07-xrechnung-cii-mit-anhang.xml` | ja | eingebetteter Lieferschein (CSV) | – |
| `positiv/p08-zugferd-en16931.pdf` | ja | PDF mit eingebetteter `factur-x.xml`, Profil EN 16931 | – |
| `negativ/n01-summe-positionen-falsch.xml` | nein | Positionssumme im Kopf 10 € zu hoch | BR-CO-10 |
| `negativ/n02-steuerbetrag-zahlendreher.xml` | nein | USt 12,42 statt 21,42 | BR-CO-17 |
| `negativ/n03-bruttobetrag-falsch.xml` | nein | Brutto 1 € zu hoch | BR-CO-15 |
| `negativ/n04-iban-pruefziffer-falsch.xml` | nein | IBAN mit vertauschten Ziffern | keine EN-Regel, Prüfziffer ISO 13616 |
| `negativ/n05-ohne-ust-id-und-steuernummer.xml` | nein | Regelsteuersatz ohne USt-IdNr./Steuernummer | BR-S-02 |
| `negativ/n06-xrechnung-ohne-leitweg-id.xml` | nein | XRechnung ohne Käuferreferenz | BR-DE-15 |
| `negativ/n07-ubl-ohne-leitweg-id.xml` | nein | wie n06 in UBL | BR-DE-15 |
| `negativ/n08-leitweg-id-pruefziffer-falsch.xml` | nein | Leitweg-ID mit falscher Prüfziffer | keine Schematron-Regel, Prüfziffer laut KoSIT-Formatspezifikation |
| `negativ/n09-ohne-lieferdatum.xml` | nein | kein Leistungsdatum, kein Zeitraum | § 14 Abs. 4 Nr. 6 UStG |
| `negativ/n10-reverse-charge-ohne-befreiungsgrund.xml` | nein | AE ohne Befreiungsgrund | BR-AE-10 |
| `negativ/n11-ubl-summe-positionen-falsch.xml` | nein | wie n01 in UBL | BR-CO-10 |
| `negativ/n12-profil-minimum.xml` | nein | Profil MINIMUM, keine Positionen | in DE keine E-Rechnung (BMF 15.10.2024) |
| `negativ/n13-profil-basic-wl.xml` | nein | Profil BASIC WL, keine Positionen | in DE keine E-Rechnung (BMF 15.10.2024) |
| `negativ/n14-zugferd-1.xml` | nein | ZUGFeRD 1.0 | nicht EN-16931-konform |
| `negativ/n15-xml-abgeschnitten.xml` | nein | abgebrochener Download | kein wohlgeformtes XML |
| `negativ/n16-keine-rechnung.xml` | nein | UBL-Bestellung statt Rechnung | kein Rechnungsformat |
| `negativ/n17-pdf-ohne-xml.pdf` | nein | PDF ohne eingebettete XML | keine E-Rechnung (§ 14 Abs. 1 UStG) |
| `negativ/n18-kleinunternehmer-ohne-verkaeuferkennung.xml` | nein | nur Steuernummer, keine BT-29/30/31 | BR-CO-26 |

Maschinenlesbar steht das alles in [`korpus.json`](korpus.json).

## Wie die Erwartungen geprüft sind

- `npm test` liest jede Datei mit [`xrechnung-reader`](https://github.com/looksgoods/xrechnung-reader) und prüft, dass gültige Dateien keinen Fehler melden und jede fehlerhafte Datei genau den erwarteten Befund auslöst.
- Die Regelnummern (BR-…) stammen aus EN 16931 und den XRechnung-Geschäftsregeln.
- **Offizielle Prüfung (03.12.2026):** Alle 25 XML-Dateien (bei `p08` die eingebettete `factur-x.xml`) sind mit dem [KoSIT-Validator](https://github.com/itplr-kosit/validator) 1.6.3 und der [XRechnung-Konfiguration](https://github.com/itplr-kosit/validator-configuration-xrechnung) 3.0.2 (2026-08-31) geprüft. Alle 8 gültigen Dateien werden akzeptiert. Jede erwartete BR-Regel wird von KoSIT als Fehler gemeldet, ohne Abweichung. Ergebnis je Datei: `kosit-ergebnis.json`.
  - Von KoSIT **akzeptiert**, obwohl fehlerhaft: `n04` (nur Warnung BR-DE-19), `n08` (Leitweg-Prüfziffer prüft das Schematron nicht) und `n09` (nur Hinweis BR-DE-TMP-32, die Pflicht kommt aus dem UStG). Genau dafür sind diese Fälle im Korpus.
  - BR-CO-17 hat im offiziellen Schematron 1 EUR Rundungstoleranz. Deshalb weicht der Steuerbetrag in `n02` um mehr als 1 EUR ab.
  - Nachprüfen: `java -jar validator-1.6.3-standalone.jar -s <konfig>/scenarios.xml -r <konfig> -o <bericht> positiv/*.xml negativ/*.xml`, dann `python tools/kosit-auswerten.py <bericht> "KoSIT Validator 1.6.3" "XRechnung 3.0.2 2026-08-31"`. Unter Windows ohne Konsole die Standardeingabe umleiten (`< leer.txt`), sonst bricht der Validator mit „Unzulässige Funktion“ ab.
- `p08-zugferd-en16931.pdf` ist **nicht PDF/A-3-konform**. Die Datei testet die XML-Extraktion, nicht die PDF-Archivtauglichkeit.

## Neu erzeugen

```bash
npm install
npm run build   # schreibt positiv/, negativ/, korpus.json
npm test
```

Alle Dateien entstehen aus einem gemeinsamen Datenmodell in [`tools/build.js`](tools/build.js). Ein neuer Fall ist ein Eintrag in `CASES`.

## Lizenz

- Testdateien und `korpus.json`: [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/deed.de). Namensnennung: „e-rechnung-testkorpus, Looks Einkaufs & Verwaltungs GmbH, looksgoods.de“.
- Code in `tools/` und `test/`: MIT.

Online ansehen lassen sich alle Dateien im [E-Rechnung-Viewer auf looksgoods.de](https://looksgoods.de/e-rechnung-viewer/). Die Rechnung wird dabei nicht hochgeladen.

---

## English summary

Test invoices for German e-invoicing (XRechnung 3.0 in CII and UBL, ZUGFeRD 2 / Factur-X): 8 valid files and 18 deliberately broken ones, each annotated with the EN 16931 / XRechnung business rule it violates (BR-CO-10, BR-CO-15, BR-CO-17, BR-CO-26, BR-S-02, BR-AE-10, BR-DE-15 …) or the German legal requirement. All data is fictitious. Expectations are listed in `korpus.json` and checked with `xrechnung-reader` (`npm test`); all XML files were checked with the official KoSIT validator 1.6.3 and the XRechnung 3.0.2 configuration (results in `kosit-ergebnis.json`, no deviations). Data under CC BY 4.0, code under MIT.
