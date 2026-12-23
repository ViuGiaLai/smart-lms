'use client'

import { ActionFeedback, EditorDialog } from '@/components/ui/workspace-action'
import Link from 'next/link'
import { useState, type FormEvent } from 'react'
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query'
import { AcademicSelect, apiMessage, fieldClass, type CatalogItem } from '@/components/account/AcademicSelect'
import { UserAvatar } from '@/components/layout/AccountActions'
import { Button } from '@/components/ui/button'
import { ErrorState } from '@/components/ui/empty-state'
import { PageHeader } from '@/components/ui/page-header'
import api, { instructorApi } from '@/lib/api'
import { useAuth } from '@/lib/auth-context'

const endpoint = '/api/v1/classes'
const panel = 'space-y-4 rounded-xl border border-border bg-card p-4 sm:p-5'
type ClassItem = {
  facilitating?: boolean
  id: number; name: string; code: string; course_id: number; course_title: string; semester_id: number
  semester_name: string; instructor_name: string; starts_on: string; ends_on: string; is_open: boolean
}
type ClassMember = { id: number; name: string; avatarUrl?: string; institutional_code?: string; joined_at: string }
type Page<T> = { data: T[]; nextBefore: number | null }
type CourseOption = { id: string; title: string }

function dateLabel(value: string) {
  return new Date(value.length === 10 ? `${value}T00:00:00+07:00` : value).toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })
}

export default function ClassPage() {
  const { user } = useAuth()
  if (!user) return <p className="p-6" role="status">Đang tải lớp học…</p>
  return <ClassWorkspace key={user.id} owner={user.id} teaching={user.role === 'instructor' || user.role === 'admin'} />
}

