import type { PanelVariant } from '../../../shared/api/panel-contracts'
import { directOrderBody, type DirectOrderInput } from '../../../shared/api/panel-schemas'
import { resolveUnitPrice } from '../catalog/pricing'
import { parseDecimal } from './panel-logic'

/** Lógica del formulario de venta directa. Sin React: se prueba sola. */

export interface SaleLine {
  /** Identificador local de la línea. */
  key: string
  variantId?: string
  /** Nombre para mostrar ("Producto · Variante") o la descripción de la pieza a medida. */
  label: string
  quantity: string
  /** Texto del precio; vacío = usar el de la regla de siempre (solo para variantes del catálogo). */
  unitPrice: string
  customization: string
}

export interface SaleCustomerValues {
  type: 'individual' | 'business'
  fullName: string
  companyName: string
  /** RUC de la empresa (11 dígitos); solo se envía si el cliente es empresa. */
  ruc: string
  email: string
  phone: string
}

export interface SaleValues {
  channel: 'admin' | 'whatsapp' | 'web_chat'
  customer: SaleCustomerValues
  lines: SaleLine[]
  discount: string
  /** Grabados y delivery en soles: se cobran aparte y no llevan IGV. */
  engraving: string
  shipping: string
  shippingAddress: string
  internalNotes: string
  /** Con IGV. Una empresa lo lleva siempre (ver `appliesIgv`); para una persona lo marca el equipo. */
  withIgv: boolean
  customerConfirmed: boolean
  confirm: boolean
}

export const emptySale = (): SaleValues => ({
  channel: 'whatsapp',
  customer: { type: 'individual', fullName: '', companyName: '', ruc: '', email: '', phone: '' },
  lines: [],
  discount: '',
  engraving: '',
  shipping: '',
  shippingAddress: '',
  internalNotes: '',
  withIgv: false,
  customerConfirmed: false,
  confirm: false,
})

/** Nombre del borrador en la lista: la empresa o la persona; si aún no hay cliente, lo que se lleva. */
export function draftTitle(values: SaleValues): string {
  const who = (values.customer.type === 'business' ? values.customer.companyName : '').trim() || values.customer.fullName.trim()
  const what = values.lines.map((l) => `${Number(l.quantity) || 0} × ${l.label || 'pieza a medida'}`).join(', ')
  return (who || what || 'Venta sin cliente').slice(0, 200)
}

/**
 * Formulario desde un borrador guardado. Lo escribió este mismo panel; si el formulario ganó campos después,
 * los que falten toman su valor vacío.
 */
export function saleFromDraft(data: Record<string, unknown>): SaleValues {
  const base = emptySale()
  const draft = data as Partial<SaleValues>
  return {
    ...base,
    ...draft,
    customer: { ...base.customer, ...draft.customer },
    lines: Array.isArray(draft.lines) ? draft.lines : [],
  }
}

/** IGV del Perú (18 %). Los precios ya lo incluyen: se desglosa, no se suma. El cálculo que vale es el de la base. */
export const IGV_RATE = 0.18

/** Una empresa compra siempre con IGV; una persona, solo si se marcó. */
export const appliesIgv = (values: Pick<SaleValues, 'customer' | 'withIgv'>) => values.customer.type === 'business' || values.withIgv

const blank = (value: string) => (value.trim() === '' ? undefined : value.trim())

/** Precio que sugiere el catálogo para una variante y una cantidad; null si aún no tiene precio publicado. */
export function suggestedPrice(variant: Pick<PanelVariant, 'catalogPrice' | 'priceTiers'>, quantity: number): number | null {
  return resolveUnitPrice({ price: variant.catalogPrice, priceTiers: variant.priceTiers }, quantity)
}

/** Total de la venta con lo que se conoce hoy: líneas con precio escrito o sugerido. */
export function saleSubtotal(lines: readonly SaleLine[], priceOf: (line: SaleLine) => number | null): number {
  return lines.reduce((sum, line) => {
    const qty = Number(line.quantity)
    const price = parseDecimal(line.unitPrice) ?? priceOf(line)
    return Number.isFinite(qty) && qty > 0 && price !== null && !Number.isNaN(price) ? sum + Math.round(price * qty * 100) / 100 : sum
  }, 0)
}

/** Aviso para la casilla de WhatsApp, más estricto que el servidor; undefined si está vacía o es válida. */
export function phoneProblem(phone: string): string | undefined {
  const compact = phone.replace(/[\s()-]/g, '')
  // Celular peruano (con o sin 51) o, para extranjeros, un número con + y otro código de país.
  if (compact === '' || /^(\+?51)?9\d{8}$/.test(compact) || /^\+(?!51)\d{7,15}$/.test(compact)) return undefined
  return 'Revisa el número: un celular tiene 9 dígitos y empieza en 9. Si es de otro país, empieza con + y su código.'
}

/** Detecta letras de más tras el «.com» de los correos comunes; el resto lo valida el esquema. */
export function emailProblem(email: string): string | undefined {
  if (!/@(gmail|hotmail|outlook|yahoo)\.com[a-z]+$/i.test(email.trim())) return undefined
  return 'Revisa el correo: sobran letras después de «.com».'
}

