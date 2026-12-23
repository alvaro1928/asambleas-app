'use client'

const VIDEOS = [
  {
    archivo: 'votar-desde-el-celular',
    titulo: 'Votar desde el celular',
    texto: 'Entre con su correo o celular, vote y vea el resultado en vivo.',
  },
  {
    archivo: 'dar-poder-sin-papeles',
    titulo: 'Dar poder sin papeles',
    texto: 'Elija a su representante y firme con el dedo. La administración aprueba.',
  },
  {
    archivo: 'control-para-administradores',
    titulo: 'Control para administradores',
    texto: 'Unidades desde Excel, código QR, quórum automático y resultados por coeficiente.',
  },
  {
    archivo: 'acta-lista',
    titulo: 'El acta, casi lista',
    texto: 'Orden del día, asistentes y resultados. La plataforma avisa qué falta.',
  },
]

/** Al reproducir uno se pausan los demás. */
function pausarOtros(actual: HTMLVideoElement) {
  document.querySelectorAll<HTMLVideoElement>('#videos video').forEach((v) => {
    if (v !== actual) v.pause()
  })
}

/** Videos cortos y sin sonido. Solo se descargan al tocar reproducir: antes se ve una imagen liviana. */
export function VideosProducto() {
  return (
    <section id="videos" className="scroll-mt-24 px-6 py-20 lg:px-12" aria-labelledby="videos-titulo">
      <div className="mx-auto max-w-7xl">
        <div className="mb-10 space-y-4">
          <p className="text-xs font-bold uppercase tracking-[0.2em] text-[#2a14b4]">
            En menos de 20 segundos
          </p>
          <h2
            id="videos-titulo"
            className="text-4xl font-extrabold tracking-tighter text-[#0b1c30] md:text-5xl"
          >
            Véala funcionando
          </h2>
        </div>
        <ul className="-mx-6 flex snap-x snap-mandatory gap-5 overflow-x-auto px-6 pb-4 lg:mx-0 lg:grid lg:grid-cols-4 lg:gap-6 lg:overflow-visible lg:px-0">
          {VIDEOS.map((v) => (
            <li
              key={v.archivo}
              className="w-[72%] max-w-[280px] shrink-0 snap-center lg:w-auto lg:max-w-none"
            >
              <video
                className="aspect-9/16 w-full rounded-3xl bg-[#1a1747] shadow-[0_20px_40px_rgba(11,28,48,0.15)]"
                src={`/videos/${v.archivo}.mp4`}
                poster={`/videos/${v.archivo}.jpg`}
                aria-label={`Video: ${v.titulo}`}
                preload="none"
                controls
                muted
                playsInline
                onPlay={(e) => pausarOtros(e.currentTarget)}
              />
              <h3 className="mt-4 text-lg font-bold tracking-tight text-[#0b1c30]">{v.titulo}</h3>
              <p className="mt-1 text-sm leading-relaxed text-[#464554]">{v.texto}</p>
            </li>
          ))}
        </ul>
        <p className="mt-4 text-xs text-[#464554]">Conjunto, personas y cifras de ejemplo.</p>
      </div>
    </section>
  )
}
