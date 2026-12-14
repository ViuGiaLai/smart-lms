'use client'

import { showResults } from '@/components/ui/workspace-action'
import { ActionFeedback } from '@/components/ui/workspace-action'
import { Badge } from '@/components/ui/badge'
import Link from 'next/link'
import { useState, type FormEvent } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import api from '@/lib/api'
import { useSearchParams } from 'next/navigation'
import { AcademicSelect, apiMessage, catalogLabels, catalogParents, fieldClass, type CatalogItem, type CatalogKind, type CatalogPage } from '@/components/account/AcademicSelect'
import { academicLabels } from '@/components/account/Profile'
import { Button } from '@/components/ui/button'
import { ErrorState } from '@/components/ui/empty-state'
import { PageHeader } from '@/components/ui/page-header'
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/dialog'

const catalogPath = '/api/v1/admin/academic-catalog'
const requestsPath = '/api/v1/admin/profile-change-requests'
const card = 'min-w-0 space-y-4 rounded-xl border border-border bg-card p-4 sm:p-5'

export default function AdminCatalogPage() {
  const params = useSearchParams()
  const tab = params.get('tab') === 'requests' ? 'requests' : 'catalog'
  return <div className="mx-auto max-w-7xl space-y-4 p-4 sm:p-5 lg:p-6">
    <PageHeader title="Hồ sơ và kỳ đào tạo" />
    <nav aria-label="Hồ sơ và kỳ đào tạo" className="flex gap-5 border-b text-sm font-medium text-muted-foreground">
      {(['catalog','requests'] as const).map(key =>
        <Link key={key} href={key === 'catalog' ? '/admin-catalog' : '/admin-catalog?tab=requests'}
          aria-current={tab === key ? 'page' : undefined}
          className="-mb-px border-b-2 border-transparent pb-2 pt-1 hover:text-foreground aria-[current=page]:border-primary aria-[current=page]:text-primary">
          {key === 'catalog' ? 'Danh mục' : 'Xác minh hồ sơ'}
        </Link>)}
    </nav>
    {tab === 'catalog' ? <Catalog /> : <Requests />}
  </div>
}