/** Valida con el mismo esquema que el servidor y arma el cuerpo de POST /api/admin/orders. */
export function buildDirectOrder(values: SaleValues): { ok: true; body: DirectOrderInput } | { ok: false; errors: string[] } {
  const discount = parseDecimal(values.discount)
  if (Number.isNaN(discount)) return { ok: false, errors: ['El descuento no es válido (máximo 2 decimales).'] }
  const engraving = parseDecimal(values.engraving)
  if (Number.isNaN(engraving)) return { ok: false, errors: ['El monto de grabados no es válido (máximo 2 decimales).'] }
  const shipping = parseDecimal(values.shipping)
  if (Number.isNaN(shipping)) return { ok: false, errors: ['El monto de delivery no es válido (máximo 2 decimales).'] }

  const items: Record<string, unknown>[] = []
  for (const [index, line] of values.lines.entries()) {
    const price = parseDecimal(line.unitPrice)
    if (Number.isNaN(price)) return { ok: false, errors: [`El precio del producto ${index + 1} no es válido (máximo 2 decimales).`] }
    items.push({
      variantId: line.variantId,
      description: line.variantId ? undefined : blank(line.label),
      quantity: Number(line.quantity),
      unitPrice: price ?? undefined,
      customization: blank(line.customization),
    })
  }

  const c = values.customer
  const contactProblems = [phoneProblem(c.phone), emailProblem(c.email)].filter((m) => m !== undefined)
  if (contactProblems.length > 0) return { ok: false, errors: contactProblems }

  const candidate = {
    channel: values.channel,
    customer: {
      type: c.type,
      fullName: c.fullName,
      companyName: c.type === 'business' ? blank(c.companyName) : undefined,
      ...(c.type === 'business' && blank(c.ruc) ? { documentType: 'RUC', documentNumber: c.ruc.replace(/[\s.-]/g, '') } : {}),
      email: blank(c.email),
      phone: blank(c.phone),
    },
    items,
    discountTotal: discount ?? 0,
    engravingTotal: engraving ?? 0,
    shippingTotal: shipping ?? 0,
    withIgv: appliesIgv(values),
    shippingAddress: blank(values.shippingAddress),
    internalNotes: blank(values.internalNotes),
    customerConfirmed: values.customerConfirmed,
    confirm: values.confirm,
  }

  const parsed = directOrderBody.safeParse(candidate)
  if (parsed.success) return { ok: true, body: parsed.data }
  const messages = [...new Set(parsed.error.issues.map((i) => i.message))]
  return { ok: false, errors: messages }
}

/** Suma una tabla del catálogo: si ya está en la venta, sube su cantidad en 1 (no repite la fila). */
export function addVariantLine(lines: readonly SaleLine[], variantId: string, label: string, newKey: () => string): SaleLine[] {
  const existing = lines.find((l) => l.variantId === variantId)
  if (existing) {
    const qty = Number(existing.quantity)
    return lines.map((l) => (l === existing ? { ...l, quantity: String(Number.isFinite(qty) && qty > 0 ? qty + 1 : 1) } : l))
  }
  return [...lines, { key: newKey(), variantId, label, quantity: '1', unitPrice: '', customization: '' }]
}

/** Cambia la cantidad de una fila en `delta`, sin bajar de 1. */
export function stepQuantity(line: SaleLine, delta: number): SaleLine {
  const qty = Number(line.quantity)
  return { ...line, quantity: String(Math.max(1, (Number.isFinite(qty) && qty > 0 ? qty : 1) + delta)) }
}

/** Importe de una fila (precio escrito o sugerido por cantidad); null si aún no tiene precio. */
export function lineTotal(line: SaleLine, priceOf: (line: SaleLine) => number | null): number | null {
  const qty = Number(line.quantity)
  const price = parseDecimal(line.unitPrice) ?? priceOf(line)
  if (!Number.isFinite(qty) || qty <= 0 || price === null || Number.isNaN(price)) return null
  return Math.round(price * qty * 100) / 100
}

/** Monto escrito en soles; vacío o no válido cuenta 0 (el error se muestra al crear la venta). */
const amount = (text = '') => {
  const value = parseDecimal(text)
  return value !== null && !Number.isNaN(value) ? value : 0
}

/**
 * Resumen de la venta: las tablas (sin bajar de 0; el IGV va incluido y se desglosa solo de ellas), más grabados y
 * delivery tal cual, y cuántas filas aún no tienen precio.
 */
export function saleSummary(
  lines: readonly SaleLine[],
  discountText: string,
  priceOf: (line: SaleLine) => number | null,
  withIgv = false,
  extras: { engraving?: string; shipping?: string } = {},
) {
  const subtotal = saleSubtotal(lines, priceOf)
  const discount = amount(discountText)
  const base = Math.max(0, Math.round((subtotal - discount) * 100) / 100)
  const igv = withIgv ? Math.round((base - base / (1 + IGV_RATE)) * 100) / 100 : 0
  const engraving = amount(extras.engraving)
  const shipping = amount(extras.shipping)
  return {
    subtotal,
    discount,
    base,
    igv,
    engraving,
    shipping,
    total: Math.round((base + engraving + shipping) * 100) / 100,
    missingPrices: lines.filter((l) => lineTotal(l, priceOf) === null).length,
  }
}
