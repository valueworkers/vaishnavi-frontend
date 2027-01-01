import { useMemo, useState } from 'react'
import { FiChevronDown, FiChevronRight, FiPlus, FiTrash2 } from 'react-icons/fi'
import { btnSecondary, fieldClass, labelClass } from '../../utils/ui'
import { blankResourceDraft } from '../../utils/resourceBulkImport'

function Field({ label, children, wide }) {
  return (
    <label className={wide ? 'sm:col-span-2' : ''}>
      <span className={labelClass}>{label}</span>
      {children}
    </label>
  )
}

function summary(product) {
  const name = product.name || 'Untitled product'
  const bits = [product.handleId, product.sku, product.price ? `Price ${product.price}` : '', product.stock ? `Stock ${product.stock}` : '']
    .filter(Boolean)
  const variants = product.variants?.length ? `${product.variants.length} variant${product.variants.length === 1 ? '' : 's'}` : 'No variants'
  return { name, bits: bits.join(' · '), variants }
}

export default function ResourceImportProductPreview({ products, onChange, disabled }) {
  const [query, setQuery] = useState('')
  const [openIndex, setOpenIndex] = useState(0)

  const update = (index, patch) => {
    onChange(products.map((product, productIndex) => (productIndex === index ? { ...product, ...patch } : product)))
  }

  const updateList = (index, key, itemIndex, patch) => {
    const list = products[index][key].map((item, current) => (current === itemIndex ? { ...item, ...patch } : item))
    update(index, { [key]: list })
  }

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase()
    return products
      .map((product, index) => ({ product, index }))
      .filter(({ product }) => {
        if (!needle) return true
        return [product.name, product.handleId, product.sku].some((value) => String(value || '').toLowerCase().includes(needle))
      })
  }, [products, query])

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs font-medium text-slate-700">Product preview · {products.length} product(s)</p>
        <button
          type="button"
          className={btnSecondary}
          disabled={disabled}
          onClick={() => {
            onChange([...products, blankResourceDraft()])
            setOpenIndex(products.length)
            setQuery('')
          }}
        >
          <FiPlus className="h-3.5 w-3.5" aria-hidden />
          Add product
        </button>
      </div>
      {products.length > 1 ? (
        <label>
          <span className={labelClass}>Find a product</span>
          <input
            className={fieldClass}
            value={query}
            disabled={disabled}
            placeholder="Name, handle, or SKU"
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
      ) : null}
      {products.length === 0 ? (
        <p className="rounded-md border border-dashed border-slate-200 px-3 py-4 text-center text-xs text-slate-500">
          No products in this file. Add a product to import.
        </p>
      ) : null}
      {products.length > 0 && visible.length === 0 ? (
        <p className="rounded-md border border-dashed border-slate-200 px-3 py-4 text-center text-xs text-slate-500">
          No product matches that search.
        </p>
      ) : null}
      {visible.map(({ product, index }) => {
        const open = openIndex === index
        const info = summary(product)
        return (
          <section key={index} className="rounded-lg border border-slate-200 bg-white">
            <div className="flex items-stretch gap-1 p-2">
              <button
                type="button"
                className="flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-md px-2 text-left hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                aria-expanded={open}
                aria-controls={`resource-import-product-${index}`}
                onClick={() => setOpenIndex(open ? -1 : index)}
              >
                {open ? <FiChevronDown className="h-4 w-4 shrink-0 text-slate-500" aria-hidden /> : <FiChevronRight className="h-4 w-4 shrink-0 text-slate-500" aria-hidden />}
                <span className="min-w-0">
                  <span className="block truncate text-sm font-semibold text-slate-900">
                    Product {index + 1}: {info.name}
                  </span>
                  <span className="block truncate text-xs text-slate-500">
                    {[info.bits, info.variants].filter(Boolean).join(' · ')}
                  </span>
                </span>
              </button>
              <button
                type="button"
                className="inline-flex min-h-11 items-center gap-1 rounded-md px-2 text-xs font-semibold text-rose-700 hover:bg-rose-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 disabled:opacity-50"
                disabled={disabled}
                onClick={() => {
                  onChange(products.filter((_, productIndex) => productIndex !== index))
                  setOpenIndex((current) => (current === index ? -1 : current > index ? current - 1 : current))
                }}
              >
                <FiTrash2 className="h-3.5 w-3.5" aria-hidden />
                Remove
              </button>
            </div>
            {open ? (
              <div id={`resource-import-product-${index}`} className="border-t border-slate-100 p-3">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <Field label="Name">
                    <input className={fieldClass} value={product.name} disabled={disabled} onChange={(e) => update(index, { name: e.target.value })} />
                  </Field>
                  <Field label="Handle">
                    <input className={fieldClass} value={product.handleId} disabled={disabled} onChange={(e) => update(index, { handleId: e.target.value })} />
                  </Field>
                  <Field label="Description" wide>
                    <textarea className={`${fieldClass} min-h-16`} rows={2} value={product.description} disabled={disabled} onChange={(e) => update(index, { description: e.target.value })} />
                  </Field>
                  <Field label="SKU">
                    <input className={fieldClass} value={product.sku} disabled={disabled} onChange={(e) => update(index, { sku: e.target.value })} />
                  </Field>
                  <Field label="Product price">
                    <input className={fieldClass} type="number" min="0" step="0.01" value={product.price} disabled={disabled} onChange={(e) => update(index, { price: e.target.value })} />
                  </Field>
                  <Field label="Brand">
                    <input className={fieldClass} value={product.brand} disabled={disabled} onChange={(e) => update(index, { brand: e.target.value })} />
                  </Field>
                  <Field label="Visible">
                    <select className={fieldClass} value={product.visible} disabled={disabled} onChange={(e) => update(index, { visible: e.target.value })}>
                      <option value="true">True</option>
                      <option value="false">False</option>
                    </select>
                  </Field>
                  <Field label="Collections" wide>
                    <input className={fieldClass} value={product.collections} disabled={disabled} placeholder="Sunglasses, Eyewear" onChange={(e) => update(index, { collections: e.target.value })} />
                  </Field>
                  <Field label="Image links, one per line" wide>
                    <textarea className={`${fieldClass} min-h-16`} rows={2} value={product.images} disabled={disabled} onChange={(e) => update(index, { images: e.target.value })} />
                  </Field>
                  <Field label="Stock quantity">
                    <input className={fieldClass} type="number" min="0" value={product.stock} disabled={disabled} onChange={(e) => update(index, { stock: e.target.value })} />
                  </Field>
                  <Field label="Discount">
                    <div className="grid grid-cols-2 gap-2">
                      <select className={fieldClass} value={product.discountMode} disabled={disabled} onChange={(e) => update(index, { discountMode: e.target.value })} aria-label={`Product ${index + 1} discount type`}>
                        <option value="">None</option>
                        <option value="PERCENT">Percent</option>
                        <option value="AMOUNT">Amount</option>
                      </select>
                      <input className={fieldClass} type="number" min="0" step="0.01" value={product.discountValue} disabled={disabled || !product.discountMode} onChange={(e) => update(index, { discountValue: e.target.value })} aria-label={`Product ${index + 1} discount value`} />
                    </div>
                  </Field>
                  <Field label="Weight">
                    <input className={fieldClass} type="number" min="0" value={product.weight} disabled={disabled} onChange={(e) => update(index, { weight: e.target.value })} />
                  </Field>
                  <Field label="Cost">
                    <input className={fieldClass} type="number" min="0" step="0.01" value={product.cost} disabled={disabled} onChange={(e) => update(index, { cost: e.target.value })} />
                  </Field>
                  <Field label="Ribbon">
                    <input className={fieldClass} value={product.ribbon} disabled={disabled} onChange={(e) => update(index, { ribbon: e.target.value })} />
                  </Field>
                </div>

                <div className="mt-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-semibold text-slate-800">Options</p>
                    <button type="button" className={btnSecondary} disabled={disabled} onClick={() => update(index, { options: [...product.options, { name: '', type: 'DROP_DOWN', choices: '' }] })}>
                      Add option
                    </button>
                  </div>
                  {product.options.map((option, optionIndex) => (
                    <div key={optionIndex} className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_8rem_1fr_auto]">
                      <input className={fieldClass} value={option.name} disabled={disabled} placeholder="Size" aria-label={`Product ${index + 1} option name`} onChange={(e) => updateList(index, 'options', optionIndex, { name: e.target.value })} />
                      <select className={fieldClass} value={option.type} disabled={disabled} aria-label={`Product ${index + 1} option type`} onChange={(e) => updateList(index, 'options', optionIndex, { type: e.target.value })}>
                        <option value="DROP_DOWN">List</option>
                        <option value="COLOR">Color</option>
                      </select>
                      <input className={fieldClass} value={option.choices} disabled={disabled} placeholder="small, medium, large" aria-label={`Product ${index + 1} option choices`} onChange={(e) => updateList(index, 'options', optionIndex, { choices: e.target.value })} />
                      <button type="button" className="min-h-11 text-xs font-semibold text-rose-700 sm:min-h-8" disabled={disabled} onClick={() => update(index, { options: product.options.filter((_, current) => current !== optionIndex) })}>
                        Remove
                      </button>
                    </div>
                  ))}
                </div>

                <div className="mt-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-semibold text-slate-800">Variants</p>
                    <button
                      type="button"
                      className={btnSecondary}
                      disabled={disabled}
                      onClick={() => update(index, { variants: [...product.variants, { sku: '', stock: '', visible: 'true', surcharge: '', price: '', choices: '' }] })}
                    >
                      Add variant
                    </button>
                  </div>
                  <p className="text-xs text-slate-500">
                    Leave variant price blank to use the product price. If this variant costs more or less, enter its full price.
                  </p>
                  {product.variants.map((variant, variantIndex) => (
                    <div key={variantIndex} className="grid grid-cols-1 gap-2 rounded-md border border-slate-100 p-2 sm:grid-cols-2">
                      <Field label="Choices">
                        <input className={fieldClass} value={variant.choices} disabled={disabled} placeholder="Size=small" onChange={(e) => updateList(index, 'variants', variantIndex, { choices: e.target.value })} />
                      </Field>
                      <Field label="Variant price">
                        <input
                          className={fieldClass}
                          type="number"
                          min="0"
                          step="0.01"
                          value={variant.price || ''}
                          disabled={disabled}
                          placeholder={product.price ? `Same as product, ${product.price}` : 'Same as product price'}
                          onChange={(e) => updateList(index, 'variants', variantIndex, { price: e.target.value, surcharge: '' })}
                        />
                      </Field>
                      <Field label="Variant SKU">
                        <input className={fieldClass} value={variant.sku} disabled={disabled} onChange={(e) => updateList(index, 'variants', variantIndex, { sku: e.target.value })} />
                      </Field>
                      <Field label="Variant stock">
                        <input className={fieldClass} type="number" min="0" value={variant.stock} disabled={disabled} onChange={(e) => updateList(index, 'variants', variantIndex, { stock: e.target.value })} />
                      </Field>
                      <Field label="Variant visible">
                        <select className={fieldClass} value={variant.visible} disabled={disabled} onChange={(e) => updateList(index, 'variants', variantIndex, { visible: e.target.value })}>
                          <option value="true">True</option>
                          <option value="false">False</option>
                        </select>
                      </Field>
                      <button type="button" className="min-h-11 text-left text-xs font-semibold text-rose-700 sm:col-span-2 sm:min-h-8" disabled={disabled} onClick={() => update(index, { variants: product.variants.filter((_, current) => current !== variantIndex) })}>
                        Remove variant
                      </button>
                    </div>
                  ))}
                </div>

                <div className="mt-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-semibold text-slate-800">Extra information</p>
                    <button type="button" className={btnSecondary} disabled={disabled} onClick={() => update(index, { additionalInfo: [...product.additionalInfo, { title: '', description: '' }] })}>
                      Add information
                    </button>
                  </div>
                  {product.additionalInfo.map((item, itemIndex) => (
                    <div key={itemIndex} className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <input className={fieldClass} value={item.title} disabled={disabled} placeholder="Title" aria-label={`Product ${index + 1} information title`} onChange={(e) => updateList(index, 'additionalInfo', itemIndex, { title: e.target.value })} />
                      <input className={fieldClass} value={item.description} disabled={disabled} placeholder="Details" aria-label={`Product ${index + 1} information details`} onChange={(e) => updateList(index, 'additionalInfo', itemIndex, { description: e.target.value })} />
                    </div>
                  ))}
                </div>

                <div className="mt-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-semibold text-slate-800">Custom text</p>
                    <button type="button" className={btnSecondary} disabled={disabled} onClick={() => update(index, { customTextFields: [...product.customTextFields, { label: '', charLimit: '500', mandatory: 'false' }] })}>
                      Add custom text
                    </button>
                  </div>
                  {product.customTextFields.map((item, itemIndex) => (
                    <div key={itemIndex} className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_6rem_8rem]">
                      <input className={fieldClass} value={item.label} disabled={disabled} placeholder="Label" aria-label={`Product ${index + 1} custom text label`} onChange={(e) => updateList(index, 'customTextFields', itemIndex, { label: e.target.value })} />
                      <input className={fieldClass} type="number" min="1" value={item.charLimit} disabled={disabled} aria-label={`Product ${index + 1} custom text limit`} onChange={(e) => updateList(index, 'customTextFields', itemIndex, { charLimit: e.target.value })} />
                      <select className={fieldClass} value={item.mandatory} disabled={disabled} aria-label={`Product ${index + 1} custom text required`} onChange={(e) => updateList(index, 'customTextFields', itemIndex, { mandatory: e.target.value })}>
                        <option value="false">Optional</option>
                        <option value="true">Required</option>
                      </select>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
          </section>
        )
      })}
    </div>
  )
}
