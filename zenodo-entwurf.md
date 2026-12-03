<!-- Entwurf für den Zenodo-Upload. Nicht hochgeladen. Login + Upload: Karsten (vorhandenes Konto), KoSIT-Lauf erledigt (03.12.2026, 0 Abweichungen); fehlt: GitHub-Verknüpfung in Zenodo + Release. -->
# Zenodo-Metadaten

- **Upload type:** Dataset
- **Title:** E-Rechnung-Testkorpus: valid and invalid XRechnung and ZUGFeRD/Factur-X test invoices
- **Creators:** Looks Einkaufs & Verwaltungs GmbH (Organisation; persönlicher Autor nach Karstens Wahl)
- **Version:** 0.1.0
- **License:** Creative Commons Attribution 4.0 International
- **Keywords:** e-invoicing, XRechnung, ZUGFeRD, Factur-X, EN 16931, test data, UBL, CII
- **Language:** deu, eng
- **Related identifiers:**
  - isSupplementTo → GitHub-Release-URL (nach dem Push)
  - isDocumentedBy → https://looksgoods.de/e-rechnung-testkorpus/ (Seite noch zu bauen)
- **Upload:** ZIP des GitHub-Release (oder GitHub-Zenodo-Integration: Repo in Zenodo aktivieren, dann erzeugt jedes Release automatisch eine DOI-Version)

## Description (HTML erlaubt, Links dofollow)

<p>Test invoices for German and European e-invoicing: 8 valid examples and 18 deliberately broken ones (XRechnung 3.0 in CII and UBL syntax, ZUGFeRD 2 / Factur-X PDF). Each broken file is annotated with the EN 16931 or XRechnung business rule it violates (e.g. BR-CO-10, BR-CO-15, BR-CO-17, BR-CO-26, BR-S-02, BR-AE-10, BR-DE-15) or the German legal requirement (§ 14 UStG, BMF letter of 15 Oct 2024). Machine-readable expectations are in <code>korpus.json</code>.</p>
<p>All companies, addresses, tax numbers and amounts are fictitious. The files are generated from one data model (<code>tools/build.js</code>) and checked with the open-source parser <a href="https://github.com/looksgoods/xrechnung-reader">xrechnung-reader</a> and the official KoSIT validator 1.6.3 with the XRechnung 3.0.2 configuration (no deviations, see <code>kosit-ergebnis.json</code>).</p>
<p>View any of the files without uploading them: <a href="https://looksgoods.de/e-rechnung-viewer/">E-Rechnung-Viewer on looksgoods.de</a>.</p>
