const MAX_BYTES = 2 * 1024 * 1024
const LADO_MAXIMO = 2000

/** Una foto del poder tomada con el celular suele pasar de 2 MB: se reduce antes de enviarla. Otros archivos pasan igual. */
export async function prepararDocumento(archivo: File): Promise<File> {
  if (!archivo.type.startsWith('image/')) return archivo
  if (archivo.size <= MAX_BYTES && /^image\/(jpeg|png)$/.test(archivo.type)) return archivo
  try {
    const imagen = await createImageBitmap(archivo)
    const escala = Math.min(1, LADO_MAXIMO / Math.max(imagen.width, imagen.height))
    const lienzo = document.createElement('canvas')
    lienzo.width = Math.round(imagen.width * escala)
    lienzo.height = Math.round(imagen.height * escala)
    lienzo.getContext('2d')?.drawImage(imagen, 0, 0, lienzo.width, lienzo.height)
    const blob = await new Promise<Blob | null>((ok) => lienzo.toBlob(ok, 'image/jpeg', 0.8))
    return blob ? new File([blob], 'poder.jpg', { type: 'image/jpeg' }) : archivo
  } catch {
    return archivo // El servidor explica qué formatos recibe.
  }
}
