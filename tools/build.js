#!/usr/bin/env node
/* Erzeugt den Testkorpus aus einem gemeinsamen Datenmodell.
   node tools/build.js  → positiv/, negativ/, korpus.json
   Alle Firmen, Adressen, Steuer-IDs und Beträge sind erfunden. IBANs mit gültiger Prüfziffer sind bekannte Beispiel-IBANs. */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { PDFDocument, StandardFonts, rgb, AFRelationship } = require('pdf-lib');

const ROOT = path.join(__dirname, '..');
const r2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;
const a = (n) => r2(n).toFixed(2);
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const d102 = (iso) => iso.replace(/-/g, '');

const SPEC = {
  xrechnung: 'urn:cen.eu:en16931:2017#compliant#urn:xeinkauf.de:kosit:xrechnung_3.0',
  en16931: 'urn:cen.eu:en16931:2017',
  extended: 'urn:cen.eu:en16931:2017#conformant#urn:factur-x.eu:1p0:extended',
  basicwl: 'urn:factur-x.eu:1p0:basicwl',
  minimum: 'urn:factur-x.eu:1p0:minimum',
};
const PEPPOL = 'urn:fdc:peppol.eu:2017:poacc:billing:01:1.0';

/* ---------- Grunddaten ---------- */
const SELLER = {
  name: 'Musterbäckerei Beispiel GmbH', street: 'Backstraße 1', postcode: '12345', city: 'Musterstadt', country: 'DE',
  vatId: 'DE000000000', taxNumber: null, legal: 'HRB 000000', contact: 'Erika Muster', phone: '+49 000 000000',
  email: 'rechnung@example.org', eaddr: 'rechnung@example.org',
};
const BUYER_PUBLIC = {
  name: 'Stadtverwaltung Beispielstadt, Kantine', street: 'Rathausplatz 1', postcode: '12345', city: 'Beispielstadt', country: 'DE',
  eaddr: 'rechnungseingang@example.net',
};
const BUYER_B2B = { name: 'Dorfladen Beispiel e. K.', street: 'Marktplatz 3', postcode: '12345', city: 'Musterstadt', country: 'DE', eaddr: 'einkauf@example.net' };
const BUYER_AT = { name: 'Beispiel Handels GmbH', street: 'Hauptplatz 5', postcode: '6900', city: 'Bregenz', country: 'AT', vatId: 'ATU00000000', eaddr: 'office@example.com' };
const LINES = [
  { id: '1', sku: 'B-100', name: 'Bauernbrot 1 kg', qty: 120, unit: 'H87', price: 2.1, cat: 'S', rate: 7 },
  { id: '2', sku: 'B-210', name: 'Laugenbrezel', qty: 120, unit: 'H87', price: 0.45, cat: 'S', rate: 7 },
  { id: '3', sku: 'V-030', name: 'Papiertragetaschen, Pack zu 250', qty: 2, unit: 'XPK', price: 12.5, cat: 'S', rate: 19 },
];

function base(over) {
  return Object.assign({
    syntax: 'cii', doc: 'invoice', typeCode: '380', spec: SPEC.xrechnung, process: PEPPOL,
    number: 'RE-2026-0815', issue: '2026-11-02', delivery: '2026-10-31', due: '2026-11-16', currency: 'EUR',
    note: 'Lieferung frei Haus.', buyerRef: '04011000-12345-03', order: 'BE-4711',
    seller: SELLER, buyer: BUYER_PUBLIC, lines: LINES, allowances: [], iban: 'DE02120300000000202051',
    terms: 'Zahlbar innerhalb von 14 Tagen ohne Abzug.', exemption: {}, attachments: [], precedingInvoice: null,
    override: {},
  }, over);
}

/* ---------- Rechnen ---------- */
function totals(d) {
  const lines = d.lines.map((l) => Object.assign({}, l, { net: r2(l.qty * l.price) }));
  const lineSum = r2(lines.reduce((s, l) => s + l.net, 0));
  const allow = r2(d.allowances.filter((z) => !z.charge).reduce((s, z) => s + z.amount, 0));
  const charge = r2(d.allowances.filter((z) => z.charge).reduce((s, z) => s + z.amount, 0));
  const groups = new Map();
  const put = (cat, rate, amt) => { const k = cat + '/' + rate; const g = groups.get(k) || { cat, rate, base: 0 }; g.base = r2(g.base + amt); groups.set(k, g); };
  lines.forEach((l) => put(l.cat, l.rate, l.net));
  d.allowances.forEach((z) => put(z.cat, z.rate, z.charge ? z.amount : -z.amount));
  const taxes = [...groups.values()].map((g) => Object.assign(g, { amount: r2(g.base * g.rate / 100), reason: d.exemption[g.cat] && d.exemption[g.cat].text, reasonCode: d.exemption[g.cat] && d.exemption[g.cat].code }));
  const net = r2(lineSum - allow + charge);
  const tax = r2(taxes.reduce((s, t) => s + t.amount, 0));
  const t = { lines, lineSum, allow, charge, taxes, net, tax, gross: r2(net + tax), prepaid: 0 };
  t.due = r2(t.gross - t.prepaid);
  // gezielte Fehler für Negativbeispiele
  const o = d.override;
  if (o.lineSum != null) t.lineSum = o.lineSum;
  if (o.taxAmount) t.taxes.forEach((x) => { if (x.rate === o.taxAmount.rate) x.amount = o.taxAmount.value; });
  if (o.taxAmount) { t.tax = r2(t.taxes.reduce((s, x) => s + x.amount, 0)); t.gross = r2(t.net + t.tax); t.due = t.gross; }
  if (o.gross != null) { t.gross = o.gross; t.due = o.gross; }
  return t;
}