function ClassWorkspace({ owner, teaching }: { owner: string; teaching: boolean }) {
  const cache = useQueryClient()
  const [editor, setEditor] = useState<'new' | ClassItem | null>(null)
  const [roster, setRoster] = useState<number | null>(null)
  const [invite, setInvite] = useState('')
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [rotate, setRotate] = useState<number | null>(null)
  const classes = useInfiniteQuery({
    queryKey: ['classes', owner], initialPageParam: null as number | null,
    queryFn: async ({ pageParam }) => (await api.get<Page<ClassItem>>(endpoint, { params: { before: pageParam } })).data,
    getNextPageParam: (page) => page.nextBefore,
  })
  const rows = classes.data?.pages.flatMap((page) => page.data) ?? []

  async function join(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    setError('')
    setNotice('')
    setBusy(true)
    try {
      await api.post(`${endpoint}/join`, { invite: new FormData(form).get('invite') })
      form.reset()
      setNotice('Đã tham gia lớp.')
      await cache.invalidateQueries({ queryKey: ['classes', owner] })
    } catch (error) { setError(apiMessage(error)) } finally { setBusy(false) }
  }

  return <div className="mx-auto max-w-7xl space-y-4 p-4 sm:p-5 lg:p-6">
    <PageHeader title={teaching ? 'Quản lý lớp học' : 'Lớp học của tôi'} description={teaching ?
      'Tổ chức lớp theo khóa học. Mời học viên bằng mã tham gia.' : 'Tham gia lớp bằng mã được giảng viên cấp và xem lịch của từng lớp.'} />
    {teaching ? <Button type="button" onClick={() => { setNotice(''); setEditor('new') }}>Tạo lớp học</Button> :
      <form className={panel} onSubmit={join}>
        <div className="flex flex-wrap items-end gap-3">
          <label className="min-w-0 space-y-1 text-sm font-medium">Mã tham gia lớp
            <input name="invite" className={fieldClass} required minLength={15} maxLength={64} autoComplete="off" />
          </label>
          <Button disabled={busy}>{busy ? 'Đang tham gia…' : 'Tham gia lớp'}</Button>
        </div>
      </form>}
    {notice && <ActionFeedback message={notice} />}
    {!rotate && error && <ErrorState message={error} />}
    {invite && <EditorDialog title="Mã tham gia lớp" close={() => setInvite('')}>
      <p className="text-sm text-muted-foreground">Gửi mã riêng cho học viên được mời. Bạn có thể tạo mã mới khi cần.</p>
      <input readOnly className={fieldClass + ' max-w-xs font-mono'} aria-label="Mã tham gia mới" value={invite} onFocus={(event) => event.target.select()} />
      <Button size="sm" variant="outline" type="button" onClick={() => setInvite('')}>Đóng</Button>
    </EditorDialog>}
    {editor && teaching && <ClassEditor key={editor === 'new' ? 'new' : editor.id} owner={owner}
      item={editor === 'new' ? undefined : editor} onCancel={() => setEditor(null)} onSaved={async (newInvite) => {
        setEditor(null); setInvite(newInvite ?? ''); setNotice(newInvite ? '' : 'Đã lưu lớp học.')
        await cache.invalidateQueries({ queryKey: ['classes', owner] })
      }} />}
    <section className={panel}>
      <h2 className="font-semibold">Danh sách lớp</h2>
      {classes.isPending && <p role="status" className="text-sm">Đang tải lớp học…</p>}
      {classes.isError && <ErrorState message={apiMessage(classes.error)} actionLabel="Tải lại" onAction={() => void classes.refetch()} />}
      {classes.data && !rows.length && <p className="text-sm text-muted-foreground">Chưa có lớp học. {teaching ? 'Tạo lớp và chọn học kỳ để bắt đầu.' : 'Nhập mã tham gia do giảng viên cung cấp.'}</p>}
      <ul className="grid gap-4 md:grid-cols-2">{rows.map((row) => <li key={row.id} className="min-w-0 space-y-3 rounded-xl border bg-background p-4 transition hover:border-primary">
        <div className="flex flex-wrap justify-between gap-3">
          <div>
            <h3 className="text-base font-semibold text-accent-foreground"><Link className="hover:underline" href={`/classes/${row.id}`}>{row.name}</Link></h3>
            <p className="text-sm text-muted-foreground">{row.course_title} · {row.semester_name}</p>
            <p className="text-sm text-muted-foreground">{row.instructor_name} · {dateLabel(row.starts_on)} – {dateLabel(row.ends_on)}</p>
            <p className="text-xs text-muted-foreground">{row.code}{!row.is_open ? ' · Đã đóng ghi danh' : ''}</p>
          </div>
          {teaching ? <div className="flex flex-wrap gap-2">
            <Button type="button" size="sm" variant="outline" aria-haspopup="dialog" onClick={() => setRoster(roster === row.id ? null : row.id)}>Học viên</Button>
            {row.facilitating ? <Button asChild size="sm"><Link href={`/classes/${row.id}#meetings`}>Lịch và điểm danh</Link></Button> : <>
            <Button type="button" size="sm" variant="outline" onClick={() => { setNotice(''); setEditor(row) }}>Chỉnh sửa</Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => { setNotice(''); setError(''); setRotate(row.id) }}>Đổi mã mời</Button></>}
          </div> : <Button asChild size="sm" variant="outline"><Link href={`/classes/${row.id}`}>Mở lớp học</Link></Button>}
        </div>
        {teaching && rotate === row.id && <EditorDialog title="Đổi mã mời" busy={busy} close={() => { setRotate(null); setError('') }}>
          <p>{row.name}</p>
          {error && <ErrorState message={error} />}
          <div className="flex flex-wrap items-center gap-2 text-sm">
          <p>Mã mời cũ sẽ hết hiệu lực.</p>
          <Button type="button" size="sm" disabled={busy} onClick={async () => {
            setBusy(true); setError('')
            try {
              const { data } = await api.post<{ invite: string }>(`${endpoint}/${row.id}/rotate-invite`)
              setInvite(data.invite); setRotate(null)
            } catch (error) { setError(apiMessage(error)) } finally { setBusy(false) }
          }}>Xác nhận</Button>
          <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => { setRotate(null); setError('') }}>Hủy</Button>
        </div></EditorDialog>}
        {teaching && roster === row.id && <EditorDialog title={'Học viên · ' + row.name} close={() => setRoster(null)}><ClassRoster id={row.id} owner={owner} /></EditorDialog>}
      </li>)}</ul>
      {classes.hasNextPage && <Button type="button" size="sm" variant="outline" disabled={classes.isFetchingNextPage}
        onClick={() => void classes.fetchNextPage()}>Tải thêm</Button>}
    </section>
  </div>
}

