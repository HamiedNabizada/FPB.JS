/**
 * AutomationML packages (.amlx, 042): an OPC package (ZIP) with the main
 * AutomationML document and what it relates to (libraries, COLLADA geometry,
 * PLCopen XML, attachments). FPB.js reads the main document and writes it
 * back into the package; every other part stays as it was.
 *
 * `engine` is the module amlengine-js, loaded by AmlSupport on first use.
 */

/** Is this the start of a package (a ZIP file)? */
export function isAmlxBytes(bytes) {
  return Boolean(bytes) && bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04;
}

/**
 * The main document of a package.
 *
 * @return {{ text: string, rootUri: string }}
 */
export function unpackAmlx(engine, bytes) {
  const container = new engine.AutomationMLContainer(bytes);
  const root = container.rootPackage;
  const stream = root ? container.rootDocumentStream() : null;
  if (!root || !stream) {
    throw new Error('The package has no AutomationML main document.');
  }
  return {
    text: decodeDocument(stream.toArray()),
    rootUri: String(root.uri),
    signed: originsOf(container.package).length > 0
  };
}

// a digital signature of the package (OPC): the origin part, related from
// the package, and the signatures, related from the origin
const SIGNATURE_ORIGIN = 'http://schemas.openxmlformats.org/package/2006/relationships/digital-signature/origin';
const SIGNATURE = 'http://schemas.openxmlformats.org/package/2006/relationships/digital-signature/signature';

function originsOf(pkg) {
  return pkg ? [...pkg.getRelationshipsByType(SIGNATURE_ORIGIN)] : [];
}

/** A part URI from a relationship of the part at `source` */
function resolve(source, target) {
  const text = String(target);
  return text.charAt(0) === '/' ? text : new URL(text, 'http://package' + source).pathname;
}

/**
 * Takes the digital signature out of a package whose main document changed
 * (final review of 042): it would no longer match, and every verifier would
 * call the package tampered with. Returns whether there was one.
 */
function removeSignature(engine, pkg) {
  const { Uri, UriKind } = engine;
  const origins = originsOf(pkg);
  origins.forEach((relationship) => {
    const originUri = resolve('/', relationship.targetUri);
    const origin = pkg.partExists(new Uri(originUri, UriKind.Relative)) ? pkg.getPart(new Uri(originUri, UriKind.Relative)) : null;
    if (origin) {
      [...origin.getRelationshipsByType(SIGNATURE)].forEach((signature) => {
        const signatureUri = new Uri(resolve(originUri, signature.targetUri), UriKind.Relative);
        if (pkg.partExists(signatureUri)) {
          pkg.deletePart(signatureUri);
        }
      });
      pkg.deletePart(new Uri(originUri, UriKind.Relative));
    }
    pkg.deleteRelationship(relationship.id);
  });
  return origins.length > 0;
}

/**
 * A CAEX document as it goes out: bytes and text, always UTF-8 with a byte
 * order mark. Aml.Engine saves in the encoding the document declares; a file
 * read as UTF-16 came back as UTF-16 and was then decoded as UTF-8, which
 * gave a broken file (B29, final review of 032d). Its declaration says
 * utf-8 afterwards, so text and bytes agree.
 *
 * @return {{ bytes: Uint8Array, text: string }}
 */
export function savedDocument(doc) {
  const saved = doc.saveToStream(true);
  const isUtf8 = !(saved.length >= 2 && ((saved[0] === 0xff && saved[1] === 0xfe) || (saved[0] === 0xfe && saved[1] === 0xff)));
  if (isUtf8) {
    return { bytes: saved, text: new TextDecoder('utf-8').decode(saved) };
  }
  const text = decodeDocument(saved)
    .replace(/^(﻿?<\?xml[^>]*?encoding=["'])utf-16(?:le|be)?(["'])/i, '$1utf-8$2');
  const body = new TextEncoder().encode(text.replace(/^﻿/, ''));
  const bytes = new Uint8Array(body.length + 3);
  bytes.set([0xef, 0xbb, 0xbf]);
  bytes.set(body, 3);
  return { bytes, text: new TextDecoder('utf-8').decode(bytes) };
}

/** The text of a main document: UTF-8, or UTF-16 with its byte order mark */
export function decodeDocument(bytes) {
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    return new TextDecoder('utf-16le').decode(bytes);
  }
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    return new TextDecoder('utf-16be').decode(bytes);
  }
  return new TextDecoder('utf-8').decode(bytes);
}

/**
 * The package with `text` as its main document: written into `packageBytes`
 * (the package the model came from, the main document at `rootUri`), or a
 * new package with the main document alone, named after `fileName`.
 *
 * With `withReport` the result is `{ bytes, rootUri, signatureRemoved }`.
 *
 * @return {Uint8Array|{ bytes: Uint8Array, rootUri: string, signatureRemoved: boolean }}
 */
export function packAmlx(engine, { text, packageBytes, rootUri, fileName, withReport }) {
  const { AutomationMLContainer, MemoryStream, FileMode, FileAccess, Uri, UriKind } = engine;
  const content = new TextEncoder().encode(text);
  const report = (bytes, uri, signatureRemoved) => (withReport ? { bytes, rootUri: uri, signatureRemoved } : bytes);
  if (packageBytes) {
    const stream = new MemoryStream(packageBytes.slice(), true, true);
    const container = new AutomationMLContainer(stream, FileMode.Open, FileAccess.ReadWrite);
    const root = (rootUri && container.partExists(new Uri(rootUri, UriKind.Relative)) && container.getPart(new Uri(rootUri, UriKind.Relative)))
      || container.rootPackage;
    if (!root) {
      throw new Error('The package has no AutomationML main document.');
    }
    const target = root.getStream(FileMode.Create, FileAccess.ReadWrite);
    target.setLength(0);
    target.write(content);
    const signatureRemoved = removeSignature(engine, container.package);
    const uri = String(root.uri);
    container.close();
    return report(stream.toArray(), uri, signatureRemoved);
  }
  const name = String(fileName || 'model.amlx').replace(/^.*[\\/]/, '').replace(/\.[^.]*$/, '') || 'model';
  const uri = '/' + encodeURIComponent(name) + '.aml';
  const stream = new MemoryStream(null, true, true);
  const container = new AutomationMLContainer(stream, FileMode.Create, FileAccess.ReadWrite);
  container.addRoot(content, new Uri(uri, UriKind.Relative));
  container.close();
  return report(stream.toArray(), uri, false);
}

/** The bytes of a package as text, for the kept file and the browser backup */
export function toBase64(bytes) {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export function fromBase64(text) {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}