/* ---------- CII ---------- */
function ciiParty(tag, p, withTax) {
  let x = `      <ram:${tag}>\n` + (p.id ? `        <ram:ID>${esc(p.id)}</ram:ID>\n` : '') + `        <ram:Name>${esc(p.name)}</ram:Name>\n`;
  if (p.legal) x += `        <ram:SpecifiedLegalOrganization><ram:ID>${esc(p.legal)}</ram:ID></ram:SpecifiedLegalOrganization>\n`;
  if (p.contact) x += `        <ram:DefinedTradeContact>\n          <ram:PersonName>${esc(p.contact)}</ram:PersonName>\n          <ram:TelephoneUniversalCommunication><ram:CompleteNumber>${esc(p.phone)}</ram:CompleteNumber></ram:TelephoneUniversalCommunication>\n          <ram:EmailURIUniversalCommunication><ram:URIID>${esc(p.email)}</ram:URIID></ram:EmailURIUniversalCommunication>\n        </ram:DefinedTradeContact>\n`;
  x += `        <ram:PostalTradeAddress><ram:PostcodeCode>${p.postcode}</ram:PostcodeCode><ram:LineOne>${esc(p.street)}</ram:LineOne><ram:CityName>${esc(p.city)}</ram:CityName><ram:CountryID>${p.country}</ram:CountryID></ram:PostalTradeAddress>\n`;
  if (p.eaddr) x += `        <ram:URIUniversalCommunication><ram:URIID schemeID="EM">${esc(p.eaddr)}</ram:URIID></ram:URIUniversalCommunication>\n`;
  if (withTax && p.taxNumber) x += `        <ram:SpecifiedTaxRegistration><ram:ID schemeID="FC">${esc(p.taxNumber)}</ram:ID></ram:SpecifiedTaxRegistration>\n`;
  if (withTax && p.vatId) x += `        <ram:SpecifiedTaxRegistration><ram:ID schemeID="VA">${esc(p.vatId)}</ram:ID></ram:SpecifiedTaxRegistration>\n`;
  return x + `      </ram:${tag}>\n`;
}