function ClassEditor({ item, owner, onSaved, onCancel }: { item?: ClassItem; owner: string; onSaved: (invite?: string) => Promise<void>; onCancel: () => void }) {
  const [year, setYear] = useState<CatalogItem>()
  const [semester, setSemester] = useState<CatalogItem>()
  const [newSemester, setNewSemester] = useState(false)
  const [course, setCourse] = useState<CourseOption>()
  const [q, setQ] = useState('')
  const [offset, setOffset] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const courses = useQuery({
    queryKey: ['class-course-selection', owner, q, offset], enabled: !item,
    queryFn: async () => (await instructorApi.getCourses({ q, offset, limit: 12 })).data as { data: CourseOption[]; nextOffset: number | null },
  })
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const body = { name: form.get('name'), semester_id: newSemester ? semester?.id : item?.semester_id,
      starts_on: form.get('start'), ends_on: form.get('end'), is_open: form.get('isOpen') === 'on' }
    setBusy(true); setError('')
    try {
      const { data } = item ? await api.patch(`${endpoint}/${item.id}`, body) : await api.post(endpoint, { ...body, course_id: Number(course?.id) })
      await onSaved(data.invite)
    } catch (error) { setError(apiMessage(error)) } finally { setBusy(false) }
  }
  return <EditorDialog title={item ? 'Chỉnh sửa lớp' : 'Lớp học mới'} busy={busy} close={onCancel}>
    <form className="space-y-4" onSubmit={save}>
    <label className="block space-y-1 text-sm font-medium">Tên lớp
      <input name="name" className={fieldClass} required minLength={2} maxLength={180} defaultValue={item?.name} />
    </label>
    {item ? <p className="text-sm">Khóa học · {item.course_title}</p> : <div className="space-y-2">
      <label className="block space-y-1 text-sm font-medium">Tìm khóa học
        <input type="search" className={fieldClass} value={q} maxLength={100} onChange={(event) => { setQ(event.target.value); setOffset(0) }} />
      </label>
      <label className="block space-y-1 text-sm font-medium">Khóa học
        <select className={fieldClass} required value={course?.id ?? ''} onChange={(event) =>
          setCourse(courses.data?.data.find((entry) => String(entry.id) === event.target.value))}>
          <option value="">Chọn khóa học</option>
          {course && <option value={course.id}>{course.title}</option>}
          {courses.data?.data.filter((entry) => entry.id !== course?.id).map((entry) => <option key={entry.id} value={entry.id}>{entry.title}</option>)}
        </select>
      </label>
      {courses.isPending && <p role="status" className="text-sm">Đang tải khóa học…</p>}
      {courses.isError && <ErrorState message={apiMessage(courses.error)} actionLabel="Tải lại" onAction={() => void courses.refetch()} />}
      {(offset > 0 || courses.data?.nextOffset != null) && <div className="flex gap-2">
        <Button type="button" variant="outline" size="sm" disabled={!offset} onClick={() => setOffset(Math.max(0, offset - 12))}>Trước</Button>
        <Button type="button" variant="outline" size="sm" disabled={courses.data?.nextOffset == null} onClick={() => setOffset(courses.data?.nextOffset ?? 0)}>Sau</Button>
      </div>}
    </div>}
    {newSemester ? <div className="grid items-start gap-3 sm:grid-cols-2">
      <Button className="sm:col-span-2" type="button" variant="ghost" onClick={() => setNewSemester(false)}>Giữ lịch mặc định</Button>
      <AcademicSelect kind="academic_year" value={year} onChange={(chosen) => { setYear(chosen); setSemester(undefined) }} disabled={busy} />
      <AcademicSelect key={year?.id} kind="semester" parentId={year?.id} value={semester} onChange={setSemester} disabled={busy} />
    </div> : <div className="flex flex-wrap items-center gap-2 text-sm">
      <p>{item?.semester_name || 'Theo ngày bắt đầu và kết thúc lớp'}</p>
      <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => setNewSemester(true)}>Chọn học kỳ (tùy chọn)</Button>
    </div>}
    <div className="grid gap-3 sm:grid-cols-2">
      <label className="space-y-1 text-sm font-medium">Ngày bắt đầu<input name="start" type="date" className={fieldClass} defaultValue={item?.starts_on} required /></label>
      <label className="space-y-1 text-sm font-medium">Ngày kết thúc<input name="end" type="date" className={fieldClass} defaultValue={item?.ends_on} required /></label>
    </div>
    <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="isOpen" defaultChecked={item?.is_open ?? true} /> Mở ghi danh bằng mã mời</label>
    {error && <ErrorState message={error} />}
    <div className="flex gap-2">
      <Button disabled={busy || (!item && !course) || (newSemester && !semester)}>{busy ? 'Đang lưu…' : 'Lưu lớp'}</Button>
      <Button type="button" variant="outline" disabled={busy} onClick={onCancel}>Hủy</Button>
    </div>
  </form></EditorDialog>
}

function ClassRoster({ id, owner }: { id: number; owner: string }) {
  const roster = useInfiniteQuery({
    queryKey: ['class-roster', owner, id], initialPageParam: null as number | null,
    queryFn: async ({ pageParam }) => (await api.get<Page<ClassMember>>(`${endpoint}/${id}/students`, { params: { before: pageParam } })).data,
    getNextPageParam: (page) => page.nextBefore,
  })
  const members = roster.data?.pages.flatMap((page) => page.data) ?? []
  return <div className="space-y-2 rounded-md bg-muted p-3">
    {roster.isPending && <p role="status" className="text-sm">Đang tải danh sách học viên…</p>}
    {roster.isError && <ErrorState message={apiMessage(roster.error)} actionLabel="Tải lại" onAction={() => void roster.refetch()} />}
    {roster.data && !members.length && <p className="text-sm text-muted-foreground">Chưa có học viên trong lớp.</p>}
    <ul className="space-y-2">{members.map((entry) => <li key={entry.id} className="flex items-center gap-2 text-sm">
      <UserAvatar user={{ id: String(entry.id), name: entry.name, avatarUrl: entry.avatarUrl }} className="h-8 w-8" />
      <span>{entry.name}{entry.institutional_code ? ` · ${entry.institutional_code}` : ''}</span>
      <time className="ml-auto text-xs text-muted-foreground" dateTime={entry.joined_at}>{dateLabel(entry.joined_at)}</time>
    </li>)}</ul>
    {roster.hasNextPage && <Button type="button" variant="outline" size="sm" disabled={roster.isFetchingNextPage} onClick={() => void roster.fetchNextPage()}>Tải thêm</Button>}
  </div>
}
