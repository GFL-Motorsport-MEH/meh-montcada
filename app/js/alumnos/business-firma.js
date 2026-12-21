// Prepara una firma escaneada o fotografiada: deja transparente el fondo blanco y la reduce. Devuelve un PNG.
export async function prepararFirma(file) {
  const img = await createImageBitmap(file);
  const k = Math.min(1, 900 / img.width);
  const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
  const g = c.getContext('2d'); g.drawImage(img, 0, 0, c.width, c.height);
  const d = g.getImageData(0, 0, c.width, c.height);
  for (let i = 0; i < d.data.length; i += 4) {
    const claro = Math.min(d.data[i], d.data[i + 1], d.data[i + 2]);
    if (claro > 215) d.data[i + 3] = 0;
    else if (claro > 180) d.data[i + 3] = Math.round((d.data[i + 3] * (215 - claro)) / 35);
  }
  g.putImageData(d, 0, 0);
  const blob = await new Promise((ok) => c.toBlob(ok, 'image/png'));
  return new File([blob], 'firma.png', { type: 'image/png' });
}
