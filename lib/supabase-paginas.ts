const POR_PAGINA = 1000

/** Supabase entrega máximo 1.000 filas por consulta: esto las pide todas. La consulta debe llevar un orden estable. */
export async function todasLasFilas<T>(
  pedir: (
    desde: number,
    hasta: number
  ) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>
): Promise<{ data: T[]; error: { message: string } | null }> {
  const filas: T[] = []
  for (;;) {
    const { data, error } = await pedir(filas.length, filas.length + POR_PAGINA - 1)
    if (error) return { data: filas, error }
    filas.push(...(data ?? []))
    if ((data?.length ?? 0) < POR_PAGINA) return { data: filas, error: null }
  }
}
