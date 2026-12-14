'use client'

import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import api from '@/lib/api'
import { Button } from '@/components/ui/button'

export const catalogLabels = {
  organization: 'Trường và tổ chức đào tạo', faculty: 'Khoa', department: 'Bộ môn', major: 'Ngành học',
  specialization: 'Chuyên môn', title: 'Học hàm', degree: 'Học vị', academic_year: 'Năm học',
  semester: 'Học kỳ', admission_year: 'Khóa tuyển sinh', student_group: 'Lớp sinh hoạt',
}
export type CatalogKind = keyof typeof catalogLabels
export const catalogParents: Partial<Record<CatalogKind, CatalogKind>> = {
  faculty: 'organization', department: 'faculty', major: 'faculty', semester: 'academic_year', student_group: 'major',
}
export type CatalogItem = { starts_on?: string | null; ends_on?: string | null; id: number; kind: CatalogKind; parent_id: number | null; code: string; name: string; active: boolean }
export type CatalogPage = { data: CatalogItem[]; nextOffset: number | null }
export const fieldClass = 'block w-full rounded-md border border-input bg-card px-3 py-2 text-base md:py-[7px] md:text-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-70'

export function apiMessage(error: unknown) {
  const detail = (error as { response?: { data?: { detail?: unknown } } })?.response?.data?.detail
  return typeof detail === 'string' ? detail : 'Chưa thể thực hiện thao tác. Vui lòng thử lại.'
}

export function AcademicSelect({ kind, label = catalogLabels[kind], value, onChange, parentId, disabled, excluded = [] }: {
  kind: CatalogKind
  label?: string
  value?: CatalogItem
  onChange: (item?: CatalogItem) => void
  parentId?: number | null
  disabled?: boolean
  excluded?: number[]
}) {
  const [search, setSearch] = useState('')
  const [query, setQuery] = useState('')
  const [offset, setOffset] = useState(0)
  const unavailable = Boolean(disabled || (catalogParents[kind] && !parentId))
  useEffect(() => {
    const timer = setTimeout(() => { setQuery(search.trim()); setOffset(0) }, 250)
    return () => clearTimeout(timer)
  }, [search])
  const page = useQuery({
    queryKey: ['academic-catalog', kind, parentId, query, offset],
    enabled: !unavailable,
    queryFn: async () => (await api.get<CatalogPage>(`/api/v1/catalog/academic/${kind}`, {
      params: { parent_id: parentId, q: query, offset },
    })).data,
  })
  const options = page.data?.data.filter((item) => item.id !== value?.id && !excluded.includes(item.id)) ?? []
  return <div className="min-w-0 space-y-1.5">
    {!unavailable && <input className={fieldClass} type="search" maxLength={100} placeholder={`Tìm ${label.toLowerCase()}`}
      aria-label={`Tìm ${label.toLowerCase()}`} value={search} onChange={(event) => setSearch(event.target.value)} />}
    <label className="block space-y-1 text-sm font-medium">
      <span>{label}</span>
      <select className={fieldClass} disabled={unavailable} value={value?.id ?? ''} onChange={(event) => {
        const selected = options.find((item) => item.id === Number(event.target.value))
        onChange(selected)
      }}>
        <option value="">Chọn {label.toLowerCase()}</option>
        {value && <option value={value.id}>{value.name}{value.active ? '' : ' (đã ngừng hoạt động)'}</option>}
        {options.map((item) => <option key={item.id} value={item.id}>{item.name} · {item.code}</option>)}
      </select>
    </label>
    {page.isFetching && !unavailable && <p role="status" className="text-xs text-muted-foreground">Đang tải…</p>}
    {page.isError && !unavailable && <button type="button" className="text-sm text-destructive underline" onClick={() => void page.refetch()}>Tải lại danh mục</button>}
    {!unavailable && page.data && !options.length && !value && <p className="text-xs text-muted-foreground">Chưa có lựa chọn phù hợp.</p>}
    {!unavailable && (offset > 0 || page.data?.nextOffset != null) && <div className="flex gap-2">
      <Button size="sm" variant="outline" type="button" disabled={offset === 0 || page.isFetching} onClick={() => setOffset(Math.max(0, offset - 25))}>Trước</Button>
      <Button size="sm" variant="outline" type="button" disabled={page.data?.nextOffset == null || page.isFetching} onClick={() => setOffset(page.data?.nextOffset ?? 0)}>Sau</Button>
    </div>}
  </div>
}
