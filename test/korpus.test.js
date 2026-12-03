'use strict';
// Prüft jede Datei des Korpus mit xrechnung-reader gegen die Erwartung aus korpus.json.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const XR = require('xrechnung-reader');

const ROOT = path.join(__dirname, '..');
const korpus = JSON.parse(fs.readFileSync(path.join(ROOT, 'korpus.json'), 'utf8'));

for (const f of korpus.files) {
  test(f.file, async () => {
    const bytes = fs.readFileSync(path.join(ROOT, f.file));
    const exp = f.xrechnungReader;
    let inv;
    try {
      inv = await XR.read(f.syntax === 'pdf' ? new Uint8Array(bytes) : bytes.toString('utf8'));
    } catch (e) {
      assert.ok(exp.code, 'unerwarteter Lesefehler: ' + e.message);
      assert.equal(e.code, exp.code);
      return;
    }
    assert.ok(!exp.code, 'Lesefehler ' + exp.code + ' erwartet, Datei wurde aber gelesen');
    const res = XR.check(inv, { lang: 'de' });
    const errors = res.filter((r) => r.level === 'error');
    if (f.valid) {
      assert.deepEqual(errors, [], 'gültige Datei mit Fehlern');
      return;
    }
    for (const rule of exp.rules) {
      assert.ok(res.some((r) => r.rule === rule && r.level === exp.level), `Regel ${rule} (${exp.level}) nicht gemeldet: ` + JSON.stringify(res.filter((r) => r.level !== 'ok')));
    }
  });
}
