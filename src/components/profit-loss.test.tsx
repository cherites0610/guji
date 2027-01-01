import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { ProfitLoss } from './profit-loss'

const html = (value: string) => renderToStaticMarkup(<ProfitLoss value={value} />)

it('依正負上色，0 不上色', () => {
  expect(html('52002')).toBe('<span class="text-gain">+52,002</span>')
  expect(html('-2308')).toBe('<span class="text-loss">−2,308</span>')
  expect(html('0.3')).toBe('<span class="">0</span>')
})

it('百分比', () => {
  expect(renderToStaticMarkup(<ProfitLoss value="-0.0182" percent />)).toContain('−1.82%')
})
