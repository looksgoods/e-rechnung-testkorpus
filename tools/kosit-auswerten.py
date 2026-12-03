"""Fasst die Berichte des KoSIT-Validators zu kosit-ergebnis.json zusammen und vergleicht mit korpus.json.

Aufruf (siehe README, Abschnitt "Offizielle Prüfung"):
    python tools/kosit-auswerten.py <Berichtsordner> <Validator-Version> <Konfiguration>
"""
import glob, json, os, re, sys

ordner, version, konfig = sys.argv[1:4]
korpus = json.load(open('korpus.json', encoding='utf-8'))
ergebnis, abweichungen = [], []
for f in korpus['files']:
    name = os.path.splitext(os.path.basename(f['file']))[0]
    if f['file'].endswith('.pdf'):
        name = name + '-factur-x'  # eingebettete XML, vorher extrahiert
    pfade = glob.glob(os.path.join(ordner, name + '-report.xml'))
    if not pfade:
        ergebnis.append({'file': f['file'], 'kosit': None, 'hinweis': 'nicht geprüft (keine XML)'})
        continue
    t = open(pfade[0], encoding='utf-8').read()
    akzeptiert = '<rep:accept' in t
    meld = sorted({(c, l) for l, c in re.findall(r'<rep:message[^>]*level="(\w+)"[^>]*code="([^"]+)"', t)})
    fehler = [c for c, l in meld if l == 'error']
    eintrag = {'file': f['file'], 'kosit': 'accept' if akzeptiert else 'reject',
               'errors': fehler, 'warnings': [c for c, l in meld if l == 'warning'],
               'information': [c for c, l in meld if l == 'information']}
    ergebnis.append(eintrag)
    br = [r for r in f['expected'] if r.startswith('BR-')]
    if f['valid'] and not akzeptiert:
        abweichungen.append(f['file'] + ': gültig erwartet, KoSIT lehnt ab')
    for r in br:
        if r not in fehler:
            abweichungen.append(f'{f["file"]}: {r} erwartet, KoSIT meldet {fehler or "nichts"}')

json.dump({'validator': version, 'configuration': konfig, 'files': ergebnis},
          open('kosit-ergebnis.json', 'w', encoding='utf-8'), ensure_ascii=False, indent=2)
print('geprüft:', sum(1 for e in ergebnis if e['kosit']), 'Abweichungen:', len(abweichungen))
for a in abweichungen:
    print(' ', a)
sys.exit(1 if abweichungen else 0)
