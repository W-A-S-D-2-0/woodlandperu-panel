import { useEffect, useRef, useState } from 'react'

/**
 * Imagen privada: se pide con una función (que lleva el token o la sesión) y se muestra desde una dirección temporal del
 * navegador. La lupa (o tocar la imagen) la abre grande dentro del panel, y ahí se puede acercar más para leer montos y números
 * de operación de las constancias de pago. `cacheKey` identifica la imagen: si cambia, se vuelve a pedir.
 */
export function AuthedImage({ cacheKey, load, alt, className }: { cacheKey: string; load: () => Promise<Blob>; alt: string; className?: string }) {
  const loadRef = useRef(load)
  useEffect(() => {
    loadRef.current = load
  })
  const [state, setState] = useState<{ key: string; url: string | null }>({ key: '', url: null })

  useEffect(() => {
    let revoked = false
    let objectUrl: string | null = null
    loadRef
      .current()
      .then((blob) => {
        if (revoked) return
        objectUrl = URL.createObjectURL(blob)
        setState({ key: cacheKey, url: objectUrl })
      })
      .catch(() => {
        if (!revoked) setState({ key: cacheKey, url: '' })
      })
    return () => {
      revoked = true
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [cacheKey])

  if (state.key !== cacheKey || state.url === null) return <span className="block h-24 w-32 animate-pulse rounded-xl bg-carbon/10" role="status" aria-label="Cargando la imagen" />
  if (state.url === '') return <span className="block text-xs opacity-70">No se pudo cargar la imagen.</span>
  return <ZoomableImage url={state.url} alt={alt} className={className} />
}

/** Vista previa con lupa. Al abrirla, la imagen ocupa la pantalla; tocarla alterna entre ajustada y al doble de tamaño. */
export function ZoomableImage({ url, alt, className }: { url: string; alt: string; className?: string }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [zoomed, setZoomed] = useState(false)
  const open = () => {
    setZoomed(false)
    dialog.current?.showModal()
  }

  return (
    <>
      <div className="relative w-fit">
        <button type="button" onClick={open} className="block cursor-zoom-in" aria-label={`${alt} (ver en grande)`}>
          <img src={url} alt={alt} className={className ?? 'max-h-56 max-w-full rounded-xl object-contain'} />
        </button>
        <button
          type="button"
          onClick={open}
          aria-label={`Agrandar: ${alt}`}
          title="Ver en grande"
          className="absolute right-2 bottom-2 grid h-10 w-10 place-items-center rounded-full bg-carbon/80 text-marfil shadow-md transition-colors hover:bg-carbon"
        >
          <MagnifierIcon />
        </button>
      </div>
      <dialog
        ref={dialog}
        aria-label={alt}
        onClick={(event) => {
          if (event.target === dialog.current) dialog.current.close()
        }}
        className="m-auto h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] max-w-none overflow-hidden rounded-2xl bg-carbon p-0 text-marfil backdrop:bg-carbon/80"
      >
        <div className="flex h-full flex-col">
          <div className="flex items-center justify-between gap-3 border-b border-marfil/15 px-4 py-3">
            <p className="text-sm text-marfil/80">{zoomed ? 'Toca la imagen para ajustarla a la pantalla.' : 'Toca la imagen para acercarla.'}</p>
            <div className="flex gap-2">
              <button type="button" onClick={() => setZoomed((z) => !z)} className="min-h-10 rounded-full border border-marfil/30 px-4 text-sm font-semibold hover:bg-marfil/10">
                {zoomed ? 'Alejar' : 'Acercar'}
              </button>
              <button type="button" onClick={() => dialog.current?.close()} className="min-h-10 rounded-full bg-marfil px-4 text-sm font-semibold text-carbon hover:bg-marfil/90">
                Cerrar
              </button>
            </div>
          </div>
          <div className="flex-1 overflow-auto p-4">
            <img
              src={url}
              alt={alt}
              onClick={() => setZoomed((z) => !z)}
              className={zoomed ? 'mx-auto w-[200%] max-w-none cursor-zoom-out sm:w-[160%]' : 'mx-auto h-full w-full cursor-zoom-in object-contain'}
            />
          </div>
        </div>
      </dialog>
    </>
  )
}

function MagnifierIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="11" cy="11" r="6.5" />
      <path d="m16 16 4.5 4.5M11 8.5v5M8.5 11h5" />
    </svg>
  )
}
