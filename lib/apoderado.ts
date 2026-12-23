import { identificadorCoincide, normPhone } from '@/lib/votar-identificador'

const RE_CORREO = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/** Por qué no sirve el contacto del apoderado, o null si está bien. Lo usan el formulario y el servidor. */
export function revisarApoderado(contacto: string, identificadorOtorgante: string): string | null {
  const dato = contacto.trim().toLowerCase()
  if (!RE_CORREO.test(dato) && normPhone(dato).length !== 10)
    return 'Escribe el correo o el celular de 10 dígitos de quien te representará; con ese dato entrará a votar.'
  if (identificadorCoincide(dato, identificadorOtorgante)) return 'No puedes darte poder a ti mismo.'
  return null
}
