import { describe, expect, it } from 'vitest'
import { addVariantLine, buildDirectOrder, draftTitle, emptySale, phoneProblem, saleFromDraft, lineTotal, saleSubtotal, saleSummary, stepQuantity, suggestedPrice, type SaleLine, type SaleValues } from './direct-sale-logic'

const VARIANT = '3f2b8c1e-5d4a-4e7b-9a10-2c6d8e9f0a1b'
const line = (over: Partial<SaleLine> = {}): SaleLine => ({
  key: 'a',
  variantId: VARIANT,
  label: 'Super Grill · XL',
  quantity: '2',
  unitPrice: '',
  customization: '',
  ...over,
})
const sale = (over: Partial<SaleValues> = {}): SaleValues => ({
  ...emptySale(),
  customer: { type: 'individual', fullName: 'Ana Pérez', companyName: '', ruc: '', email: '', phone: '987654321' },
  lines: [line()],
  ...over,
})

describe('buildDirectOrder', () => {
  it('arma el cuerpo con precio vacío para usar la regla de siempre', () => {
    const result = buildDirectOrder(sale())
    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.body.items[0]).toMatchObject({ variantId: VARIANT, quantity: 2 })
      expect(result.body.items[0]?.unitPrice).toBeUndefined()
      expect(result.body.channel).toBe('whatsapp')
    }
  })

  it('lleva el precio escrito y la personalización', () => {
    const result = buildDirectOrder(sale({ lines: [line({ unitPrice: '120,50', customization: 'Grabado: "Ana"' })] }))
    expect(result.ok && result.body.items[0]).toMatchObject({ unitPrice: 120.5, customization: 'Grabado: "Ana"' })
  })

  it('una pieza a medida exige precio', () => {
    const custom = line({ variantId: undefined, label: 'Tabla especial' })
    expect(buildDirectOrder(sale({ lines: [custom] })).ok).toBe(false)
    expect(buildDirectOrder(sale({ lines: [{ ...custom, unitPrice: '200' }] })).ok).toBe(true)
  })

  it('exige productos, contacto y confirmación del cliente para reservar', () => {
    expect(buildDirectOrder(sale({ lines: [] })).ok).toBe(false)
    expect(buildDirectOrder(sale({ customer: { ...sale().customer, phone: '' } })).ok).toBe(false)
    expect(buildDirectOrder(sale({ confirm: true })).ok).toBe(false)
    expect(buildDirectOrder(sale({ confirm: true, customerConfirmed: true })).ok).toBe(true)
  })

  it('rechaza precios y descuentos mal escritos con un mensaje claro', () => {
    const badPrice = buildDirectOrder(sale({ lines: [line({ unitPrice: 'abc' })] }))
    expect(!badPrice.ok && badPrice.errors[0]).toMatch(/precio del producto 1/)
    const badDiscount = buildDirectOrder(sale({ discount: '1.234' }))
    expect(!badDiscount.ok && badDiscount.errors[0]).toMatch(/descuento/)
  })

  it('una empresa necesita su razón social y su RUC', () => {
    const business = sale({ customer: { ...sale().customer, type: 'business', ruc: '20601234565' } })
    expect(buildDirectOrder(business).ok).toBe(false)
    const ok = buildDirectOrder({ ...business, customer: { ...business.customer, companyName: 'Acme SAC' } })
    expect(ok.ok && ok.body.customer).toMatchObject({ companyName: 'Acme SAC', documentType: 'RUC', documentNumber: '20601234565' })
  })

  it('sin RUC o con un RUC mal escrito no se crea la venta de una empresa', () => {
    const business = (ruc: string) => sale({ customer: { ...sale().customer, type: 'business', companyName: 'Acme SAC', ruc } })
    expect(buildDirectOrder(business(''))).toEqual({ ok: false, errors: ['Indica el RUC de la empresa.'] })
    expect(buildDirectOrder(business('20601234566'))).toMatchObject({ ok: false, errors: [expect.stringMatching(/RUC no es válido/)] })
  })

  it('a una persona no se le envía RUC aunque se haya escrito antes de cambiar el tipo', () => {
    const result = buildDirectOrder(sale({ customer: { ...sale().customer, ruc: '20601234565' } }))
    expect(result.ok && result.body.customer).not.toHaveProperty('documentType')
  })

  it('una persona lleva IGV solo si se marca; una empresa, siempre', () => {
    const plain = buildDirectOrder(sale())
    expect(plain.ok && plain.body.withIgv).toBe(false)
    const marked = buildDirectOrder(sale({ withIgv: true }))
    expect(marked.ok && marked.body.withIgv).toBe(true)
    const business = buildDirectOrder(sale({ customer: { ...sale().customer, type: 'business', companyName: 'Acme SAC', ruc: '20601234565' } }))
    expect(business.ok && business.body.withIgv).toBe(true)
  })
})

describe('phoneProblem', () => {
  it('no avisa si está vacío o es un número completo', () => {
    for (const ok of ['', '  ', '987 654 321', '+51 987-654-321']) expect(phoneProblem(ok)).toBeUndefined()
  })

  it('avisa si hay un nombre, faltan dígitos o hay dos números', () => {
    for (const bad of ['TAMAYO', '98765', '987654321 912345678']) expect(phoneProblem(bad)).toMatch(/Revisa el número/)
  })
})