function cii(d) {
  const t = totals(d);
  const noLines = /minimum|basicwl/.test(d.spec);
  let x = `<?xml version="1.0" encoding="UTF-8"?>\n<!-- e-rechnung-testkorpus (looksgoods.de): ${esc(d.comment)} Alle Daten erfunden. CC BY 4.0 -->\n`;
  x += `<rsm:CrossIndustryInvoice xmlns:rsm="urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100" xmlns:ram="urn:un:unece:uncefact:data:standard:ReusableAggregateBusinessInformationEntity:100" xmlns:udt="urn:un:unece:uncefact:data:standard:UnqualifiedDataType:100" xmlns:qdt="urn:un:unece:uncefact:data:standard:QualifiedDataType:100">\n`;
  x += `  <rsm:ExchangedDocumentContext>\n`;
  if (d.process) x += `    <ram:BusinessProcessSpecifiedDocumentContextParameter><ram:ID>${d.process}</ram:ID></ram:BusinessProcessSpecifiedDocumentContextParameter>\n`;
  x += `    <ram:GuidelineSpecifiedDocumentContextParameter><ram:ID>${d.spec}</ram:ID></ram:GuidelineSpecifiedDocumentContextParameter>\n  </rsm:ExchangedDocumentContext>\n`;
  x += `  <rsm:ExchangedDocument>\n    <ram:ID>${d.number}</ram:ID>\n    <ram:TypeCode>${d.typeCode}</ram:TypeCode>\n    <ram:IssueDateTime><udt:DateTimeString format="102">${d102(d.issue)}</udt:DateTimeString></ram:IssueDateTime>\n`;
  if (d.note) x += `    <ram:IncludedNote><ram:Content>${esc(d.note)}</ram:Content></ram:IncludedNote>\n`;
  x += `  </rsm:ExchangedDocument>\n  <rsm:SupplyChainTradeTransaction>\n`;
  if (!noLines) t.lines.forEach((l) => {
    x += `    <ram:IncludedSupplyChainTradeLineItem>\n      <ram:AssociatedDocumentLineDocument><ram:LineID>${l.id}</ram:LineID></ram:AssociatedDocumentLineDocument>\n`;
    x += `      <ram:SpecifiedTradeProduct><ram:SellerAssignedID>${l.sku}</ram:SellerAssignedID><ram:Name>${esc(l.name)}</ram:Name></ram:SpecifiedTradeProduct>\n`;
    x += `      <ram:SpecifiedLineTradeAgreement><ram:NetPriceProductTradePrice><ram:ChargeAmount>${a(l.price)}</ram:ChargeAmount></ram:NetPriceProductTradePrice></ram:SpecifiedLineTradeAgreement>\n`;
    x += `      <ram:SpecifiedLineTradeDelivery><ram:BilledQuantity unitCode="${l.unit}">${l.qty}</ram:BilledQuantity></ram:SpecifiedLineTradeDelivery>\n`;
    x += `      <ram:SpecifiedLineTradeSettlement>\n        <ram:ApplicableTradeTax><ram:TypeCode>VAT</ram:TypeCode><ram:CategoryCode>${l.cat}</ram:CategoryCode><ram:RateApplicablePercent>${l.rate}</ram:RateApplicablePercent></ram:ApplicableTradeTax>\n`;
    x += `        <ram:SpecifiedTradeSettlementLineMonetarySummation><ram:LineTotalAmount>${a(l.net)}</ram:LineTotalAmount></ram:SpecifiedTradeSettlementLineMonetarySummation>\n      </ram:SpecifiedLineTradeSettlement>\n    </ram:IncludedSupplyChainTradeLineItem>\n`;
  });
  x += `    <ram:ApplicableHeaderTradeAgreement>\n`;
  if (d.buyerRef) x += `      <ram:BuyerReference>${esc(d.buyerRef)}</ram:BuyerReference>\n`;
  x += ciiParty('SellerTradeParty', d.seller, true) + ciiParty('BuyerTradeParty', d.buyer, true);
  if (d.order && !noLines) x += `      <ram:BuyerOrderReferencedDocument><ram:IssuerAssignedID>${esc(d.order)}</ram:IssuerAssignedID></ram:BuyerOrderReferencedDocument>\n`;
  d.attachments.forEach((f) => {
    x += `      <ram:AdditionalReferencedDocument>\n        <ram:IssuerAssignedID>${esc(f.id)}</ram:IssuerAssignedID>\n        <ram:TypeCode>916</ram:TypeCode>\n        <ram:Name>${esc(f.description)}</ram:Name>\n        <ram:AttachmentBinaryObject mimeCode="${f.mime}" filename="${esc(f.filename)}">${Buffer.from(f.content, 'utf8').toString('base64')}</ram:AttachmentBinaryObject>\n      </ram:AdditionalReferencedDocument>\n`;
  });
  x += `    </ram:ApplicableHeaderTradeAgreement>\n    <ram:ApplicableHeaderTradeDelivery>\n`;
  if (d.delivery) x += `      <ram:ActualDeliverySupplyChainEvent><ram:OccurrenceDateTime><udt:DateTimeString format="102">${d102(d.delivery)}</udt:DateTimeString></ram:OccurrenceDateTime></ram:ActualDeliverySupplyChainEvent>\n`;
  x += `    </ram:ApplicableHeaderTradeDelivery>\n    <ram:ApplicableHeaderTradeSettlement>\n`;
  x += `      <ram:InvoiceCurrencyCode>${d.currency}</ram:InvoiceCurrencyCode>\n`;
  if (d.iban) x += `      <ram:SpecifiedTradeSettlementPaymentMeans>\n        <ram:TypeCode>58</ram:TypeCode>\n        <ram:PayeePartyCreditorFinancialAccount><ram:IBANID>${d.iban}</ram:IBANID><ram:AccountName>${esc(d.seller.name)}</ram:AccountName></ram:PayeePartyCreditorFinancialAccount>\n      </ram:SpecifiedTradeSettlementPaymentMeans>\n`;
  t.taxes.forEach((g) => {
    x += `      <ram:ApplicableTradeTax><ram:CalculatedAmount>${a(g.amount)}</ram:CalculatedAmount><ram:TypeCode>VAT</ram:TypeCode>`;
    if (g.reason) x += `<ram:ExemptionReason>${esc(g.reason)}</ram:ExemptionReason>`;
    x += `<ram:BasisAmount>${a(g.base)}</ram:BasisAmount><ram:CategoryCode>${g.cat}</ram:CategoryCode>`;
    if (g.reasonCode) x += `<ram:ExemptionReasonCode>${g.reasonCode}</ram:ExemptionReasonCode>`;
    x += `<ram:RateApplicablePercent>${g.rate}</ram:RateApplicablePercent></ram:ApplicableTradeTax>\n`;
  });
  d.allowances.forEach((z) => {
    x += `      <ram:SpecifiedTradeAllowanceCharge>\n        <ram:ChargeIndicator><udt:Indicator>${z.charge ? 'true' : 'false'}</udt:Indicator></ram:ChargeIndicator>\n        <ram:ActualAmount>${a(z.amount)}</ram:ActualAmount>\n        <ram:Reason>${esc(z.reason)}</ram:Reason>\n`;
    x += `        <ram:CategoryTradeTax><ram:TypeCode>VAT</ram:TypeCode><ram:CategoryCode>${z.cat}</ram:CategoryCode><ram:RateApplicablePercent>${z.rate}</ram:RateApplicablePercent></ram:CategoryTradeTax>\n      </ram:SpecifiedTradeAllowanceCharge>\n`;
  });
  if (d.terms || d.due) {
    x += `      <ram:SpecifiedTradePaymentTerms>\n`;
    if (d.terms) x += `        <ram:Description>${esc(d.terms)}</ram:Description>\n`;
    if (d.due) x += `        <ram:DueDateDateTime><udt:DateTimeString format="102">${d102(d.due)}</udt:DateTimeString></ram:DueDateDateTime>\n`;
    x += `      </ram:SpecifiedTradePaymentTerms>\n`;
  }
  x += `      <ram:SpecifiedTradeSettlementHeaderMonetarySummation>\n`;
  if (!noLines) x += `        <ram:LineTotalAmount>${a(t.lineSum)}</ram:LineTotalAmount>\n        <ram:ChargeTotalAmount>${a(t.charge)}</ram:ChargeTotalAmount>\n        <ram:AllowanceTotalAmount>${a(t.allow)}</ram:AllowanceTotalAmount>\n`;
  x += `        <ram:TaxBasisTotalAmount>${a(t.net)}</ram:TaxBasisTotalAmount>\n        <ram:TaxTotalAmount currencyID="${d.currency}">${a(t.tax)}</ram:TaxTotalAmount>\n        <ram:GrandTotalAmount>${a(t.gross)}</ram:GrandTotalAmount>\n`;
  if (!noLines) x += `        <ram:TotalPrepaidAmount>${a(t.prepaid)}</ram:TotalPrepaidAmount>\n`;
  x += `        <ram:DuePayableAmount>${a(t.due)}</ram:DuePayableAmount>\n      </ram:SpecifiedTradeSettlementHeaderMonetarySummation>\n`;
  x += `    </ram:ApplicableHeaderTradeSettlement>\n  </rsm:SupplyChainTradeTransaction>\n</rsm:CrossIndustryInvoice>\n`;
  return x;
}

