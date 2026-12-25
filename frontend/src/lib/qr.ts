/** Draws a QR code as SVG, on the device, so the secret in it is never sent anywhere. */
export async function qrSvg(text: string): Promise<string> {
  const [{ prepareZXingModule, writeBarcode }, { default: wasmUrl }] = await Promise.all([import('zxing-wasm/writer'), import('zxing-wasm/writer/zxing_writer.wasm?url')]);
  prepareZXingModule({ overrides: { locateFile: (path: string, prefix: string) => (path.endsWith('.wasm') ? wasmUrl : prefix + path) } });
  const { svg, error } = await writeBarcode(text, { format: 'QRCode' });
  if (error) throw new Error(error);
  return svg;
}