function Catalog() {
  const client = useQueryClient()
  const [kind, setKind] = useState<CatalogKind>('organization')
  const [term, setTerm] = useState('')
  const [q, setQ] = useState('')
  const [offset, setOffset] = useState(0)
  const [editing, setEditing] = useState<CatalogItem | 'new' | null>(null)
  const [notice, setNotice] = useState('')
  function changeKind(next: CatalogKind) {
    setKind(next); setTerm(''); setQ(''); setOffset(0); setEditing(null); setNotice('')
  }
  const page = useQuery({
    queryKey: ['admin-academic-catalog', kind, q, offset],
    queryFn: async () => (await api.get<CatalogPage>(`${catalogPath}/${kind}`, { params: { q, offset } })).data,
  })
  return <>
    <section tabIndex={-1} id="catalog-results" className={card} aria-label={catalogLabels[kind]}>
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-3 sm:grid-cols-[minmax(0,16rem)_minmax(12rem,22rem)_auto]">
        <label className="min-w-0 space-y-1 text-xs font-medium max-sm:col-span-2">Loại dữ liệu
          <select aria-label="Loại dữ liệu" className={fieldClass} value={kind} onChange={event => changeKind(event.target.value as CatalogKind)}>
            {Object.entries(catalogLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        <form className="flex min-w-0 items-end gap-2" onSubmit={(event) => { event.preventDefault(); setOffset(0); setQ(term.trim()) }}>
          <label className="min-w-0 flex-1 space-y-1 text-xs font-medium">Tên hoặc mã
            <input type="search" className={fieldClass} maxLength={100} value={term} onChange={(event) => {
              setTerm(event.target.value)
              if (!event.target.value) { setQ(''); setOffset(0) }
            }} />
          </label>
          <Button variant="outline">Tìm</Button>
        </form>
        <Button className="justify-self-end" type="button" onClick={() => { setNotice(''); setEditing('new') }}>Thêm mục</Button>
      </div>
      {notice && <ActionFeedback message={notice} />}
      {page.isPending ? <p role="status">Đang tải danh mục…</p> : page.isError ?
        <ErrorState message={apiMessage(page.error)} actionLabel="Tải lại" onAction={() => void page.refetch()} /> :
        page.data.data.length ? <div className="overflow-x-auto">
          <table className="w-full min-w-0 text-left text-sm max-sm:block sm:min-w-[30rem]">
            <thead className="max-sm:sr-only border-b border-border text-muted-foreground"><tr>
              <th scope="col" className="p-2">Mã</th><th scope="col" className="p-2">Tên</th><th scope="col" className="p-2">Trạng thái</th>
              <th scope="col" className="p-2 text-right">Thao tác</th>
            </tr></thead>
            <tbody className="divide-y divide-border max-sm:block">{page.data.data.map((item) => <tr key={item.id} className="max-sm:grid max-sm:grid-cols-[minmax(0,1fr)_auto] max-sm:items-center max-sm:gap-1 max-sm:py-3 max-sm:[&_td]:h-auto max-sm:[&_td]:p-0">
              <td className="p-2 font-medium max-sm:text-xs max-sm:text-muted-foreground">{item.code}</td><td className="p-2 max-sm:col-start-1 max-sm:font-semibold">{item.name}</td>
              <td className="p-2 max-sm:col-start-1"><Badge variant={item.active ? 'success' : 'secondary'}>{item.active ? 'Hoạt động' : 'Đã vô hiệu hóa'}</Badge></td>
              <td className="p-2 text-right max-sm:col-start-2 max-sm:row-start-1 max-sm:row-span-3"><Button size="sm" type="button" variant="outline" aria-label={`Sửa ${item.name}`}
                onClick={() => { setNotice(''); setEditing(item) }}>Chỉnh sửa</Button></td>
            </tr>)}</tbody>
          </table>
        </div> : <p className="text-sm text-muted-foreground">{q ? 'Không tìm thấy mục theo tên hoặc mã đã nhập.' : `Chưa có ${catalogLabels[kind].toLowerCase()}. Thêm mục để dùng trong hồ sơ và lớp học.`}</p>}
      {(offset > 0 || page.data?.nextOffset != null) && <div className="flex gap-2">
        <Button size="sm" variant="outline" type="button" disabled={!offset || page.isFetching} onClick={() => { showResults('catalog-results'); setOffset(Math.max(0, offset - 25)) }}>Trang trước</Button>
        <Button size="sm" variant="outline" type="button" disabled={page.data?.nextOffset == null || page.isFetching}
          onClick={() => { showResults('catalog-results'); setOffset(page.data?.nextOffset ?? 0) }}>Trang sau</Button>
      </div>}
    </section>
    {editing && <CatalogEditor key={editing === 'new' ? kind : editing.id} kind={kind} item={editing === 'new' ? undefined : editing}
      onCancel={() => setEditing(null)} onSave={async () => {
        setEditing(null)
        setNotice('Đã lưu danh mục.')
        await Promise.all([
          client.invalidateQueries({ queryKey: ['admin-academic-catalog'] }),
          client.invalidateQueries({ queryKey: ['academic-catalog'] }),
        ])
      }} />}
  </>
}

function CatalogEditor({ kind, item, onCancel, onSave }: { kind: CatalogKind; item?: CatalogItem; onCancel: () => void; onSave: () => Promise<void> }) {
  const [parent, setParent] = useState<CatalogItem>()
  const [scope, setScope] = useState<CatalogItem>()
  const [active, setActive] = useState(item?.active ?? true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [confirmed, setConfirmed] = useState(false)
  const parentKind = catalogParents[kind]
  const grandparent = parentKind ? catalogParents[parentKind] : undefined
  const ancestor = grandparent ? catalogParents[grandparent] : undefined
  const [root, setRoot] = useState<CatalogItem>()

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const period = kind === 'academic_year' || kind === 'semester' ? { starts_on: form.get('starts_on') || null, ends_on: form.get('ends_on') || null } : {}
    const body = { ...period, code: String(form.get('code')).trim(), name: String(form.get('name')).trim() }
    setBusy(true)
    setError('')
    try {
      if (item) await api.patch(`${catalogPath}/items/${item.id}`, { ...body, active })
      else await api.post(catalogPath, { ...body, kind, parent_id: parent?.id })
      await onSave()
    } catch (error) { setError(apiMessage(error)) } finally { setBusy(false) }
  }

  return <Dialog open onOpenChange={(open) => { if (!open && !busy) onCancel() }}>
    <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-xl"
      onEscapeKeyDown={(event) => { if (busy) event.preventDefault() }}
      onPointerDownOutside={(event) => { if (busy) event.preventDefault() }}>
    <DialogTitle>{item ? 'Chỉnh sửa mục' : 'Thêm mục'} · {catalogLabels[kind]}</DialogTitle>
    <DialogDescription>{item ? 'Cập nhật thông tin và trạng thái sử dụng của mục đã chọn.' : 'Nhập tên, mã và chọn đơn vị quản lý nếu có.'}</DialogDescription>
    <form className="space-y-4" onSubmit={save}>
    <fieldset disabled={busy} className="space-y-4">
    <div className="grid gap-3 sm:grid-cols-2">
      <label className="space-y-1 text-sm font-medium">Tên<input name="name" className={fieldClass} required minLength={2} maxLength={180} autoFocus defaultValue={item?.name} /></label>
      <label className="space-y-1 text-sm font-medium">Mã<input name="code" className={fieldClass} required maxLength={40} defaultValue={item?.code} /></label>
    </div>
    {(kind === 'semester' || kind === 'academic_year') && <div className="grid gap-3 sm:grid-cols-2">
      <label className="text-sm">Ngày bắt đầu<input className={fieldClass} type="date" name="starts_on" defaultValue={item?.starts_on ?? ''} min={parent?.starts_on ?? undefined} max={parent?.ends_on ?? undefined} /></label>
      <label className="text-sm">Ngày kết thúc<input className={fieldClass} type="date" name="ends_on" defaultValue={item?.ends_on ?? ''} min={parent?.starts_on ?? undefined} max={parent?.ends_on ?? undefined} /></label>
    </div>}
    {!item && ancestor && <AcademicSelect kind={ancestor} value={root} disabled={busy} onChange={(value) => { setRoot(value); setScope(undefined); setParent(undefined) }} />}
    {!item && grandparent && <AcademicSelect key={root?.id} kind={grandparent} value={scope} parentId={root?.id}
      disabled={busy} onChange={(value) => { setScope(value); setParent(undefined) }} />}
    {!item && parentKind && <AcademicSelect key={scope?.id} kind={parentKind} value={parent} parentId={scope?.id} disabled={busy} onChange={setParent} />}
    {item && <label className="flex items-center gap-2 text-sm">
      <input type="checkbox" checked={active} disabled={busy} onChange={(event) => { setActive(event.target.checked); setConfirmed(false) }} /> Hoạt động
    </label>}
    {item?.active && !active && <label className="flex items-start gap-2 text-sm">
      <input type="checkbox" className="mt-1" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} />
      Xác nhận ẩn mục này khỏi các lựa chọn mới. Hồ sơ đã liên kết vẫn giữ thông tin.
    </label>}
    {error && <ErrorState message={error} />}
    <div className="flex gap-2">
      <Button disabled={busy || (!item && !!parentKind && !parent) || (Boolean(item?.active) && !active && !confirmed)}>{busy ? 'Đang lưu…' : 'Lưu thay đổi'}</Button>
      <Button type="button" variant="outline" onClick={onCancel} disabled={busy}>Hủy</Button>
    </div>
    </fieldset>
    </form>
    </DialogContent>
  </Dialog>
}

type ReviewState = 'pending' | 'approved' | 'rejected'
type ReviewRequest = {
  id: number
  name: string
  role: string
  reason: string
  proposed: Partial<Record<keyof typeof academicLabels, string | null>>
  note?: string
  institutional_code?: string
}

function Requests() {
  const client = useQueryClient()
  const [state, setState] = useState<ReviewState>('pending')
  const [cursors, setCursors] = useState<number[]>([])
  const [notice, setNotice] = useState('')
  const page = useQuery({
    queryKey: ['profile-change-requests', state, cursors.at(-1)],
    queryFn: async () => (await api.get<{ data: ReviewRequest[]; nextBefore: number | null }>(requestsPath,
      { params: { state, before: cursors.at(-1) } })).data,
  })
  return <section tabIndex={-1} id="catalog-results" className={card}>
    <label className="block max-w-xs space-y-1 text-sm font-medium">Trạng thái yêu cầu
      <select className={fieldClass} value={state} onChange={(event) => {
        setState(event.target.value as ReviewState); setCursors([]); setNotice('')
      }}>
        <option value="pending">Chờ duyệt</option><option value="approved">Đã duyệt</option><option value="rejected">Đã từ chối</option>
      </select>
    </label>
    {notice && <ActionFeedback message={notice} />}
    {page.isPending && <p role="status">Đang tải yêu cầu…</p>}
    {page.isError && <ErrorState message={apiMessage(page.error)} actionLabel="Tải lại" onAction={() => void page.refetch()} />}
    {page.data && !page.data.data.length && <p className="text-sm text-muted-foreground">Chưa có yêu cầu ở trạng thái này.</p>}
    <ul className="divide-y divide-border">{page.data?.data.map((entry) => <li className="space-y-2 py-4" key={entry.id}>
      <h2 className="font-medium">{entry.name} <span className="text-sm font-normal text-muted-foreground">· {entry.role === 'instructor' ? 'Giảng viên' : 'Học viên'}</span></h2>
      <dl className="grid gap-1 text-sm sm:grid-cols-2">{Object.entries(entry.proposed).map(([key, label]) => label &&
        <div key={key}><dt className="inline text-muted-foreground">{academicLabels[key as keyof typeof academicLabels]} · </dt><dd className="inline">{label}</dd></div>)}</dl>
      <p className="whitespace-pre-wrap break-words text-sm">{entry.reason}</p>
      {entry.note && <p className="whitespace-pre-wrap break-words text-sm text-muted-foreground">{entry.note}</p>}
      {state === 'pending' && <RequestDecision entry={entry} onDone={async () => {
        setNotice('Đã xử lý yêu cầu.')
        await client.invalidateQueries({ queryKey: ['profile-change-requests'] })
      }} />}
    </li>)}</ul>
    {(cursors.length > 0 || page.data?.nextBefore != null) && <div className="flex gap-2">
      <Button type="button" size="sm" variant="outline" disabled={!cursors.length || page.isFetching} onClick={() => { showResults('catalog-results'); setCursors(cursors.slice(0, -1)) }}>Trang trước</Button>
      <Button type="button" size="sm" variant="outline" disabled={page.data?.nextBefore == null || page.isFetching} onClick={() => {
        if (page.data?.nextBefore != null) { showResults('catalog-results'); setCursors([...cursors, page.data.nextBefore]) }
      }}>Trang sau</Button>
    </div>}
  </section>
}

function revealDecision(form: HTMLFormElement | null) {
  form?.scrollIntoView({ block: 'nearest' })
}

function RequestDecision({ entry, onDone }: { entry: ReviewRequest; onDone: () => Promise<void> }) {
  const [decision, setDecision] = useState<'approved' | 'rejected'>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  if (!decision) return <div className="flex flex-wrap gap-2">
    <Button type="button" size="sm" variant="outline" onClick={() => setDecision('approved')}>Duyệt</Button>
    <Button type="button" size="sm" variant="outline" onClick={() => setDecision('rejected')}>Từ chối</Button>
  </div>
  return <form ref={revealDecision} className="grid max-w-md gap-2 rounded-lg bg-muted p-3" onSubmit={async (event) => {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const code = String(form.get('code') ?? '').trim()
    setBusy(true)
    setError('')
    try {
      await api.patch(`${requestsPath}/${entry.id}`, { decision, note: form.get('note'),
        ...(decision === 'approved' && { institutional_code: code || null }) })
      await onDone()
    } catch (error) { setError(apiMessage(error)) } finally { setBusy(false) }
  }}>
    {decision === 'approved' && <label className="space-y-1 text-sm font-medium">Mã do đơn vị cấp
      <input name="code" className={fieldClass} maxLength={60} defaultValue={entry.institutional_code} /></label>}
    <label className="space-y-1 text-sm font-medium">{decision === 'approved' ? 'Ghi chú' : 'Lý do từ chối'}
      <textarea name="note" className={fieldClass} required={decision === 'rejected'} maxLength={1000} rows={2} /></label>
    {error && <ErrorState message={error} />}
    <div className="flex gap-2">
      <Button disabled={busy} size="sm" variant={decision === 'approved' ? 'default' : 'destructive'}>{decision === 'approved' ? 'Xác nhận duyệt' : 'Xác nhận từ chối'}</Button>
      <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => { setDecision(undefined); setError('') }}>Hủy</Button>
    </div>
  </form>
}