/* ---------- UBL ---------- */
function ublParty(tag, p) {
  let x = `  <cac:${tag}><cac:Party>\n`;
  if (p.eaddr) x += `    <cbc:EndpointID schemeID="EM">${esc(p.eaddr)}</cbc:EndpointID>\n`;
  x += `    <cac:PostalAddress><cbc:StreetName>${esc(p.street)}</cbc:StreetName><cbc:CityName>${esc(p.city)}</cbc:CityName><cbc:PostalZone>${p.postcode}</cbc:PostalZone><cac:Country><cbc:IdentificationCode>${p.country}</cbc:IdentificationCode></cac:Country></cac:PostalAddress>\n`;
  if (p.vatId) x += `    <cac:PartyTaxScheme><cbc:CompanyID>${esc(p.vatId)}</cbc:CompanyID><cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme></cac:PartyTaxScheme>\n`;
  if (p.taxNumber) x += `    <cac:PartyTaxScheme><cbc:CompanyID>${esc(p.taxNumber)}</cbc:CompanyID><cac:TaxScheme><cbc:ID>FC</cbc:ID></cac:TaxScheme></cac:PartyTaxScheme>\n`;
  x += `    <cac:PartyLegalEntity><cbc:RegistrationName>${esc(p.name)}</cbc:RegistrationName>${p.legal ? `<cbc:CompanyID>${esc(p.legal)}</cbc:CompanyID>` : ''}</cac:PartyLegalEntity>\n`;
  if (p.contact) x += `    <cac:Contact><cbc:Name>${esc(p.contact)}</cbc:Name><cbc:Telephone>${esc(p.phone)}</cbc:Telephone><cbc:ElectronicMail>${esc(p.email)}</cbc:ElectronicMail></cac:Contact>\n`;
  return x + `  </cac:Party></cac:${tag}>\n`;
}