describe('contacto mal escrito', () => {
  const withContact = (over: Partial<SaleValues['customer']>) => buildDirectOrder(sale({ customer: { ...sale().customer, ...over } }))

  it('en Perú exige un celular de 9 dígitos que empiece en 9', () => {
    for (const ok of ['987654321', '+51 987 654 321', '51987654321', '+1 415 555 2671']) expect(withContact({ phone: ok }).ok).toBe(true)
    for (const bad of ['98564231455', '187654321', '+51 98765']) expect(withContact({ phone: bad }).ok).toBe(false)
  })

  it('rechaza letras sobrantes después del .com de un correo común', () => {
    expect(withContact({ email: 'pedro@gmail.comkksl' })).toMatchObject({ ok: false, errors: [expect.stringMatching(/correo/)] })
    for (const ok of ['pedro@gmail.com', 'ana@yahoo.com.pe', 'ventas@empresa.pe']) expect(withContact({ email: ok }).ok).toBe(true)
  })
})

describe('precios sugeridos y subtotal', () => {
  const variant = { catalogPrice: 100, priceTiers: [{ minQuantity: 10, unitPrice: 80 }] }

  it('sugiere el precio por rango de cantidad', () => {
    expect(suggestedPrice(variant, 2)).toBe(100)
    expect(suggestedPrice(variant, 10)).toBe(80)
    expect(suggestedPrice({ catalogPrice: null, priceTiers: [] }, 2)).toBeNull()
  })

  it('suma con el precio escrito o el sugerido e ignora lo que aún no tiene precio', () => {
    const lines = [line({ quantity: '2' }), line({ key: 'b', quantity: '1', unitPrice: '50' }), line({ key: 'c', quantity: '3' })]
    const priceOf = (l: SaleLine) => (l.key === 'c' ? null : 100)
    expect(saleSubtotal(lines, priceOf)).toBe(2 * 100 + 50)
  })
})

describe('elegir tablas y resumen', () => {
  let n = 0
  const key = () => 'k' + ++n

  it('agrega una tabla nueva y, si ya estaba, sube su cantidad', () => {
    const once = addVariantLine([], VARIANT, 'Moshaco Large', key)
    expect(once).toHaveLength(1)
    expect(once[0]).toMatchObject({ variantId: VARIANT, quantity: '1', label: 'Moshaco Large' })
    const twice = addVariantLine(once, VARIANT, 'Moshaco Large', key)
    expect(twice).toHaveLength(1)
    expect(twice[0]?.quantity).toBe('2')
  })

  it('la cantidad no baja de 1', () => {
    expect(stepQuantity(line({ quantity: '1' }), -1).quantity).toBe('1')
    expect(stepQuantity(line({ quantity: '3' }), 1).quantity).toBe('4')
    expect(stepQuantity(line({ quantity: 'x' }), 1).quantity).toBe('2')
  })

  it('calcula el importe de cada fila y el total con descuento', () => {
    const priceOf = (l: SaleLine) => (l.variantId ? 100 : null)
    expect(lineTotal(line({ quantity: '2' }), priceOf)).toBe(200)
    expect(lineTotal(line({ quantity: '2', unitPrice: '90.50' }), priceOf)).toBe(181)
    expect(lineTotal(line({ variantId: undefined, unitPrice: '' }), priceOf)).toBeNull()
    const summary = saleSummary([line({ quantity: '2' }), line({ key: 'b', variantId: undefined })], '20', priceOf)
    expect(summary).toEqual({ subtotal: 200, discount: 20, base: 180, igv: 0, engraving: 0, shipping: 0, total: 180, missingPrices: 1 })
    expect(saleSummary([line({ quantity: '1' })], '500', priceOf).total).toBe(0)
    expect(saleSummary([line({ quantity: '1' })], 'abc', priceOf).discount).toBe(0)
  })

  it('suma el IGV de 18 % sobre el total con descuento', () => {
    const priceOf = () => 100
    expect(saleSummary([line({ quantity: '2' })], '20', priceOf, true)).toEqual({ subtotal: 200, discount: 20, base: 180, igv: 27.46, engraving: 0, shipping: 0, total: 180, missingPrices: 0 })
    // Grabados y delivery se suman sin IGV: el IGV sale solo de las tablas.
    const extras = saleSummary([line({ quantity: '2' })], '20', priceOf, true, { engraving: '30', shipping: '15.5' })
    expect(extras).toMatchObject({ igv: 27.46, engraving: 30, shipping: 15.5, total: 225.5 })
    expect(saleSummary([line({ quantity: '2' })], '', priceOf).igv).toBe(0)
  })
})

describe('borradores', () => {
  const line: SaleLine = { key: 'a', variantId: 'v1', label: 'Nuiti Estándar', quantity: '3', unitPrice: '', customization: '' }

  it('se nombran por la empresa, la persona o lo que se lleva', () => {
    const sale = emptySale()
    expect(draftTitle(sale)).toBe('Venta sin cliente')
    expect(draftTitle({ ...sale, lines: [line] })).toBe('3 × Nuiti Estándar')
    expect(draftTitle({ ...sale, customer: { ...sale.customer, fullName: ' Ana ' } })).toBe('Ana')
    expect(draftTitle({ ...sale, customer: { ...sale.customer, type: 'business', companyName: 'PROMUNE', fullName: 'Ana' } })).toBe('PROMUNE')
  })

  it('vuelven al formulario tal como se guardaron, y lo que falte queda vacío', () => {
    const sale: SaleValues = { ...emptySale(), lines: [line], discount: '10', customer: { ...emptySale().customer, fullName: 'Ana' } }
    expect(saleFromDraft(JSON.parse(JSON.stringify(sale)) as Record<string, unknown>)).toEqual(sale)
    expect(saleFromDraft({ customer: { fullName: 'Ana' }, lines: 'x' })).toEqual({ ...emptySale(), customer: { ...emptySale().customer, fullName: 'Ana' } })
  })
})
