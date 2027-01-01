// 集中顯示共用元件，供截圖核對外觀，不會進入正式版。開發時開啟 /e2e/gallery.html
import { useState } from 'react'
import { createRoot } from 'react-dom/client'
import { Card, SummaryList } from '../src/components/card'
import { Page } from '../src/components/page'
import { ProfitLoss } from '../src/components/profit-loss'
import { Sidebar, SidebarGroup, SidebarStock } from '../src/components/sidebar'
import { Button } from '../src/components/ui/button'
import { Dialog, DialogFooter } from '../src/components/ui/dialog'
import { Field, Input, Select, Textarea } from '../src/components/ui/field'
import { FilterGroup } from '../src/components/ui/filter-group'
import { SearchBox } from '../src/features/search/search-box'
import { formatDecimal } from '../src/lib/format'
import '../src/index.css'

const types = [
  { value: 'buy', label: '買進' },
  { value: 'sell', label: '賣出' },
  { value: 'dividend', label: '現金股利' },
] as const

function Gallery() {
  const [type, setType] = useState<(typeof types)[number]['value']>('sell')
  const [open, setOpen] = useState(false)
  const filters = <FilterGroup label="交易類型" options={types} value={type} onChange={setType} />

  return (
    <div className="flex h-dvh gap-3 p-3">
      <Sidebar route={{ page: 'stock', securityId: 1 }} search={<SearchBox />}>
        <SidebarGroup title="持有中" count={2}>
          <SidebarStock
            securityId={1}
            name="台積電"
            symbol="2330"
            active
            detail={<ProfitLoss percent value="0.1115" />}
          />
          <SidebarStock
            securityId={2}
            name="名稱很長的股票測試"
            symbol="2412"
            active={false}
            detail={<ProfitLoss percent value="-0.0182" />}
          />
        </SidebarGroup>
      </Sidebar>
      <Page
        aside={
          <>
            <Card title="未實現損益">
              <ProfitLoss value="52002" className="text-profit font-medium" />
              <SummaryList
                rows={[
                  { label: '均價', value: formatDecimal('583', { digits: 2 }) },
                  { label: '市值', value: formatDecimal('518400') },
                  { label: '已實現損益', value: <ProfitLoss value="-2308" /> },
                ]}
              />
            </Card>
            <Card title="觀察" action={<Button variant="link">編輯</Button>}>
              <SummaryList rows={[{ label: '目標價', value: '720' }]} />
            </Card>
          </>
        }
      >
        <p className="text-total font-medium">{formatDecimal('834450')}</p>
        <h1 className="text-title font-bold">股票名稱</h1>
        <p className="text-note">筆記內文</p>
        <p>交易與表格</p>
        <p className="text-label text-muted">欄位名稱與說明</p>
        <div className="my-4 flex items-center gap-2">
          <Button onClick={() => setOpen(true)}>開啟對話框</Button>
          <Button variant="outline">取消</Button>
          <Button disabled>不能儲存</Button>
          <Button size="small">小按鈕</Button>
        </div>
        {filters}
      </Page>
      {open && (
        <Dialog title="新增交易" onClose={() => setOpen(false)}>
          {filters}
          <div className="mt-4 grid grid-cols-2 gap-3">
            <Field label="成交日">
              <Input type="date" defaultValue="2026-12-31" />
            </Field>
            <Field label="股數，庫存 800" error="超過庫存 800 股">
              <Input inputMode="numeric" defaultValue="900" />
            </Field>
            <Field label="手續費" hint="依手續費 6 折試算">
              <Input defaultValue="166" />
            </Field>
            <Field label="類型">
              <Select defaultValue="stock">
                <option value="stock">股票</option>
                <option value="etf">ETF</option>
              </Select>
            </Field>
            <Field label="賣出檢討" className="col-span-2">
              <Textarea placeholder="和當初想的一樣嗎？" />
            </Field>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              取消
            </Button>
            <Button>儲存</Button>
          </DialogFooter>
        </Dialog>
      )}
    </div>
  )
}

const root = document.getElementById('root')
if (root) createRoot(root).render(<Gallery />)