function ubl(d) {
  const t = totals(d);
  const cn = d.doc === 'creditnote';
  const R = cn ? 'CreditNote' : 'Invoice', cur = d.currency, m = (n) => `currencyID="${cur}">${a(n)}`;
  let x = `<?xml version="1.0" encoding="UTF-8"?>\n<!-- e-rechnung-testkorpus (looksgoods.de): ${esc(d.comment)} Alle Daten erfunden. CC BY 4.0 -->\n`;
  x += `<ubl:${R} xmlns:ubl="urn:oasis:names:specification:ubl:schema:xsd:${R}-2" xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2" xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2">\n`;
  x += `  <cbc:CustomizationID>${d.spec}</cbc:CustomizationID>\n  <cbc:ProfileID>${d.process}</cbc:ProfileID>\n  <cbc:ID>${d.number}</cbc:ID>\n  <cbc:IssueDate>${d.issue}</cbc:IssueDate>\n`;
  if (!cn && d.due) x += `  <cbc:DueDate>${d.due}</cbc:DueDate>\n`;
  x += cn ? `  <cbc:CreditNoteTypeCode>${d.typeCode}</cbc:CreditNoteTypeCode>\n` : `  <cbc:InvoiceTypeCode>${d.typeCode}</cbc:InvoiceTypeCode>\n`;
  if (d.note) x += `  <cbc:Note>${esc(d.note)}</cbc:Note>\n`;
  x += `  <cbc:DocumentCurrencyCode>${cur}</cbc:DocumentCurrencyCode>\n`;
  if (d.buyerRef) x += `  <cbc:BuyerReference>${esc(d.buyerRef)}</cbc:BuyerReference>\n`;
  if (d.order) x += `  <cac:OrderReference><cbc:ID>${esc(d.order)}</cbc:ID></cac:OrderReference>\n`;
  if (d.precedingInvoice) x += `  <cac:BillingReference><cac:InvoiceDocumentReference><cbc:ID>${esc(d.precedingInvoice.number)}</cbc:ID><cbc:IssueDate>${d.precedingInvoice.date}</cbc:IssueDate></cac:InvoiceDocumentReference></cac:BillingReference>\n`;
  x += ublParty('AccountingSupplierParty', d.seller) + ublParty('AccountingCustomerParty', d.buyer);
  if (d.delivery) x += `  <cac:Delivery><cbc:ActualDeliveryDate>${d.delivery}</cbc:ActualDeliveryDate></cac:Delivery>\n`;
  if (d.iban) x += `  <cac:PaymentMeans><cbc:PaymentMeansCode>${cn ? '30' : '58'}</cbc:PaymentMeansCode><cac:PayeeFinancialAccount><cbc:ID>${d.iban}</cbc:ID><cbc:Name>${esc(d.seller.name)}</cbc:Name></cac:PayeeFinancialAccount></cac:PaymentMeans>\n`;
  if (d.terms) x += `  <cac:PaymentTerms><cbc:Note>${esc(d.terms)}</cbc:Note></cac:PaymentTerms>\n`;
  d.allowances.forEach((z) => { x += `  <cac:AllowanceCharge><cbc:ChargeIndicator>${z.charge}</cbc:ChargeIndicator><cbc:AllowanceChargeReason>${esc(z.reason)}</cbc:AllowanceChargeReason><cbc:Amount ${m(z.amount)}</cbc:Amount><cac:TaxCategory><cbc:ID>${z.cat}</cbc:ID><cbc:Percent>${z.rate}</cbc:Percent><cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme></cac:TaxCategory></cac:AllowanceCharge>\n`; });
  x += `  <cac:TaxTotal>\n    <cbc:TaxAmount ${m(t.tax)}</cbc:TaxAmount>\n`;
  t.taxes.forEach((g) => {
    x += `    <cac:TaxSubtotal><cbc:TaxableAmount ${m(g.base)}</cbc:TaxableAmount><cbc:TaxAmount ${m(g.amount)}</cbc:TaxAmount><cac:TaxCategory><cbc:ID>${g.cat}</cbc:ID><cbc:Percent>${g.rate}</cbc:Percent>`;
    if (g.reasonCode) x += `<cbc:TaxExemptionReasonCode>${g.reasonCode}</cbc:TaxExemptionReasonCode>`;
    if (g.reason) x += `<cbc:TaxExemptionReason>${esc(g.reason)}</cbc:TaxExemptionReason>`;
    x += `<cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme></cac:TaxCategory></cac:TaxSubtotal>\n`;
  });
  x += `  </cac:TaxTotal>\n  <cac:LegalMonetaryTotal>\n    <cbc:LineExtensionAmount ${m(t.lineSum)}</cbc:LineExtensionAmount>\n    <cbc:TaxExclusiveAmount ${m(t.net)}</cbc:TaxExclusiveAmount>\n    <cbc:TaxInclusiveAmount ${m(t.gross)}</cbc:TaxInclusiveAmount>\n`;
  if (t.allow) x += `    <cbc:AllowanceTotalAmount ${m(t.allow)}</cbc:AllowanceTotalAmount>\n`;
  if (t.charge) x += `    <cbc:ChargeTotalAmount ${m(t.charge)}</cbc:ChargeTotalAmount>\n`;
  x += `    <cbc:PayableAmount ${m(t.due)}</cbc:PayableAmount>\n  </cac:LegalMonetaryTotal>\n`;
  const L = cn ? 'CreditNoteLine' : 'InvoiceLine', Q = cn ? 'CreditedQuantity' : 'InvoicedQuantity';
  t.lines.forEach((l) => {
    x += `  <cac:${L}>\n    <cbc:ID>${l.id}</cbc:ID><cbc:${Q} unitCode="${l.unit}">${l.qty}</cbc:${Q}><cbc:LineExtensionAmount ${m(l.net)}</cbc:LineExtensionAmount>\n`;
    x += `    <cac:Item><cbc:Name>${esc(l.name)}</cbc:Name><cac:SellersItemIdentification><cbc:ID>${l.sku}</cbc:ID></cac:SellersItemIdentification><cac:ClassifiedTaxCategory><cbc:ID>${l.cat}</cbc:ID><cbc:Percent>${l.rate}</cbc:Percent><cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme></cac:ClassifiedTaxCategory></cac:Item>\n`;
    x += `    <cac:Price><cbc:PriceAmount ${m(l.price)}</cbc:PriceAmount></cac:Price>\n  </cac:${L}>\n`;
  });
  return x + `</ubl:${R}>\n`;
}

