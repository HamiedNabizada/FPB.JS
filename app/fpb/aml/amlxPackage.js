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
  return { text: new TextDecoder('utf-8').decode(stream.toArray()), rootUri: String(root.uri) };
}

/**
 * The package with `text` as its main document: written into `packageBytes`
 * (the package the model came from, the main document at `rootUri`), or a
 * new package with the main document alone, named after `fileName`.
 *
 * @return {Uint8Array}
 */
export function packAmlx(engine, { text, packageBytes, rootUri, fileName }) {
  const { AutomationMLContainer, MemoryStream, FileMode, FileAccess, Uri, UriKind } = engine;
  const content = new TextEncoder().encode(text);
  if (packageBytes) {
    const stream = new MemoryStream(packageBytes.slice(), true, true);
    const container = new AutomationMLContainer(stream, FileMode.Open, FileAccess.ReadWrite);
    const root = (rootUri && container.getPart(new Uri(rootUri, UriKind.Relative))) || container.rootPackage;
    if (!root) {
      throw new Error('The package has no AutomationML main document.');
    }
    const target = root.getStream(FileMode.Create, FileAccess.ReadWrite);
    target.setLength(0);
    target.write(content);
    container.close();
    return stream.toArray();
  }
  const name = String(fileName || 'model.amlx').replace(/^.*[\\/]/, '').replace(/\.[^.]*$/, '') || 'model';
  const stream = new MemoryStream(null, true, true);
  const container = new AutomationMLContainer(stream, FileMode.Create, FileAccess.ReadWrite);
  container.addRoot(content, new Uri('/' + encodeURIComponent(name) + '.aml', UriKind.Relative));
  container.close();
  return stream.toArray();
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
