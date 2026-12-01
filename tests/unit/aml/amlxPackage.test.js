// tests/unit/aml/amlxPackage.test.js
//
// AutomationML packages (.amlx, 042): FPB.js reads the main document and
// writes it back into the package; every other part stays.
import { describe, it, expect } from 'vitest';
import * as engine from 'amlengine-js';

import { unpackAmlx, packAmlx, isAmlxBytes, toBase64, fromBase64 } from '../../../app/fpb/aml/amlxPackage.js';

const { AutomationMLContainer, MemoryStream, FileMode, FileAccess, Uri, UriKind } = engine;
const encode = (text) => new TextEncoder().encode(text);
const decode = (bytes) => new TextDecoder().decode(bytes);
const AML = '<?xml version="1.0" encoding="utf-8"?><CAEXFile FileName="plant.aml" SchemaVersion="3.0" xmlns="http://www.dke.de/CAEX"><InstanceHierarchy Name="Plant"/></CAEXFile>';

/** A package as another program writes it: the main document, a library and an attachment */
function foreignPackage() {
  const stream = new MemoryStream(null, true, true);
  const container = new AutomationMLContainer(stream, FileMode.Create, FileAccess.ReadWrite);
  const root = container.addRoot(encode(AML), new Uri('/plant.aml', UriKind.Relative));
  container.addLibrary(root, encode('<CAEXFile FileName="lib.aml"/>'), new Uri('/lib/lib.aml', UriKind.Relative), true);
  container.addAnyContent(root, encode('geometry'), new Uri('/geometry/cell.dae', UriKind.Relative), 'model/vnd.collada+xml');
  container.close();
  return stream.toArray();
}

const parts = (bytes) => [...new AutomationMLContainer(bytes).getParts()].map((part) => String(part.uri)).filter((uri) => !uri.includes('_rels')).sort();
const partText = (bytes, uri) => decode(new AutomationMLContainer(bytes).getPart(new Uri(uri, UriKind.Relative)).getStream(FileMode.Open, FileAccess.Read).toArray());

describe('AutomationML packages', () => {

  it('tells a package by its first bytes', () => {
    expect(isAmlxBytes(foreignPackage())).toBe(true);
    expect(isAmlxBytes(encode(AML))).toBe(false);
    expect(isAmlxBytes(new Uint8Array(0))).toBe(false);
  });

  it('reads the main document and where it lies', () => {
    const { text, rootUri } = unpackAmlx(engine, foreignPackage());
    expect(text).toBe(AML);
    expect(rootUri).toBe('/plant.aml');
  });

  it('writes a new main document into the package and keeps every other part', () => {
    const original = foreignPackage();
    const changed = AML.replace('Plant', 'Plant with process');
    const bytes = packAmlx(engine, { text: changed, packageBytes: original, rootUri: '/plant.aml' });
    expect(unpackAmlx(engine, bytes).text).toBe(changed);
    expect(parts(bytes)).toEqual(parts(original));
    expect(partText(bytes, '/geometry/cell.dae')).toBe('geometry');
    expect(partText(bytes, '/lib/lib.aml')).toBe('<CAEXFile FileName="lib.aml"/>');
  });

  it('makes a new package with the main document when there is none', () => {
    const bytes = packAmlx(engine, { text: AML, fileName: 'model.amlx' });
    const { text, rootUri } = unpackAmlx(engine, bytes);
    expect(text).toBe(AML);
    expect(rootUri).toBe('/model.aml');
  });

  it('refuses a package without a main document, and bytes that are no package', () => {
    const stream = new MemoryStream(null, true, true);
    const container = new AutomationMLContainer(stream, FileMode.Create, FileAccess.ReadWrite);
    container.addAnyContent(null, encode('x'), new Uri('/x.txt', UriKind.Relative), 'text/plain', true);
    container.close();
    expect(() => unpackAmlx(engine, stream.toArray())).toThrow(/no AutomationML main document/);
    expect(() => unpackAmlx(engine, encode('not a zip'))).toThrow();
  });

  // final review of 042: a signature no longer matches once the main document changes
  const ORIGIN = 'http://schemas.openxmlformats.org/package/2006/relationships/digital-signature/origin';
  const SIGNATURE = 'http://schemas.openxmlformats.org/package/2006/relationships/digital-signature/signature';

  function signedPackage() {
    const stream = new MemoryStream(null, true, true);
    const container = new AutomationMLContainer(stream, FileMode.Create, FileAccess.ReadWrite);
    container.addRoot(encode(AML), new Uri('/plant.aml', UriKind.Relative));
    const pkg = container.package;
    const originUri = new Uri('/package/services/digital-signature/origin.psdor', UriKind.Relative);
    const origin = pkg.createPart(originUri, 'application/vnd.openxmlformats-package.digital-signature-origin');
    pkg.createRelationship(originUri, engine.TargetMode.Internal, ORIGIN);
    const signatureUri = new Uri('/package/services/digital-signature/xml-signature/sig1.psdsxs', UriKind.Relative);
    const signature = pkg.createPart(signatureUri, 'application/vnd.openxmlformats-package.digital-signature-xmlsignature+xml');
    signature.getStream(FileMode.Create, FileAccess.ReadWrite).write(encode('<Signature/>'));
    origin.createRelationship(new Uri('xml-signature/sig1.psdsxs', UriKind.Relative), engine.TargetMode.Internal, SIGNATURE);
    container.close();
    return stream.toArray();
  }

  it('tells a signed package when it opens', () => {
    expect(unpackAmlx(engine, signedPackage()).signed).toBe(true);
    expect(unpackAmlx(engine, foreignPackage()).signed).toBe(false);
  });

  it('takes the signature out when the main document is written, and says so', () => {
    const result = packAmlx(engine, { text: AML.replace('Plant', 'P2'), packageBytes: signedPackage(), rootUri: '/plant.aml', withReport: true });
    expect(result.signatureRemoved).toBe(true);
    expect(parts(result.bytes)).toEqual(['/plant.aml']);
    expect(unpackAmlx(engine, result.bytes).signed).toBe(false);
  });

  it('keeps the bytes of a package as text and back', () => {
    const bytes = foreignPackage();
    const back = fromBase64(toBase64(bytes));
    expect(back).toEqual(bytes);
  });
});