/* ---------- PDF ---------- */
async function pdf(d, xml) {
  const t = d && totals(d);
  const doc = await PDFDocument.create();
  doc.setTitle(d ? `Rechnung ${d.number} (Testkorpus)` : 'Testdokument ohne Rechnungsdaten');
  doc.setAuthor('e-rechnung-testkorpus, looksgoods.de'); doc.setCreator('e-rechnung-testkorpus tools/build.js'); doc.setProducer('pdf-lib');
  doc.setSubject('Testdatei mit erfundenen Daten, CC BY 4.0'); doc.setKeywords(['ZUGFeRD', 'Factur-X', 'Testkorpus']);
  const f = await doc.embedFont(StandardFonts.Helvetica), b = await doc.embedFont(StandardFonts.HelveticaBold);
  const page = doc.addPage([595.28, 841.89]); let y = 790;
  const txt = (s, x, size, font) => page.drawText(s, { x, y, size: size || 10, font: font || f, color: rgb(0.1, 0.1, 0.1) });
  if (!d) { txt('Dieses PDF enthält absichtlich keine eingebettete XML-Rechnung.', 56, 12, b); y -= 20; txt('Negativbeispiel aus dem e-rechnung-testkorpus (looksgoods.de).', 56); }
  else {
    txt(d.seller.name, 56, 14, b); y -= 16; txt(`${d.seller.street}, ${d.seller.postcode} ${d.seller.city}`, 56); y -= 40;
    txt(d.buyer.name, 56); y -= 13; txt(d.buyer.street, 56); y -= 13; txt(`${d.buyer.postcode} ${d.buyer.city}`, 56); y -= 40;
    txt(`Rechnung ${d.number}`, 56, 16, b); txt(`Datum: ${d.issue.split('-').reverse().join('.')}`, 400); y -= 16; txt(`Lieferdatum: ${d.delivery.split('-').reverse().join('.')}`, 400); y -= 30;
    txt('Pos.', 56, 10, b); txt('Bezeichnung', 90, 10, b); txt('Menge', 330, 10, b); txt('Einzelpreis', 390, 10, b); txt('USt', 465, 10, b); txt('Netto', 505, 10, b); y -= 16;
    t.lines.forEach((l) => { txt(l.id, 56); txt(l.name, 90); txt(String(l.qty), 330); txt(a(l.price).replace('.', ','), 390); txt(l.rate + ' %', 465); txt(a(l.net).replace('.', ','), 505); y -= 14; });
    y -= 10; txt(`Nettobetrag: ${a(t.net).replace('.', ',')} EUR`, 390); y -= 14;
    t.taxes.forEach((g) => { txt(`USt ${g.rate} % auf ${a(g.base).replace('.', ',')}: ${a(g.amount).replace('.', ',')} EUR`, 330); y -= 14; });
    txt(`Gesamtbetrag: ${a(t.gross).replace('.', ',')} EUR`, 390, 11, b); y -= 40;
    txt(`Zahlbar bis ${d.due.split('-').reverse().join('.')} auf IBAN ${d.iban}`, 56); y -= 30;
    txt('Testrechnung mit erfundenen Daten. Maßgeblich ist die eingebettete XML-Datei factur-x.xml.', 56, 8);
    y -= 11; txt('Hinweis: Diese Datei ist nicht PDF/A-3-konform und dient nur zum Testen der XML-Extraktion.', 56, 8);
  }
  if (xml) await doc.attach(Buffer.from(xml, 'utf8'), 'factur-x.xml', { mimeType: 'text/xml', description: 'Factur-X/ZUGFeRD invoice', afRelationship: AFRelationship.Alternative, creationDate: new Date('2026-11-02T00:00:00Z'), modificationDate: new Date('2026-11-02T00:00:00Z') });
  doc.setCreationDate(new Date('2026-11-02T00:00:00Z')); doc.setModificationDate(new Date('2026-11-02T00:00:00Z'));
  return Buffer.from(await doc.save({ useObjectStreams: false }));
}

/* ---------- Fälle ---------- */
const RC = { AE: { code: 'VATEX-EU-AE', text: 'Steuerschuldnerschaft des Leistungsempfängers' } };
const KU = { E: { text: 'Kein Ausweis von Umsatzsteuer, da Kleinunternehmer gemäß § 19 UStG' } };
const KLEIN = Object.assign({}, SELLER, { id: 'Lieferantennr. 70815', name: 'Hofladen Beispiel', legal: null, vatId: null, taxNumber: '000/000/00000' });
const HONIG = [{ id: '1', sku: 'H-01', name: 'Honig 500 g', qty: 40, unit: 'H87', price: 6.5, cat: 'E', rate: 0 }];
const CASES = [
  // ---- positiv ----
  { file: 'positiv/p01-xrechnung-cii-rechnung.xml', valid: true, comment: 'XRechnung 3.0 CII, zwei Steuersätze (7 % und 19 %), Leitweg-ID.', data: base({}) },
  { file: 'positiv/p02-xrechnung-ubl-rechnung.xml', valid: true, comment: 'XRechnung 3.0 UBL, gleiche Rechnung wie p01.', data: base({ syntax: 'ubl' }) },
  { file: 'positiv/p03-xrechnung-ubl-gutschrift.xml', valid: true, comment: 'XRechnung 3.0 UBL CreditNote (381) mit Bezug auf die Vorrechnung.', data: base({ syntax: 'ubl', doc: 'creditnote', typeCode: '381', number: 'GS-2026-0042', issue: '2026-11-20', due: null, terms: 'Betrag wird erstattet.', note: 'Gutschrift für 10 zurückgegebene Bauernbrote.', lines: [Object.assign({}, LINES[0], { qty: 10 })], precedingInvoice: { number: 'RE-2026-0815', date: '2026-11-02' } }) },
  { file: 'positiv/p04-xrechnung-cii-nachlass-zuschlag.xml', valid: true, comment: 'XRechnung 3.0 CII mit Nachlass auf Belegebene (7 %) und Versandzuschlag (19 %).', data: base({ allowances: [{ charge: false, amount: 10, reason: 'Treuerabatt', cat: 'S', rate: 7 }, { charge: true, amount: 5, reason: 'Versandkosten', cat: 'S', rate: 19 }] }) },
  { file: 'positiv/p05-en16931-cii-reverse-charge.xml', valid: true, comment: 'EN 16931 CII, Lieferung an ein Unternehmen in Österreich, Reverse Charge (Kategorie AE).', data: base({ spec: SPEC.en16931, process: null, buyer: BUYER_AT, buyerRef: 'Einkauf Bregenz', lines: LINES.map((l) => Object.assign({}, l, { cat: 'AE', rate: 0 })), exemption: RC, iban: 'DE02120300000000202051' }) },
  { file: 'positiv/p06-xrechnung-cii-kleinunternehmer.xml', valid: true, comment: 'XRechnung 3.0 CII eines Kleinunternehmers (§ 19 UStG, Kategorie E) mit Steuernummer statt USt-IdNr. und Lieferantennummer als Verkäuferkennung (BT-29).', data: base({ seller: KLEIN, lines: HONIG, exemption: KU }) },
  { file: 'positiv/p07-xrechnung-cii-mit-anhang.xml', valid: true, comment: 'XRechnung 3.0 CII mit eingebettetem Anhang (Lieferschein als CSV).', data: base({ attachments: [{ id: 'LS-2026-0815', description: 'Lieferschein', mime: 'text/csv', filename: 'lieferschein.csv', content: 'Pos;Artikel;Menge\n1;Bauernbrot 1 kg;120\n2;Laugenbrezel;120\n3;Papiertragetaschen;2\n' }] }) },
  { file: 'positiv/p08-zugferd-en16931.pdf', valid: true, comment: 'ZUGFeRD 2 / Factur-X Profil EN 16931: PDF mit eingebetteter factur-x.xml.', pdf: true, data: base({ spec: SPEC.en16931, buyer: BUYER_B2B, buyerRef: null, number: 'RE-2026-0816' }) },
  // ---- negativ ----
  { file: 'negativ/n01-summe-positionen-falsch.xml', valid: false, comment: 'Summe der Positionen im Kopf 10 EUR zu hoch.', rules: ['BR-CO-10'], reader: ['BT-106'], data: base({ override: { lineSum: 341 } }) },
  { file: 'negativ/n02-steuerbetrag-zahlendreher.xml', valid: false, comment: 'USt 7 % mit Zahlendreher (12,42 statt 21,42). Kopfsummen passen dazu. Abweichung über 1 EUR, weil BR-CO-17 im offiziellen Schematron 1 EUR Rundungstoleranz hat.', rules: ['BR-CO-17'], reader: ['BT-117'], data: base({ override: { taxAmount: { rate: 7, value: 12.42 } } }) },
  { file: 'negativ/n03-bruttobetrag-falsch.xml', valid: false, comment: 'Gesamtbetrag brutto 1 EUR zu hoch.', rules: ['BR-CO-15'], reader: ['BT-112'], data: base({ override: { gross: 358.17 } }) },
  { file: 'negativ/n04-iban-pruefziffer-falsch.xml', valid: false, comment: 'IBAN mit vertauschten Ziffern. Keine EN-16931-Regel, aber ein teurer Fehler.', rules: [], reader: ['BT-84'], data: base({ iban: 'DE02120300000000202015' }) },
  { file: 'negativ/n05-ohne-ust-id-und-steuernummer.xml', valid: false, comment: 'Regelbesteuerte Positionen, aber weder USt-IdNr. noch Steuernummer des Verkäufers.', rules: ['BR-S-02'], reader: ['BT-31/BT-32'], data: base({ seller: Object.assign({}, SELLER, { vatId: null, taxNumber: null }) }) },
  { file: 'negativ/n06-xrechnung-ohne-leitweg-id.xml', valid: false, comment: 'XRechnung ohne Käuferreferenz (BT-10).', rules: ['BR-DE-15'], reader: ['BT-10'], data: base({ buyerRef: null }) },
  { file: 'negativ/n07-ubl-ohne-leitweg-id.xml', valid: false, comment: 'Wie n06, in UBL-Syntax.', rules: ['BR-DE-15'], reader: ['BT-10'], data: base({ syntax: 'ubl', buyerRef: null }) },
  { file: 'negativ/n08-leitweg-id-pruefziffer-falsch.xml', valid: false, comment: 'Leitweg-ID mit falscher Prüfziffer (67 statt 03). Formal gültige Käuferreferenz, die Rechnung erreicht die Behörde aber nicht.', rules: [], reader: ['BT-10'], data: base({ buyerRef: '04011000-12345-67' }) },
  { file: 'negativ/n09-ohne-lieferdatum.xml', valid: false, comment: 'Weder Liefer-/Leistungsdatum noch Leistungszeitraum. EN 16931 erlaubt das, § 14 Abs. 4 Nr. 6 UStG verlangt es.', rules: ['§ 14 Abs. 4 Nr. 6 UStG'], reader: ['BT-72'], readerLevel: 'warning', data: base({ delivery: null }) },
  { file: 'negativ/n10-reverse-charge-ohne-befreiungsgrund.xml', valid: false, comment: 'Reverse Charge (AE) ohne Befreiungsgrund.', rules: ['BR-AE-10'], reader: ['BT-120'], readerLevel: 'warning', data: base({ spec: SPEC.en16931, process: null, buyer: BUYER_AT, buyerRef: 'Einkauf Bregenz', lines: LINES.map((l) => Object.assign({}, l, { cat: 'AE', rate: 0 })) }) },
  { file: 'negativ/n11-ubl-summe-positionen-falsch.xml', valid: false, comment: 'Wie n01, in UBL-Syntax.', rules: ['BR-CO-10'], reader: ['BT-106'], data: base({ syntax: 'ubl', override: { lineSum: 341 } }) },
  { file: 'negativ/n12-profil-minimum.xml', valid: false, comment: 'ZUGFeRD/Factur-X MINIMUM: keine Positionen. In Deutschland keine E-Rechnung (BMF-Schreiben vom 15.10.2024).', rules: ['BMF 15.10.2024'], reader: ['BT-24'], data: base({ spec: SPEC.minimum, process: null, buyer: BUYER_B2B, buyerRef: null }) },
  { file: 'negativ/n13-profil-basic-wl.xml', valid: false, comment: 'ZUGFeRD/Factur-X BASIC WL: keine Positionen. In Deutschland keine E-Rechnung (BMF-Schreiben vom 15.10.2024).', rules: ['BMF 15.10.2024'], reader: ['BT-24'], data: base({ spec: SPEC.basicwl, process: null, buyer: BUYER_B2B, buyerRef: null }) },
  { file: 'negativ/n14-zugferd-1.xml', valid: false, comment: 'ZUGFeRD 1.0 (CrossIndustryDocument). Seit 2025 nicht mehr EN-16931-konform.', rules: ['EN 16931'], readerCode: 'ZUGFERD_1', raw: '<?xml version="1.0" encoding="UTF-8"?>\n<!-- e-rechnung-testkorpus (looksgoods.de): ZUGFeRD 1.0, nur Kopfdaten. Alle Daten erfunden. CC BY 4.0 -->\n<rsm:CrossIndustryDocument xmlns:rsm="urn:ferd:CrossIndustryDocument:invoice:1p0" xmlns:ram="urn:un:unece:uncefact:data:standard:ReusableAggregateBusinessInformationEntity:12" xmlns:udt="urn:un:unece:uncefact:data:standard:UnqualifiedDataType:15">\n  <rsm:SpecifiedExchangedDocumentContext><ram:GuidelineSpecifiedDocumentContextParameter><ram:ID>urn:ferd:CrossIndustryDocument:invoice:1p0:basic</ram:ID></ram:GuidelineSpecifiedDocumentContextParameter></rsm:SpecifiedExchangedDocumentContext>\n  <rsm:HeaderExchangedDocument><ram:ID>RE-2019-0001</ram:ID><ram:TypeCode>380</ram:TypeCode><ram:IssueDateTime><udt:DateTimeString format="102">20190301</udt:DateTimeString></ram:IssueDateTime></rsm:HeaderExchangedDocument>\n</rsm:CrossIndustryDocument>\n' },
  { file: 'negativ/n15-xml-abgeschnitten.xml', valid: false, comment: 'Abgeschnittene Datei (z. B. abgebrochener Download).', rules: ['XML'], readerCode: 'INVALID_XML', truncate: true, data: base({}) },
  { file: 'negativ/n16-keine-rechnung.xml', valid: false, comment: 'Gültiges XML, aber keine Rechnung (Bestellung).', rules: ['EN 16931'], readerCode: 'UNKNOWN_FORMAT', raw: '<?xml version="1.0" encoding="UTF-8"?>\n<!-- e-rechnung-testkorpus (looksgoods.de): gültiges XML, aber eine Bestellung statt einer Rechnung. CC BY 4.0 -->\n<Order xmlns="urn:oasis:names:specification:ubl:schema:xsd:Order-2" xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2">\n  <cbc:ID>BE-4711</cbc:ID>\n  <cbc:IssueDate>2026-10-20</cbc:IssueDate>\n</Order>\n' },
  { file: 'negativ/n18-kleinunternehmer-ohne-verkaeuferkennung.xml', valid: false, comment: 'Kleinunternehmer nur mit Steuernummer: Die Steuernummer (BT-32) erfüllt BR-CO-26 nicht, nötig ist BT-29, BT-30 oder BT-31.', rules: ['BR-CO-26'], reader: ['BR-CO-26'], data: base({ seller: Object.assign({}, KLEIN, { id: null }), lines: HONIG, exemption: KU }) },
  { file: 'negativ/n17-pdf-ohne-xml.pdf', valid: false, comment: 'Normales PDF ohne eingebettete XML: in Deutschland keine E-Rechnung.', rules: ['§ 14 Abs. 1 UStG'], readerCode: 'NO_EMBEDDED_XML', pdf: true, data: null },
];

async function main() {
  const manifest = [];
  for (const c of CASES) {
    let content;
    const xml = c.raw || (c.data && (c.data.comment = c.comment, c.data.syntax === 'ubl' ? ubl(c.data) : cii(c.data)));
    if (c.pdf) content = await pdf(c.data, c.data ? xml : null);
    else if (c.truncate) content = xml.slice(0, Math.floor(xml.length * 0.6));
    else content = xml;
    fs.writeFileSync(path.join(ROOT, c.file), content);
    manifest.push({
      file: c.file, valid: c.valid, syntax: c.pdf ? 'pdf' : (c.raw ? 'other' : (c.data.syntax === 'ubl' ? 'ubl' : 'cii')),
      specification: c.data ? c.data.spec : null, description: c.comment,
      expected: c.valid ? [] : c.rules, xrechnungReader: c.valid ? { errors: 0 } : (c.readerCode ? { code: c.readerCode } : { rules: c.reader, level: c.readerLevel || 'error' }),
    });
  }
  fs.writeFileSync(path.join(ROOT, 'korpus.json'), JSON.stringify({ name: 'e-rechnung-testkorpus', version: '0.1.0', license: 'CC-BY-4.0', files: manifest }, null, 2) + '\n');
  console.log(manifest.length + ' Dateien geschrieben');
}
main().catch((e) => { console.error(e); process.exit(1); });
